import React, {useEffect, useMemo, useRef, useState} from 'react';
import {View, StyleSheet, ActivityIndicator, Text} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import Video from './ZvVideo';
import TvFocusable from './TvFocusable';
import {buildStreamSource, variantCount} from '../utils/liveSource';
import {getPictureSize, PICTURE_DEFAULT} from '../utils/tvPicture';
import {srcTag, scrubUrls} from '../utils/srcTag';
import {effectiveLiveUi} from '../utils/liveWindow';

// [ZV_PLAYER_CORE] TV player on the same native Kotlin core as the
// phone. react-native-video's built-in controls are gone with the
// library, so minimal D-pad-focusable controls live here instead:
// play/pause, -10s, +10s (VOD), and a progress readout. Buttons are
// TvFocusable (the app's TV focus component), auto-hide after 4s of
// playback, and any focus movement brings them back. This keeps TV
// usability without a second player engine.
//
// Recovery is the native core's (live replay 5x/3s, VOD transient
// retry, behind-live-window). JS here only advances the stream-type
// variant on a parse error / pre-ready failure, and forwards the
// final error to PlayerScreen (source advance / /vt / error screen).
const fmt = s => {
  s = Math.max(0, Math.floor(s || 0));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
};

export default function TvNativePlayer({
  src,
  isLive,
  startTime = 0,
  onProgress,
  onEnd,
  onError,
  onPlayingChange,
  debug = false,
  liveReloadSignal = 0,
}) {
  const ref = useRef(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [pos, setPos] = useState(startTime || 0);
  const [dur, setDur] = useState(0);
  const [shown, setShown] = useState(true);
  const [diag, setDiag] = useState(debug ? 'פותח את הקובץ…' : '');
  const [variant, setVariant] = useState(0);
  const [nativeLive, setNativeLive] = useState(false); // [LIVE_EDGE_NOT_DVR_START] UI only
  const [retryKey, setRetryKey] = useState(0);
  const prevReloadRef = useRef(liveReloadSignal);
  useEffect(() => {
    if (liveReloadSignal === prevReloadRef.current) return;
    prevReloadRef.current = liveReloadSignal;
    setRetryKey(k => k + 1);
  }, [liveReloadSignal]);
  const posRef = useRef(startTime || 0);
  const everReadyRef = useRef(false);
  const bufferingRef = useRef(false);
  const hideTimer = useRef(null);
  const pausedRef = useRef(false);
  pausedRef.current = paused;

  const [pic, setPic] = useState(PICTURE_DEFAULT);
  useEffect(() => {
    let alive = true;
    getPictureSize().then(v => { if (alive) setPic(v); });
    return () => { alive = false; };
  }, []);

  const vidSource = useMemo(
    () => buildStreamSource(src, variant, {isLive}) || {uri: src},
    [src, variant, isLive]);
  useEffect(() => { setVariant(0); setFailed(false); setNativeLive(false); }, [src]);

  const poke = () => {
    setShown(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (!pausedRef.current) {
      hideTimer.current = setTimeout(() => setShown(false), 4000);
    }
  };
  useEffect(() => {
    poke();
    return () => { if (hideTimer.current) clearTimeout(hideTimer.current); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused]);

  useEffect(() => {
    if (!debug) return undefined;
    const t = setTimeout(() => {
      setDiag(d => (d.startsWith('פותח')
        ? 'לא נפתח תוך 15 שניות.\n' + srcTag(src) : d));
    }, 15000);
    return () => clearTimeout(t);
  }, [debug, src]);

  const uiLive = effectiveLiveUi({isLive, nativeLive, src});
  const seekBy = d => {
    if (isLive) return;
    const target = Math.max(0, (posRef.current || 0) + d);
    posRef.current = target;
    setPos(target);
    try { ref.current && ref.current.seek(target); } catch (_) {}
    poke();
  };

  return (
    <View style={styles.wrap}>
      <Video
        ref={ref}
        key={`${src}:${variant}:${retryKey}`}
        source={vidSource}
        isLive={!!isLive}
        style={pic === 1
          ? StyleSheet.absoluteFill
          : [StyleSheet.absoluteFill, {transform: [{scale: pic}]}]}
        paused={paused}
        resizeMode="contain"
        progressUpdateInterval={1000}
        onBuffer={({isBuffering}) => { bufferingRef.current = !!isBuffering; }}
        onLoad={d => {
          if (d?.isLive) setNativeLive(true);
          setReady(true);
          everReadyRef.current = true;
          setDur(d?.duration || 0);
          if (debug) {
            const a = (d?.audioTracks || []).map(
              t => `${t.index}:${t.type || '?'}${t.selected ? '*' : ''}`).join(' ');
            const v = (d?.videoTracks || []).map(
              t => `${t.index}:${t.codecs || '?'}${t.width ? ` ${t.width}x${t.height}` : ''}${t.selected ? '*' : ''}`).join(' ');
            setDiag(`אודיו[${a || 'אין'}]  וידאו[${v || 'אין'}]  ` +
                    `משך ${Math.round(d?.duration || 0)}ש`);
          }
          const wantAt = posRef.current > 1 ? posRef.current : (startTime || 0);
          if (!isLive && wantAt > 1 && ref.current) {
            try { ref.current.seek(wantAt); } catch (_) {}
          }
        }}
        onProgress={p => {
          if (p.isLive) setNativeLive(true);
          posRef.current = p.currentTime || 0;
          setPos(p.currentTime || 0);
          if (p.seekableDuration > 0) setDur(p.seekableDuration);
          if (onProgress) {
            onProgress(p.currentTime || 0,
              p.seekableDuration || p.playableDuration || 0);
          }
        }}
        onEnd={() => { if (onEnd) onEnd(); }}
        onPlaybackStateChanged={({isPlaying}) => {
          // Buffering is not a viewer pause.
          if (isPlaying) onPlayingChange && onPlayingChange(true);
          else if (!bufferingRef.current && pausedRef.current) {
            onPlayingChange && onPlayingChange(false);
          }
        }}
        onError={e => {
          const code = Number(e?.error?.errorCode) || 0;
          const parse = code >= 3000 && code < 4000;
          if ((parse || !everReadyRef.current) &&
              variant + 1 < variantCount(src, isLive)) {
            setVariant(v => v + 1);
            return;
          }
          if (debug) {
            const x = e?.error || {};
            setDiag(d => `${d}\nשגיאה: ${x.errorCode || ''} ` +
              scrubUrls(x.errorString || '').slice(0, 160));
          }
          if (onError && onError(e) === true) return;
          setFailed(true);
        }}
      />
      {!ready && !failed && (
        <ActivityIndicator style={styles.center} color="#E50924" size="large" />
      )}
      {failed && (
        <View style={styles.center}>
          <Text style={styles.err}>לא ניתן לנגן את הווידאו</Text>
        </View>
      )}
      {shown && !failed && (
        <View style={styles.bar}>
          {!uiLive && (
            <TvFocusable style={styles.btn} onPress={() => seekBy(-10)}
              onFocusChange={f => { if (f) poke(); }}>
              <Text style={styles.btnTxt}>-10</Text>
            </TvFocusable>
          )}
          <TvFocusable style={styles.btn} hasFocus
            onPress={() => { setPaused(p => !p); poke(); }} onFocusChange={f => { if (f) poke(); }}>
            <Text style={styles.btnTxt}>{paused ? '▶' : '❚❚'}</Text>
          </TvFocusable>
          {!uiLive && (
            <TvFocusable style={styles.btn} onPress={() => seekBy(10)}
              onFocusChange={f => { if (f) poke(); }}>
              <Text style={styles.btnTxt}>+10</Text>
            </TvFocusable>
          )}
          <Text style={styles.time}>
            {uiLive ? 'שידור חי' : `${fmt(pos)} / ${fmt(dur)}`}
          </Text>
        </View>
      )}
      {debug && !!diag && (
        <View style={styles.diag} pointerEvents="none">
          <Text style={styles.diagTxt}>{diag}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create(tvStyles({
  wrap: {flex: 1, backgroundColor: '#000'},
  center: {position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, justifyContent: 'center', alignItems: 'center'},
  err: {color: '#ddd', fontSize: 16},
  bar: {
    position: 'absolute', left: 0, right: 0, bottom: 24,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 16,
  },
  btn: {
    backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 12,
    paddingHorizontal: 22, paddingVertical: 12,
  },
  btnTxt: {color: '#fff', fontSize: 18, fontWeight: '700'},
  time: {color: '#fff', fontSize: 15, marginStart: 12},
  diag: {position: 'absolute', top: 0, left: 0, right: 0,
    backgroundColor: 'rgba(0,0,0,0.75)', paddingHorizontal: 8, paddingVertical: 6},
  diagTxt: {color: '#9ad', fontSize: 11, textAlign: 'left'},
}));
