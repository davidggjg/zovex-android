package com.zovexapp

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

// ── הורדת סרט שממשיכה ברקע ───────────────────────────────────────────────────
//
// דוד: "אני רוצה ממש שזה יפעל ברקע, שאני אראה בטלפון התראה שזה פועל ברקע
// וזה ממשיך להוריד, שבהתראה יהיה לי כפתור ביטול אם אני רוצה".
//
// קודם ההורדה רצה ב-JS (‎RNFS.downloadFile‎) מתוך מסך הפרטים. שני דברים
// נשברו בגללה:
//   • יציאה מהאפליקציה — אנדרואיד משהה את ה-JS ורשאי להרוג את התהליך.
//     קובץ של 1.6GB באמצע הדרך הוא בדיוק מה שנהרג ראשון.
//   • אין ביטול — ל-‎RNFS‎ יש ‎stopDownload‎, אבל הוא לא היה מחובר לשום
//     כפתור, ובוודאי לא להתראה.
//
// כאן זה שירות חזית: כל עוד הוא רץ, המערכת לא הורגת את התהליך, וההתראה
// היא תנאי — אנדרואיד לא מרשה שירות חזית בלי אחת. במקרה הזה זה מתאים
// בדיוק: ההתראה היא גם מה שמראה למשתמש שההורדה חיה, וגם איפה שיושב
// כפתור הביטול.
//
// ── למה לא DownloadManager, כמו בעדכון ───────────────────────────────────────
//
// סרט חייב להיגמר מוצפן. ‎DownloadManager‎ מסיים בקובץ גלוי ואין לו שום
// מקום להריץ בו קוד אחרי הסיום — כלומר היה נשאר MP4 פתוח על המכשיר עד
// שהמשתמש פותח את האפליקציה. השירות הזה מצפין בעצמו ברגע שהבייט האחרון
// ירד, גם כשהאפליקציה סגורה.
//
// ── מה קורה כשהאפליקציה סגורה כשזה נגמר ──────────────────────────────────────
//
// רשימת ההורדות חיה ב-AsyncStorage, ואין לשירות גישה אליה. לכן הוא כותב
// קובץ ‎<id>.done.json‎ ליד הקובץ המוצפן, וה-JS קולט אותו בפתיחה הבאה
// ומוסיף את הפריט לרשימה. כשהאפליקציה פתוחה זה קורה מיד דרך אירוע.
class DownloadService : Service() {

    companion object {
        const val CHANNEL_ID = "zovex_download"
        const val NOTIF_ID = 0x2060
        const val ACTION_START = "com.zovexapp.DL_START"
        const val ACTION_CANCEL = "com.zovexapp.DL_CANCEL"
        const val EVENT = "zovexDownload"

        // מצב ההורדה הנוכחית. ‎@Volatile‎ כי השירות כותב מחוט ההורדה
        // והמודול קורא מחוט ה-JS.
        @Volatile var activeId: String? = null
        @Volatile var activeTitle: String = ""
        @Volatile var bytes: Long = 0
        @Volatile var total: Long = 0
        @Volatile var speed: Double = 0.0
        @Volatile var phase: String = "idle"   // downloading|encrypting|idle
        @Volatile var lastError: String? = null
        private val cancelFlag = AtomicBoolean(false)

        /** קריאה מ-JS. מחזירה false אם כבר רצה הורדה אחרת. */
        fun start(
            ctx: Context, id: String, url: String, part: String,
            secure: String, title: String, sizeHint: Long,
        ): Boolean {
            if (activeId != null) return false
            val i = Intent(ctx, DownloadService::class.java)
                .setAction(ACTION_START)
                .putExtra("id", id).putExtra("url", url).putExtra("part", part)
                .putExtra("secure", secure).putExtra("title", title)
                .putExtra("size", sizeHint)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i)
            else ctx.startService(i)
            return true
        }

        fun requestCancel() { cancelFlag.set(true) }

