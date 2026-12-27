package com.zovexapp

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import java.io.File

// ── הורדת העדכון ברקע ─────────────────────────────────────────────────────────
//
// דוד: "אם אני לוחץ הורדה אין לי ביטול, ואם אני יוצא מהאפליקציה וחוזר זה
// מתבטל — אני רוצה שזה יפעל ברקע".
//
// קודם ההורדה רצה בתוך האפליקציה (RNFS). זה אומר שהיא חיה בדיוק כל עוד
// התהליך חי: אנדרואיד רשאי להרוג תהליך ברקע מתי שבא לו, וקובץ של 65MB
// באמצע הדרך הוא בדיוק מה שנהרג ראשון. גם הרכיב עצמו מחזיק את מצב
// ההורדה, ולכן כל רינדור מחדש של המסך איבד אותה.
//
// הפתרון הוא לא לנסות להחזיק את התהליך בחיים אלא לא להיות התהליך:
// ‎DownloadManager‎ הוא שירות של מערכת ההפעלה. ההורדה נרשמת אצלו ורצה שם,
// ממשיכה כשיוצאים מהאפליקציה, שורדת גם הרג של התהליך, מתחברת מחדש אחרי
// נפילת רשת, ומציגה התראה עם התקדמות וכפתור ביטול — בלי שורת קוד אחת
// מצידנו. האפליקציה רק שואלת "מה המצב" כשהיא פתוחה.
//
// ── למה ‎getExternalFilesDir‎ ולא תיקיית המטמון ──────────────────────────────
//
// ‎DownloadManager‎ הוא תהליך אחר, ואין לו גישה לאחסון הפרטי שלנו. התיקייה
// הזו שייכת לאפליקציה (נמחקת איתה, לא דורשת שום הרשאת אחסון) אבל יושבת
// במקום שהוא כן יכול לכתוב אליו. היא כבר מכוסה ב-‎file_paths.xml‎, ולכן
// ‎ApkInstaller‎ יכול למסור את הקובץ למתקין המערכת כמו קודם.
//
// ── מה נשמר בין הפעלות ───────────────────────────────────────────────────────
//
// המזהה של ההורדה בלבד. בלעדיו, אפליקציה שנפתחת מחדש בזמן שההורדה רצה
// לא יודעת שהיא קיימת, ומתחילה אותה שוב מאפס — כלומר בדיוק הבאג שדוד
// תיאר, רק בתחפושת אחרת.
class ApkDownloadModule(private val ctx: ReactApplicationContext) :
    ReactContextBaseJavaModule(ctx) {

    override fun getName() = "ApkDownloader"

    companion object {
        private const val PREFS = "zovex_apk_dl"
        private const val KEY_ID = "id"
        /** הורדה שהסתיימה ונמסרה למתקין. נמחקת רק כשמתחילה הורדה חדשה. */
        private const val KEY_DONE = "done"
        private const val FILE = "zovex-update.apk"
        /** מתחת לזה זה לא APK אלא דף שגיאה שהתחזה להורדה מוצלחת. */
        private const val MIN_SIZE = 1_000_000L
    }

    private val dm: DownloadManager?
        get() = ctx.getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager

    private val prefs get() = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun savedId(): Long = prefs.getLong(KEY_ID, -1L)

    private fun saveId(id: Long) = prefs.edit().putLong(KEY_ID, id).apply()

    private fun clearId() = prefs.edit().remove(KEY_ID).apply()

    /** ‎null‎ כשהאחסון החיצוני אינו זמין — נדיר, אבל אז אין לאן להוריד. */
    private fun dir(): File? = ctx.getExternalFilesDir(null)

    private fun target(): File = File(dir(), FILE)

    /**
     * מתחיל הורדה ברקע ומחזיר את המזהה שלה.
     *
     * הורדה קודמת מבוטלת והקובץ נמחק: ‎DownloadManager‎ נכשל על יעד שכבר
     * קיים, ושתי הורדות במקביל לאותו קובץ היו דורסות זו את זו.
     */
    @ReactMethod
    fun start(url: String, promise: Promise) {
        val manager = dm
        if (manager == null) {
            promise.reject("NO_DM", "שירות ההורדות אינו זמין במכשיר הזה")
            return
        }
        if (dir() == null) {
            promise.reject("NO_DIR", "האחסון אינו זמין כרגע")
            return
        }
        try {
            if (savedId() >= 0) manager.remove(savedId())
            clearId()
            val done = prefs.getLong(KEY_DONE, -1L)
            if (done >= 0) {
                manager.remove(done)
                prefs.edit().remove(KEY_DONE).apply()
            }
            target().delete()

            val req = DownloadManager.Request(Uri.parse(url))
                .setTitle("עדכון ZOVEX")
                .setDescription("מוריד את הגרסה החדשה")
                .setMimeType("application/vnd.android.package-archive")
                .setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setAllowedOverRoaming(true)
                .setDestinationInExternalFilesDir(ctx, null, FILE)

            val id = manager.enqueue(req)
            saveId(id)
            promise.resolve(id.toDouble())
        } catch (e: Exception) {
            // הנפוצה ביותר: המשתמש כיבה את אפליקציית "מנהל ההורדות" של
            // המערכת. אין מה לעשות מכאן, אבל ה-JS יכול ליפול חזרה להורדה
            // רגילה במקום להציג שגיאה.
            promise.reject("ENQUEUE_FAILED", e.message ?: "enqueue", e)
        }
    }

    /**
     * מצב ההורדה הנוכחית: ‎none‎ כשאין, ‎running‎ / ‎paused‎ בזמן, ‎success‎
     * או ‎failed‎ בסוף. ה-JS שואל את זה בלולאה כל עוד המסך פתוח, וגם פעם
     * אחת בפתיחה — ככה חזרה לאפליקציה מוצאת הורדה שכבר רצה במקום להתחיל
     * אותה מחדש.
     */
    @ReactMethod
    fun status(promise: Promise) {
        val out: WritableMap = Arguments.createMap()
        val id = savedId()
        val manager = dm
        if (id < 0 || manager == null) {
            out.putString("state", "none")
            promise.resolve(out)
            return
        }
        out.putDouble("id", id.toDouble())
        var cursor: android.database.Cursor? = null
        try {
            cursor = manager.query(DownloadManager.Query().setFilterById(id))
            if (cursor == null || !cursor.moveToFirst()) {
                // המשתמש ניקה את ההורדה מההתראה, או שהמערכת שכחה אותה.
                clearId()
                out.putString("state", "none")
                promise.resolve(out)
                return
            }
            val st = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
            val got = cursor.getLong(
                cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
            val total = cursor.getLong(
                cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
            val reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON))
            out.putDouble("bytes", got.toDouble())
            out.putDouble("total", if (total > 0) total.toDouble() else 0.0)

            when (st) {
                DownloadManager.STATUS_SUCCESSFUL -> {
                    val f = target()
                    if (!f.exists() || f.length() < MIN_SIZE) {
                        out.putString("state", "failed")
                        out.putString("reason", "הקובץ שהתקבל אינו תקין")
                    } else {
                        out.putString("state", "success")
                        out.putString("path", f.absolutePath)
                        out.putDouble("bytes", f.length().toDouble())
                    }
                }
                DownloadManager.STATUS_FAILED -> {
                    out.putString("state", "failed")
                    out.putString("reason", "HTTP " + reason)
                }
                DownloadManager.STATUS_PAUSED -> {
                    out.putString("state", "paused")
                    out.putString("reason", pausedText(reason))
                }
                else -> out.putString("state", "running")
            }
            promise.resolve(out)
        } catch (e: Exception) {
            out.putString("state", "failed")
            out.putString("reason", e.message ?: "status")
            promise.resolve(out)
        } finally {
            cursor?.close()
        }
    }

    /** הסבר בעברית למה ההורדה עומדת — אחרת המשתמש רואה פס שלא זז בלי סיבה. */
    private fun pausedText(reason: Int): String = when (reason) {
        DownloadManager.PAUSED_WAITING_FOR_NETWORK -> "ממתין לחיבור לאינטרנט"
        DownloadManager.PAUSED_WAITING_TO_RETRY -> "מנסה שוב…"
        DownloadManager.PAUSED_QUEUED_FOR_WIFI -> "ממתין ל-Wi-Fi"
        else -> "ההורדה מושהית"
    }

    /** ביטול: מסיר את ההורדה מהמערכת ומוחק את מה שכבר ירד. */
    @ReactMethod
    fun cancel(promise: Promise) {
        try {
            val id = savedId()
            if (id >= 0) dm?.remove(id)
            clearId()
            target().delete()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    /**
     * ההורדה הסתיימה והקובץ עובר למתקין: שוכחים את המזהה, כדי שהשאילתה
     * הבאה לא תדווח שוב "הסתיים" ותפתח את המתקין פעמיים.
     *
     * [REMOVE_DELETES_THE_FILE] בלי ‎dm.remove‎. הוא מוחק גם את הקובץ
     * שירד, ולכן בגרסאות 1.0.105 עד 1.0.158 המתקין קיבל נתיב לקובץ שכבר
     * לא קיים: "קובץ העדכון לא נמצא". הניקוי נעשה ב-‎start‎ הבא.
     */
    @ReactMethod
    fun clear(promise: Promise) {
        try {
            val id = savedId()
            if (id >= 0) prefs.edit().putLong(KEY_DONE, id).apply()
            clearId()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }
}
