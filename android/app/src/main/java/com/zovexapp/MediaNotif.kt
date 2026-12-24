package com.zovexapp

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build

/**
 * ── [LIVE_HAS_NO_NOTIFICATION] פקדי נגן בהתראה, לנגן ה-WebView ────────────
 *
 * דווח: "אני לוחץ עצור זה לא מגיב, אפילו למעלה. בדרך כלל אם אני מפעיל
 * משהו, כמו בסרטים, אז כן יש. יש לי כפתור למעלה אם אני גולל למקום של
 * ה-WiFi — בשידורים חיים אין את זה."
 *
 * תיאור מדויק, והסיבה מבנית. בטלפון סרט רץ ב-ExoPlayer דרך
 * react-native-video, ושם ‎showNotificationControls‎ מייצר את ההתראה ואת
 * הכרטיס במרכז השליטה. **שידור חי בטלפון לא רץ שם בכלל** — הוא נפתח קודם
 * בנגן ה-WebView (ראה ‎browserFirstLive‎ ב-PlayerScreen), וה-WebView של
 * אנדרואיד אינו מפרסם ‎MediaSession‎ למערכת: ‎navigator.mediaSession‎ בתוך
 * הדף מעדכן מטא-דאטה שאף אחד לא קורא. התוצאה היא בדיוק מה שדווח — ערוץ
 * מתנגן, ולמערכת אין מושג שמתנגן משהו.
 *
 * כאן נבנה ה-‎MediaSession‎ החסר, בצד הנייטיב, ומעליו התראת ‎MediaStyle‎.
 * שתי נקודות חשובות:
 *
 *  1. ‎MediaSession‎ של ה-framework ולא ‎MediaSessionCompat‎: אין צורך
 *     בתלות חדשה (androidx.media), והוא קיים מ-API 21 — מתחת ל-minSdk 24.
 *
 *  2. **בלי Foreground Service.** התראת מדיה אינה דורשת שירות: היא נדחפת
 *     מה-Activity, והכרטיס במרכז השליטה מופיע כל עוד ה-session פעיל ויש
 *     לו ‎PlaybackState‎ עם פעולות. שירות קדמי שלא קורא ל-startForeground
 *     בחמש שניות מקריס את האפליקציה, ואין סיבה לקחת את הסיכון הזה בשביל
 *     כפתור השהיה.
 *
 * הכפתור שולח בדיוק את אותו broadcast פנימי שכפתורי החלון הצף שולחים
 * (‎PipModule.ACTION_CONTROL‎), ולכן ה-JS מקבל אותו אירוע ‎zovexPip‎ ולא
 * צריך מסלול שני. ראה [PIP_NEEDS_REAL_BUTTONS].
 */
object MediaNotif {
    private const val CHANNEL_ID = "zv_play"
    private const val NOTIF_ID = 7731

    @Volatile private var session: MediaSession? = null
    @Volatile private var shown = false

    private fun ensureChannel(ctx: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            ?: return
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return
        // IMPORTANCE_LOW: בלי צליל ובלי רטט. זו התראת מצב, לא הודעה.
        val ch = NotificationChannel(CHANNEL_ID, "ניגון", NotificationManager.IMPORTANCE_LOW)
        ch.setShowBadge(false)
        ch.enableVibration(false)
        ch.setSound(null, null)
        nm.createNotificationChannel(ch)
    }

