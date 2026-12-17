package com.zovexapp

import android.app.Activity
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.app.UiModeManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Rational
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import androidx.core.view.WindowCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

class PipModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName() = "PipModule"

    companion object {
        @Volatile var videoActive = false
        @Volatile var isFullscreen = false
        @Volatile var videoPlaying = false

        // ── [PIP_NEEDS_REAL_BUTTONS] ────────────────────────────────────────
        //
        // דווח: "בחלון הצף מופיעים כפתורי הנגן, אבל אי אפשר ללחוץ עליהם
        // בכלל".
        //
        // זה לא באג בפקדים שלנו — זה תיאור מדויק של איך PiP עובד. החלון
        // הצף הוא תצוגה מוקטנת של ה-Activity, ואנדרואיד **אינו מעביר אליו
        // אירועי מגע**: הקשה עליו רק מציגה את פקדי המערכת או מחזירה
        // לאפליקציה. הפקדים שהצופה ראה הם ה-overlay של React Native, והם
        // מצוירים אבל לא לחיצים — מעצם ההגדרה.
        //
        // הכפתורים היחידים שעובדים בחלון צף הם ‎RemoteAction‎-ים שנמסרים
        // ל-‎PictureInPictureParams.setActions‎, והם לא נמסרו כאן אף פעם.
        // לכן החלון הצף היה בלי שום כפתור אמיתי.
        //
        // שלושה: אחורה 10, הפעל/השהה, קדימה 10 — בדיוק מה שיש בנגן המלא.
        // כל אחד שולח broadcast פנימי, שמגיע ל-JS כאירוע ‎zovexPip‎.
        const val EVENT = "zovexPip"
        const val ACTION_CONTROL = "com.zovexapp.PIP_CONTROL"
        const val EXTRA_CONTROL = "control"
        const val CONTROL_BACK = "back10"
        const val CONTROL_TOGGLE = "toggle"
        const val CONTROL_FWD = "fwd10"

        private fun pendingFor(activity: Activity, control: String, code: Int): PendingIntent {
            val intent = Intent(ACTION_CONTROL)
                // מפורש לחבילה שלנו: broadcast עם action בלבד היה גלוי
                // לאפליקציות אחרות, ומאנדרואיד 14 הוא גם פשוט לא נמסר.
                .setPackage(activity.packageName)
                .putExtra(EXTRA_CONTROL, control)
            // FLAG_IMMUTABLE חובה מ-Android 12: בלעדיו המערכת זורקת
            // IllegalArgumentException והחלון הצף נפתח בלי כפתורים בכלל.
            var flags = PendingIntent.FLAG_UPDATE_CURRENT
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags = flags or PendingIntent.FLAG_IMMUTABLE
            }
            return PendingIntent.getBroadcast(activity, code, intent, flags)
        }

        /** שלושת הכפתורים של החלון הצף, לפי מצב הניגון הנוכחי. */
        private fun actionsFor(activity: Activity, playing: Boolean): List<RemoteAction> {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return emptyList()
            // אייקונים מובנים של המערכת ולא קבצים משלנו: הם קיימים בכל
            // מכשיר מ-API 1, ואין סיבה להגדיל את ה-APK בשביל שלושה חצים.
            fun act(icon: Int, title: String, control: String, code: Int) = RemoteAction(
                Icon.createWithResource(activity, icon), title, title,
                pendingFor(activity, control, code),
            )
            val all = listOf(
                act(android.R.drawable.ic_media_rew, "10- שניות", CONTROL_BACK, 101),
                if (playing) act(android.R.drawable.ic_media_pause, "השהה", CONTROL_TOGGLE, 102)
                else act(android.R.drawable.ic_media_play, "הפעל", CONTROL_TOGGLE, 102),
                act(android.R.drawable.ic_media_ff, "10+ שניות", CONTROL_FWD, 103),
            )
            // רוב המכשירים מרשים שלושה, חלק פחות. יותר מהמותר זורק חריגה
            // ומשאיר את החלון בלי שום כפתור — לכן חותכים, ומשאירים את
            // הפעל/השהה ראשון כי הוא החשוב.
            val max = try { activity.maxNumPictureInPictureActions } catch (_: Throwable) { 3 }
            if (all.size <= max) return all
            if (max <= 0) return emptyList()
            return listOf(all[1]) + all.filterIndexed { i, _ -> i != 1 }.take(max - 1)
        }

        /**
         * ה-params המלאים של החלון הצף. משמש גם את ‎setVideoPlaying‎ וגם את
         * ‎MainActivity.onUserLeaveHint‎, כדי שלא ייווצרו שתי הגדרות שונות
         * לאותו חלון — זו בדיוק הסיבה שהכפתורים היו חסרים באנדרואיד 8–11.
         */
        fun pipParams(activity: Activity, playing: Boolean, autoEnter: Boolean): PictureInPictureParams {
            val b = PictureInPictureParams.Builder().setAspectRatio(Rational(16, 9))
            try { b.setActions(actionsFor(activity, playing)) } catch (_: Throwable) {}
            if (autoEnter && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                b.setAutoEnterEnabled(playing)
            }
            return b.build()
        }

        // האם המכשיר בכלל תומך ב-Picture-in-Picture. טלפונים חלשים / רומים כשרים
        // (Qin F21/F22 Pro וכו') לרוב לא מכריזים על FEATURE_PICTURE_IN_PICTURE,
        // וקריאה ל-enterPictureInPictureMode/setPictureInPictureParams עליהם זורקת
        // IllegalStateException ומקריסה את האפליקציה (למשל כשסוגרים בזמן שסרט רץ).
        // בטלוויזיות: חלק מהמכשירים כן מכריזים על FEATURE_PICTURE_IN_PICTURE,
        // אבל חלון צף על מסך טלוויזיה הוא חסר משמעות — אין שם "לצאת לבית תוך
        // כדי צפייה", ובפועל זה רק מקטין את הסרט לפינה בלי שהצופה ביקש. לכן
        // מוציאים טלוויזיות מפורשות, ומשאירים את PiP לטלפונים בלבד.
        private fun isTv(activity: Activity): Boolean = try {
            val ui = activity.getSystemService(Context.UI_MODE_SERVICE) as UiModeManager
            ui.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
                activity.packageManager.hasSystemFeature(
                    android.content.pm.PackageManager.FEATURE_LEANBACK)
        } catch (_: Throwable) {
            false
        }

        fun supportsPip(activity: Activity): Boolean =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !isTv(activity) &&
            activity.packageManager.hasSystemFeature(
                android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE)

        // Shared immersive-mode logic. Exposed so MainActivity can re-apply
        // the exact same state whenever the window gets re-laid out
        // (rotation, fold/unfold, split-screen, large-screen size-class
        // changes) — those events don't always trigger onWindowFocusChanged,
        // which is what used to leave the navigation bar visible again.
        fun applyImmersiveMode(activity: Activity, enter: Boolean) {
            try {
                val window = activity.window
                // Let content draw behind the bars instead of being resized
                // around them — needed for hide() to stick reliably across
                // OEM skins and large-screen taskbars.
                WindowCompat.setDecorFitsSystemWindows(window, !enter)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    val ctrl = window.insetsController ?: return
                    if (enter) {
                        ctrl.hide(WindowInsets.Type.navigationBars() or WindowInsets.Type.statusBars())
                        ctrl.systemBarsBehavior =
                            WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    } else {
                        // רק שורת הסטטוס חוזרת. סרגל הניווט מוסתר תמיד
                        // באפליקציה (ראה applyChrome ב-MainActivity), ולכן
                        // יציאה ממסך מלא לא אמורה להחזיר אותו — קודם הוא
                        // חזר כאן והיה נשאר על המסך עד האירוע הבא.
                        ctrl.show(WindowInsets.Type.statusBars())
                        ctrl.hide(WindowInsets.Type.navigationBars())
                        ctrl.systemBarsBehavior =
                            WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    }
                } else {
                    @Suppress("DEPRECATION")
                    window.decorView.systemUiVisibility = if (enter) {
                        (View.SYSTEM_UI_FLAG_FULLSCREEN
                            or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN)
                    } else {
                        // כנ"ל בגרסאות ישנות: הסטטוס חוזר, הניווט נשאר מוסתר.
                        (View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
                    }
                }
            } catch (_: Exception) {
                // Defensive: never let an OEM-specific quirk here crash the app.
            }
        }
    }

    // ── [PIP_NEEDS_REAL_BUTTONS] הקולט של כפתורי החלון הצף ─────────────────
    // נרשם פעם אחת, בפעם הראשונה שמדווח מצב ניגון, ומוסר ל-JS אירוע אחד
    // לכל לחיצה. NOT_EXPORTED: ה-broadcast הוא פנימי בלבד.
    private var receiver: BroadcastReceiver? = null

    private fun ensureReceiver() {
        if (receiver != null) return
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val r = object : BroadcastReceiver() {
            override fun onReceive(c: Context?, intent: Intent?) {
                val control = intent?.getStringExtra(EXTRA_CONTROL) ?: return
                try {
                    val map = Arguments.createMap().apply { putString("control", control) }
                    reactContext
                        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                        .emit(EVENT, map)
                } catch (_: Throwable) {
                    // ה-bridge עוד לא מוכן / כבר נסגר. אין מה לעשות עם
                    // לחיצה במצב הזה, ובטח שלא להקריס.
                }
            }
        }
        try {
            val filter = IntentFilter(ACTION_CONTROL)
            if (Build.VERSION.SDK_INT >= 33) {
                reactContext.registerReceiver(r, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                @Suppress("UnspecifiedRegisterReceiverFlag")
                reactContext.registerReceiver(r, filter)
            }
            receiver = r
        } catch (_: Throwable) {
            receiver = null
        }
    }

    override fun invalidate() {
        receiver?.let { try { reactContext.unregisterReceiver(it) } catch (_: Throwable) {} }
        receiver = null
        super.invalidate()
    }

    @ReactMethod
    fun setVideoPlaying(playing: Boolean) {
        videoActive = playing
        videoPlaying = playing
        val activity = currentActivity ?: return
        // מ-API 26 ולא מ-31: ‎setPictureInPictureParams‎ קיים מ-26, וזו
        // הקריאה שמעדכנת את הכפתורים בחלון — גם כשהוא כבר פתוח, ולכן
        // כפתור הפעל/השהה מתחלף בזמן אמת. ‎setAutoEnterEnabled‎ לבדו הוא
        // זה שדורש 31, והוא מסונן בתוך pipParams.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && supportsPip(activity)) {
            ensureReceiver()
            activity.runOnUiThread {
                try {
                    activity.setPictureInPictureParams(pipParams(activity, playing, true))
                } catch (_: Exception) {}
            }
        }
    }

    @ReactMethod
    fun setLandscape(enable: Boolean) {
        val activity = currentActivity ?: return
        activity.runOnUiThread {
            // Android throws IllegalStateException ("Only fullscreen
            // activities can request orientation") if the activity isn't
            // running truly fullscreen — e.g. in split-screen or freeform
            // multi-window mode, which is common on tablets/large screens.
            // That crash was taking the whole app down, which is why both
            // rotation AND the nav-bar hide appeared broken together on
            // large screens. We can't force-rotate in that case (the OS
            // won't allow one app to dictate orientation while sharing the
            // screen with another), so just skip it instead of crashing.
            val inMultiWindow = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                activity.isInMultiWindowMode
            } else false
            if (inMultiWindow) return@runOnUiThread
            try {
                activity.requestedOrientation = if (enable) {
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                } else {
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                }
            } catch (_: Throwable) {
                // Not fullscreen (split-screen/freeform/PiP), or a ROM that
                // refuses orientation changes outright. Catching only
                // IllegalStateException was not enough: anything else thrown
                // here runs on the UI thread and takes the whole app down.
                // setLandscape(false) is called while leaving the player,
                // which is exactly when the crash on exit was reported.
            }
        }
    }

    @ReactMethod
    fun setFullscreen(enter: Boolean) {
        isFullscreen = enter
        val activity = currentActivity ?: return
        activity.runOnUiThread { applyImmersiveMode(activity, enter) }
    }
}
