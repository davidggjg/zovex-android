import React, {forwardRef, useEffect, useImperativeHandle, useRef} from 'react';
import {
  NativeModules, UIManager, findNodeHandle, requireNativeComponent,
} from 'react-native';

// [ZV_PLAYER_CORE] JS wrapper over the native Kotlin player core
// (android/.../player/ZvPlayerView.kt). react-native-video-compatible
// props/events/ref.seek() for the subset the app uses, so
// NativePlayer/TvNativePlayer keep their Hebrew UI unchanged.
//
// Notification controls: RNV's showNotificationControls relied on its
// VideoPlaybackService. The native core instead drives the existing
// MediaNotif/PipModule path (framework MediaSession + MediaStyle
// notification, same broadcast the PiP buttons use), so the
// notification toggle reaches JS as the usual zovexPip event and the
// UI state stays in sync. No foreground service is started.

const NativeZvPlayerView = requireNativeComponent('ZvPlayerView');
const {PipModule} = NativeModules;

function dispatch(ref, command, args) {
  const node = findNodeHandle(ref.current);
  if (node == null) return;
  const config = UIManager.getViewManagerConfig
    ? UIManager.getViewManagerConfig('ZvPlayerView')
    : null;
  const id = config && config.Commands ? config.Commands[command] : command;
  UIManager.dispatchViewManagerCommand(node, id, args || []);
}

const ZvVideo = forwardRef(function ZvVideo(props, ref) {
  const inner = useRef(null);
  const {
    source, isLive = false, paused = false, rate = 1, volume = 1,
    resizeMode = 'contain', progressUpdateInterval = 500,
    metadata, showNotificationControls = false, playInBackground = false,
    controls = false, bufferConfig, minLoadRetryCount, repeat, muted,
    style,
    onLoad, onProgress, onBuffer, onError, onEnd, onPlaybackStateChanged,
    onAudioTracks, onVideoTracks, onTextTracks, onSeek, onReadyForDisplay,
  } = props;

  useImperativeHandle(ref, () => ({
    seek: t => dispatch(inner, 'seek', [Number(t) || 0]),
    pause: () => dispatch(inner, 'pause', []),
    resume: () => dispatch(inner, 'resume', []),
    setPaused: v => dispatch(inner, 'setPaused', [!!v]),
    setRate: v => dispatch(inner, 'setRate', [Number(v) || 1]),
  }), []);

  // Notification via the existing MediaNotif path.
  const playingRef = useRef(false);
  useEffect(() => {
    if (!showNotificationControls) return undefined;
    return () => {
      try { PipModule && PipModule.hideMediaNotif(); } catch (_) {}
    };
  }, [showNotificationControls]);

  const handlePlaybackState = e => {
    const d = e.nativeEvent || {};
    if (showNotificationControls && PipModule) {
      try {
        PipModule.showMediaNotif(
          (metadata && metadata.title) || 'ZOVEX',
          (metadata && metadata.subtitle) || '',
          !!d.isPlaying,
        );
        PipModule.setVideoPlaying(!!d.isPlaying);
      } catch (_) {}
    }
    playingRef.current = !!d.isPlaying;
    onPlaybackStateChanged && onPlaybackStateChanged(d);
  };

  const unwrap = fn => e => { fn && fn(e.nativeEvent || {}); };

  return (
    <NativeZvPlayerView
      ref={inner}
      style={style}
      source={source}
      isLive={!!isLive}
      paused={!!paused}
      rate={Number(rate) || 1}
      volume={muted ? 0 : (volume == null ? 1 : Number(volume))}
      resizeMode={resizeMode}
      progressUpdateInterval={Number(progressUpdateInterval) || 500}
      metadata={metadata}
      showNotificationControls={!!showNotificationControls}
      playInBackground={!!playInBackground}
      controls={!!controls}
      bufferConfig={bufferConfig}
      minLoadRetryCount={minLoadRetryCount || 0}
      repeat={!!repeat}
      muted={!!muted}
      onZvLoad={unwrap(onLoad)}
      onZvProgress={unwrap(onProgress)}
      onZvBuffer={unwrap(onBuffer)}
      onZvError={unwrap(onError)}
      onZvEnd={unwrap(onEnd)}
      onZvPlaybackStateChanged={handlePlaybackState}
      onZvAudioTracks={unwrap(onAudioTracks)}
      onZvVideoTracks={unwrap(onVideoTracks)}
      onZvTextTracks={unwrap(onTextTracks)}
      onZvSeek={unwrap(onSeek)}
      onZvReadyForDisplay={unwrap(onReadyForDisplay)}
    />
  );
});

export default ZvVideo;
