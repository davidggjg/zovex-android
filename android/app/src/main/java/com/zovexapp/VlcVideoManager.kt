package com.zovexapp

import com.facebook.react.bridge.ReadableMap
import com.facebook.react.common.MapBuilder
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

// ── [ONE_PLAYER_TWO_ENGINES] ─────────────────────────────────────────────
//
// ה-props כאן נקראים כמו ב-react-native-video בכוונה (‎source‎, ‎paused‎,
// ‎muted‎, ‎rate‎), כדי ש-‎VlcVideo.js‎ יוכל להציג את אותו ממשק בדיוק
// ו-‎NativePlayer‎ יחליף מנוע בלי לשנות שורת לוגיקה אחת.
class VlcVideoManager : SimpleViewManager<VlcVideoView>() {

    override fun getName() = REACT_CLASS

    override fun createViewInstance(ctx: ThemedReactContext) = VlcVideoView(ctx)

    override fun onDropViewInstance(view: VlcVideoView) {
        view.dispose()
        super.onDropViewInstance(view)
    }

    @ReactProp(name = "source")
    fun setSource(view: VlcVideoView, src: ReadableMap?) {
        if (src == null) { view.setSource(null, emptyMap(), 0.0); return }
        val uri = if (src.hasKey("uri")) src.getString("uri") else null
        val h = HashMap<String, String>()
        if (src.hasKey("headers")) {
            src.getMap("headers")?.let { m ->
                val it2 = m.keySetIterator()
                while (it2.hasNextKey()) {
                    val k = it2.nextKey()
                    m.getString(k)?.let { v -> h[k] = v }
                }
            }
        }
        val at = if (src.hasKey("startAt")) src.getDouble("startAt") else 0.0
        view.setSource(uri, h, at)
    }

    @ReactProp(name = "paused")
    fun setPaused(view: VlcVideoView, paused: Boolean) = view.setPaused(paused)

    @ReactProp(name = "muted")
    fun setMuted(view: VlcVideoView, muted: Boolean) = view.setMuted(muted)

    @ReactProp(name = "rate")
    fun setRate(view: VlcVideoView, rate: Float) = view.setRate(rate)

    // דילוג נשלח כ-prop ולא כפקודה: ‎seekTo‎ נושא חותמת זמן, ולכן אותה
    // שנייה פעמיים ברצף עדיין מפעילה דילוג, ואין צורך ב-‎dispatchCommand‎
    // שמתנהג אחרת בין הארכיטקטורה הישנה לחדשה.
    @ReactProp(name = "seek")
    fun setSeek(view: VlcVideoView, seek: ReadableMap?) {
        if (seek == null || !seek.hasKey("time")) return
        view.seekTo(seek.getDouble("time"))
    }

    override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
        MapBuilder.builder<String, Any>()
            .put("topVlcLoad", MapBuilder.of("registrationName", "onVlcLoad"))
            .put("topVlcProgress", MapBuilder.of("registrationName", "onVlcProgress"))
            .put("topVlcError", MapBuilder.of("registrationName", "onVlcError"))
            .put("topVlcEnd", MapBuilder.of("registrationName", "onVlcEnd"))
            .put("topVlcBuffer", MapBuilder.of("registrationName", "onVlcBuffer"))
            .build()

    companion object {
        const val REACT_CLASS = "ZvVlcVideo"
    }
}
