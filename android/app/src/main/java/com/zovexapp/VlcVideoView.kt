package com.zovexapp

import android.net.Uri
import android.widget.FrameLayout
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.events.RCTEventEmitter
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.util.VLCVideoLayout

// ── [ONE_PLAYER_TWO_ENGINES] המנוע השני של אותו נגן ─────────────────────
//
// ExoPlayer לא פותח AVI/ASF/MPEG-PS בכלל (ראה DEVICE_CANT_OPEN), ועל
// מכולות נוספות הוא מחזיר ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED. עד
// כה כל כשל כזה הוריד את הצופה שלב בשרשרת: המרה בשרת (/vt) ואחריה מנוע
// הדפדפן — שני מסכים נוספים, כל אחד עם פקדים משלו ועם חזרה להתחלה. זה
// מה שנראה כמו "נגן בתוך נגן בתוך נגן".
//
// libVLC מפענח בתוכנה את מה ש-ExoPlayer לא נוגע בו, ולכן הוא מחליף את
// שני השלבים האלה בהחלפת מנוע אחת **מתחת לאותם פקדים בדיוק**. הצופה
// רואה גלגל טעינה קצר ואת הסרט ממשיך מאותה שנייה, לא נגן חדש.
//
// הממשק כאן מחקה בכוונה את react-native-video: אותם שמות אירועים, אותה
// משמעות, אותן יחידות (שניות, לא מילישניות). ראה src/components/VlcVideo.js
// — העטיפה שמציגה בדיוק את אותם props, כדי ש-NativePlayer יחליף שורה
// אחת ולא ישנה שום לוגיקה.
class VlcVideoView(private val ctx: ThemedReactContext) : FrameLayout(ctx) {

    private val layout = VLCVideoLayout(ctx)
    private var libVlc: LibVLC? = null
    private var player: MediaPlayer? = null
    private var attached = false

    private var uri: String? = null
    private var headers: Map<String, String> = emptyMap()
    private var wantPaused = false
    private var startAtMs = 0L
    private var lengthMs = 0L
    private var reportedLoad = false
    private var lastProgressAt = 0L

