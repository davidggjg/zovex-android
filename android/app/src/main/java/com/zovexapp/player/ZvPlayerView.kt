package com.zovexapp.player

import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.SurfaceView
import android.widget.FrameLayout
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.dash.DashMediaSource
import androidx.media3.exoplayer.hls.DefaultHlsExtractorFactory
import androidx.media3.exoplayer.hls.HlsExtractorFactory
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.rtsp.RtspMediaSource
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.exoplayer.mediacodec.MediaCodecDecoderException
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.network.OkHttpClientProvider
import com.facebook.react.uimanager.events.RCTEventEmitter
import java.util.concurrent.TimeUnit
import kotlin.math.max

/**
 * [ZV_PLAYER_CORE] One native player core for live + VOD (1.0.150 rebuild).
 *
 * Replaces react-native-video + the WebView video engine + every JS
 * watchdog. The configuration is the proven one from the standalone
 * "נגן לייב" player and the IPTV app, plus Media3 documented best
 * practice (see PLAYER-FIXES.md for citations):
 *
 *  - Explicit DefaultLoadControl. Live 50/50/2.5/5s with
 *    prioritizeTimeOverSizeThresholds; VOD 50/90/2.5/5s with a 60s
 *    back-buffer retained from keyframe. No LoadControl fixes a
 *    throughput-limited relay at 2x — direct playback is the fix, which
 *    is why JS no longer routes healthy movies through /vh.
 *  - EXTENSION_RENDERER_MODE_ON (never PREFER: PREFER software-decoded
 *    all audio and froze at 2x) + decoder fallback + float output off
 *    (Sonic time-stretch at 2x).
 *  - TS extractor flags FLAG_ALLOW_NON_IDR_KEYFRAMES |
 *    FLAG_DETECT_ACCESS_UNITS unconditionally (progressive and HLS),
 *    timestampSearchBytes 338400. These used to be CI patches against
 *    node_modules; now they are first-class code.
 *  - Explicit mimeType when the JS side knows the type; suffix
 *    inference otherwise. LiveConfiguration only for HLS (progressive
 *    TS has no live window), target offset 15s, live speed adjustment
 *    disabled (1.0/1.0) — live is locked to 1x.
 *  - Stock DefaultLoadErrorHandlingPolicy (not flattened with an
 *    explicit retry count). App-level recovery is bounded, on the
 *    SAME player instance, never a remount: live ENDED/error replays
 *    the same item up to 5x every 3s, counter reset on READY;
 *    behind-live-window seeks to the default position and prepares;
 *    VOD transient errors retry 3x (2/4/8s) resuming position+rate.
 *    Parse/decoder errors are emitted immediately so JS can route to
 *    /vh (audio decoder) or /vt (container) exactly once.
 *  - HTTP through the app OkHttp client (preserves the zv-auth
 *    interceptor, which only signs protected API paths — stream URLs
 *    carry their own signature), cloned with real timeouts
 *    (connect 15s, read 15s live / 20s VOD), cross-protocol redirects
 *    allowed, explicit User-Agent, cleartext permitted by manifest.
 *  - Plain SurfaceView, FIT (contain) by default, never resized by
 *    JS; aspect comes from the video size.
 *  - [ASPECT_FROM_FIRST_FRAME] (1.0.152) The surface is laid out
 *    DIRECTLY when the video size arrives, not only via
 *    requestLayout(): inside React Native a requestLayout with
 *    unchanged bounds does not reliably re-run onLayout, so the
 *    first layout (aspect unknown = full-bounds surface) stuck and
 *    the picture stayed stretched until a fullscreen toggle forced
 *    a resize. Field report 2026-12-22, portrait movie.
 *  - [LIVE_EDGE_NOT_DVR_START] (1.0.152) A live HLS playlist with a
 *    long DVR/catchup window (or EXT-X-START at the window start)
 *    can start hours behind the live edge. Once per load, if the
 *    live offset is far beyond the 15s target, seek to the default
 *    (live-edge) position. Never repeated: a viewer who pauses
 *    live is not yanked forward on resume.
 *  - [LIVE_FAST_START] (1.0.152) Live players start adaptive
 *    selection from a modest initial bitrate estimate, so the first
 *    HLS segment is small and picture appears in ~a second like a
 *    browser, then ramps up. Pre-READY live errors fail over after
 *    2 retries instead of 5 (the JS variant/next-source/relay chain
 *    is the faster path); post-READY recovery is unchanged.
 *  - [FIELD_CODED_LIVE] (1.0.156) Channels that send each picture as
 *    two H.264 fields behind access unit delimiters were torn into
 *    pieces by FLAG_DETECT_ACCESS_UNITS: no picture, no error, a
 *    spinner forever. FieldAwareHlsExtractorFactory reassembles them
 *    and is inert on every other channel. If such a channel still has
 *    data but no frame, the hardware decoder cannot do interlaced
 *    video: rebuild once with Android's software H.264 decoder.
 *  - [SCREEN_STAYS_ON] (1.0.159) The view holds the screen on while
 *    playback is wanted. react-native-video did this by itself and it
 *    was lost with the library, so screens dimmed in mid-film.
 *  - [RECONNECT_IS_NOT_A_PAUSE] (1.0.159) After a dropped connection
 *    the player is idle until the retry, so isPlaying is false while
 *    nobody paused. JS took that for a pause and the retry came back
 *    paused, frozen. Playback state now also says wantsPlay.
 *  - [FROZEN_PICTURE] (1.0.162) A device decoder can stop giving
 *    pictures in mid-channel while the sound goes on. Media3 reports
 *    nothing, so the picture stayed frozen until the viewer left.
 *    Live only: sound plays, no new frame for 5s → reopen the channel
 *    once, and if it happens again use Android's software decoder.
 *    A channel that played and then only loads (6s with data waiting,
 *    20s without) is reopened too. Three times without a good minute
 *    in between is an error, so JS can try the next source.
 *  - [WHOLE_PICTURES] (1.0.164) FLAG_DETECT_ACCESS_UNITS also cut the
 *    channels that do carry delimiters: half of what the decoder got
 *    held no picture. The repair of [FIELD_CODED_LIVE] now joins those
 *    pieces on every live channel, playlist or endless TS.
 *  - [DEAD_PICTURE_IS_AN_ERROR] (1.0.165) When reopening and the
 *    software decoder did not bring the picture back, the viewer was
 *    left with sound over a frozen picture. Now JS gets an error and
 *    tries the next source. Radio channels simply keep playing.
 */
