package com.zovexapp.zvauth

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKeys
import com.zovexapp.BuildConfig
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.PublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import java.security.spec.PKCS8EncodedKeySpec
import java.security.interfaces.ECPublicKey
import java.security.interfaces.ECPrivateKey
import java.util.concurrent.TimeUnit
import javax.crypto.KeyAgreement

/**
 * zv-auth v1 — מפתח מכשיר, לחיצת יד, וסשן חתום.
 *
 * ── מה נשמר איפה ──────────────────────────────────────────────────────────
 * המפתח הפרטי של המכשיר נוצר **בתוך** ה-AndroidKeyStore כשאפשר (API 31+,
 * שם יש PURPOSE_AGREE_KEY ל-ECDH) ואינו יוצא משם לעולם. מתחת ל-API 31
 * אין ל-Keystore תמיכה בהסכמת מפתחות, ולכן הזוג נוצר בתוכנה והפרטי נשמר
 * ב-EncryptedSharedPreferences — פחות טוב, וזה ההבדל היחיד בין המסלולים.
 *
 * ── למה הכול נייטיב ───────────────────────────────────────────────────────
 * מפתח הסשן לא נחשף ל-JS בשום רגע. אילו הוא היה עובר לשם, כל מי שמצרף
 * debugger היה קורא אותו מהזיכרון של Hermes — וזה בדיוק מה שהפרוטוקול
 * נועד למנוע. לכן גם החתימה עצמה יושבת ב-Interceptor נייטיב, ולא בקוד
 * שמוסיף כותרות ב-fetch.
 */
object ZvAuth {

    private const val BASE = "https://zovex.duckdns.org"
    private const val PREFS = "zv_auth_v1"
    private const val KEY_ALIAS = "zovex_zv_device_v1"
    private const val INFO = "zovex-v1"
    private const val MODE_PREF = "key_mode"

    /** מחדשים כשנשארות פחות משתי דקות, כפי שהפרוטוקול מגדיר. */
    private const val RENEW_BEFORE_MS = 2 * 60 * 1000L

    @Volatile private var appCtx: Context? = null
    @Volatile private var cached: Session? = null

    /** סטטוס לתצוגה באבחון — אף פעם לא כולל את המפתח עצמו. */
    @Volatile var lastError: String = ""
        private set
    @Volatile var lastIntegrity: String = "לא נוסה"
        private set
    @Volatile var blocked: Boolean = false
        private set

    data class Session(val sid: String, val exp: Long, val key: ByteArray)

    fun init(ctx: Context) {
        appCtx = ctx.applicationContext
    }

    // ── שלוש שכבות אחסון, כי בשטח כל אחת מהן נכשלת איפשהו ────────────────
    //
    // דווח: קופסת Android TV ישנה מציגה "אין תוכן", בזמן שמכשיר אחר של
    // אותו משתמש על אותה גרסה עובד. בשרת: 39 לחיצות יד הצליחו, ו-110
    // בקשות הגיעו **בלי טוקן בכלל**. כלומר לחיצת היד נכשלה בצד הלקוח
    // ומעולם לא הגיעה לשרת.
    //
    // הסיבה: הקוד הניח ש-AndroidKeyStore עובד. בפועל —
    //   • ‎PURPOSE_AGREE_KEY‎ קיים רק מ-API 31, וקופסאות TV רבות הן 24–30.
    //   • גם ב-API 31+, הרבה מכשירי TV לא תומכים ב-ECDH ב-Keystore בכלל.
    //   • ‎EncryptedSharedPreferences‎ נכשל בקופסאות זולות עם Keystore חלקי.
    //
    // כל כשל כזה הפיל את כל לחיצת היד. עכשיו כל שכבה עטופה, ויש נפילה
    // מסודרת: Keystore → מפתח תוכנה באחסון מוצפן → מפתח תוכנה באחסון
    // רגיל. השכבה האחרונה פחות מוגנת, אבל אפליקציה שעובדת עדיפה על
    // אפליקציה ריקה — ובלעדיה המכשיר הזה לא יכול לצפות בכלום.
    const val MODE_KEYSTORE = "keystore"
    const val MODE_SOFT_ENC = "soft_enc"
    const val MODE_SOFT_PLAIN = "soft_plain"