    init {
        addView(layout, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    }

    // ── [RN_SWALLOWS_REQUEST_LAYOUT] בלי זה הווידאו שחור ────────────────
    //
    // ‎ReactViewGroup‎ ומנהל התצוגות של React Native מבצעים את כל
    // המדידה וההצבה ב-JS, ולכן ‎requestLayout()‎ שמגיע מילד שנוסף
    // ידנית — כמו ‎VLCVideoLayout‎ כאן — לא מגיע לשום מקום: אין מי
    // שיריץ עליו ‎measure‎/‎layout‎, והוא נשאר בגודל 0×0. התוצאה היא
    // נגן שמשמיע קול ומראה מסך שחור, וזו המלכודת הקלאסית של כל רכיב
    // וידאו נייטיב ב-RN.
    //
    // התיקון המקובל: לתפוס את הבקשה ולהריץ מעבר מדידה־והצבה ידני
    // על עצמנו בסוף ה-frame.
    private val measureAndLayout = Runnable {
        measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY))
        layout(left, top, right, bottom)
    }

    override fun requestLayout() {
        super.requestLayout()
        post(measureAndLayout)
    }

    // ── props ───────────────────────────────────────────────────────────
    fun setSource(u: String?, h: Map<String, String>, atSeconds: Double) {
        if (u == uri && attached) return
        uri = u
        headers = h
        startAtMs = (atSeconds * 1000.0).toLong().coerceAtLeast(0L)
        reportedLoad = false
        lengthMs = 0L
        restart()
    }

    fun setPaused(p: Boolean) {
        wantPaused = p
        val mp = player ?: return
        try {
            if (p) { if (mp.isPlaying) mp.pause() } else { if (!mp.isPlaying) mp.play() }
        } catch (_: Throwable) {}
    }

    fun setMuted(m: Boolean) {
        try { player?.setVolume(if (m) 0 else 100) } catch (_: Throwable) {}
    }

    fun setRate(r: Float) {
        try { player?.rate = if (r <= 0f) 1f else r } catch (_: Throwable) {}
    }

    /** שניות, כמו ב-react-native-video. */
    fun seekTo(seconds: Double) {
        val mp = player
        val ms = (seconds * 1000.0).toLong().coerceAtLeast(0L)
        if (mp == null) { startAtMs = ms; return }
        try { mp.setTime(ms) } catch (_: Throwable) {}
    }

    // ── מחזור חיים ──────────────────────────────────────────────────────
    private fun restart() {
        teardown()
        val u = uri ?: return
        try {
            // ‎--http-reconnect‎: VLC מחדש חיבור שנקטע במקום לוותר, וזה
            // בדיוק הכשל שקורה בהזרמה מטלגרם דרך השרת.
            val opts = arrayListOf(
                "--no-sub-autodetect-file",
                "--http-reconnect",
                "--network-caching=1500",
                "--audio-time-stretch",
            )
            val vlc = LibVLC(ctx.applicationContext, opts)
            val mp = MediaPlayer(vlc)
            val media = Media(vlc, Uri.parse(u))
            // פענוח חומרה כשאפשר, תוכנה כשלא — זו כל הנקודה של המנוע הזה:
            // ‎force = false‎ נותן ל-VLC ליפול לתוכנה לבד במקום להיכשל.
            media.setHWDecoderEnabled(true, false)
            headers["User-Agent"]?.let { media.addOption(":http-user-agent=$it") }
            headers["Referer"]?.let { media.addOption(":http-referrer=$it") }
            if (startAtMs > 1000L) {
                media.addOption(":start-time=${startAtMs / 1000}")
            }
            mp.media = media
            media.release()

            mp.setEventListener { ev -> onVlcEvent(ev) }
            mp.attachViews(layout, null, true, false)
            attached = true
            libVlc = vlc
            player = mp
            if (!wantPaused) mp.play()
        } catch (t: Throwable) {
            emitError("vlc-init", t.message ?: t.javaClass.simpleName)
        }
    }

    private fun onVlcEvent(ev: MediaPlayer.Event) {
        val mp = player ?: return
        when (ev.type) {
            MediaPlayer.Event.LengthChanged -> {
                lengthMs = ev.lengthChanged
                maybeLoad()
            }
            MediaPlayer.Event.Playing -> {
                if (lengthMs <= 0L) lengthMs = try { mp.getLength() } catch (_: Throwable) { 0L }
                // ‎Playing‎ פירושו "התמונה רצה", וזה הסימן שמכבה את גלגל
                // הטעינה. ‎maybeLoad‎ לבדו דורש אורך חיובי, ולכן זרם שלא
                // מדווח אורך (למשל ההמרה ב-/vt לפני שהיא התקדמה) היה
                // משאיר את הצופה מול ספינר עד שהשומר-זמן יקטע — אף שהסרט
                // כבר מתנגן. ‎force‎ מדווח פתיחה גם בלי אורך; ‎LengthChanged‎
                // ישלים אותו אחר כך דרך ‎onProgress‎.
                maybeLoad(force = true)
                emit("topVlcBuffer", Arguments.createMap().apply {
                    putBoolean("isBuffering", false)
                })
            }
            MediaPlayer.Event.Buffering -> {
                // VLC שולח 100% כשהוא סיים למלא את המאגר.
                emit("topVlcBuffer", Arguments.createMap().apply {
                    putBoolean("isBuffering", ev.buffering < 100f)
                })
            }
            MediaPlayer.Event.TimeChanged -> {
                val now = System.currentTimeMillis()
                // ‎TimeChanged‎ נורה בתדירות גבוהה; פעם ברבע שנייה מספיקה
                // לסרגל ההתקדמות ולא מציפה את הגשר.
                if (now - lastProgressAt < 250L) return
                lastProgressAt = now
                if (lengthMs <= 0L) lengthMs = try { mp.getLength() } catch (_: Throwable) { 0L }
                maybeLoad()
                emit("topVlcProgress", Arguments.createMap().apply {
                    putDouble("currentTime", ev.timeChanged / 1000.0)
                    putDouble("seekableDuration", lengthMs / 1000.0)
                    putDouble("playableDuration", lengthMs / 1000.0)
                })
            }
            MediaPlayer.Event.EndReached -> emit("topVlcEnd", Arguments.createMap())
            MediaPlayer.Event.EncounteredError ->
                emitError("vlc-playback", "VLC EncounteredError")
            else -> {}
        }
    }

    // ‎onLoad‎ נשלח פעם אחת, כשיש אורך אמיתי — בדיוק כמו שהנגן הראשי עושה.
    private fun maybeLoad(force: Boolean = false) {
        if (reportedLoad) return
        if (lengthMs <= 0L && !force) return
        reportedLoad = true
        emit("topVlcLoad", Arguments.createMap().apply {
            putDouble("duration", lengthMs / 1000.0)
            putDouble("currentTime", try { (player?.getTime() ?: 0L) / 1000.0 } catch (_: Throwable) { 0.0 })
        })
    }

    private fun emitError(kind: String, msg: String) {
        emit("topVlcError", Arguments.createMap().apply {
            putMap("error", Arguments.createMap().apply {
                putString("errorString", "VlcException: $kind")
                putString("errorException", msg)
                // מחוץ לטווח של media3 בכוונה — כדי שאפשר יהיה לזהות
                // בצילום מסך שזה המנוע השני ולא הראשון.
                putString("errorCode", "9001")
            })
        })
    }

    private fun emit(name: String, body: WritableMap) {
        try {
            ctx.getJSModule(RCTEventEmitter::class.java)
                .receiveEvent(id, name, body)
        } catch (_: Throwable) {}
    }

    private fun teardown() {
        try { if (attached) player?.detachViews() } catch (_: Throwable) {}
        attached = false
        try { player?.stop() } catch (_: Throwable) {}
        try { player?.release() } catch (_: Throwable) {}
        try { libVlc?.release() } catch (_: Throwable) {}
        player = null
        libVlc = null
    }

    fun dispose() = teardown()
}