class ZvPlayerView(context: Context) : FrameLayout(context) {

    private val surface = SurfaceView(context)
    private val handler = Handler(Looper.getMainLooper())

    private var player: ExoPlayer? = null
    private var playerIsLive: Boolean? = null

    // Props (applied in applyProps, after the whole transaction, so
    // prop order from JS never matters).
    private var sourceUri: String? = null
    private var sourceType: String? = null
    private var sourceHeaders: Map<String, String> = emptyMap()
    private var sourceKey: String? = null
    private var isLive = false
    private var pausedProp = false
    private var rateProp = 1.0f
    private var volumeProp = 1.0f
    private var resizeMode = "contain"
    private var progressIntervalMs = 500L
    private var metaTitle: String? = null
    private var metaSubtitle: String? = null
    private var metaPoster: String? = null
    var showNotificationControls = false
    var playInBackground = false

    private var loadedKey: String? = null
    private var loadEmitted = false
    private var firstFrameEmitted = false
    private var buffering = false
    private var seeking = false
    private var videoAspect = 0f
    private var released = false
    // [LIVE_EDGE_NOT_DVR_START] one live-edge check per loadSource.
    private var liveEdgeChecked = false

    // Bounded same-instance recovery.
    private var retryCount = 0
    private var generation = 0
    private var pendingRetry: Runnable? = null

    // [FIELD_CODED_LIVE] Set per loadSource; both stay false on every
    // channel that is not field-coded.
    private var fieldCoded = false
    private var softwareAvc = false
    private var playerSoftwareAvc = false
    private var fieldCodedAt = 0L
    private val fieldCodedWatch = object : Runnable {
        override fun run() {
            val p = player ?: return
            if (released || !fieldCoded || softwareAvc || firstFrameEmitted) return
            val waited = SystemClock.elapsedRealtime() - fieldCodedAt
            if (waited >= FIELD_FRAME_WAIT_MS && p.totalBufferedDuration >= FIELD_MIN_BUFFER_MS) {
                switchToSoftwareAvc()
                return
            }
            handler.postDelayed(this, 1_000)
        }
    }

    // [FROZEN_PICTURE] Counts frames that really reached the screen.
    private var framesSeen = -1
    private var framesMovedAt = 0L
    private var pictureReopened = false
    private var pictureGaveUp = false
    private var realVideo = false
    private var loadingSince = 0L
    private var loadingHad = 0L
    private var goodSince = 0L
    private var liveReopens = 0
    private val pictureWatch = object : Runnable {
        override fun run() {
            if (released || !isLive) return
            checkLoading()
            checkPicture()
            handler.postDelayed(this, 1_000)
        }
    }

    private fun checkLoading() {
        val p = player ?: return
        val now = SystemClock.elapsedRealtime()
        if (p.isPlaying) {
            if (goodSince == 0L) goodSince = now
            if (now - goodSince >= GOOD_PLAY_MS) liveReopens = 0
        } else {
            goodSince = 0L
        }
        // Before the first picture the usual failover decides.
        val stuck = loadEmitted && p.playWhenReady && pendingRetry == null &&
            p.playbackState == Player.STATE_BUFFERING
        if (!stuck) { loadingSince = 0L; return }
        val buffered = p.totalBufferedDuration
        if (loadingSince == 0L) { loadingSince = now; loadingHad = buffered; return }
        // Playback resumes at 5s of data: 8s waiting means the decoder
        // is stuck. Below that a slow line that still moves is left alone.
        val hasData = buffered >= STUCK_DATA_MS
        if (!hasData && buffered > loadingHad + 300) {
            loadingHad = buffered
            loadingSince = now
            return
        }
        val limit = if (hasData) STUCK_WITH_DATA_MS else STUCK_WITHOUT_DATA_MS
        if (now - loadingSince < limit) return
        loadingSince = 0L
        reopenLive()
    }

    private fun reopenLive() {
        val p = player ?: return
        val uri = sourceUri ?: return
        if (liveReopens >= MAX_LIVE_REOPENS) {
            liveReopens = 0
            p.stop()
            emitLiveEnded()
            return
        }
        liveReopens++
        goodSince = 0L
        emitNote("הערוץ נתקע, פותח אותו מחדש")
        p.setMediaSource(buildMediaSource(uri))
        p.prepare()
        p.playWhenReady = !pausedProp
    }