        private fun notification(ctx: Context, title: String, text: String, pct: Int): Notification {
            ensureChannel(ctx)
            val open = PendingIntent.getActivity(
                ctx, 0,
                Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            // כפתור הביטול שדוד ביקש. ‎getService‎ ולא ‎getActivity‎: לחיצה
            // עליו לא אמורה לפתוח שום מסך, רק לעצור.
            val cancel = PendingIntent.getService(
                ctx, 1,
                Intent(ctx, DownloadService::class.java).setAction(ACTION_CANCEL),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val b = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Notification.Builder(ctx, CHANNEL_ID)
            } else {
                @Suppress("DEPRECATION") Notification.Builder(ctx)
            }
            b.setContentTitle(title)
                .setContentText(text)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(open)
                .addAction(
                    Notification.Action.Builder(
                        Icon_cancel(), "ביטול", cancel).build())
            if (pct in 0..100) b.setProgress(100, pct, false) else b.setProgress(0, 0, true)
            return b.build()
        }

        @Suppress("DEPRECATION")
        private fun Icon_cancel() =
            android.graphics.drawable.Icon.createWithResource(
                "android", android.R.drawable.ic_menu_close_clear_cancel)

        /** התראה אחרונה, בלי פס ובלי ‎ongoing‎ — אפשר להחליק אותה הצידה. */
        private fun doneNotification(ctx: Context, title: String, text: String): Notification {
            ensureChannel(ctx)
            val open = PendingIntent.getActivity(
                ctx, 0,
                Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val b = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Notification.Builder(ctx, CHANNEL_ID)
            } else {
                @Suppress("DEPRECATION") Notification.Builder(ctx)
            }
            return b.setContentTitle(title)
                .setContentText(text)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setAutoCancel(true)
                .setContentIntent(open)
                .build()
        }

        private fun ensureChannel(ctx: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
            if (nm.getNotificationChannel(CHANNEL_ID) != null) return
            val ch = NotificationChannel(
                CHANNEL_ID, "הורדות",
                NotificationManager.IMPORTANCE_LOW,     // בלי צליל: זו התקדמות
            )
            ch.setShowBadge(false)
            nm.createNotificationChannel(ch)
        }

        fun fmtBytes(n: Long): String =
            if (n >= 1073741824) String.format("%.1fGB", n / 1073741824.0)
            else String.format("%dMB", n / 1048576)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_CANCEL) {
            requestCancel()
            // לא עוצרים כאן: חוט ההורדה רואה את הדגל, מנקה אחריו ועוצר
            // בעצמו. עצירה מכאן הייתה משאירה קובץ חלקי על המכשיר.
            return START_NOT_STICKY
        }

        val id = intent?.getStringExtra("id") ?: return START_NOT_STICKY
        val url = intent.getStringExtra("url") ?: return START_NOT_STICKY
        val part = intent.getStringExtra("part") ?: return START_NOT_STICKY
        val secure = intent.getStringExtra("secure") ?: return START_NOT_STICKY
        val title = intent.getStringExtra("title") ?: ""
        val sizeHint = intent.getLongExtra("size", 0L)

        cancelFlag.set(false)
        activeId = id
        activeTitle = title
        bytes = 0; total = sizeHint; speed = 0.0; phase = "downloading"; lastError = null