    @Volatile var keyMode: String = "?"
        private set

    /** אחסון שתמיד עובד. מחזיק את סימון המצב, ובמצב האחרון גם את המפתח. */
    private fun plainPrefs(ctx: Context): SharedPreferences =
        ctx.getSharedPreferences(PREFS + "_p", Context.MODE_PRIVATE)

    /**
     * אחסון מוצפן. זורק במכשירים שבהם Keystore חלקי — ולכן כל קריאה
     * אליו עטופה, ואף מסלול לא מניח שהוא קיים.
     */
    private fun securePrefs(ctx: Context): SharedPreferences {
        val alias = MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC)
        return EncryptedSharedPreferences.create(
            PREFS, alias, ctx,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    /** האחסון שבו נשמרים הסשן והמפתח, לפי מה שבאמת עובד במכשיר. */
    private fun prefs(ctx: Context): SharedPreferences = try {
        if (keyMode == MODE_SOFT_PLAIN) plainPrefs(ctx) else securePrefs(ctx)
    } catch (_: Throwable) {
        plainPrefs(ctx)
    }

    // ── מפתח המכשיר ───────────────────────────────────────────────────────
    private fun keystoreSupportsAgree() = Build.VERSION.SDK_INT >= 31

    /**
     * בודק ש-ECDH באמת עובד עם המפתח הזה.
     *
     * זה העיקר: יצירת המפתח ב-Keystore מצליחה גם במכשירים שבהם ההסכמה
     * עצמה אינה נתמכת, והכשל מגיע רק בלחיצת היד — אחרי שכבר התחייבנו
     * למסלול. בדיקה מול מפתח זמני כאן מגלה את זה מיד, ומאפשרת ליפול
     * לתוכנה לפני שמשהו נשבר.
     */
    private fun ecdhWorks(priv: PrivateKey, provider: String?): Boolean = try {
        val probe = KeyPairGenerator.getInstance("EC").apply {
            initialize(ECGenParameterSpec("secp256r1"))
        }.generateKeyPair()
        val ka = if (provider != null) KeyAgreement.getInstance("ECDH", provider)
                 else KeyAgreement.getInstance("ECDH")
        ka.init(priv)
        ka.doPhase(probe.public, true)
        ka.generateSecret().size == 32
    } catch (_: Throwable) {
        false
    }

    private fun tryKeystore(ctx: Context): Pair<PrivateKey, ECPublicKey>? {
        if (!keystoreSupportsAgree()) return null
        return try {
            val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            val existing = ks.getKey(KEY_ALIAS, null) as? PrivateKey
            if (existing != null) {
                val pub = ks.getCertificate(KEY_ALIAS).publicKey as ECPublicKey
                if (ecdhWorks(existing, "AndroidKeyStore")) return existing to pub
                // מפתח קיים שלא עובד — מוחקים כדי שלא ננסה אותו שוב לנצח.
                try { ks.deleteEntry(KEY_ALIAS) } catch (_: Throwable) {}
                return null
            }
            val gen = KeyPairGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
            gen.initialize(
                KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_AGREE_KEY)
                    .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                    .build())
            val kp = gen.generateKeyPair()
            if (!ecdhWorks(kp.private, "AndroidKeyStore")) {
                try { ks.deleteEntry(KEY_ALIAS) } catch (_: Throwable) {}
                return null
            }
            kp.private to (kp.public as ECPublicKey)
        } catch (_: Throwable) {
            null
        }
    }

