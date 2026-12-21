import React, {useEffect, useMemo, useRef, useState} from 'react';
import {View, StyleSheet, ActivityIndicator, Text} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import Video from 'react-native-video';
import {buildStreamSource, variantCount} from '../utils/liveSource';
import {getPictureSize, PICTURE_DEFAULT} from '../utils/tvPicture';
import {vtFallbackSrc} from './NativePlayer';
import {srcTag, scrubUrls} from '../utils/srcTag';

// נגן נייטיב (ExoPlayer) לטלוויזיה. בטלוויזיות ה-WebView חלש וקורס בפענוח
// 1080p; ExoPlayer משתמש בשבב הפענוח של הטלוויזיה, מנגן חלק, ותומך בשלט
// (D-pad) דרך פקדי הבקרה המובנים. משמש רק ל-mp4/HLS ישיר (לא ל-iframe).
// [STABLE_SOURCE_IDENTITY] קבועים ברמת המודול: bufferConfig inline
// הוא אובייקט חדש בכל render, ובנייטיב setBufferConfig עושה
// releasePlayer()+initializePlayer() — כלומר כל render בנה את
// הנגן מחדש. אותו דבר ל-source (setSrc מוחק resume position).
const TV_LIVE_BUFFER = {
  minBufferMs: 50000, maxBufferMs: 50000,
  bufferForPlaybackMs: 2500, bufferForPlaybackAfterRebufferMs: 5000,
};
const TV_VOD_BUFFER = {
  minBufferMs: 30000, maxBufferMs: 60000,
  bufferForPlaybackMs: 2500, bufferForPlaybackAfterRebufferMs: 5000,
};