        val n = notification(this, "ZOVEX — מוריד", title.ifEmpty { "מתחיל…" }, -1)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            } else {
                startForeground(NOTIF_ID, n)
            }
        } catch (_: Exception) {
            // המערכת סירבה (מדיניות רקע נוקשה). ההורדה עדיין תרוץ כל עוד
            // האפליקציה בחזית — עדיף מלא להוריד בכלל.
        }

        thread { run(id, url, part, secure, title) }
        return START_NOT_STICKY
    }

    private fun run(id: String, url: String, part: String, secure: String, title: String) {
        var ok = false
        var err: String? = null
        try {
            download(url, File(part), title)
            if (cancelFlag.get()) throw InterruptedException("cancelled")
            phase = "encrypting"
            push(title, "מצפין…", -1)
            emit()
            val size = encryptWhenUnlocked(part, secure, title)
            writeDone(id, secure, size)
            ok = true
        } catch (e: Throwable) {
            err = if (cancelFlag.get()) null else (e.message ?: "download failed")
            try { File(part).delete() } catch (_: Throwable) {}
            try { File(secure).delete() } catch (_: Throwable) {}
        }

        val wasCancelled = cancelFlag.get()
        phase = "idle"
        lastError = err
        activeId = null
        emit()

        val nm = getSystemService(NotificationManager::class.java)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_REMOVE)
            else @Suppress("DEPRECATION") stopForeground(true)
        } catch (_: Throwable) {}
        // התראת סיום רק כשיש מה לומר. ביטול הוא פעולה של המשתמש, והוא
        // כבר יודע עליה — התראה עליה היא רעש.
        if (!wasCancelled && nm != null) {
            nm.notify(
                NOTIF_ID + 1,
                doneNotification(
                    this,
                    if (ok) "ההורדה הסתיימה" else "ההורדה נכשלה",
                    if (ok) title else (err ?: "נסו שוב"),
                ),
            )
        }
        stopSelf()
    }

    /** ההורדה עצמה. מדווחת התקדמות להתראה ול-JS לכל היותר פעמיים בשנייה. */
    /** [ENCRYPT_WHEN_UNLOCKED] המפתח במכשירים עם שבב אבטחה עובד רק כשהמסך
     *  פתוח (setUnlockedDeviceRequired). הורדה שהסתיימה עם מסך נעול נכשלה
     *  בהצפנה, והקובץ השלם נמחק. מחכים לפתיחת המסך במקום לזרוק אותו. */
    private fun encryptWhenUnlocked(part: String, secure: String, title: String): Long {
        while (true) {
            try {
                return SecureDownloadModule.encryptSync(part, secure)
            } catch (e: Throwable) {
                val km = getSystemService(Context.KEYGUARD_SERVICE) as? android.app.KeyguardManager
                if (km == null || !km.isDeviceLocked || cancelFlag.get()) throw e
                push(title, "ההורדה תסתיים כשהמסך ייפתח", -1)
                Thread.sleep(5000)
            }
        }
    }

    private fun download(url: String, dst: File, title: String) {
        dst.parentFile?.mkdirs()
        if (dst.exists()) dst.delete()

        var link = url
        var conn: HttpURLConnection? = null
        // ‎HttpURLConnection‎ לא עוקב אחרי הפניה בין http ל-https, וזה בדיוק
        // מה שקורה מול השרת. חמש קפיצות זה הרבה מעבר לכל מקרה אמיתי.
        for (hop in 0 until 5) {
            conn = (URL(link).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 30000
                readTimeout = 60000
                setRequestProperty("Accept-Encoding", "identity")
            }
            val code = conn.responseCode
            if (code in 300..399) {
                val loc = conn.getHeaderField("Location") ?: break
                conn.disconnect()
                link = URL(URL(link), loc).toString()
                continue
            }
            if (code >= 400) throw IllegalStateException("ההורדה נכשלה ($code)")
            break
        }
        val c = conn ?: throw IllegalStateException("ההורדה נכשלה")
        val len = c.contentLengthLong
        if (len > 0) total = len

        var lastPush = 0L
        var winT = System.currentTimeMillis()
        var winB = 0L
        c.inputStream.use { input ->
            FileOutputStream(dst).use { out ->
                val buf = ByteArray(1 shl 16)
                while (true) {
                    if (cancelFlag.get()) throw InterruptedException("cancelled")
                    val n = input.read(buf)
                    if (n <= 0) break
                    out.write(buf, 0, n)
                    bytes += n
                    val now = System.currentTimeMillis()
                    if (now - lastPush >= 500) {
                        // מהירות על חלון גולל: ממוצע מתחילת ההורדה נתקע
                        // נמוך אחרי קטע איטי ולא מתאושש.
                        val dt = (now - winT) / 1000.0
                        if (dt > 0) speed = (bytes - winB) / dt
                        winT = now; winB = bytes
                        lastPush = now
                        val pct = if (total > 0) ((bytes * 100) / total).toInt() else -1
                        push(title, line(pct), pct)
                        emit()
                    }
                }
                out.flush()
            }
        }
        c.disconnect()
        if (total > 0 && bytes < total) throw IllegalStateException("ההורדה נקטעה")
    }

    private fun line(pct: Int): String {
        val sb = StringBuilder()
        if (pct >= 0) sb.append(pct).append("% · ")
        sb.append(fmtBytes(bytes))
        if (total > 0) sb.append(" / ").append(fmtBytes(total))
        if (speed > 0) sb.append(" · ").append(String.format("%.1fMB/s", speed / 1048576.0))
        if (speed > 0 && total > bytes) {
            val eta = ((total - bytes) / speed).toLong()
            sb.append(" · נותרו ").append(fmtEta(eta))
        }
        return sb.toString()
    }

    private fun fmtEta(sec: Long): String {
        val m = sec / 60
        val s = sec % 60
        return if (m >= 60) String.format("%d:%02d שעות", m / 60, m % 60)
        else String.format("%d:%02d", m, s)
    }

    private fun push(title: String, text: String, pct: Int) {
        try {
            getSystemService(NotificationManager::class.java)
                ?.notify(NOTIF_ID, notification(this, "ZOVEX — מוריד: $title", text, pct))
        } catch (_: Throwable) {}
    }

    /**
     * רשימת ההורדות חיה ב-AsyncStorage של ה-JS, ואין לנו גישה אליה מכאן.
     * הקובץ הזה הוא ההודעה: ה-JS מוצא אותו בפתיחה הבאה ומוסיף את הפריט.
     */
    private fun writeDone(id: String, secure: String, size: Long) {
        try {
            val j = JSONObject()
                .put("id", id).put("securePath", secure)
                .put("sizeBytes", size).put("at", System.currentTimeMillis())
            File(File(secure).parentFile, "$id.done.json").writeText(j.toString())
        } catch (_: Throwable) {}
    }

    private fun emit() {
        try {
            val app = application as? MainApplication ?: return
            val react = app.reactNativeHost.reactInstanceManager.currentReactContext ?: return
            if (!react.hasActiveReactInstance()) return
            val map = com.facebook.react.bridge.Arguments.createMap().apply {
                putString("id", activeId)
                putString("title", activeTitle)
                putString("phase", phase)
                putDouble("bytes", bytes.toDouble())
                putDouble("total", total.toDouble())
                putDouble("speed", speed)
                putString("error", lastError)
            }
            react.getJSModule(
                com.facebook.react.modules.core.DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(EVENT, map)
        } catch (_: Throwable) {
            // ה-JS מושהה כשהאפליקציה ברקע. ההורדה אינה תלויה בו — המצב
            // נשמר כאן, והמסך שואב אותו כשהוא חוזר.
        }
    }
}