    /** מפתח תוכנה מתוך אחסון נתון, או חדש שנשמר בו. null אם האחסון נכשל. */
    private fun softKey(store: () -> SharedPreferences): Pair<PrivateKey, ECPublicKey>? = try {
        val p = store()
        val saved = p.getString("sk", null)
        val pubStr = p.getString("pk", null)
        if (saved != null && pubStr != null) {
            val der = android.util.Base64.decode(saved, android.util.Base64.NO_WRAP)
            val priv = KeyFactory.getInstance("EC")
                .generatePrivate(PKCS8EncodedKeySpec(der)) as ECPrivateKey
            priv to decodePoint(android.util.Base64.decode(pubStr, android.util.Base64.NO_WRAP))
        } else {
            val kp = KeyPairGenerator.getInstance("EC").apply {
                initialize(ECGenParameterSpec("secp256r1"))
            }.generateKeyPair()
            p.edit()
                .putString("sk", android.util.Base64.encodeToString(
                    kp.private.encoded, android.util.Base64.NO_WRAP))
                .putString("pk", android.util.Base64.encodeToString(
                    uncompressed(kp.public as ECPublicKey), android.util.Base64.NO_WRAP))
                .commit()
            kp.private to (kp.public as ECPublicKey)
        }
    } catch (_: Throwable) {
        null
    }

    /**
     * המפתח של המכשיר, מהשכבה הראשונה שעובדת.
     *
     * המצב נשמר: מכשיר שכבר נפל לתוכנה לא מנסה שוב את ה-Keystore בכל
     * הפעלה — זה גם מבזבז וגם היה מחליף מפתח אילו ה-Keystore היה חוזר
     * לפעול, מה שמבטל את הסשן ומאבד את זהות המכשיר בשרת.
     */
    private fun loadOrCreateKeyPair(ctx: Context): Pair<PrivateKey, ECPublicKey> {
        val remembered = plainPrefs(ctx).getString(MODE_PREF, null)

        if (remembered == null || remembered == MODE_KEYSTORE) {
            tryKeystore(ctx)?.let {
                keyMode = MODE_KEYSTORE
                plainPrefs(ctx).edit().putString(MODE_PREF, MODE_KEYSTORE).commit()
                return it
            }
        }
        if (remembered == null || remembered == MODE_KEYSTORE || remembered == MODE_SOFT_ENC) {
            softKey { securePrefs(ctx) }?.let {
                keyMode = MODE_SOFT_ENC
                plainPrefs(ctx).edit().putString(MODE_PREF, MODE_SOFT_ENC).commit()
                return it
            }
        }
        // השכבה האחרונה. לא מוגנת כמו הקודמות, אבל בלעדיה המכשיר הזה
        // לא מצליח לחתום על שום בקשה — כלומר אפליקציה ריקה לגמרי.
        keyMode = MODE_SOFT_PLAIN
        plainPrefs(ctx).edit().putString(MODE_PREF, MODE_SOFT_PLAIN).commit()
        return softKey { plainPrefs(ctx) }
            ?: throw IllegalStateException("יצירת מפתח נכשלה בכל שלוש השכבות")
    }

    /** 0x04 || X(32) || Y(32) — הפורמט הלא-דחוס, 65 בתים בדיוק. */
    fun uncompressed(pub: ECPublicKey): ByteArray {
        val out = ByteArray(65)
        out[0] = 0x04
        fill32(pub.w.affineX, out, 1)
        fill32(pub.w.affineY, out, 33)
        return out
    }

    /**
     * BigInteger.toByteArray מחזיר אורך משתנה ולפעמים בית אפס מוביל
     * (סימן). הדבקה ישירה שלו הייתה נותנת מפתח באורך 64 או 66 בתים —
     * והשרת היה דוחה בדיוק את המכשירים שבהם הקואורדינטה קצרה, כלומר
     * כאחד מכל 256. ריפוד לאורך קבוע הוא מה שמונע את זה.
     */
    private fun fill32(v: BigInteger, out: ByteArray, off: Int) {
        val b = v.toByteArray()
        val src = if (b.size > 32) b.size - 32 else 0
        val len = minOf(b.size, 32)
        System.arraycopy(b, src, out, off + (32 - len), len)
    }

    private fun decodePoint(raw: ByteArray): ECPublicKey {
        // מקבלים גם 65 בתים (עם 0x04) וגם 64 (X||Y חשוף) — שרתים שונים
        // מגישים את שתי הצורות, וזיהוי לפי אורך הוא חד-משמעי.
        val body = when (raw.size) {
            65 -> { require(raw[0] == 0x04.toByte()) { "לא נקודה לא-דחוסה" }; raw.copyOfRange(1, 65) }
            64 -> raw
            else -> throw IllegalArgumentException("אורך spub לא צפוי: ${raw.size}")
        }
        val x = BigInteger(1, body.copyOfRange(0, 32))
        val y = BigInteger(1, body.copyOfRange(32, 64))
        val params = java.security.AlgorithmParameters.getInstance("EC").apply {
            init(ECGenParameterSpec("secp256r1"))
        }.getParameterSpec(java.security.spec.ECParameterSpec::class.java)
        return KeyFactory.getInstance("EC")
            .generatePublic(ECPublicKeySpec(ECPoint(x, y), params)) as ECPublicKey
    }