    private fun checkPicture() {
        val p = player ?: return
        val now = SystemClock.elapsedRealtime()
        val counters = p.videoDecoderCounters
        counters?.ensureUpdated()
        val frames = counters?.renderedOutputBufferCount ?: -1
        if (fieldCoded || frames >= REAL_VIDEO_FRAMES) realVideo = true
        // Radio channels, a pause, a loading channel and a covered or
        // hidden window all have no new frames for a good reason.
        val shouldMove = p.isPlaying && p.videoFormat != null && pendingRetry == null &&
            isShown && windowVisibility == VISIBLE && surface.holder.surface.isValid
        if (!shouldMove || frames != framesSeen) {
            framesSeen = frames
            framesMovedAt = now
            return
        }
        if (now - framesMovedAt < FROZEN_PICTURE_MS) return
        framesMovedAt = now
        if (!pictureReopened && !softwareHelped) {
            pictureReopened = true
            reopenLive()
        } else if (!softwareAvc && p.videoFormat?.sampleMimeType == MimeTypes.VIDEO_H264) {
            softwareHelped = true
            switchToSoftwareAvc()
        } else if (!pictureGaveUp) {
            // Last try. A radio channel with one still picture ends
            // here too and simply keeps playing.
            pictureGaveUp = true
            reopenLive()
        } else if (realVideo) {
            // [DEAD_PICTURE_IS_AN_ERROR]
            pictureGaveUp = false
            liveReopens = 0
            p.stop()
            emitLiveEnded()
        }
    }

    private val progressTick = object : Runnable {
        override fun run() {
            emitProgress()
            handler.postDelayed(this, max(100L, progressIntervalMs))
        }
    }