export default function TvNativePlayer({
  src,
  isLive,
  startTime = 0,
  onProgress,
  onEnd,
  onError,
  // מדווח הפעלה/עצירה. בטלוויזיה הפקדים הם המובנים של ExoPlayer, ולכן זו
  // הדרך היחידה לדעת שהצופה עצר — ראה [LIVE_FAILOVER] במסך הנגן.
  onPlayingChange,
  // מציג על המסך מה ExoPlayer באמת ראה: אילו רצועות, מה נבחר, ומה נכשל.
  // נדלק רק במסלול תיקון-הקול — שם אנחנו עדיין לא יודעים למה זה לא עובד,
  // ובלי המידע הזה כל תיקון הוא ניחוש.
  debug = false,
}) {
  const ref = useRef(null);
  // כשהניגון הישיר נכשל, ניסיון אחד למסלול ההמרה בשרת (/vt).
  const [vtSrc, setVtSrc] = useState(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  // מתחיל עם טקסט ולא ריק בכוונה: אם הנגן נתקע *לפני* onLoad, שום דבר לא
  // היה מוצג — וזה בדיוק המקרה שאנחנו מנסים לתפוס. עכשיו תמיד יש מה לראות.
  const [diag, setDiag] = useState(debug ? 'פותח את הקובץ…' : '');
  // שידור חי/HLS מול קובץ שלם — שני מקרים עם צרכי באפר הפוכים לגמרי.
  // ‎isHls‎ כאן הוא רק שאלת הבאפר. קודם הוא שימש גם לקביעת ה-type, ואז
  // כל שידור חי נשלח כ-HLS — מה ששבר ערוצי Xtream שמגישים MPEG-TS
  // גולמי. סוג הזרם נקבע עכשיו ב-src/utils/liveSource.js.
  const isHls = isLive || /\.m3u8|Manifest\.ism/i.test(src || '');
  // הדרך הנוכחית מתוך streamVariants; מתקדמת בכשל.
  const [variant, setVariant] = useState(0);
  // [TV_EXACT_HANDOVER] מיקום מאושר אחרון: שגיאה באמצע סרט לא
  // מחזירה לנקודת הכניסה, ובאפרינג אינו "הצופה עצר".
  const posRef = useRef(startTime || 0);
  const everReadyRef = useRef(false);
  const bufferingRef = useRef(false);
  const pauseCheckRef = useRef(null);
  const latestAudioRef = useRef(null);
  const latestVideoRef = useRef(null);
  // ── [TV_PICTURE_SIZE] ────────────────────────────────────────────────
  // מסך שחותך את השוליים (overscan) בולע כתוביות צרובות בתחתית הפריים.
  // ההקטנה היא של *תצוגת* הנגן בלבד — ‎resizeMode‎ נשאר contain, ולכן
  // התמונה לא נחתכת ולא נמתחת, רק יושבת מעט פנימה. ברירת המחדל היא 1,
  // כלומר בדיוק מה שהיה. ראה src/utils/tvPicture.js.
  const [pic, setPic] = useState(PICTURE_DEFAULT);
  useEffect(() => {
    let alive = true;
    getPictureSize().then(v => { if (alive) setPic(v); });
    return () => { alive = false; };
  }, []);
  const curUrl = vtSrc || src;
  const vidSource = useMemo(() => buildStreamSource(curUrl, variant, {
    isLive,
    extra: {minLoadRetryCount: 3},
  }) || {uri: curUrl, minLoadRetryCount: 3}, [curUrl, variant, isLive]);
  useEffect(() => { setVariant(0); }, [curUrl]);

  // אם אחרי 15 שניות עוד לא נפתח כלום — אומרים את זה, במקום להשאיר
  // "פותח את הקובץ…" שנראה כמו טעינה תמימה.
  useEffect(() => {
    if (!debug) return;
    const t = setTimeout(() => {
      // [LINKS_NEVER_REACH_THE_SCREEN] טביעת אצבע במקום הכתובת עצמה.
      setDiag(d => (d.startsWith('פותח') ? 'לא נפתח תוך 15 שניות — הנגן לא ' +
        'הגיע ל-onLoad בכלל.\n' + srcTag(src) : d));
    }, 15000);
    return () => clearTimeout(t);
  }, [debug, src]);

  return (
    <View style={styles.wrap}>
      <Video
        ref={ref}
        // ה-key חייב לכלול את ה-variant: בלי זה ExoPlayer ממשיך עם אותו
        // MediaSource כשרק ה-type משתנה, והמעבר לא קורה בפועל.
        key={`${curUrl}:${variant}`}
        // סוג הזרם נגזר מהכתובת, עם רשימת נפילה-אחורה. הכתובות שלנו
        // עוברות דרך ה-relay ולא תמיד נגמרות בסיומת, ולכן ניחוש יחיד
        // לא מספיק — ראה src/utils/liveSource.js.
        source={vidSource}
        // הבאפר המוגדל שייך ל-HLS/שידור חי בלבד. בגרסה קודמת הוא הוחל על כל
        // ניגון נייטיבי, וזה שבר את הסרטים: 90 שניות של 1080p הן עשרות MB
        // שהטלוויזיה צריכה להחזיק ולמלא לפני שמתחילה — ולכן "שידורים חיים
        // עובדים אבל תכנים מסתובבים". לקובץ שלם משאירים את ברירת המחדל של
        // ExoPlayer, שמכוילת בדיוק למקרה הזה.
        bufferConfig={isHls ? TV_LIVE_BUFFER : TV_VOD_BUFFER}
        minLoadRetryCount={3}
        style={pic === 1
          ? StyleSheet.absoluteFill
          : [StyleSheet.absoluteFill, {transform: [{scale: pic}]}]}
        controls
        paused={false}
        resizeMode="contain"
        // עדכון התקדמות כל 3 שניות — מספיק לשמירת "המשך צפייה" בלי עומס.
        progressUpdateInterval={3000}
        onBuffer={({isBuffering}) => { bufferingRef.current = !!isBuffering; }}
        onAudioTracks={e => { latestAudioRef.current = e?.audioTracks || []; }}
        onVideoTracks={e => { latestVideoRef.current = e?.videoTracks || []; }}
        onSeek={e => {
          if (e && Number.isFinite(e.currentTime)) posRef.current = e.currentTime;
        }}
        onLoad={d => {
          setReady(true);
          everReadyRef.current = true;
          if (debug) {
            const a = (d?.audioTracks || []).map(
              t => `${t.index}:${t.type || '?'}${t.selected ? '*' : ''}`).join(' ');
            const v = (d?.videoTracks || []).map(
              t => `${t.index}:${t.codecs || '?'}${t.width ? ` ${t.width}x${t.height}` : ''}${t.selected ? '*' : ''}`).join(' ');
            setDiag(`אודיו[${a || 'אין'}]  וידאו[${v || 'אין'}]  ` +
                    `משך ${Math.round(d?.duration || 0)}ש`);
          }
          // ── וידאו שקיים בקובץ ואין בטלוויזיה מה שיציג אותו ─────────────
          //
          // דווח: "יש דברים שכן שומעים אבל לא רואים את הווידאו". ExoPlayer
          // לא בוחר רצועה שאין לה מפענח, ועל רצועת וידאו זה אומר קול בלי
          // תמונה — בלי ‎onError‎ ובלי שום אירוע, ולכן אף מדרגה בסולם
          // הנפילה-אחורה לא נדרכת. ‎videoTracks‎ מסונן לפי מה שהמכשיר
          // יכול להציג (scripts/exoplayer-video-track-support.sh), ולכן
          // רשימה ריקה כשהקול כן מתנגן פירושה בדיוק זה.
          //
          // הטלוויזיה נופלת לאותו ‎/vt‎ שהיא נופלת אליו על AVI — פשוט
          // בלי לחכות לשגיאה שלא תבוא.
          const at = d?.audioTracks || [];
          // [TRACK_DIAGNOSIS_WAITS] כמו בטלפון: דגלי selected
          // ב-onLoad שקרניים; מחכים לרשימות העדכניות.
          if (!isLive && !vtSrc) {
            setTimeout(() => {
              const la = latestAudioRef.current || at;
              const lv = latestVideoRef.current || (d?.videoTracks || []);
              if (!lv.length && la.some(t => t.selected)) {
                const alt = vtFallbackSrc(src);
                if (alt) { setReady(false); setVtSrc(alt); }
              }
            }, 4000);
          }
          const wantAt = posRef.current > 1 ? posRef.current : (startTime || 0);
          if (!isLive && wantAt > 1 && ref.current) {
            try { ref.current.seek(wantAt); } catch (_) {}
          }
        }}
        onProgress={p => {
          posRef.current = p.currentTime || 0;
          if (onProgress) {
            const dur = p.seekableDuration || p.playableDuration || 0;
            onProgress(p.currentTime || 0, dur);
          }
        }}
        onEnd={() => { if (onEnd) onEnd(); }}
        onPlaybackStateChanged={({isPlaying, isSeeking}) => {
          // [TV_BUFFERING_IS_NOT_PAUSE] isPlaying=false בבאפרינג הוא
          // לא עצירת צופה: קודם זה איפס את שעון התקיעה בכל טיק,
          // ושומר-הסף בלייב בטלוויזיה לא ירה לעולם.
          if (isPlaying) {
            if (pauseCheckRef.current) {
              clearTimeout(pauseCheckRef.current);
              pauseCheckRef.current = null;
            }
            onPlayingChange && onPlayingChange(true);
            return;
          }
          if (isSeeking || bufferingRef.current) return;
          if (pauseCheckRef.current) clearTimeout(pauseCheckRef.current);
          pauseCheckRef.current = setTimeout(() => {
            pauseCheckRef.current = null;
            if (!bufferingRef.current) {
              onPlayingChange && onPlayingChange(false);
            }
          }, 600);
        }}
        onError={e => {
          // קודם כול: נשארה עוד דרך לנגן את אותה כתובת? (progressive מול
          // HLS). זה חייב לקדום להמרה בשרת — אין טעם להמיר זרם שפשוט
          // הוגש לנגן בסוג הלא נכון.
          // [VARIANT_ONLY_ON_PARSE] כמו בטלפון: גמגום רשת באמצע
          // שידור לא מחליף סוג זרם.
          const _x = e?.error || {};
          const _name = String(_x.errorString || _x.errorException || '');
          const _parse = /ERROR_CODE_PARSING|ERROR_CODE_DECODER/.test(_name);
          if ((_parse || !everReadyRef.current) &&
              variant + 1 < variantCount(curUrl, isLive)) {
            setVariant(v => v + 1);
            return;
          }
          // לפני שמציגים "לא ניתן לנגן" — ניסיון אחד דרך ההמרה בשרת.
          // זה מה שפותר AVI ומכולות שה-ExoPlayer לא פותח.
          if (!vtSrc) {
            const alt = vtFallbackSrc(src);
            if (alt) { setVtSrc(alt); return; }
          }
          if (debug) {
            const x = e?.error || {};
            // [SCRUB_URLS_OUT_OF_ERRORS] גם ‎errorString‎ וגם ‎JSON.stringify‎
            // של אובייקט השגיאה נושאים את הכתובת שהמנוע ניסה למשוך.
            setDiag(d => `${d}\nשגיאה: ${x.errorCode || ''} ` +
              scrubUrls(x.errorString || x.errorException ||
                JSON.stringify(x)).slice(0, 160));
          }
          // ── [LIVE_FAILOVER] מי מציג את ההודעה "לא ניתן לנגן" ───────────
          //
          // ערוץ שידור חי עם מקורות גיבוי: המסך עומד להחליף מקור, ולכן
          // ההודעה הזאת שייכת לסוף השרשרת ולא לאמצעה. ‎onError‎ שמחזיר
          // ‎true‎ פירושו "המסך מטפל בזה" — ואז הנגן נשאר על הספינר עד
          // שהמקור הבא נטען, במקום להבהב שגיאה שכבר אינה נכונה.
          //
          // כל מי שלא מחזיר ‎true‎ (כלומר כל שאר התוכן) מתנהג כמו קודם.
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
  diag: {position: 'absolute', top: 0, left: 0, right: 0,
    backgroundColor: 'rgba(0,0,0,0.75)', paddingHorizontal: 8, paddingVertical: 6},
  diagTxt: {color: '#9ad', fontSize: 11, textAlign: 'left'},
}));