    // ── הסוד של האפליקציה ─────────────────────────────────────────────────
    /**
     * מוזרק בזמן בנייה ונשמר מעורבל, ולא כמחרוזת אחת גלויה.
     *
     * אומר את זה במפורש: זה **ערפול ולא הגנה**. מי שמפרק את האפליקציה
     * ימצא את הסוד — הוא חייב להיות במכשיר כדי שאפשר יהיה לחתום איתו.
     * זו הסיבה שהפרוטוקול נשען על Play Integrity, ו-app_proof הוא גיבוי
     * למכשירים בלי Google Play בלבד.
     */
    private val appSecret: ByteArray? by lazy {
        val obf = BuildConfig.ZV_SECRET_OBF
        if (obf.isEmpty()) return@lazy null
        try {
            val raw = android.util.Base64.decode(obf, android.util.Base64.NO_WRAP)
            val pad = ZvCrypto.sha256("zv:${BuildConfig.APPLICATION_ID}:v1".toByteArray())
            ByteArray(raw.size) { i -> (raw[i].toInt() xor pad[i % pad.size].toInt()).toByte() }
        } catch (_: Throwable) {
            null
        }
    }

    val hasAppSecret: Boolean get() = appSecret != null

    // ── לקוח נפרד ללחיצת היד ──────────────────────────────────────────────
    // **חייב** להיות לקוח משלו, בלי ה-Interceptor: לחיצת יד דרך הלקוח
    // החתום הייתה מנסה לחתום בעצמה, לגלות שאין סשן, לקרוא ללחיצת יד —
    // ורקורסיה אינסופית.
    private val bare: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .build()
    }

    // ── הסשן ──────────────────────────────────────────────────────────────
    private fun loadSession(ctx: Context): Session? {
        cached?.let { return it }
        return try {
            val p = prefs(ctx)
            val sid = p.getString("sid", null) ?: return null
            val exp = p.getLong("exp", 0L)
            val k = p.getString("key", null) ?: return null
            val key = android.util.Base64.decode(k, android.util.Base64.NO_WRAP)
            Session(sid, exp, key).also { cached = it }
        } catch (_: Throwable) {
            null
        }
    }

    private fun storeSession(ctx: Context, s: Session) {
        cached = s
        try {
            prefs(ctx).edit()
                .putString("sid", s.sid)
                .putLong("exp", s.exp)
                .putString("key", android.util.Base64.encodeToString(
                    s.key, android.util.Base64.NO_WRAP))
                .apply()
        } catch (_: Throwable) {
        }
    }

    fun clearSession() {
        cached = null
        val ctx = appCtx ?: return
        try {
            prefs(ctx).edit().remove("sid").remove("exp").remove("key").apply()
        } catch (_: Throwable) {
        }
    }

    private fun isUsable(s: Session?): Boolean =
        s != null && s.exp - System.currentTimeMillis() > RENEW_BEFORE_MS

    /** הסשן הנוכחי, עם לחיצת יד אם צריך. מחזיר null כשאי אפשר. */
    @Synchronized
    fun session(): Session? {
        val ctx = appCtx ?: return null
        if (blocked) return null
        val s = loadSession(ctx)
        if (isUsable(s)) return s
        return try {
            handshake(ctx)
        } catch (e: Throwable) {
            lastError = e.message ?: e.javaClass.simpleName
            null
        }
    }

    @Synchronized
    fun forceHandshake(): Session? {
        clearSession()
        val ctx = appCtx ?: return null
        return try {
            handshake(ctx)
        } catch (e: Throwable) {
            lastError = e.message ?: e.javaClass.simpleName
            null
        }
    }

    private fun handshake(ctx: Context): Session? {
        val (priv, pubKey) = loadOrCreateKeyPair(ctx)
        val pub = ZvCrypto.b64url(uncompressed(pubKey))

        val body = JSONObject()
        body.put("pub", pub)
        body.put("plat", "android")

        // Play Integrity. nonce = base64url(SHA-256(pub כמחרוזת UTF-8)).
        val nonce = ZvCrypto.b64url(ZvCrypto.sha256(pub.toByteArray(Charsets.UTF_8)))
        val token = PlayIntegrity.token(ctx, nonce)
        if (token != null) {
            body.put("integrity", token)
            lastIntegrity = "התקבל"
        } else {
            lastIntegrity = PlayIntegrity.lastError.ifEmpty { "לא זמין" }
        }

        // app_proof — גיבוי, ונשלח רק כשהסוד הוזרק. שליחת ערך שגוי גרועה
        // מאי-שליחה: השרת היה רואה הוכחה פסולה ולא "אין הוכחה".
        appSecret?.let {
            body.put("app_proof",
                ZvCrypto.hex(ZvCrypto.hmacSha256(it, pub.toByteArray(Charsets.UTF_8))))
        }

        val req = Request.Builder()
            .url("$BASE/api/auth/session")
            .post(body.toString().toRequestBody("application/json".toMediaType()))
            .build()

        bare.newCall(req).execute().use { res ->
            val text = res.body?.string().orEmpty()
            if (res.code == 403) {
                blocked = true
                lastError = "blocked"
                return null
            }
            if (!res.isSuccessful) {
                lastError = "handshake HTTP ${res.code}: ${text.take(140)}"
                return null
            }
            val j = JSONObject(text)
            val sid = j.getString("sid")
            val spub = j.getString("spub")
            // exp יכול להגיע כשניות או כמילישניות; מנרמלים לפי סדר הגודל
            // במקום להניח, אחרת סשן תקף נראה פג-תוקף ונחדש אותו בכל בקשה.
            var exp = j.optLong("exp", 0L)
            if (exp in 1..9_999_999_999L) exp *= 1000L
            if (exp <= 0L) exp = System.currentTimeMillis() + 24 * 3600 * 1000L

            val serverPub = decodePoint(b64urlDecode(spub))
            // לפי המצב בפועל ולא לפי גרסת אנדרואיד: מכשיר API 31+ שנפל
            // לתוכנה חייב את ספק ברירת המחדל, ו-"AndroidKeyStore" היה
            // זורק עליו — בדיוק הכשל שהשאיר קופסאות TV בלי שום תוכן.
            val ka = if (keyMode == MODE_KEYSTORE)
                KeyAgreement.getInstance("ECDH", "AndroidKeyStore")
            else KeyAgreement.getInstance("ECDH")
            ka.init(priv)
            ka.doPhase(serverPub, true)
            val shared = ka.generateSecret()

            val key = ZvCrypto.hkdf(
                shared, sid.toByteArray(Charsets.UTF_8),
                INFO.toByteArray(Charsets.UTF_8), 32)

            java.util.Arrays.fill(shared, 0)
            lastError = ""
            blocked = false
            return Session(sid, exp, key).also { storeSession(ctx, it) }
        }
    }

    /** base64url (עם או בלי ריפוד) → בתים. */
    fun b64urlDecode(s: String): ByteArray =
        android.util.Base64.decode(
            s, android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP
                or android.util.Base64.NO_PADDING)

    /** תמונת מצב לאבחון. לעולם לא כוללת את מפתח הסשן. */
    fun status(): Map<String, Any?> {
        val s = cached ?: appCtx?.let { loadSession(it) }
        return mapOf(
            "hasSession" to (s != null),
            "sid" to (s?.sid?.take(8)?.plus("…") ?: ""),
            "expiresInMin" to (s?.let { (it.exp - System.currentTimeMillis()) / 60000 } ?: 0L),
            "integrity" to lastIntegrity,
            "appSecret" to hasAppSecret,
            "keystoreAgree" to keystoreSupportsAgree(),
            "keyMode" to keyMode,
            "blocked" to blocked,
            "lastError" to lastError,
        )
    }
}