    init {
        setBackgroundColor(Color.BLACK)
        addView(surface, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    }

    // ── props ────────────────────────────────────────────────────────

    fun setSource(map: ReadableMap?) {
        if (map == null) {
            sourceUri = null; sourceType = null; sourceHeaders = emptyMap()
            return
        }
        sourceUri = if (map.hasKey("uri") && !map.isNull("uri")) map.getString("uri") else null
        sourceType = if (map.hasKey("type") && !map.isNull("type")) map.getString("type") else null
        val headers = mutableMapOf<String, String>()
        if (map.hasKey("headers") && !map.isNull("headers")) {
            val h = map.getMap("headers")
            if (h != null) {
                val it = h.keySetIterator()
                while (it.hasNextKey()) {
                    val k = it.nextKey()
                    h.getString(k)?.let { v -> headers[k] = v }
                }
            }
        }
        sourceHeaders = headers
    }

    fun setIsLive(v: Boolean) { isLive = v }
    fun setPausedProp(v: Boolean) { pausedProp = v }
    fun setRateProp(v: Double) { rateProp = v.toFloat() }
    fun setVolumeProp(v: Double) { volumeProp = v.toFloat().coerceIn(0f, 1f) }
    fun setResizeMode(v: String?) { resizeMode = v ?: "contain"; layoutSurface() }
    fun setProgressInterval(v: Double) { progressIntervalMs = v.toLong().coerceAtLeast(100L) }

    fun setMetadata(map: ReadableMap?) {
        if (map == null) return
        metaTitle = if (map.hasKey("title")) map.getString("title") else metaTitle
        metaSubtitle = if (map.hasKey("subtitle")) map.getString("subtitle") else metaSubtitle
        metaPoster = if (map.hasKey("imageUri")) map.getString("imageUri") else metaPoster
    }

    /** Called by the manager after each prop transaction. */
    fun applyProps() {
        if (released) return
        val key = listOf(sourceUri ?: "", sourceType ?: "",
            sourceHeaders.toSortedMap().toString(), isLive.toString()).joinToString("|")
        if (key != loadedKey) {
            loadedKey = key
            loadSource()
        }
        val p = player ?: return
        p.volume = volumeProp
        applyRate()
        p.playWhenReady = !pausedProp
    }

    // ── commands ─────────────────────────────────────────────────────

    fun seekTo(seconds: Double) {
        val p = player ?: return
        if (isLive) return
        seeking = true
        emitPlaybackState()
        p.seekTo((seconds * 1000).toLong().coerceAtLeast(0L))
    }

    fun setPaused(v: Boolean) {
        pausedProp = v
        player?.playWhenReady = !v
    }

    fun setRate(v: Double) {
        rateProp = v.toFloat()
        applyRate()
    }

    private fun applyRate() {
        val p = player ?: return
        // Live is locked to 1x; VOD rate changes happen on the same
        // instance, pitch 1.0, never a seek or rebuild.
        p.setPlaybackSpeed(if (isLive) 1.0f else rateProp.coerceIn(0.25f, 2.0f))
    }

    // ── player construction ──────────────────────────────────────────

    private fun ensurePlayer(): ExoPlayer {
        val existing = player
        if (existing != null && playerIsLive == isLive &&
            playerSoftwareAvc == softwareAvc) return existing
        existing?.let { it.removeListener(listener); it.release() }

        val renderers = DefaultRenderersFactory(context)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON)
            .setEnableDecoderFallback(true)
            .setEnableAudioFloatOutput(false)
        if (softwareAvc) {
            // Same decoder list, software H.264 first. Nothing is removed.
            renderers.setMediaCodecSelector { mime, secure, tunneling ->
                val all = MediaCodecSelector.DEFAULT.getDecoderInfos(mime, secure, tunneling)
                if (mime == MimeTypes.VIDEO_H264) all.sortedByDescending { it.softwareOnly }
                else all
            }
        }

        val loadControl = if (isLive) {
            DefaultLoadControl.Builder()
                .setBufferDurationsMs(50_000, 50_000, 2_500, 5_000)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build()
        } else {
            DefaultLoadControl.Builder()
                .setBufferDurationsMs(50_000, 90_000, 2_500, 5_000)
                .setPrioritizeTimeOverSizeThresholds(true)
                .setBackBuffer(60_000, true)
                .build()
        }

        val builder = ExoPlayer.Builder(context, renderers)
            .setLoadControl(loadControl)
            .setTrackSelector(DefaultTrackSelector(context))
        if (isLive) {
            // [LIVE_FAST_START] Modest initial estimate: first HLS
            // segment comes from a low variant and starts fast,
            // adaptive selection ramps up from real measurements.
            // VOD keeps the stock estimate (deep buffer, x2 proven).
            builder.setBandwidthMeter(
                DefaultBandwidthMeter.Builder(context)
                    .setInitialBitrateEstimate(1_500_000L)
                    .build()
            )
        }
        val p = builder.build()
        p.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                .build(),
            /* handleAudioFocus = */ true,
        )
        p.setHandleAudioBecomingNoisy(true)
        p.setWakeMode(C.WAKE_MODE_NETWORK)
        p.setVideoSurfaceView(surface)
        p.addListener(listener)
        p.addAnalyticsListener(decoderNote)
        player = p
        playerIsLive = isLive
        playerSoftwareAvc = softwareAvc
        return p
    }

    private fun mimeFor(type: String?, uri: String): String? = when (type?.lowercase()) {
        "m3u8", "hls" -> MimeTypes.APPLICATION_M3U8
        "mpd", "dash" -> MimeTypes.APPLICATION_MPD
        "ism", "smoothstreaming" -> MimeTypes.APPLICATION_SS
        "mp4" -> MimeTypes.VIDEO_MP4
        "ts" -> MimeTypes.VIDEO_MP2T
        else -> when {
            uri.contains(".m3u8", true) -> MimeTypes.APPLICATION_M3U8
            uri.contains(".mpd", true) -> MimeTypes.APPLICATION_MPD
            uri.startsWith("rtsp://", true) -> null
            else -> null // progressive: extractors sniff the container
        }
    }

    private fun dataSourceFactory(): DataSource.Factory {
        val ua = sourceHeaders.entries
            .firstOrNull { it.key.equals("User-Agent", true) }?.value
            ?: "ZOVEX/1.0.150"
        val props = sourceHeaders.filterKeys { !it.equals("User-Agent", true) }
        val readMs = if (isLive) 15_000 else 20_000
        val http: DataSource.Factory = try {
            val client = OkHttpClientProvider.getOkHttpClient().newBuilder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(readMs.toLong(), TimeUnit.MILLISECONDS)
                .followRedirects(true)
                .followSslRedirects(true) // cross-protocol redirects
                .build()
            OkHttpDataSource.Factory(client)
                .setUserAgent(ua)
                .setDefaultRequestProperties(props)
        } catch (_: Throwable) {
            DefaultHttpDataSource.Factory()
                .setUserAgent(ua)
                .setConnectTimeoutMs(15_000)
                .setReadTimeoutMs(readMs)
                .setAllowCrossProtocolRedirects(true)
                .setDefaultRequestProperties(props)
        }
        return DefaultDataSource.Factory(context, http)
    }

    private fun buildMediaSource(uri: String): MediaSource {
        val mime = mimeFor(sourceType, uri)
        val itemBuilder = MediaItem.Builder()
            .setUri(Uri.parse(uri))
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(metaTitle)
                    .setSubtitle(metaSubtitle)
                    .setArtworkUri(metaPoster?.let { Uri.parse(it) })
                    .build()
            )
        if (mime != null) itemBuilder.setMimeType(mime)
        if (isLive && mime == MimeTypes.APPLICATION_M3U8) {
            itemBuilder.setLiveConfiguration(
                MediaItem.LiveConfiguration.Builder()
                    .setTargetOffsetMs(15_000)
                    .setMinPlaybackSpeed(1.0f)
                    .setMaxPlaybackSpeed(1.0f)
                    .build()
            )
        }
        val item = itemBuilder.build()
        val policy = DefaultLoadErrorHandlingPolicy()
        val tsFlags = DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES or
            DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS
        return when {
            uri.startsWith("rtsp://", true) ->
                RtspMediaSource.Factory()
                    .setUserAgent(sourceHeaders.entries
                        .firstOrNull { it.key.equals("User-Agent", true) }?.value
                        ?: "ZOVEX/1.0.150")
                    .setTimeoutMs(15_000)
                    .setLoadErrorHandlingPolicy(policy)
                    .createMediaSource(item)
            mime == MimeTypes.APPLICATION_M3U8 ->
                HlsMediaSource.Factory(dataSourceFactory())
                    .setExtractorFactory(hlsExtractorFactory(tsFlags))
                    .setLoadErrorHandlingPolicy(policy)
                    .createMediaSource(item)
            mime == MimeTypes.APPLICATION_MPD ->
                DashMediaSource.Factory(dataSourceFactory())
                    .setLoadErrorHandlingPolicy(policy)
                    .createMediaSource(item)
            else -> {
                val extractors = DefaultExtractorsFactory()
                    .setTsExtractorFlags(tsFlags)
                    .setTsExtractorTimestampSearchBytes(338_400)
                val repaired = if (!isLive) extractors
                    else FieldAwareHlsExtractorFactory.wrap(
                        extractors, fieldCodedListener())
                ProgressiveMediaSource.Factory(dataSourceFactory(), repaired)
                    .setLoadErrorHandlingPolicy(policy)
                    .createMediaSource(item)
            }
        }
    }

    // ── [FIELD_CODED_LIVE] ───────────────────────────────────────────

    private fun hlsExtractorFactory(tsFlags: Int): HlsExtractorFactory {
        val stock = DefaultHlsExtractorFactory(tsFlags, true)
        if (!isLive) return stock
        return FieldAwareHlsExtractorFactory(stock, fieldCodedListener())
    }

    private fun fieldCodedListener(): FieldAwareHlsExtractorFactory.Listener {
        val gen = generation
        return FieldAwareHlsExtractorFactory.Listener {
            // Loading thread → main thread.
            handler.post {
                if (!released && gen == generation && !fieldCoded) {
                    fieldCoded = true
                    fieldCodedAt = SystemClock.elapsedRealtime()
                    emitNote("שידור שזור (1080i)")
                    handler.postDelayed(fieldCodedWatch, 1_000)
                }
            }
        }
    }

    private fun switchToSoftwareAvc() {
        val uri = sourceUri ?: return
        cancelRetry()
        retryCount = 0
        softwareAvc = true
        emitNote("אין תמונה מהמפענח של המכשיר, עובר למפענח תוכנה")
        val p = ensurePlayer()
        p.setMediaSource(buildMediaSource(uri))
        p.prepare()
        applyRate()
        p.volume = volumeProp
        p.playWhenReady = !pausedProp
    }

    private val decoderNote = object : AnalyticsListener {
        override fun onVideoDecoderInitialized(
            eventTime: AnalyticsListener.EventTime,
            decoderName: String,
            initializedTimestampMs: Long,
            initializationDurationMs: Long,
        ) {
            emitNote("מפענח: $decoderName")
        }
    }

    // Shown only by the player diagnostics; carries no address.
    private fun emitNote(text: String) {
        val v = Arguments.createMap()
        v.putArray("videoTracks", trackArray(C.TRACK_TYPE_VIDEO))
        v.putString("note", text)
        emit("topZvVideoTracks", v)
    }

    private fun loadSource(resumePositionMs: Long = 0L) {
        cancelRetry()
        handler.removeCallbacks(fieldCodedWatch)
        handler.removeCallbacks(pictureWatch)
        framesSeen = -1
        pictureReopened = false
        pictureGaveUp = false
        realVideo = false
        loadingSince = 0L
        goodSince = 0L
        liveReopens = 0
        fieldCoded = false
        softwareAvc = false
        generation++
        retryCount = 0
        loadEmitted = false
        firstFrameEmitted = false
        liveEdgeChecked = false
        val uri = sourceUri
        val p = ensurePlayer()
        if (uri.isNullOrEmpty()) {
            p.stop(); p.clearMediaItems()
            return
        }
        val source = buildMediaSource(uri)
        if (!isLive && resumePositionMs > 0) {
            p.setMediaSource(source, resumePositionMs)
        } else {
            p.setMediaSource(source)
        }
        p.prepare()
        applyRate()
        p.volume = volumeProp
        p.playWhenReady = !pausedProp
        startProgressTicker()
        if (isLive) {
            framesMovedAt = SystemClock.elapsedRealtime()
            handler.postDelayed(pictureWatch, 1_000)
        }
    }

    // ── recovery (same instance, bounded, no remount) ────────────────

    private fun cancelRetry() {
        pendingRetry?.let { handler.removeCallbacks(it) }
        pendingRetry = null
    }

    private fun scheduleRetry(delayMs: Long, action: () -> Unit) {
        cancelRetry()
        val gen = generation
        val r = Runnable {
            pendingRetry = null
            if (released || gen != generation) return@Runnable
            action()
        }
        pendingRetry = r
        handler.postDelayed(r, delayMs)
    }

    private fun isTransientError(e: PlaybackException): Boolean {
        val code = e.errorCode
        if (code == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) return true
        if (code == PlaybackException.ERROR_CODE_TIMEOUT) return true
        if (code < 2000 || code >= 3000) return false
        // Hard IO: wrong content type / no permission / cleartext —
        // the same request fails the same way.
        if (code == 2003 || code == 2006 || code == 2007) return false
        // HTTP 4xx (except 408/429) never heals.
        val msg = e.cause?.message ?: e.message ?: ""
        val status = Regex("Response code:\\s*(\\d{3})").find(msg)
            ?.groupValues?.get(1)?.toIntOrNull() ?: 0
        if (status in 400..499 && status != 408 && status != 429) return false
        return true
    }

    private fun handleError(e: PlaybackException) {
        val p = player ?: return
        if (e.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
            if (retryCount < 5) {
                retryCount++
                scheduleRetry(0) { p.seekToDefaultPosition(); p.prepare() }
                return
            }
            emitError(e); return
        }
        if (isLive && fieldCoded && !softwareAvc && e.errorCode in 4000..4999) {
            // [FIELD_CODED_LIVE] The device decoder refused interlaced video.
            switchToSoftwareAvc()
            return
        }
        if (!isTransientError(e)) {
            // Parse/decoder/container: JS routes once (/vh, /vt,
            // variant, next live source). Retrying here only delays it.
            emitError(e); return
        }
        if (isLive) {
            // [LIVE_FAST_START] Before first READY, retrying the same
            // dead source 5x only delays the JS failover chain
            // (variant -> next source -> relay). Two retries keep
            // the relay-wake behavior; after READY the proven 5x
            // same-instance recovery is untouched.
            val liveRetryLimit = if (loadEmitted) 5 else 2
            if (retryCount < liveRetryLimit) {
                retryCount++
                val pos = 0L
                scheduleRetry(3_000) {
                    // Reconnect the same item on the same instance.
                    val uri = sourceUri ?: return@scheduleRetry
                    p.setMediaSource(buildMediaSource(uri))
                    p.prepare()
                    p.playWhenReady = !pausedProp
                    @Suppress("UNUSED_EXPRESSION") pos
                }
                return
            }
        } else {
            if (retryCount < 3) {
                val delays = longArrayOf(2_000, 4_000, 8_000)
                val delay = delays[retryCount]
                retryCount++
                val resumeMs = max(0L, p.currentPosition)
                scheduleRetry(delay) {
                    val uri = sourceUri ?: return@scheduleRetry
                    p.setMediaSource(buildMediaSource(uri), resumeMs)
                    p.prepare()
                    applyRate()
                    p.playWhenReady = !pausedProp
                }
                return
            }
        }
        emitError(e)
    }

    private fun handleEnded() {
        val p = player ?: return
        if (!isLive) {
            emit("topZvEnd", Arguments.createMap())
            return
        }
        // Progressive TS providers close the HTTP response every few
        // seconds; ENDED on live is a reconnect, not an ending.
        if (retryCount < 5) {
            retryCount++
            scheduleRetry(3_000) {
                val uri = sourceUri ?: return@scheduleRetry
                p.setMediaSource(buildMediaSource(uri))
                p.prepare()
                p.playWhenReady = !pausedProp
            }
        } else {
            emitLiveEnded()
        }
    }

    private fun emitLiveEnded() {
        val map = Arguments.createMap()
        val err = Arguments.createMap()
        err.putInt("errorCode", PlaybackException.ERROR_CODE_UNSPECIFIED)
        err.putString("errorString", "ERROR_CODE_UNSPECIFIED live stream ended")
        map.putMap("error", err)
        emit("topZvError", map)
    }

    // ── listener ─────────────────────────────────────────────────────

    private val listener = object : Player.Listener {
        override fun onPlaybackStateChanged(state: Int) {
            updateKeepScreenOn()
            val nowBuffering = state == Player.STATE_BUFFERING
            if (nowBuffering != buffering) {
                buffering = nowBuffering
                val m = Arguments.createMap()
                m.putBoolean("isBuffering", buffering)
                emit("topZvBuffer", m)
            }
            when (state) {
                Player.STATE_READY -> {
                    retryCount = 0
                    seeking = false
                    checkLiveEdge()
                    if (!loadEmitted) {
                        loadEmitted = true
                        emitLoad()
                    }
                    emitProgress()
                }
                Player.STATE_ENDED -> handleEnded()
            }
            emitPlaybackState()
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            emitPlaybackState()
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            updateKeepScreenOn()
        }

        override fun onPlayerError(error: PlaybackException) {
            handleError(error)
        }

        override fun onTracksChanged(tracks: Tracks) {
            emitTracks()
            if (loadEmitted) emitLoadTracksOnly()
        }

        override fun onTimelineChanged(
            timeline: androidx.media3.common.Timeline,
            reason: Int,
        ) {
            // Playlist known before READY: catch a DVR-window start
            // here so the first frame is already at the live edge.
            checkLiveEdge()
        }

        override fun onVideoSizeChanged(videoSize: VideoSize) {
            if (videoSize.height > 0 && videoSize.width > 0) {
                // Anamorphic pixels + unapplied rotation (portrait
                // phone video): aspect is what the viewer sees.
                var aspect = videoSize.width *
                    videoSize.pixelWidthHeightRatio / videoSize.height
                val rot = ((videoSize.unappliedRotationDegrees % 360) + 360) % 360
                if (rot == 90 || rot == 270) aspect = 1f / aspect
                videoAspect = aspect
                // [ASPECT_FROM_FIRST_FRAME] Direct layout, not just
                // requestLayout() — see class doc.
                layoutSurface()
            }
        }

        override fun onRenderedFirstFrame() {
            if (!firstFrameEmitted) {
                firstFrameEmitted = true
                emit("topZvReadyForDisplay", Arguments.createMap())
            }
        }

        override fun onPositionDiscontinuity(
            oldPosition: Player.PositionInfo,
            newPosition: Player.PositionInfo,
            reason: Int,
        ) {
            if (reason == Player.DISCONTINUITY_REASON_SEEK) {
                seeking = false
                val m = Arguments.createMap()
                m.putDouble("currentTime", newPosition.positionMs / 1000.0)
                m.putDouble("seekTime", newPosition.positionMs / 1000.0)
                emit("topZvSeek", m)
                emitPlaybackState()
            }
        }
    }

    // ── events ───────────────────────────────────────────────────────

    private fun emit(name: String, map: WritableMap) {
        if (released) return
        val reactContext = context as? ReactContext ?: return
        try {
            reactContext.getJSModule(RCTEventEmitter::class.java)
                .receiveEvent(id, name, map)
        } catch (_: Throwable) {
        }
    }

    // [LIVE_EDGE_NOT_DVR_START] Once per load: a live item sitting
    // far behind the edge (DVR window start / EXT-X-START=0) seeks
    // to the default live-edge position (target offset 15s). The
    // 60s threshold is far above normal live offset (~15-30s), so
    // healthy channels are never touched. VOD/conversion items are
    // excluded by the isLive prop — a growing /vt playlist must
    // start at the movie start, not its live edge.
    private fun checkLiveEdge() {
        if (!isLive || liveEdgeChecked) return
        val p = player ?: return
        if (!p.isCurrentMediaItemLive) return
        val offset = p.currentLiveOffset
        if (offset == C.TIME_UNSET) return
        liveEdgeChecked = true
        if (offset > 60_000L) {
            p.seekToDefaultPosition()
        }
    }

    private fun durationSec(): Double {
        val d = player?.duration ?: C.TIME_UNSET
        return if (d == C.TIME_UNSET || d < 0) 0.0 else d / 1000.0
    }

    private fun trackArray(type: Int): WritableArray {
        val out = Arguments.createArray()
        val p = player ?: return out
        var index = 0
        for (group in p.currentTracks.groups) {
            if (group.type != type) continue
            for (i in 0 until group.length) {
                val f = group.getTrackFormat(i)
                val m = Arguments.createMap()
                m.putInt("index", index++)
                m.putString("type", f.codecs ?: f.sampleMimeType ?: "")
                m.putString("codecs", f.codecs ?: "")
                m.putString("language", f.language ?: "")
                m.putString("title", f.label ?: "")
                m.putBoolean("selected", group.isTrackSelected(i))
                m.putBoolean("supported",
                    group.getTrackSupport(i) == C.FORMAT_HANDLED)
                if (f.width > 0) m.putInt("width", f.width)
                if (f.height > 0) m.putInt("height", f.height)
                if (f.bitrate > 0) m.putInt("bitrate", f.bitrate)
                if (f.channelCount > 0) m.putInt("channelCount", f.channelCount)
                if (f.sampleRate > 0) m.putInt("sampleRate", f.sampleRate)
                out.pushMap(m)
            }
        }
        return out
    }

    private fun emitLoad() {
        val m = Arguments.createMap()
        m.putDouble("duration", durationSec())
        m.putBoolean("isLive", player?.isCurrentMediaItemLive == true)
        val liveOff = player?.currentLiveOffset ?: C.TIME_UNSET
        m.putDouble("liveOffset",
            if (liveOff == C.TIME_UNSET) -1.0 else liveOff / 1000.0)
        m.putDouble("currentTime", (player?.currentPosition ?: 0L) / 1000.0)
        m.putArray("audioTracks", trackArray(C.TRACK_TYPE_AUDIO))
        m.putArray("videoTracks", trackArray(C.TRACK_TYPE_VIDEO))
        m.putArray("textTracks", trackArray(C.TRACK_TYPE_TEXT))
        val size = Arguments.createMap()
        val vs = player?.videoSize
        size.putInt("width", vs?.width ?: 0)
        size.putInt("height", vs?.height ?: 0)
        size.putString("orientation",
            if ((vs?.width ?: 0) >= (vs?.height ?: 0)) "landscape" else "portrait")
        m.putMap("naturalSize", size)
        emit("topZvLoad", m)
    }

    private fun emitLoadTracksOnly() {
        // Keep JS track lists fresh without re-firing onLoad (which
        // would re-seek). onAudioTracks/onVideoTracks carry updates.
    }

    private fun emitTracks() {
        val a = Arguments.createMap()
        a.putArray("audioTracks", trackArray(C.TRACK_TYPE_AUDIO))
        emit("topZvAudioTracks", a)
        val v = Arguments.createMap()
        v.putArray("videoTracks", trackArray(C.TRACK_TYPE_VIDEO))
        emit("topZvVideoTracks", v)
        val t = Arguments.createMap()
        t.putArray("textTracks", trackArray(C.TRACK_TYPE_TEXT))
        emit("topZvTextTracks", t)
    }

    private fun emitProgress() {
        val p = player ?: return
        if (released) return
        val m = Arguments.createMap()
        m.putDouble("currentTime", max(0L, p.currentPosition) / 1000.0)
        m.putDouble("playableDuration", max(0L, p.bufferedPosition) / 1000.0)
        m.putDouble("seekableDuration", durationSec())
        m.putBoolean("isLive", p.isCurrentMediaItemLive)
        val liveOff = p.currentLiveOffset
        m.putDouble("liveOffset",
            if (liveOff == C.TIME_UNSET) -1.0 else liveOff / 1000.0)
        emit("topZvProgress", m)
    }

    // True through buffering and reconnects; false once the viewer or
    // the system (call, headphones out) paused, or a film has ended.
    private fun wantsPlay(): Boolean {
        val p = player ?: return false
        return p.playWhenReady && (isLive || p.playbackState != Player.STATE_ENDED)
    }

    // [SCREEN_STAYS_ON]
    private fun updateKeepScreenOn() {
        keepScreenOn = !released && wantsPlay()
    }

    private fun emitPlaybackState() {
        val p = player ?: return
        val m = Arguments.createMap()
        m.putBoolean("isPlaying", p.isPlaying)
        m.putBoolean("wantsPlay", wantsPlay())
        m.putBoolean("isSeeking", seeking)
        emit("topZvPlaybackStateChanged", m)
    }

    private fun emitError(e: PlaybackException) {
        val map = Arguments.createMap()
        val err = Arguments.createMap()
        err.putInt("errorCode", e.errorCode)
        // Never leak a stream URL (credentials ride in them) into JS
        // logs or the error screen.
        val raw = "${e.errorCodeName} ${e.cause?.message ?: e.message ?: ""}"
        val cause = e.cause
        if (cause is MediaCodecDecoderException) {
            cause.codecInfo?.mimeType?.let { err.putString("mimeType", it) }
        }
        err.putString("errorString",
            raw.replace(Regex("(https?|rtsp)://\\S+"), "<url>").take(300))
        map.putMap("error", err)
        emit("topZvError", map)
    }

    private fun startProgressTicker() {
        handler.removeCallbacks(progressTick)
        handler.postDelayed(progressTick, max(100L, progressIntervalMs))
    }

    // ── layout: SurfaceView FIT, never resized by JS ─────────────────

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
        layoutSurface(r - l, b - t)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        // Rotation / fullscreen / PiP resize: re-fit immediately.
        layoutSurface(w, h)
    }

    // [ASPECT_FROM_FIRST_FRAME] Single sizing path, callable the
    // moment the video size is known — before first frame — without
    // depending on a React Native layout pass that may never come
    // (bounds unchanged). Sizing only; playback is untouched.
    private fun layoutSurface(w: Int = width, h: Int = height) {
        if (w <= 0 || h <= 0) return
        if (videoAspect <= 0f || resizeMode == "stretch") {
            surface.layout(0, 0, w, h)
            return
        }
        val viewAspect = w.toFloat() / h.toFloat()
        val sw: Int
        val sh: Int
        if (resizeMode == "cover") {
            if (viewAspect > videoAspect) { sw = w; sh = (w / videoAspect).toInt() }
            else { sh = h; sw = (h * videoAspect).toInt() }
        } else { // contain
            if (viewAspect > videoAspect) { sh = h; sw = (h * videoAspect).toInt() }
            else { sw = w; sh = (w / videoAspect).toInt() }
        }
        val cw = sw.coerceAtLeast(1)
        val ch = sh.coerceAtLeast(1)
        val left = (w - cw) / 2
        val top = (h - ch) / 2
        surface.layout(left, top, left + cw, top + ch)
    }

    override fun onDetachedFromWindow() {
        clearVideoHole()
        super.onDetachedFromWindow()
        if (!playInBackground) {
            player?.playWhenReady = false
        }
    }

    /** [HOLE_AFTER_VIDEO] A SurfaceView makes its area of the window
     *  transparent. Android recomputes that area only on a window layout,
     *  and React Native lays its views out without one, so after the
     *  player was replaced by the error screen the old area stayed
     *  transparent and "try again" was drawn but not shown. A slow
     *  device draws the new screen late, so it is asked for five seconds;
     *  when nothing changed this is only an empty layout pass. */
    private fun clearVideoHole() {
        val root = rootView ?: return
        val ask = Runnable {
            try { root.parent?.requestTransparentRegion(root) } catch (_: Throwable) {}
        }
        root.post(ask)
        for (wait in longArrayOf(300, 800, 1_500, 3_000, 5_000)) root.postDelayed(ask, wait)
    }

    fun release() {
        released = true
        keepScreenOn = false
        generation++
        cancelRetry()
        handler.removeCallbacks(fieldCodedWatch)
        handler.removeCallbacks(pictureWatch)
        handler.removeCallbacks(progressTick)
        player?.let {
            it.removeListener(listener)
            it.stop()
            it.clearVideoSurfaceView(surface)
            it.release()
        }
        player = null
    }

    private companion object {
        // Long enough for a slow playlist, and only counted once the
        // channel is known to be field-coded and data is buffered.
        const val FIELD_FRAME_WAIT_MS = 6_000L
        const val FIELD_MIN_BUFFER_MS = 4_000L
        const val FROZEN_PICTURE_MS = 5_000L
        const val REAL_VIDEO_FRAMES = 60
        const val STUCK_DATA_MS = 8_000L
        const val STUCK_WITH_DATA_MS = 6_000L
        const val STUCK_WITHOUT_DATA_MS = 20_000L
        const val GOOD_PLAY_MS = 60_000L
        const val MAX_LIVE_REOPENS = 3
        // This device's decoder froze twice on a channel: the next
        // frozen channel goes straight to the software decoder.
        var softwareHelped = false
    }
}
