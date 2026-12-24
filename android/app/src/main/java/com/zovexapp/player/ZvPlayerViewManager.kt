package com.zovexapp.player

import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.common.MapBuilder
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

/**
 * [ZV_PLAYER_CORE] Old-architecture SimpleViewManager (RN 0.73,
 * Fabric-interop safe). Props/events mirror the subset of
 * react-native-video the app actually used, so src/components/ZvVideo.js
 * is a drop-in replacement and the Hebrew UI in NativePlayer /
 * TvNativePlayer did not have to change shape.
 */
class ZvPlayerViewManager : SimpleViewManager<ZvPlayerView>() {

    override fun getName(): String = REACT_CLASS

    override fun createViewInstance(context: ThemedReactContext): ZvPlayerView =
        ZvPlayerView(context)

    override fun onDropViewInstance(view: ZvPlayerView) {
        view.release()
        super.onDropViewInstance(view)
    }

    override fun onAfterUpdateTransaction(view: ZvPlayerView) {
        super.onAfterUpdateTransaction(view)
        view.applyProps()
    }

    @ReactProp(name = "source")
    fun setSource(view: ZvPlayerView, source: ReadableMap?) = view.setSource(source)

    @ReactProp(name = "isLive", defaultBoolean = false)
    fun setIsLive(view: ZvPlayerView, v: Boolean) = view.setIsLive(v)

    @ReactProp(name = "paused", defaultBoolean = false)
    fun setPaused(view: ZvPlayerView, v: Boolean) = view.setPausedProp(v)

    @ReactProp(name = "rate", defaultDouble = 1.0)
    fun setRate(view: ZvPlayerView, v: Double) = view.setRateProp(v)

    @ReactProp(name = "volume", defaultDouble = 1.0)
    fun setVolume(view: ZvPlayerView, v: Double) = view.setVolumeProp(v)

    @ReactProp(name = "resizeMode")
    fun setResizeMode(view: ZvPlayerView, v: String?) = view.setResizeMode(v)

    @ReactProp(name = "progressUpdateInterval", defaultDouble = 500.0)
    fun setProgressUpdateInterval(view: ZvPlayerView, v: Double) =
        view.setProgressInterval(v)

    @ReactProp(name = "metadata")
    fun setMetadata(view: ZvPlayerView, v: ReadableMap?) = view.setMetadata(v)

    @ReactProp(name = "showNotificationControls", defaultBoolean = false)
    fun setShowNotificationControls(view: ZvPlayerView, v: Boolean) {
        view.showNotificationControls = v
    }

    @ReactProp(name = "playInBackground", defaultBoolean = false)
    fun setPlayInBackground(view: ZvPlayerView, v: Boolean) {
        view.playInBackground = v
    }

    // Accepted for RNV prop compatibility; the native core owns these
    // decisions now (LoadControl profiles, stock error policy, no
    // built-in controls — the app draws its own).
    @ReactProp(name = "controls", defaultBoolean = false)
    fun setControls(view: ZvPlayerView, v: Boolean) {}

    @ReactProp(name = "bufferConfig")
    fun setBufferConfig(view: ZvPlayerView, v: ReadableMap?) {}

    @ReactProp(name = "minLoadRetryCount", defaultInt = 0)
    fun setMinLoadRetryCount(view: ZvPlayerView, v: Int) {}

    @ReactProp(name = "repeat", defaultBoolean = false)
    fun setRepeat(view: ZvPlayerView, v: Boolean) {}

    @ReactProp(name = "muted", defaultBoolean = false)
    fun setMuted(view: ZvPlayerView, v: Boolean) =
        view.setVolumeProp(if (v) 0.0 else 1.0)

    override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> {
        val events = listOf(
            "topZvLoad" to "onZvLoad",
            "topZvProgress" to "onZvProgress",
            "topZvBuffer" to "onZvBuffer",
            "topZvError" to "onZvError",
            "topZvEnd" to "onZvEnd",
            "topZvPlaybackStateChanged" to "onZvPlaybackStateChanged",
            "topZvAudioTracks" to "onZvAudioTracks",
            "topZvVideoTracks" to "onZvVideoTracks",
            "topZvTextTracks" to "onZvTextTracks",
            "topZvSeek" to "onZvSeek",
            "topZvReadyForDisplay" to "onZvReadyForDisplay",
        )
        val builder = MapBuilder.builder<String, Any>()
        for ((top, reg) in events) {
            builder.put(top, MapBuilder.of("registrationName", reg))
        }
        return builder.build()
    }

    override fun getCommandsMap(): Map<String, Int> = mapOf(
        "seek" to CMD_SEEK,
        "setPaused" to CMD_SET_PAUSED,
        "setRate" to CMD_SET_RATE,
        "pause" to CMD_PAUSE,
        "resume" to CMD_RESUME,
    )

    override fun receiveCommand(view: ZvPlayerView, commandId: Int, args: ReadableArray?) {
        when (commandId) {
            CMD_SEEK -> view.seekTo(args?.getDouble(0) ?: 0.0)
            CMD_SET_PAUSED -> view.setPaused(args?.getBoolean(0) ?: true)
            CMD_SET_RATE -> view.setRate(args?.getDouble(0) ?: 1.0)
            CMD_PAUSE -> view.setPaused(true)
            CMD_RESUME -> view.setPaused(false)
        }
    }

    override fun receiveCommand(view: ZvPlayerView, commandId: String, args: ReadableArray?) {
        val id = getCommandsMap()[commandId] ?: return
        receiveCommand(view, id, args)
    }

    companion object {
        const val REACT_CLASS = "ZvPlayerView"
        private const val CMD_SEEK = 1
        private const val CMD_SET_PAUSED = 2
        private const val CMD_SET_RATE = 3
        private const val CMD_PAUSE = 4
        private const val CMD_RESUME = 5
    }
}
