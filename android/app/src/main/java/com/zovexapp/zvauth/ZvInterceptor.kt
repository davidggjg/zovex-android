package com.zovexapp.zvauth

import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.Response
import org.json.JSONObject
import java.security.SecureRandom

/**
 * חותם כל בקשה לנתיבים המוגנים.
 *
 * יושב על ה-OkHttpClient של React Native עצמו, ולכן **כל** קריאת fetch
 * מה-JS נחתמת בלי שאף קובץ ב-JS ידע על כך. זה מה שמונע את הדרך השנייה
 * שבה דברים כאלה נשברים: מסך חדש שקורא ל-API ושוכח להוסיף כותרות.
 */
class ZvInterceptor : Interceptor {

    companion object {
        private val rnd = SecureRandom()

        /**
         * הנתיבים המוגנים, בדיוק כפי שהפרוטוקול מגדיר.
         *
         * ההתאמה היא על הנתיב המלא ולא על "מתחיל ב-/api", כי חתימה על
         * נתיב שהשרת לא מצפה לה גם היא נכשלת — ובפרט ‎/api/auth/session‎
         * עצמו חייב להישאר בלי חתימה.
         */
        fun isProtected(path: String): Boolean {
            if (path.startsWith("/content")) return true
            if (path == "/feedback/send" || path == "/feedback/mine") return true
            if (path.startsWith("/api/progress")) return true
            if (path.startsWith("/api/history")) return true
            if (path.startsWith("/api/favorites")) return true
            if (path == "/api/refresh-stream") return true
            // ── הביקורות ──────────────────────────────────────────────
            // ה-middleware בשרת גלובלי: כל נתיב נבדק, גם נתיב שנולד
            // אחרי שהרשימה הזאת נכתבה. ‎/reviews‎ לא היה כאן, ולכן
            // הבקשות יצאו בלי חתימה והשרת החזיר "נדרש אימות אפליקציה"
            // — שגיאה שנראית כמו בעיית הרשאות של המשתמש, בזמן שהיא
            // בעיה של האפליקציה מול השרת.
            if (path.startsWith("/reviews")) return true
            return false
        }
    }

    override fun intercept(chain: Interceptor.Chain): Response {
        val req = chain.request()
        if (!isProtected(req.url.encodedPath)) return chain.proceed(req)

        val first = sign(chain, req) ?: return noSession(req)
        if (first.code != 401) return first

        // 401 עם {"zv":"reauth"} — סשן שפג או נמחק בשרת. לחיצת יד חדשה
        // וניסיון **אחד** בלבד: לולאה כאן הייתה הופכת שרת שמסרב לכל
        // בקשה למטח אינסופי מהמכשיר.
        val marker = peekZv(first)
        if (marker != "reauth") return first
        first.close()

        ZvAuth.forceHandshake() ?: return noSession(req)
        return sign(chain, req) ?: noSession(req)
    }

    /**
     * אין סשן — לא שולחים בכלל.
     *
     * קודם הבקשה יצאה בלי חתימה, והשרת דחה אותה תמיד. זה ייצר 110
     * בקשות ‎no_token‎ מקופסה אחת: כל ניסיון טעינה פנה לשרת, נדחה,
     * ונראה בלוג כאילו מישהו מנסה לעקוף אימות — בזמן שזו פשוט
     * אפליקציה שלא הצליחה להקים מפתח.
     *
     * תשובה מקומית חוסכת את הפנייה, ונושאת את **סיבת הכישלון האמיתית**
     * במקום 401 גנרי. זה מה שהופך "אין תוכן" למשהו שאפשר לאבחן.
     */
    private fun noSession(req: okhttp3.Request): Response {
        val why = ZvAuth.lastError.ifEmpty { "לא הוקם סשן" }
        val body = JSONObject()
            .put("zv", "nosession")
            .put("detail", why)
            .put("keyMode", ZvAuth.keyMode)
            .toString()
        return Response.Builder()
            .request(req)
            .protocol(okhttp3.Protocol.HTTP_1_1)
            .code(503)
            .message("zv: no session")
            .body(body.toByteArray(Charsets.UTF_8)
                .toResponseBody("application/json".toMediaTypeOrNull()))
            .build()
    }

    /** חותם ושולח. מחזיר null כשאין סשן. */
    private fun sign(chain: Interceptor.Chain, req: okhttp3.Request): Response? {
        val s = ZvAuth.session() ?: return null
        val ts = System.currentTimeMillis().toString()
        val nonceBytes = ByteArray(12).also { rnd.nextBytes(it) }
        val nonce = ZvCrypto.b64url(nonceBytes)
        val msg = ZvCrypto.signingString(
            req.method, req.url.encodedPath, req.url.encodedQuery, ts, nonce)
        val sig = ZvCrypto.b64url(
            ZvCrypto.hmacSha256(s.key, msg.toByteArray(Charsets.UTF_8)))
        val signed = req.newBuilder()
            .header("X-ZV-S", s.sid)
            .header("X-ZV-T", ts)
            .header("X-ZV-N", nonce)
            .header("X-ZV-Sig", sig)
            .build()
        return chain.proceed(signed)
    }

    /**
     * קורא את שדה ‎zv‎ מהגוף **בלי לצרוך אותו**: peekBody מעתיק, ולכן
     * התשובה נשארת קריאה למי שקיבל אותה. קריאה רגילה של body הייתה
     * מרוקנת את הזרם, ואז 401 שאינו reauth היה חוזר ל-JS ריק.
     */
    private fun peekZv(res: Response): String? = try {
        JSONObject(res.peekBody(512).string()).optString("zv", null)
    } catch (_: Throwable) {
        null
    }
}
