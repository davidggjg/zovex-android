import React, {useEffect, useMemo, useRef, useState} from 'react';
import {View, StyleSheet, ActivityIndicator, Image, Text, DeviceEventEmitter} from 'react-native';
import {ts, tvStyles} from '../theme/tvScale';
import {BACK10, FWD10} from './playerIcons';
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
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  const pad = n => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
};

// [TV_SPEED] לחיצה על אישור עוברת למהירות הבאה, ומהאחרונה חוזרת לרגילה.
const RATES = [1, 1.5, 2];

const ARROWS = ['up', 'down', 'left', 'right', 'info', 'menu'];

export default function TvNativePlayer({
  src,
  isLive,
  startTime = 0,
  hold = false,
  onProgress,
  onEnd,
  onError,
  onPlayingChange,
  knownDuration = 0,
  debug = false,
  liveReloadSignal = 0,
  initialRate = 1,
  onRateChange,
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
  // [TV_SHOWS_BUFFERING] בטעינה באמצע צפייה לא היה שום סימן, והתמונה
  // הקפואה נראתה כמו תקיעה. הסימן מחכה רגע כדי לא להבהב בטעינות קצרות.
  const [waiting, setWaiting] = useState(false);
  const waitTimer = useRef(null);
  const markWaiting = on => {
    if (waitTimer.current) { clearTimeout(waitTimer.current); waitTimer.current = null; }
    if (!on) { setWaiting(false); return; }
    waitTimer.current = setTimeout(() => setWaiting(true), 700);
  };
  useEffect(() => () => { if (waitTimer.current) clearTimeout(waitTimer.current); }, []);
  const hideTimer = useRef(null);
  const pausedRef = useRef(false);
  pausedRef.current = paused;

  // הבחירה נשמרת במסך הנגן, כמו בטלפון, ולכן הפרק הבא ממשיך באותה מהירות.
  const [rate, setRate] = useState(initialRate || 1);
  const nextRate = () => {
    const r = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRate(r);
    if (onRateChange) onRateChange(r);
    poke();
  };

  const [pic, setPic] = useState(PICTURE_DEFAULT);
  useEffect(() => {
    let alive = true;
    getPictureSize().then(v => { if (alive) setPic(v); });
    return () => { alive = false; };
  }, []);

  const vidSource = useMemo(
    () => buildStreamSource(src, variant, {isLive}) || {uri: src},
    [src, variant, isLive]);
  useEffect(() => {
    setVariant(0); setFailed(false); setNativeLive(false); setReady(false);
  }, [src]);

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

  // [LIVE_ARROW_SHOWS_CONTROLS] בערוץ חי יש כפתור אחד בלבד, ולכן חץ לא
  // מזיז focus ולא קרה כלום: הכפתורים נעלמו אחרי ארבע שניות ורק אישור
  // החזיר אותם. ‎select‎ בכוונה לא כאן — אישור מטופל ב-‎act‎.
  const pokeRef = useRef(poke);
  pokeRef.current = poke;
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('onHWKeyEvent', e => {
      if (e && ARROWS.includes(e.eventType)) pokeRef.current();
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!debug) return undefined;
    const t = setTimeout(() => {
      setDiag(d => (d.startsWith('פותח')
        ? 'לא נפתח תוך 15 שניות.\n' + srcTag(src) : d));
    }, 15000);
    return () => clearTimeout(t);
  }, [debug, src]);

  const uiLive = effectiveLiveUi({isLive, nativeLive, src});
  // ── [TV_RESUME_AFTER_LOAD] "המשך מכאן" חייב לקפוץ ───────────────────
  //
  // הסרט נטען מאחורי השאלה, ולכן התשובה מגיעה לרוב **אחרי** ‎onLoad‎. שם
  // ‎startTime‎ נקרא פעם אחת בלבד, והבחירה אבדה: הסרט המשיך מההתחלה. אותו
  // כלל כבר קיים בטלפון (‎RESUME_DECISION_AFTER_LOAD‎ ב-NativePlayer).
  const prevStartRef = useRef(startTime || 0);
  useEffect(() => {
    const at = startTime || 0;
    if (isLive || at === prevStartRef.current) return;
    prevStartRef.current = at;
    posRef.current = at;
    setPos(at);
    if (everReadyRef.current) {
      try { ref.current && ref.current.seek(at); } catch (_) {}
    }
  }, [startTime, isLive]);

  // לחיצה כשהפקדים מוסתרים רק מציגה אותם: אין לעצור סרט בלי לראות על מה
  // עומדים.
  // [REAL_LENGTH] סרט שהשרת ממיר תוך כדי צפייה מדווח רק את מה שכבר הומר:
  // נמדד 6:11, אחר כך 8:38, אחר כך 10:58. הפס קפץ אחורה, וההתקדמות נשמרה
  // מול אורך שגוי — כולל "נצפה עד הסוף" באמצע הסרט. השרת יודע את האורך
  // האמיתי, ונגן הטלפון כבר השתמש בו.
  const totalOf = d => (isLive ? d : Math.max(d || 0, knownDuration || 0));
  const total = totalOf(dur);
  const act = fn => () => { if (shown) fn(); else poke(); };

  const seekBy = d => {
    if (isLive) return;
    // לא עוברים את הסוף: קפיצה אל מעבר לאורך סיימה את הסרט ופתחה את הפרק הבא.
    const cap = dur > 0 ? Math.max(0, dur - 2) : Infinity;
    const target = Math.min(cap, Math.max(0, (posRef.current || 0) + d));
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
        paused={paused || hold}
        rate={uiLive ? 1 : rate}
        resizeMode="contain"
        progressUpdateInterval={1000}
        onBuffer={({isBuffering}) => {
          bufferingRef.current = !!isBuffering;
          markWaiting(!!isBuffering);
        }}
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
              totalOf(p.seekableDuration || p.playableDuration || 0));
          }
        }}
        onVideoTracks={e => {
          if (debug && e?.note) setDiag(d => `${d}\n${e.note}`);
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
      {(!ready || waiting) && !failed && (
        <ActivityIndicator style={styles.center} color={ACCENT} size="large" />
      )}
      {failed && (
        <View style={styles.center}>
          <Text style={styles.err}>לא ניתן לנגן את הווידאו</Text>
        </View>
      )}
      {/* [CONTROLS_STAY_REACHABLE] מוסתר בשקיפות ולא בהסרה. כשהפקדים הוסרו
          מהמסך לא נשאר שום דבר שמקבל את לחיצות השלט, ולכן אחרי ארבע שניות
          אי אפשר היה לעצור או להחזיר אותם. */}
      {!failed && (
        <View style={[styles.dock, !shown && styles.dockHidden]}>
          {/* [LOOK_ONLY] פס התקדמות לקריאה בלבד — אין כאן גרירה, בשלט
              מדלגים עם הכפתורים. המספרים הם בדיוק ‎pos‎ ו-‎dur‎ שכבר
              מוצגים בשורה שמתחת. */}
          {!uiLive && (
            <View style={styles.track}>
              <View style={[styles.fill,
                {width: `${(total > 0 ? Math.max(0, Math.min(1, pos / total)) : 0) * 100}%`}]} />
            </View>
          )}
          <View style={styles.bar}>
          {!uiLive && (
            <TvFocusable style={styles.btn} onPress={act(() => seekBy(-10))}
              onFocusChange={f => { if (f) poke(); }}>
              <Image source={BACK10} style={styles.skipIcon} resizeMode="contain" />
            </TvFocusable>
          )}
          <TvFocusable style={styles.btn} focusNow={!hold}
            onPress={act(() => { setPaused(p => !p); poke(); })} onFocusChange={f => { if (f) poke(); }}>
            {/* [LOOK_ONLY] צורות מצוירות במקום תווי גופן — ראה ההערה
                המקבילה ב-NativePlayer.js. */}
            {paused
              ? <View style={styles.playTri} />
              : <View style={styles.pauseRow}>
                  <View style={styles.pauseBar} />
                  <View style={styles.pauseBar} />
                </View>}
          </TvFocusable>
          {!uiLive && (
            <TvFocusable style={styles.btn} onPress={act(() => seekBy(10))}
              onFocusChange={f => { if (f) poke(); }}>
              <Image source={FWD10} style={styles.skipIcon} resizeMode="contain" />
            </TvFocusable>
          )}
          {!uiLive && (
            <TvFocusable style={styles.btn} onPress={act(nextRate)}
              onFocusChange={f => { if (f) poke(); }}>
              <Text style={[styles.rateTxt, rate !== 1 && styles.rateTxtOn]}>{`${rate}x`}</Text>
            </TvFocusable>
          )}
          {uiLive
            ? <View style={styles.liveTag}>
                <View style={styles.liveDot} />
                <Text style={styles.liveTxt}>שידור חי</Text>
              </View>
            : <Text style={styles.time}>{`${fmt(pos)} / ${fmt(total)}`}</Text>}
          </View>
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

// הכחול של ZOVEX, כמו בנגן הטלפון.
const ACCENT = '#E01019';

const styles = StyleSheet.create(tvStyles({
  wrap: {flex: 1, backgroundColor: '#000'},
  center: {position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, justifyContent: 'center', alignItems: 'center'},
  err: {color: '#ddd', fontSize: 16},
  dock: {position: 'absolute', left: 0, right: 0, bottom: 0,
    paddingHorizontal: 40, paddingBottom: 28, paddingTop: 40},
  dockHidden: {opacity: 0},
  track: {height: ts(5), borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.22)',
    marginBottom: 18},
  fill: {position: 'absolute', left: 0, top: 0, height: ts(5), borderRadius: 5,
    backgroundColor: ACCENT},
  bar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 18,
  },
  // בלי עיגול ובלי רקע: מה שמסמן כפתור בטלוויזיה הוא מסגרת ה-focus
  // הנייטיבית, והיא מלבן ברדיוס 10. עיגול בתוך מלבן נראה כמו טעות.
  // ‎ts‎: ‎width/height‎ אינם מוכפלים ב-tvStyles.
  btn: {
    width: ts(76), height: ts(60), borderRadius: 10,
    alignItems: 'center', justifyContent: 'center',
  },
  skipIcon: {width: ts(42), height: ts(42)},
  rateTxt: {color: '#fff', fontSize: 20, fontWeight: '700'},
  rateTxtOn: {color: '#FF6A6B'},
  playTri: {width: 0, height: 0, marginLeft: 5,
    borderTopWidth: ts(14), borderBottomWidth: ts(14), borderLeftWidth: ts(24),
    borderTopColor: 'transparent', borderBottomColor: 'transparent',
    borderRightColor: 'transparent', borderLeftColor: '#fff'},
  pauseRow: {flexDirection: 'row', alignItems: 'center', gap: 6},
  pauseBar: {width: ts(6), height: ts(27), borderRadius: 2.5, backgroundColor: '#fff'},
  liveTag: {flexDirection: 'row', alignItems: 'center', gap: 8, marginStart: 14},
  liveDot: {width: ts(8), height: ts(8), borderRadius: 4, backgroundColor: '#FF3A3C'},
  liveTxt: {color: '#fff', fontSize: 16, fontWeight: '700'},
  time: {color: 'rgba(255,255,255,0.82)', fontSize: 16, marginStart: 14},
  diag: {position: 'absolute', top: 0, left: 0, right: 0,
    backgroundColor: 'rgba(0,0,0,0.75)', paddingHorizontal: 8, paddingVertical: 6},
  diagTxt: {color: '#C9CCD4', fontSize: 11, textAlign: 'left'},
}));