    private fun toggleIntent(ctx: Context): PendingIntent {
        val i = Intent(PipModule.ACTION_CONTROL)
            .setPackage(ctx.packageName)
            .putExtra(PipModule.EXTRA_CONTROL, PipModule.CONTROL_TOGGLE)
        // FLAG_IMMUTABLE קיים מ-API 23, ו-minSdk הוא 24 — תמיד זמין.
        return PendingIntent.getBroadcast(
            ctx, 211, i,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun ensureSession(ctx: Context): MediaSession? {
        session?.let { return it }
        return try {
            val s = MediaSession(ctx.applicationContext, "ZOVEX")
            // הקולבקים הם מה שמאפשר לאוזניות, לרכב ולמרכז השליטה לעצור.
            // כולם מתנקזים לאותו broadcast של כפתורי החלון הצף.
            s.setCallback(object : MediaSession.Callback() {
                override fun onPlay() { fire(ctx) }
                override fun onPause() { fire(ctx) }
                override fun onStop() { fire(ctx) }
            })
            s.isActive = true
            session = s
            s
        } catch (_: Throwable) {
            null
        }
    }

    private fun fire(ctx: Context) {
        try {
            ctx.sendBroadcast(
                Intent(PipModule.ACTION_CONTROL)
                    .setPackage(ctx.packageName)
                    .putExtra(PipModule.EXTRA_CONTROL, PipModule.CONTROL_TOGGLE),
            )
        } catch (_: Throwable) {}
    }

    /**
     * מציג או מעדכן את ההתראה. קריאה חוזרת עם ‎playing‎ אחר רק מחליפה את
     * האייקון — ‎setOnlyAlertOnce‎ מונע הבהוב.
     */
    @Synchronized
    fun show(ctx: Context, title: String, subtitle: String, playing: Boolean) {
        try {
            val s = ensureSession(ctx) ?: return
            try {
                s.setMetadata(
                    MediaMetadata.Builder()
                        .putString(MediaMetadata.METADATA_KEY_TITLE, title.ifEmpty { "ZOVEX" })
                        .putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle.ifEmpty { "ZOVEX" })
                        // אורך לא ידוע: שידור חי. בלי זה המערכת מציירת
                        // סרגל התקדמות ריק שלא זז לעולם.
                        .putLong(MediaMetadata.METADATA_KEY_DURATION, -1L)
                        .build(),
                )
                s.setPlaybackState(
                    PlaybackState.Builder()
                        .setActions(
                            PlaybackState.ACTION_PLAY or
                                PlaybackState.ACTION_PAUSE or
                                PlaybackState.ACTION_PLAY_PAUSE or
                                PlaybackState.ACTION_STOP,
                        )
                        .setState(
                            if (playing) PlaybackState.STATE_PLAYING
                            else PlaybackState.STATE_PAUSED,
                            PlaybackState.PLAYBACK_POSITION_UNKNOWN,
                            if (playing) 1f else 0f,
                        )
                        .build(),
                )
            } catch (_: Throwable) {}

            ensureChannel(ctx)
            val open = PendingIntent.getActivity(
                ctx, 0,
                Intent(ctx, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val b = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Notification.Builder(ctx, CHANNEL_ID)
            } else {
                @Suppress("DEPRECATION") Notification.Builder(ctx)
            }
            b.setContentTitle(title.ifEmpty { "ZOVEX" })
                .setContentText(subtitle)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setOngoing(playing)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setContentIntent(open)
                .addAction(
                    Notification.Action.Builder(
                        Icon.createWithResource(
                            ctx,
                            if (playing) android.R.drawable.ic_media_pause
                            else android.R.drawable.ic_media_play,
                        ),
                        if (playing) "השהה" else "הפעל",
                        toggleIntent(ctx),
                    ).build(),
                )
            try {
                // זה מה שמכניס את ההתראה לכרטיס המדיה במרכז השליטה —
                // בלי ה-token היא נראית כמו הודעה רגילה ברשימה.
                @Suppress("DEPRECATION")
                b.setStyle(
                    Notification.MediaStyle()
                        .setMediaSession(s.sessionToken)
                        .setShowActionsInCompactView(0),
                )
            } catch (_: Throwable) {}

            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                ?: return
            nm.notify(NOTIF_ID, b.build())
            shown = true
        } catch (_: Throwable) {
            // הרשאת התראות שלא ניתנה, רום שמסרב — אף אחד מהם לא סיבה
            // להפיל אפליקציה באמצע ערוץ.
        }
    }

    @Synchronized
    fun hide(ctx: Context) {
        try {
            if (shown) {
                (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager)
                    ?.cancel(NOTIF_ID)
            }
        } catch (_: Throwable) {}
        shown = false
        try {
            session?.let {
                it.isActive = false
                it.release()
            }
        } catch (_: Throwable) {}
        session = null
    }
}
