import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ltrRow, pinLeft, pinRight, t} from '../i18n';
import {
  View, Text, StyleSheet, ActivityIndicator, TouchableOpacity, Image,
  PanResponder, Pressable, Animated, Easing,
} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import {nextEpLead} from '../utils/nextEpLead';
import {seekTargetFor} from '../utils/seekBar';
// ExoPlayer. ניסיון המעבר ל-libVLC בוטל: הוא הקריס בלחיצה על פליי, וגם
// אחרי שאותר ותוקן בו באג אמיתי (ראה scripts/fix-vlc-autoplay-crash.sh)
// הוא קרס שוב. בלי adb אין דרך לנפות קריסה נייטיבית בלי לנחש, וכל ניחוש
// עולה למשתמש אפליקציה שבורה. המתאם VlcVideo.js נשאר בעץ ומקמפל, כך
// שחזרה לניסיון היא שורה אחת — אבל רק כשיהיה לוג.
//
// ── [VLC_WAS_TRIED_AGAIN_AND_CRASHED_AGAIN] ניסיון שלישי, 1.0.135–137 ───
//
// זה נוסה **שוב**, והפעם לא דרך ‎react-native-vlc-media-player‎ אלא עם
// מודול נייטיב שנכתב מאפס (‎VlcVideoView.kt‎ + ‎VlcVideoManager.kt‎) מול
// ‎org.videolan.android:libvlc-all:3.6.5‎ ישירות, כמנוע שני מתחת לאותם
// פקדים. הרעיון היה שהבאג המתועד למעלה שייך לחבילת העטיפה ולא ל-VLC
// עצמו, ולכן מודול משלנו יעקוף אותו.
//
// הוא לא עקף. דווח מהשטח על 1.0.137: "אפליקציה קורסת, העברתי כמה שניות
// קדימה קרס, ניסיתי להפעיל משהו קרס" — כלומר **בדיוק אותו תסמין** של
// שני הסיבובים הקודמים, עם מימוש אחר לגמרי. זו עדות חזקה לכך שהשורש
// אינו בחבילת העטיפה: הוא ב-libVLC מול הסביבה הזאת (אולי ‎LibVLC‎
// שנבנה לכל תצוגה, אולי המשטח של RN, אולי משהו שלישי).
//
// מה שנלמד, כדי שהסיבוב הרביעי לא יתחיל מאפס:
//
//   • בדיקות התחביר והחתימות עברו, ה-APK נבנה ונארז נכון (אומת בתוך
//     ה-dex), והקריסה עדיין קרתה. כלומר אימות סטטי אינו מספיק כאן.
//   • אין adb, ולכן גם הפעם אין stack trace. **אסור לנסות שוב בלי לוג
//     קריסה אמיתי מהמכשיר.** זו לא זהירות יתר — זה הלקח משלושה
//     סיבובים.
//   • המשקל נמדד סופית: 41.1MB גולמי ל-arm64 ועוד 37.3MB ל-armeabi-v7a,
//     שיורדים ל-19.3MB ו-18.6MB עם ‎useLegacyPackaging‎ (ראה
//     [SO_FILES_ARE_STORED_RAW] ב-build.gradle). אותה דחיסה נשארה
//     בפרויקט — היא עומדת בפני עצמה.
//
// הפער בתוכן שבגללו רצו את VLC — מכולות ש-ExoPlayer לא פותח — נשאר
// פתוח, ומטופל כמו קודם: ‎/vt‎, המרה בשרת.
//
// את בעיית התוכן שבגללה רצינו את VLC פותרים כאן במסלול שכבר מוכח באתר:
// נפילה ל-/vt, שממיר בשרת עם ffmpeg. ראה vtFallbackSrc למטה.
import Video from 'react-native-video';
import {BACK10, FS_ENTER, FS_EXIT, FWD10} from './playerIcons';
import {buildStreamSource, variantCount, variantLabel} from '../utils/liveSource';
import {onPipControl, onPipMode, PIP_BACK, PIP_FWD, PIP_TOGGLE} from '../api/pip';
import {srcTag} from '../utils/srcTag';

// נגן נייטיב עם הפקדים **שלנו**.
//
// למה הוא קיים בכלל: ה-WebView לא מפענח ec-3 (Dolby Digital Plus) בשום
// מקרה — אנדרואיד לא מחייב יצרנים לכלול מפענח Dolby, וה-WebView מוותר על
// רצועת הקול בשקט. הנגן הנייטיב כן, כי האפליקציה מביאה איתה את מפענחי
// ה-FFmpeg של Media3.
//
// אבל הפקדים המובנים של Media3 נראים כמו נגן אחר לגמרי, ובאמצע סרט זה
// מרגיש כאילו האפליקציה החליפה את עצמה. לכן כאן: אותו ExoPlayer, עם
// הממשק של הנגן הרגיל שלנו — אותו ורוד (#e91e8c), אותה פריסה, אותה
// התנהגות של הסתרה אוטומטית.
//
// בטלוויזיה ממשיכים עם TvNativePlayer והפקדים המובנים, כי הם אלה
// שעובדים עם ה-D-pad של השלט.

// נפילה להמרה בשרת, זהה למה שהאתר עושה ומוכח שם.
//
// ExoPlayer לא פותח AVI (ומכולות/קודקים נוספים), והשרת כבר יודע להמיר
// אותם ל-HLS דרך /vt — אותה חתימה של /stream, ולכן ה-exp+sig שבקישור
// עוברים כמו שהם. ExoPlayer מנגן HLS מצוין, אז זה עובד בלי שום תלות
// נייטיבית חדשה ובלי לוותר על אנדרואיד 7.
export function vtFallbackSrc(src) {
  if (!src) return null;
  // /stream בלבד, ובכוונה. ניסיתי להרחיב את זה גם ל-/fs, כי NativePlayer
  // מקבל ‎fsSrc(src)‎ ולכן התנאי לא התקיים אף פעם — אבל /fs אינו מנותב
  // ב-nginx, כלומר הוא *תמיד* נכשל. עם ההרחבה כל סרט בקטלוג נפל להמרת
  // ffmpeg בשרת במקום ליפול מהר ל-WebView, וזה האט את הכול.
  //
  // הנפילה ל-/vt נשארת היכן שהיא נכונה: ב-PlayerScreen, שבונה אותה מתוך
  // buildSrc (כתובת /stream) כשה-WebView מדווח שהוא לא פתח את הקובץ.
  const m = String(src).match(/^(.*)\/stream\/(-?\d+)\/(\d+)(\?.*)?$/);
  if (!m) return null;                       // לא קישור /stream שלנו
  return `${m[1]}/vt/${m[2]}/${m[3]}/index.m3u8${m[4] || ''}`;
}

const ACCENT = '#e91e8c';
const HIDE_AFTER = 3500;
// כמה זמן המתנה באמצע הסרט נחשבת "טעינה" ולא גמגום חולף. ראה
// [MID_PLAY_SPINNER] למטה.
const BUF_DELAY_MS = 350;
// [LIVE_SPINNER_NOT_A_KICK] בלייב, באפרינג קצר הוא שגרה (סגירת
// תגובת TS, מעבר מקטע). ספינר אחרי 350ms הפך כל גמגום ל"בעיטה
// וחיבור מחדש" בעיני הצופה. בלייב מחכים יותר לפני שמציגים.
const LIVE_BUF_DELAY_MS = 1500;
// [SYSTEM_OWNS_PLAYBACK_TOO] כמה זמן ‎isPlaying=false‎ צריך להחזיק כדי
// שייחשב עצירה אמיתית ולא המתנה לנתונים.
const PLAY_SYNC_MS = 600;
// כמה זמן אחרי בקשת גרירה מתעלמים מדיווחי מצב. ‎onSeek‎ אמור לסגור את
// החלון מוקדם מזה; זו רק התקרה.
const SEEK_GRACE_MS = 4000;

// ── שידור חי ─────────────────────────────────────────────────────────────────
// דווח: אותו קישור מתנגן ב-VLC תוך ~10 שניות, באפליקציה לוקח "נצח", ויש ערוצים
// שלא עולים בכלל. הקישור תקין — ההבדל הוא בנגן:
//
//  1. type: ExoPlayer מסיק פורמט מסיומת הכתובת. כתובות ה-relay לא תמיד נגמרות
//     ב-.m3u8, ואז הוא מנסה לנגן playlist כקובץ רגיל ונכשל. בנגן הטלוויזיה זה
//     כבר מתוקן (type מפורש); בנגן הטלפון זה חסר, ומשם הנפילה ל-WebView עם
//     timeout של 35 שניות × 4 ניסיונות — ה"נצח".
//  2. User-Agent: ספקי IPTV רבים מגיבים לאט, או חוסמים, לכל מה שאינו נגן
//     מוכר. VLC מזדהה בשמו וכך עובר; ExoPlayer מזדהה כ-Android גנרי.
//  3. באפר התחלתי: ברירת המחדל מחכה 2.5 שניות של וידאו לפני שמתחילים, ו-5 אחרי
//     כל עצירה. לשידור חי מספיק פחות, והניגון מתחיל מוקדם יותר.
// [PROVEN_LIVE_BUFFER] אותה תצורת באפר של הנגן העצמאי שעובד חלק על
// S25 Ultra: מאגר עמוק (50ש) שסופג גמגומי רשת/מקטעים במקום להיתקע
// על כל אחד מהם. הבאפר הרדוד הקודם (8/30) הפך כל איחור מקטע לעצירה.
const LIVE_BUFFER = {
  minBufferMs: 50000,
  maxBufferMs: 50000,
  bufferForPlaybackMs: 2500,
  bufferForPlaybackAfterRebufferMs: 5000,
};
// [VOD_BUFFER_EXPLICIT] סרטים קיבלו עד כה ברירות מחדל של הספרייה,
// שלא נבחרו לאף אחד מהמקרים שלנו: קובץ גדול מפרוקסי איטי, וגרירה
// למקום שטרם ירד. מאגר עמוק + התחלה מהירה אחרי גרירה/באפר.
const VOD_BUFFER = {
  // ב-2x הבאפר מתרוקן כפול מהר: 15/1.5 גרמו לקפיאת-באפר חוזרת
  // בכל מעבר למהירות כפולה. עמוק יותר, כמו הלייב המוכח.
  minBufferMs: 30000,
  maxBufferMs: 60000,
  bufferForPlaybackMs: 2500,
  bufferForPlaybackAfterRebufferMs: 5000,
};
// קישורים שהם בבירור לא HLS (מכולה/זרם ישיר) — לא כופים עליהם type=m3u8.

const fmt = s => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = s % 60;
  const p = n => (n < 10 ? '0' + n : String(n));
  return h > 0 ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`;
};

// [RNV_PREFIXES_EVERY_CODE_WITH_2] משפחת השגיאה לפי השם, כשאין מספר.
// לא כל הקודים — רק מה שצריך כדי לדעת אם זו תקלה חולפת.
const ERR_BY_NAME = {
  TIMEOUT: 1003,
  IO_UNSPECIFIED: 2000,
  IO_NETWORK_CONNECTION_FAILED: 2001,
  IO_NETWORK_CONNECTION_TIMEOUT: 2002,
  IO_INVALID_HTTP_CONTENT_TYPE: 2003,
  IO_BAD_HTTP_STATUS: 2004,
  IO_FILE_NOT_FOUND: 2005,
  IO_NO_PERMISSION: 2006,
  IO_CLEARTEXT_NOT_PERMITTED: 2007,
  IO_READ_POSITION_OUT_OF_RANGE: 2008,
};

export default function NativePlayer({
  src,
  title,
  subtitle,
  // לתמונה בהתראה ובמסך הנעילה. ה-WebView כבר עשה את זה דרך
  // navigator.mediaSession; הנגן הנייטיב לא קיבל את הכתובת בכלל.
  poster = '',
  startTime = 0,
  hasNext = false,
  nextLabel = '',
  onClose,
  onProgress,
  onEnd,
  onError,
  onNoAudio,
  onNoVideo,
  onNext,
  onPlayingChange,
  onControlsChange,
  onFullscreen,
  // האורך האמיתי של הסרט, כפי שהשרת קרא אותו מהקובץ. בהמרה זורמת
  // (/vt) הרשימה גדלה תוך כדי, ולכן הנגן לבדו מכיר רק את מה שכבר הומר
  // ומראה אורך שמטפס בכמה שניות כל פעם. כשיש מספר אמיתי הוא מנצח.
  knownDuration = 0,
  // שידור חי: בלי סרגל התקדמות/דילוג, עם באפר קצר וזיהוי HLS מפורש.
  isLive = false,
  debug = false,
  // [SESSION_OWNS_RATE_PAUSED] מהירות ומצב השהיה שייכים למסך, לא
  // למופע הנגן: החלפת מסלול בונה רכיב חדש, ובלי זה 1.5x חוזר ל-1
  // וסרט מושהה מתחיל לנגן מעצמו אחרי כל מעבר.
  initialRate = 1,
  initialPaused = false,
  onRateChange,
}) {
  const ref = useRef(null);
  // ניסיון חוזר אחד אוטומטי לפני שמדווחים כשלון — פנייה ראשונה לערוץ "ישן"
  // מעירה את ה-relay, והשנייה כבר מהירה. מחליפים key כדי שה-Video ייבנה מחדש.
  const [retryKey, setRetryKey] = useState(0);

  // [transientError] ניסיונות חוזרים על תקלת רשת, והמיקום לחזור אליו.
  //
  // onError נורה גם על דברים חולפים — timeout, חיבור שנקטע, סטטוס HTTP
  // רגעי — וכשמזרימים מטלגרם דרך השרת זה קורה באמצע סרטים תקינים. עד כה
  // כל שגיאה כזו נחשבה "הקובץ אינו ניתן לפענוח" והפעילה החלפת מפענח.
  const ioRetries = useRef(0);
  const lastErrPos = useRef(0);
  const resumeFromRef = useRef(0);
  const MAX_IO_RETRIES = 3;

  // קוד השגיאה של ExoPlayer מגיע לפעמים כמספר ולפעמים בתוך המחרוזת;
  // נלקח הראשון שנמצא.
  const errCode = e => {
    const x = (e && (e.error || e)) || {};
    // [RNV_PREFIXES_EVERY_CODE_WITH_2] הקוד שמגיע אינו הקוד של media3.
    //
    // ‎ReactExoplayerView.onPlayerError‎ (react-native-video 6.4.5, שורה
    // 1723) בונה אותו כך, בלי תנאי, לכל שגיאה שהיא:
    //
    //     String errorCode = "2" + e.errorCode;
    //
    // כלומר timeout (‎1003‎) מגיע כ-‎"21003"‎, תקלת רשת (‎2001‎) כ-‎"22001"‎,
    // ו"מכולה לא נתמכת" (‎3003‎) כ-‎"23003"‎ — וזה בדיוק מה שהצופה ראה
    // בהודעה: ‎23003) ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED‎.
    //
    // התוצאה: ‎isTransient‎ שמחפש ‎2000..2999‎ לא התאים **לאף שגיאה**,
    // כולל שגיאות רשת אמיתיות. כל סדרת הניסיונות החוזרים הייתה קוד מת,
    // וכל גמגום רשת באמצע סרט תקין קפץ ישר להחלפת מסלול — "מתנגן,
    // ופתאום האפליקציה טוענת אותו מחדש".
    //
    // שם השגיאה הוא המקור האמין: ‎getErrorCodeName‎ מחזיר את הקבוע של
    // media3 עצמו, ולכן הוא נקרא ראשון. המספר הוא גיבוי, עם קילוף
    // הקידומת כשהוא חמש ספרות שמתחילות ב-2.
    const name = String(x.errorString || x.errorException || '');
    const byName = name.match(/ERROR_CODE_([A-Z0-9_]+)/);
    const raw = String(x.errorCode == null ? '' : x.errorCode).trim();
    const five = raw.match(/^2([1-5]\d{3})$/);
    const n = Number(five ? five[1] : raw);
    if (!Number.isNaN(n) && n > 0 && n < 10000) return n;
    if (byName) return ERR_BY_NAME[byName[1]] || 0;
    const m = name.match(/\b([1-5]\d{3})\b/);
    return m ? Number(m[1]) : 0;
  };


  // 2xxx הוא משפחת הקלט/פלט של ExoPlayer — רשת, timeout, סטטוס HTTP —
  // ו-1003 הוא timeout כללי. 3xxx (ניתוח מכולה) ו-4xxx (מפענח) הם כשל
  // אמיתי בקובץ, ורק הם מצדיקים החלפת מסלול.
  // ‎2003‎ (סוג תוכן שגוי) ו-‎2007‎ (cleartext) אינם חולפים — אותה בקשה
  // תיכשל שוב בדיוק אותו דבר, והניסיון החוזר רק מוסיף המתנה.
  const HARD_IO = [2003, 2006, 2007];
  // ── [A_404_NEVER_HEALS] סטטוס ה-HTTP שבתוך הודעת השגיאה ───────────────
  //
  // ‎2004‎ הוא ‎IO_BAD_HTTP_STATUS‎, והוא מכסה גם ‎404‎ וגם ‎503‎ — שני
  // דברים הפוכים. ‎503‎ יחלוף; ‎404‎ לא יחלוף לעולם, וניסיון חוזר עליו
  // הוא שלוש המתנות מיותרות מול הצופה. ‎ExoPlayer‎ כותב את המספר בתוך
  // ‎InvalidResponseCodeException: Response code: NNN‎, ומשם לוקחים אותו.
  // ‎408‎ (timeout) ו-‎429‎ (יותר מדי בקשות) הם 4xx שכן חולפים.
  const httpStatus = e => {
    const x = (e && (e.error || e)) || {};
    const m = String(x.errorString || x.errorException || '')
      .match(/Response code:\s*(\d{3})/i);
    return m ? Number(m[1]) : 0;
  };
  const isTransient = (code, e) => {
    // [BEHIND_LIVE_WINDOW_REPLAYS] 1002 = החלון החי זז מתחת לנגן.
    // זו לא תקלת קובץ: בנייה מחדש על אותה כתובת נוחתת בקצה החי.
    if (code === 1002) return true;
    if (!(code === 1003 || (code >= 2000 && code < 3000))) return false;
    if (HARD_IO.indexOf(code) >= 0) return false;
    const st = httpStatus(e);
    if (st >= 400 && st < 500 && st !== 408 && st !== 429) return false;
    return true;
  };
  const liveRetried = useRef(false);
  // כשהניגון הישיר נכשל, עוברים פעם אחת למסלול ההמרה בשרת.
  const [vtSrc, setVtSrc] = useState(null);
  // הדרך הנוכחית מתוך streamVariants (progressive מול HLS). מתקדמת
  // בכשל, ומתאפסת כשהכתובת מתחלפת.
  const [srcVariant, setSrcVariant] = useState(0);
  const [paused, setPaused] = useState(!!initialPaused);
  const [ready, setReady] = useState(false);

  // ── [MID_PLAY_SPINNER] גלגל טעינה גם באמצע הסרט ─────────────────────
  //
  // דווח: "אם אני מעביר קצת אז זה טוען את התוכן, זה כאילו עושה גלגל
  // טעינה — אצלנו זה לא מראה את גלגל הטעינה, זה לא מראה כלום".
  //
  // נכון. ‎ready‎ נדלק פעם אחת ב-‎onLoad‎ ומכאן והלאה הוא דולק עד שגיאה,
  // ולכן כל המתנה שאחרי הפתיחה — גרירה למקום שעוד לא ירד, דילוג ±10 אל
  // מחוץ למאגר, או רשת שנחלשה באמצע — נראתה כמו תמונה קפואה בלי שום
  // חיווי, ובלי שום דרך לדעת אם הנגן עובד או נתקע.
  //
  // ‎react-native-video 6.4.5‎ חושף בדיוק את האירוע החסר:
  //   node_modules/react-native-video/src/types/events.ts:240
  //     onBuffer?: (e: OnBufferData) => void; //Android, iOS
  //   node_modules/react-native-video/src/specs/VideoNativeComponent.ts:165
  //     export type OnBufferData = Readonly<{isBuffering: boolean}>;
  //
  // ההשהיה: ExoPlayer נכנס ל-BUFFERING ויוצא ממנו גם על גמגום של חלק
  // שנייה בנגינה רגילה. בלי השהיה הגלגל היה מהבהב לאורך כל הסרט, וזה
  // גרוע מכלום. לכן הוא נדלק רק אחרי ‎BUF_DELAY_MS‎ של המתנה רצופה —
  // והכיבוי מיידי, כי ברגע שיש תמונה אין מה לחכות.
  const [buffering, setBuffering] = useState(false);
  const bufTimer = useRef(null);
  const markBuffering = useCallback(on => {
    if (bufTimer.current) { clearTimeout(bufTimer.current); bufTimer.current = null; }
    if (!on) { setBuffering(false); return; }
    bufTimer.current = setTimeout(() => setBuffering(true),
      isLiveRef.current ? LIVE_BUF_DELAY_MS : BUF_DELAY_MS);
  }, []);
  useEffect(() => () => {
    if (bufTimer.current) clearTimeout(bufTimer.current);
  }, []);

  // ── [SYSTEM_OWNS_PLAYBACK_TOO] המערכת עוצרת, והנגן צריך לדעת ───────────
  //
  // דווח: "לטלפון יש כפתורים משלו (חלון צף, התראה, אוזניות), והאפליקציה
  // צריכה לשתף איתו את מצב הניגון — מתי מופעל ומתי לא. כרגע היא לא עושה
  // את זה."
  //
  // נכון, והכיוון שהיה חסר הוא דווקא הכיוון הנכנס. ‎showNotificationControls‎
  // כבר נותן למערכת לעצור את ExoPlayer מההתראה, מהאוזניות ומהחלון הצף —
  // אבל ‎paused‎ כאן הוא מצב של React, ואף אחד לא עדכן אותו. התוצאה:
  // ExoPlayer עצור, הממשק שלנו בטוח שהוא מנגן, ולחיצה על ▶ מנסה לשים
  // ‎paused=false‎ על ערך שכבר ‎false‎ — ה-prop לא משתנה, שום דבר לא קורה,
  // והסרט פשוט לא ממשיך.
  //
  // ‎onPlaybackStateChanged‎ הוא האירוע שסוגר את הפער. מקורו ב-ExoPlayer
  // עצמו:
  //   node_modules/.../ReactExoplayerView.java:1708  onIsPlayingChanged
  //     → eventEmitter.onVideoPlaybackStateChanged.invoke(isPlaying, isSeeking)
  // ולכן הוא נורה על **כל** שינוי אמיתי, מאיפה שלא יגיע.
  //
  // שתי מלכודות, ושתיהן מטופלות:
  //   1. ‎isPlaying=false‎ מגיע גם בהמתנה לנתונים ובגרירה. לכן עצירה
  //      נספרת רק אחרי ‎PLAY_SYNC_MS‎ שבהם הנגן לא ממתין ולא גורר.
  //   2. ההמתנה נמדדת מול ‎bufferingRef‎ ולא מול ‎buffering‎: האחרון מושהה
  //      ב-BUF_DELAY_MS בכוונה (ראה [MID_PLAY_SPINNER]) והיה מאחר לכאן.
  const bufferingRef = useRef(false);
  const isLiveRef = useRef(isLive);
  isLiveRef.current = isLive;
  const seekingRef = useRef(false);
  const seekClear = useRef(null);
  const pauseCheck = useRef(null);
  const markSeeking = useCallback(() => {
    seekingRef.current = true;
    if (seekClear.current) clearTimeout(seekClear.current);
    // רשת נפילה: ‎onSeek‎ לא מגיע כשהגרירה יצאה אל מחוץ למה שירד, ובלי
    // התקרה הזאת הסנכרון היה נשאר כבוי עד סוף הסרט.
    seekClear.current = setTimeout(() => { seekingRef.current = false; }, SEEK_GRACE_MS);
  }, []);
  useEffect(() => () => {
    if (seekClear.current) clearTimeout(seekClear.current);
    if (pauseCheck.current) clearTimeout(pauseCheck.current);
  }, []);

  // ── [NO_VISIBLE_DROP_TO_ZERO] הסרגל לא מראה 0:00 כשהוא לא שם ─────────
  //
  // דווח: "הפעלתי משהו ואז זה חזר לאפס, טען עוד כמה שניות, וחזר בחזרה
  // לדקה שהייתי בה". המעבר חזרה למקום הוא [HANDOVER_KEEPS_THE_PLACE]
  // ועובד — אבל כל החלפת מסלול בונה ‎<Video>‎ חדש, וה-‎seek‎ קורה רק
  // ב-‎onLoad‎. בין השניים הסרגל הראה 0:00, וזה נראה כאילו הסרט אבד.
  //
  // ‎startTime‎ הוא המקום שאליו הנגן בדרך, ולכן זו נקודת הפתיחה הנכונה
  // להצגה. ‎onProgress‎ מתקן אותה תוך חצי שנייה אם משהו בכל זאת שונה.
  // (‎startPosition‎ הנייטיבי של react-native-video לא היה עוזר כאן:
  // ‎Source.kt‎ קורא אותו אבל ‎ReactExoplayerView‎ בגרסה 6.4.5 לא משתמש
  // בו בכלל — נבדק.)
  const [pos, setPos] = useState(startTime || 0);
  const [dur, setDur] = useState(0);
  const [shown, setShown] = useState(true);
  const [barW, setBarW] = useState(1);
  const [diag, setDiag] = useState(debug ? 'פותח את הקובץ…' : '');
  // ── [PLAYER_DIAG] חותמת זמן על כל שורה ─────────────────────────────────
  //
  // "זה נפעל אחרי 20 שניות אחרי שכמה נגנים נשברים" — השאלה היא איפה
  // נבלעות 20 השניות, ושורות בלי זמן לא עונות עליה. עם ‎+Ns‎ לפני כל
  // שורה, צילום מסך אחד מראה את כל ציר הזמן: מתי המקור נמסר, מתי
  // ExoPlayer דיווח ‎onLoad‎, כמה זמן ישב כל שומר-זמן, ומה נכשל בדרך.
  const t0 = useRef(Date.now());
  const note = useCallback(line => {
    if (!debug) return;
    const dt = ((Date.now() - t0.current) / 1000).toFixed(1);
    setDiag(d => `${d}\n+${dt}ש ${line}`);
  }, [debug]);
  // בזמן גרירה לא נותנים ל-onProgress לדרוס את המיקום שהאצבע קובעת,
  // אחרת הנקודה קופצת אחורה כל שלוש שניות תוך כדי הגרירה.
  const dragging = useRef(false);
  const hideTimer = useRef(null);
  const posRef = useRef(startTime || 0);  // [NO_VISIBLE_DROP_TO_ZERO]
  const durRef = useRef(0);
  const barWRef = useRef(1);
  // [PENDING_SEEK_ARBITRATION] יעד דילוג שטרם אושר על ידי הנגן.
  // onProgress שלפני נחיתת הדילוג מדווח את המיקום הישן; בלי הבוררות
  // הזאת הסרגל קופץ אחורה ואז קדימה, ולחיצות ±10 מהירות נסוגות
  // (השנייה מחושבת מהמיקום הישן שהטיק החזיר).
  const pendingSeekRef = useRef(null);   // {target, at}
  const previewRef = useRef(null);       // מיקום גרירה נוכחי
  const seekableRef = useRef(0);         // קצה שניתן לדלג אליו בפועל
  const everReadyRef = useRef(false);
  const lastEndRef = useRef(0);
  const verifySeekRef = useRef(null);
  // [TRACK_DIAGNOSIS_WAITS] ראה onLoad: דגלי selected ב-onLoad
  // אינם אמינים, ולכן האבחנה מחכה לאירועי הרצועות העדכניים.
  const latestAudioRef = useRef(null);
  const latestVideoRef = useRef(null);
  const trackDiagTimerRef = useRef(null);
  const endStreakRef = useRef(0);
  const lastErrAtRef = useRef(0);
  const heldEndRef = useRef(0);

  // ── הפקדים נשארים כשמושהה ──────────────────────────────────────────
  // תלונה חוזרת על נגני וידאו: הפקדים נעלמים "ברגע הלא נכון". הרגע הלא
  // נכון הוא בדיוק כשעוצרים — אז רוצים לקרוא את השם, לגרור, או למצוא
  // את הכפתור הבא, והם נעלמים אחרי 3.5 שניות ומחייבים עוד הקשה.
  // השהיה היא כוונה מפורשת להסתכל על המסך; הסתרה אוטומטית שייכת לניגון.
  const pausedRef = useRef(!!initialPaused);
  const poke = useCallback(() => {
    setShown(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (pausedRef.current) return;
    hideTimer.current = setTimeout(() => setShown(false), HIDE_AFTER);
  }, []);

  useEffect(() => {
    poke();
    return () => { if (hideTimer.current) clearTimeout(hideTimer.current); };
  }, [poke]);

  useEffect(() => { onPlayingChange && onPlayingChange(!paused); }, [paused, onPlayingChange]);

  // ── [CAST_BUTTON_FOLLOWS_THE_CONTROLS] ────────────────────────────────
  //
  // דווח, עם עיגול אדום סביב הפינה הימנית-עליונה: "למה זה נשאר שאני
  // באמצע הסרט? זה אמור להיות ביחד עם הנגנים".
  //
  // כפתור השידור-לטלוויזיה (CastLayer) הוא רכיב נייטיב שיושב **מעל**
  // הנגן, ולכן הוא לא נעלם עם סרגל הפקדים מעצמו — המסך מחזיק בשבילו דגל
  // נפרד, ‎ctrlsVisible‎. את הדגל הזה דיווח רק נגן ה-WebView (הודעת
  // ‎ctrls‎ שבדף). הנגן הנייטיבי — כלומר **המסלול הרגיל של סרטים בטלפון**
  // — לא דיווח מעולם, ולכן הדגל נשאר על ערך ההתחלה שלו, true, לנצח:
  // הפקדים נמוגים אחרי ארבע שניות והכפתור נשאר תלוי באוויר על הסרט.
  //
  // ‎!inPip‎ נכנס כאן ולא רק ב-render של המסך, כדי שהשניים לא יוכלו
  // להיפרד: בחלון צף אין פקדים, ולכן אין גם כפתור שידור.
  useEffect(() => {
    onControlsChange && onControlsChange(shown && !inPip);
  }, [shown, inPip, onControlsChange]);

  // מעבר השהיה/ניגון משנה את כלל ההסתרה — מרעננים אותו מיד: עצירה
  // מבטלת טיימר שכבר רץ, והמשך מתחיל אותו מחדש.
  useEffect(() => {
    pausedRef.current = paused;
    poke();
  }, [paused, poke]);

  useEffect(() => {
    if (!debug) return;
    const t = setTimeout(() => {
      // [LINKS_NEVER_REACH_THE_SCREEN] פה ישבה הכתובת המלאה, 120 תווים
      // ראשונים — כלומר המארח והנתיב. טביעת אצבע עונה על אותה שאלה
      // ("איזה מסלול נתקע") בלי למסור קישור עובד למי שמצלם מסך.
      setDiag(d => (d.startsWith('פותח')
        ? 'לא נפתח תוך 15 שניות.\n' + srcTag(src) : d));
    }, 15000);
    return () => clearTimeout(t);
  }, [debug, src]);

  const seekTo = t => {
    // [SEEK_CLAMP_SEEKABLE] הגבול הוא מה שקיים בפועל (seekable), לא
    // האורך המוצג: בהמרה חיה (/vt) האורך המלא ידוע מהשרת אבל המקטעים
    // של סוף הסרט עוד לא קיימים, ודילוג לשם הוא באפר אינסופי. וגם
    // לא נוחתים על האורך עצמו — שם onEnd סוגר/מקדם פרק.
    const dur = durRef.current || 0;
    const seekable = seekableRef.current > 0 ? seekableRef.current : dur;
    const cap = seekable > 0 ? Math.max(0, Math.min(dur || seekable, seekable) - 2) : t;
    const v = Math.max(0, Math.min(t, cap));
    posRef.current = v;
    setPos(v);
    pendingSeekRef.current = {target: v, at: Date.now()};
    markSeeking();   // [SYSTEM_OWNS_PLAYBACK_TOO]
    try { ref.current && ref.current.seek(v); } catch (_) {}
  };

  // ── חיווי הדילוג ±10 ─────────────────────────────────────────────────────
  //
  // עד כה בנגן הזה לא היה שום חיווי בכלל: לוחצים, הסרט קופץ, וזה הכול.
  // בנגן ה-WebView היה ריבוע עם "▶▶" ו-"+10 שניות" — בדיוק מה שנראה
  // זול. שני הנגנים מקבלים עכשיו אותו חיווי: דיסקית עגולה שקופה בצד שאליו
  // דילגנו, עם אותו אייקון חץ-מעגלי שעל הכפתור שנלחץ.
  // Animated.Value אחד נשלט דרך useRef, כדי שלא ייבנה מחדש בכל ציור.
  const [skipSide, setSkipSide] = useState(0);   // ‎-1 אחורה, 1 קדימה, 0 כבוי
  const skipAnim = useRef(new Animated.Value(0)).current;
  const skipTimer = useRef(null);

  const flashSkip = useCallback(dir => {
    setSkipSide(dir);
    skipAnim.setValue(0);
    Animated.timing(skipAnim, {
      toValue: 1, duration: 620, easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    if (skipTimer.current) clearTimeout(skipTimer.current);
    skipTimer.current = setTimeout(() => setSkipSide(0), 620);
  }, [skipAnim]);

  useEffect(() => () => { if (skipTimer.current) clearTimeout(skipTimer.current); }, []);

  const skip = d => {
    const base = (pendingSeekRef.current && pendingSeekRef.current.target)
      ?? previewRef.current ?? posRef.current;
    seekTo(base + d); flashSkip(d > 0 ? 1 : -1); poke();
  };

  // ── [PIP_NEEDS_REAL_BUTTONS] הכפתורים של החלון הצף מגיעים לכאן ─────────
  //
  // אין כאן ‎poke()‎ וגם לא ‎flashSkip‎: בחלון צף אין מה להבהב, והפקדים
  // שלנו ממילא לא מוצגים שם. רק הפעולה עצמה.
  //
  // הפניות דרך ref-ים ולא דרך ה-state: המאזין נרשם פעם אחת, וסגירה על
  // ‎paused‎ הייתה קופאת על הערך של הציור הראשון — כלומר כפתור ההשהיה היה
  // עובד פעם אחת ואז נתקע.
  const skipRef = useRef(skip);
  skipRef.current = skip;
  // ── [PIP_HIDES_OUR_CONTROLS] בחלון צף מציגים וידאו בלבד ──────────────
  //
  // דווח: "בסרטים זה נגן בתוך נגן בתוך נגן בחלון צף".
  //
  // החלון הצף מקטין את ה-Activity כולה, ולכן גם הסרגל העליון, גם סרגל
  // הגרירה, גם ±10 וגם הגלגל נדחסו לתוכו — ומעליהם המערכת ציירה את
  // הכפתורים האמיתיים שלה. שלוש שכבות פקדים בחלון זעיר, ואף אחת מהשכבות
  // שלנו אינה לחיצה שם בכלל (ראה [PIP_NEEDS_REAL_BUTTONS]).
  //
  // עכשיו כל מה שמצויר בחלון הצף הוא הווידאו. הפקדים חוזרים ברגע שחוזרים
  // למסך מלא. ‎<Video>‎ נשאר הילד הראשון באותו מקום בדיוק, ולכן ההסתרה
  // אינה מקימה נגן חדש והניגון ממשיך רצוף.
  const [inPip, setInPip] = useState(false);
  useEffect(() => onPipMode(setInPip), []);

  useEffect(() => onPipControl(control => {
    if (control === PIP_BACK) { skipRef.current(-10); return; }
    if (control === PIP_FWD) { skipRef.current(10); return; }
    if (control !== PIP_TOGGLE) return;
    const next = !pausedRef.current;
    setPaused(next);
    try {
      if (next) ref.current && ref.current.pause();
      else ref.current && ref.current.resume();
    } catch (_) {}
  }), []);

  useEffect(() => { setSrcVariant(0); markBuffering(false); }, [src, vtSrc, markBuffering]);

  // סרגל ההתקדמות. PanResponder ולא Slider חיצוני — אין ספריית slider
  // בפרויקט, והוספת תלות בשביל פס אחד לא מוצדקת.
  //
  // ── [SEEK_WITHOUT_DURATION] למה כל נגיעה בפס החזירה לאפס ───────────────
  //
  // דוד: "סרט רגיל mp4 במקור פתאום עושה לי בעיות, אני מעביר קצת וחוזר
  // לי לאפס".
  //
  // זה לא היה הקובץ ולא הרשת. שלושת המטפלים חישבו את היעד כ-
  // ‎f * (durRef.current || 0)‎ — וכשהאורך אינו ידוע ‎durRef.current‎ הוא
  // **0**, ולכן כל ערך של ‎f‎ נותן 0. כלומר גרירה לאמצע, גרירה לסוף,
  // ואפילו הקשה בודדת על הפס (‎onStartShouldSetPanResponder‎ החזיר תמיד
  // true) — כולן ‎seekTo(0)‎. הסרט קפץ להתחלה, וזה נראה בדיוק כמו נגן
  // שבור.
  //
  // ומתי האורך אינו ידוע: תמיד בשניות שלפני ‎onLoad‎, וברציפות בכל זרם
  // שמוגש בלי אורך — קובץ פרוגרסיבי בלי ‎Content-Length‎, המרה חיה
  // (‎/vt‎) שהפלייליסט שלה גדל תוך כדי, או פריט ש-‎/vodinfo‎ עוד לא ענה
  // עליו (חמש שניות, ולפעמים נכשל). מכאן ה"פתאום": אותו סרט בדיוק
  // מתנהג אחרת לפי מה שהשרת הספיק להחזיר.
  //
  // נגן ה-WebView שבאותו מסך **כבר** מוגן מזה: ‎doSeek‎ שם פותח ב-
  // ‎var dur=usableDur(vid); if(!dur)return;‎ (חפש ‎usableDur‎
  // ב-PlayerScreen). רק הנגן הנייטיבי נשאר בלי הבדיקה הזאת, ולכן
  // התקלה הופיעה בנגן אחד ולא בשני — על אותו קובץ.
  //
  // התיקון: בלי אורך אין גרירה בכלל. לא נתפסת המחווה, לא זזה הנקודה,
  // ולא נשלחת בקשת דילוג. הדילוגים של ±10 ממשיכים לעבוד כרגיל — הם
  // יחסיים למיקום הנוכחי ולא לאורך, ולכן מעולם לא היו תלויים בו.
  const pan = useRef(
    PanResponder.create({
      // המחווה לא נתפסת בכלל בלי אורך — כך גם הקשה בודדת על הפס אינה
      // דילוג, והמגע עובר הלאה במקום להיבלע.
      onStartShouldSetPanResponder: () => durRef.current > 0,
      onMoveShouldSetPanResponder: () => durRef.current > 0,
      onPanResponderGrant: e => {
        const at = seekTargetFor(e.nativeEvent.locationX, barWRef.current, durRef.current);
        if (at == null) return;
        dragging.current = true;
        previewRef.current = at;
        setPos(at);
      },
      onPanResponderMove: e => {
        const at = seekTargetFor(e.nativeEvent.locationX, barWRef.current, durRef.current);
        if (at == null) return;
        previewRef.current = at;
        setPos(at);
      },
      onPanResponderRelease: e => {
        dragging.current = false;
        previewRef.current = null;
        const at = seekTargetFor(e.nativeEvent.locationX, barWRef.current, durRef.current);
        if (at == null) return;
        seekTo(at);
        poke();
      },
      onPanResponderTerminate: () => {
        // [DRAG_CANCEL_RESTORES] ביטול גרירה מחזיר את התצוגה למיקום
        // המאושר מיד, לא בטיק ההתקדמות הבא.
        dragging.current = false;
        previewRef.current = null;
        setPos(posRef.current);
      },
    }),
  ).current;

  // מהירות הפעלה. rate היא הבחירה של הצופה; held היא הזמנית של הלחיצה
  // הארוכה, ולכן שחרור האצבע חוזר בדיוק לבחירה ולא ל-1.
  const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  const [rate, setRate] = useState(initialRate || 1);
  useEffect(() => {
    // [RATE_KEEPS_THE_PLACE] החלפת מהירות היא קריאת נגן טהורה, אבל
    // אם המפענח נופל ב-2x והנגן נבנה מחדש, הוא חייב לחזור לכאן —
    // לא להתחלת הסרט. מצלמים את המיקום לפני שהמהירות משתנה.
    if (!isLive && posRef.current > 1) resumeFromRef.current = posRef.current;
    onRateChange && onRateChange(rate);
  }, [rate, onRateChange, isLive]);
  const [held, setHeld] = useState(false);
  const [rateSheet, setRateSheet] = useState(false);
  const effRate = held ? 2 : rate;

  // מסך מלא. היה קיים רק בנגן ה-WebView (#fsbtn), ומשעבר הנייטיב להיות
  // הנגן הראשי הכפתור נעלם למשתמש. אותו מסלול בדיוק: StatusBar + כיוון
  // מסך, דרך PipModule שב-PlayerScreen. בטלוויזיה אין כפתור — המסך שם
  // מלא ולרוחב ממילא, וכפיית כיוון משנה את גודל החלון ומקלקלת פריסה.
  const [fs, setFs] = useState(false);
  const toggleFs = () => {
    const next = !fs;
    setFs(next);
    poke();
    onFullscreen && onFullscreen(next);
  };

  // ── שידור חי: שומר-זמן נגד ספינר נצחי ──────────────────────────────────
  //
  // שרשרת הנפילה-אחורה שלנו (VLC → ExoPlayer → WebView) נדרכת רק על onError,
  // ו-ExoPlayer לא תמיד זורק אותה: בקשה שלא נענית, או זרם שה-extractor זורק
  // ממנו את הווידאו, משאירים אותו ב-BUFFERING בלי שום אירוע. אז לא נורה
  // onLoad, לא נורה onError, והצופה רואה ספינר עד שהוא סוגר את האפליקציה.
  //
  // טלאי ה-timeouts (scripts/exoplayer-http-timeouts.sh) מטפל בסיבה הנפוצה,
  // אבל הוא לא יכול לכסות כל מקרה — ולכן גם שעון עצר כאן: אם לא התחילה
  // נגינה, בונים את הנגן מחדש פעם אחת, ואם גם זה לא עזר מדווחים כשל כדי
  // שהמסך יעבור לנגן הבא. אף מסלול לא נגמר בהמתנה אינסופית.
  // ── [VOD_WATCHDOG] ושומר-הזמן הזה שייך גם לסרטים ──────────────────────
  //
  // ההערה שלמעלה מתארת את הכשל במדויק — "משאירים אותו ב-BUFFERING בלי
  // שום אירוע... והצופה רואה ספינר עד שהוא סוגר את האפליקציה" — אבל
  // התנאי היה ‎if (!isLive || ready) return;‎, כלומר השומר כובה בדיוק
  // בווידאו לפי דרישה.
  //
  // דווח, עם צילום מסך: ‎0:00 / 0:00‎, ספינר, ושום דבר לא קורה. "תקוע
  // ככה". זה הכשל הזה, והשומר שנבנה בשבילו לא רץ שם.
  //
  // ── [ONE_VOD_CLOCK] 50 שניות על שני ניסיונות זהים ────────────────────
  //
  // דוד שלח הקלטת מסך של "איש זאב בלילה צבע", ואפשר למדוד ממנה בדיוק:
  //
  //     +0.0ש   הנגן נפתח, "טוען את הסרט…", 0:00 / 0:00
  //     +25.0ש  שומר-הזמן פג → בנייה מחדש, "מנסה שוב…"
  //     +50.0ש  שומר-הזמן פג שוב → "מחליף נגן…" → WebView
  //
  // ואז, באותו טלפון ובאותה רשת, הוא הדביק את אותה כתובת בדיוק
  // בכרום — והיא נפתחה תוך שלוש שניות, עם האורך המלא: 0:00 / 52:37.
  //
  // כלומר הקובץ תקין, השרת תקין, והרשת תקינה. ExoPlayer לבדו לא מצליח
  // לפתוח את הקובץ הזה — ולא מדווח על כך: לא ‎onLoad‎, לא ‎onError‎, רק
  // BUFFERING. (טלאי ה-timeouts כבר מכסה בקשה שנתקעת; כאן הנתונים
  // כן זורמים, הם פשוט לא מביאים את מה שה-extractor מחפש.)
  //
  // מכאן שתי מסקנות, ושתיהן נמדדו ולא שוערו:
  //
  //   1. הניסיון השני מיותר. הוא זהה לראשון — אותה כתובת, אותו נגן,
  //      אותו מצב — ונכשל באותה צורה בדיוק. 25 שניות שאיש לא מקבל
  //      עליהן כלום. זו אותה מסקנה שהגענו אליה בשידור חי ב-1.0.125
  //      ([ONE_CLOCK_NOT_TWO]), ומאותה סיבה.
  //
  //   2. ההמתנה הראשונה ארוכה מדי. היא נקבעה ל-25 "כי סרט מטלגרם
  //      מתחיל לאט" — אבל כרום פתח את אותו סרט מטלגרם בשלוש שניות.
  //      אין שום דבר שמצדיק 25.
  //
  // לכן: שעון אחד, 12 שניות, ואז ישר למנוע הבא — זה שהוכח על המסך
  // שהוא פותח את הקובץ. במקרה של דוד זה הופך 50 שניות ל-12.
  //
  // מה **לא** משתנה: סרט שנפתח כרגיל. ‎ready‎ נדלק ב-‎onLoad‎ והשומר
  // מבוטל, ולכן כל מה שעובד היום עובד בדיוק אותו דבר. השעון הזה נוגע
  // רק למקרה שבו ממילא לא קורה כלום.
  //
  // שידור חי לא נגעתי: שם בנייה מחדש כן עוזרת לפעמים (מקור שמתעורר),
  // ויש לו שרשרת מקורות משלו.
  const LIVE_WAIT_MS = 12000;
  const VOD_WAIT_MS = 12000;
  const [liveMsg, setLiveMsg] = useState('');
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (ready) { setLiveMsg(''); return; }
    // [ONE_VOD_CLOCK] בווידאו לפי דרישה אין ניסיון שני, ולכן אין גם
    // "מנסה שוב…" — המסך אומר מה שבאמת קורה.
    const second = isLive ? liveRetried.current : true;
    setLiveMsg(second && isLive ? 'מנסה שוב…'
                      : isLive ? 'מתחבר לערוץ…' : 'טוען את הסרט…');
    const t = setTimeout(() => {
      if (second) {
        // שידור חי: כבר ניסינו פעם אחת, מוותרים. ווידאו לפי דרישה:
        // מגיעים לכאן בפעם הראשונה בכוונה — ראה [ONE_VOD_CLOCK].
        // מכאן ממשיכים לשרשרת: ‎/vt‎ (המרה בשרת) ואז ה-WebView, במקום
        // ספינר נצחי.
        setLiveMsg('מחליף נגן…');
        note(isLive
          ? `שומר-הזמן פג פעמיים (${LIVE_WAIT_MS}ms) — מוותר`
          : `שומר-הזמן פג (${VOD_WAIT_MS}ms) — עובר למנוע הבא`);
        onErrorRef.current && onErrorRef.current({watchdog: true});
        return;
      }
      liveRetried.current = true;
      note(`שומר-הזמן פג (${LIVE_WAIT_MS}ms) — בונה מחדש`);
      setReady(false);
      setRetryKey(k => k + 1);
    }, isLive ? LIVE_WAIT_MS : (everReadyRef.current ? 25000 : VOD_WAIT_MS));
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive, ready, retryKey]);

  // [RESUME_DECISION_AFTER_LOAD] ההחלטה "להמשיך מ-X" יכולה להגיע
  // אחרי onLoad (הנגן כבר מנגן מאחורי החלון). startTime שמשתנה
  // אחרי ההרכבה הוא הוראת דילוג, לא רק ערך פתיחה.
  const prevStartRef = useRef(startTime || 0);
  useEffect(() => {
    if (isLive) return;
    const at = startTime || 0;
    if (at === prevStartRef.current) return;
    prevStartRef.current = at;
    resumeFromRef.current = at;
    if (everReadyRef.current && Math.abs(at - posRef.current) > 2) seekTo(at);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startTime, isLive]);

  const frac = dur > 0 ? Math.max(0, Math.min(1, pos / dur)) : 0;

  // ── חלון "הפרק הבא" ──────────────────────────────────────────────────────
  //
  // עד כה הכפתור הקטן בסרגל התחתון היה דלוק מהשנייה הראשונה של הפרק ועד
  // סופו, וזה לא מה שהוא אמור להיות. הכרטיס עולה רק בחלון שבאמת מתאים לו
  // — ראה src/utils/nextEpLead.js לחישוב ולמדידות שמאחוריו — ואותו חישוב
  // בדיוק רץ גם בנגן ה-WebView, כדי ששניהם יתנהגו זהה.
  const nearEnd = !isLive && hasNext && dur > 30 && pos > 0 &&
                  (dur - pos) <= nextEpLead(dur);

  const curSrc = vtSrc || src || '';
  // קודם: ‎isLive && !NOT_HLS.test(curSrc)‎ — כלומר כל שידור חי בכתובת
  // בלי סיומת נשלח כ-HLS. ערוץ Xtream (‎/user/pass/id‎) מגיש MPEG-TS
  // גולמי, ה-HlsMediaSource נופל על הבית הראשון, והערוץ לא התנגן בכלל.
  // עכשיו הסוג נגזר ב-src/utils/liveSource.js, עם דרך שנייה בכשל.
  // [STABLE_SOURCE_IDENTITY] אובייקט source חדש בכל render נשלח
  // לנייטיב בכל render (השוואת props רדודה), ושם setSrc קורא
  // clearResumePosition() בכל קריאה — גם כשהכתובת זהה. כלומר כל
  // טיק מיקום מחק את נקודת החזרה של ExoPlayer, וכל אתחול-מחדש
  // אחר כך (שגיאה, החלפת מהירות שמפילה מפענח) חזר להתחלה.
  // זהות יציבה = setSrc נקרא רק כשהמקור באמת משתנה.
  const vidSource = useMemo(() => buildStreamSource(curSrc, srcVariant, {
    isLive,
    extra: {minLoadRetryCount: isLive ? 3 : 6},
  }) || {uri: curSrc, minLoadRetryCount: isLive ? 3 : 6},
  [curSrc, srcVariant, isLive]);
  const vidMetadata = useMemo(() => ({
    title: title || 'ZOVEX',
    subtitle: subtitle || '',
    artist: 'ZOVEX',
    imageUri: poster || undefined,
  }), [title, subtitle, poster]);


  return (
    <View style={styles.wrap}>
      <Video
        // ה-variant בתוך ה-key: ExoPlayer ממשיך עם אותו MediaSource
        // כששולחים לו רק type אחר, ולכן בלעדיו המעבר לא קורה בפועל.
        key={`${retryKey}:${srcVariant}`}
        ref={ref}
        source={vidSource}
        bufferConfig={isLive ? LIVE_BUFFER : VOD_BUFFER}
        minLoadRetryCount={isLive ? 3 : 6}
        style={StyleSheet.absoluteFill}
        controls={false}
        paused={paused}
        rate={effRate}
        resizeMode="contain"
        progressUpdateInterval={isLive ? 1000 : 500}
        // ── הנגן מדווח למערכת מה מתנגן ───────────────────────────────────
        // דווח: "הנגן לא מאוחד, הוא לא משדר לטלפון את הנתונים, הטלפון לא
        // יודע אם מתנגן משהו, לא נותן עצור, לא נותן כלום".
        //
        // זה מה שחסר: התראה עם שם הסרט, פקדי נגן במסך הנעילה, ושליטה
        // מאוזניות ומהרכב. עובד רק יחד עם VideoPlaybackService שהוצהר
        // ב-AndroidManifest — בלעדיו הדגל הזה לא עושה כלום.
        //
        // ── [LIVE_HAS_NO_NOTIFICATION] גם בשידור חי ────────────────────
        // קודם היה כאן ‎!isLive‎, בנימוק "אין אורך ואין קפיצה, והתראה עם
        // סרגל התקדמות ריק מבלבלת". הנימוק לא עמד במבחן: דווח "אני לוחץ
        // עצור זה לא מגיב, אפילו למעלה... יש לי כפתור למעלה אם אני גולל
        // למקום של ה-WiFi — בשידורים חיים אין את זה". כלומר דווקא
        // ההיעדרות היא המבלבלת.
        // media3 לא מצייר סרגל על אורך לא ידוע, ולכן מה שמתקבל בשידור חי
        // הוא בדיוק מה שצריך: שם הערוץ וכפתור הפעל/השהה.
        showNotificationControls
        // מה מוצג בהתראה ובמסך הנעילה. בלי זה ההתראה מראה את שם החבילה.
        metadata={vidMetadata}
        // ממשיך להשמיע כשיוצאים מהאפליקציה או מכבים את המסך. בלי זה
        // ההתראה מופיעה ונעצרת ברגע שהמסך נכבה, וזה גרוע משלא להציג
        // אותה בכלל.
        playInBackground={!isLive}
        // [MID_PLAY_SPINNER] ‎isBuffering‎ הוא האירוע היחיד שמבדיל בין
        // "ממתין לנתונים" לבין "מנגן". ראה ההערה על ‎markBuffering‎.
        onBuffer={({isBuffering}) => {
          // [SYSTEM_OWNS_PLAYBACK_TOO] הדגל הגולמי, בלי ההשהיה של הגלגל.
          bufferingRef.current = !!isBuffering;
          markBuffering(!!isBuffering);
        }}
        onSeek={() => { seekingRef.current = false; }}
        onAudioTracks={e => { latestAudioRef.current = e?.audioTracks || []; }}
        onVideoTracks={e => { latestVideoRef.current = e?.videoTracks || []; }}
        // [SYSTEM_OWNS_PLAYBACK_TOO] ExoPlayer מדווח מה באמת קורה, גם
        // כשההוראה הגיעה מההתראה, מהאוזניות או מהחלון הצף.
        onPlaybackStateChanged={({isPlaying, isSeeking}) => {
          if (isSeeking || seekingRef.current) return;
          if (pauseCheck.current) { clearTimeout(pauseCheck.current); pauseCheck.current = null; }
          if (isPlaying) {
            if (pausedRef.current) setPaused(false);
            return;
          }
          if (pausedRef.current) return;
          pauseCheck.current = setTimeout(() => {
            pauseCheck.current = null;
            if (bufferingRef.current || seekingRef.current) return;
            if (!pausedRef.current) setPaused(true);
          }, PLAY_SYNC_MS);
        }}
        onLoad={d => {
          // [PLAYER_DIAG] הרגע שבו ExoPlayer באמת פתח את הקובץ. ההפרש בינו
          // לבין 0 הוא "כמה זמן לקח להתחיל", והוא הנתון שחסר.
          note(`נפתח · אורך ${Math.round(d?.duration || 0)}ש`);
          setReady(true);
          everReadyRef.current = true;
          markBuffering(false);
          const dd = Number.isFinite(d?.duration) ? d.duration : 0;
          const best = Math.max(dd, knownDuration || 0);
          durRef.current = best;
          if (dd > 0) seekableRef.current = dd;
          setDur(best);
          // ── רצועת קול שקיימת בקובץ ואף אחד לא בחר בה ──────────────────
          //
          // אומת בקוד של react-native-video 6.4.5:
          // getAudioTrackInfo מחזיר **כל** קבוצת רצועה שיש בקובץ, בלי
          // לסנן לפי תמיכה (בשונה מ-getVideoTrackInfo, שמסנן ב-
          // isFormatSupported), ואת selected הוא לוקח מ-
          // player.getCurrentTrackSelections(). ExoPlayer לא בוחר רצועה
          // שאין לה מפענח — ולכן "יש רצועות, אף אחת לא נבחרה" פירושו
          // בדיוק: הקובץ מכיל קול, והמכשיר הזה לא יודע לפענח אותו.
          //
          // זה הכשל השקט: ExoPlayer לא זורק onError על זה. הווידאו מנגן
          // שעתיים בלי קול, ושום מדרגה בסולם הנפילה-אחורה לא נדרכת, כי
          // כולן תלויות בשגיאה. מכאן יורדים ל-/vh, שממיר את הקול בשרת.
          const at = d?.audioTracks || [];
          // [TRACK_DIAGNOSIS_WAITS] בהקלטה של דוד: סרט תקין עם קול
          // mp4a-latm נותב ל-/vh כי ב-onLoad אף רצועה לא סומנה
          // selected, וגם videoTracks היה ריק למרות תמונה על המסך.
          // ב-RNV getAudioTrackInfo קורא selectionArray.get(
          // TRACK_TYPE_AUDIO) — אינדקס לפי סוג רצועה במקום לפי
          // renderer — ולכן הדגל שקרני. אבחנה מיידית עליו שולחת
          // סרטים תקינים למסלול המרה איטי, שנתקע ב-2x.
          // עכשיו מחכים 4 שניות ובודקים את הרשימות העדכניות
          // מאירועי onAudioTracks/onVideoTracks; רק חשד שנשאר
          // גם אז הוא אבחנה.
          if (!isLive && !vtSrc && (onNoAudio || onNoVideo)) {
            if (trackDiagTimerRef.current) {
              clearTimeout(trackDiagTimerRef.current);
            }
            trackDiagTimerRef.current = setTimeout(() => {
              trackDiagTimerRef.current = null;
              const la = latestAudioRef.current || at;
              const lv = latestVideoRef.current || (d?.videoTracks || []);
              if (la.length && !la.some(t => t.selected) && onNoAudio) {
                onNoAudio(posRef.current || startTime || 0,
                          la.map(t => t.type || '?').join(','));
              } else if (!lv.length && la.some(t => t.selected) && onNoVideo) {
                onNoVideo(posRef.current || startTime || 0);
              }
            }, 4000);
          }
          // ── וידאו שקיים בקובץ ואין במכשיר מה שיציג אותו ─────────────────
          //
          // דווח: "יש דברים שכן שומעים אבל לא רואים את הווידאו" — ועל אותו
          // פריט בדיוק, במכשיר אחר, התמונה תקינה. זה לא הקובץ אלא המכשיר.
          //
          // התאום המדויק של הכשל השקט שלמעלה, ומאותה סיבה: ExoPlayer לא
          // בוחר רצועה שאין לה מפענח, ועל רצועת וידאו זה אומר קול בלי
          // תמונה — בלי ‎onError‎, בלי שום אירוע. HEVC על שבב שאין בו, AV1,
          // 10 ביט, 4K על מפענח שמוגבל ל-1080p: כולם נראים ככה.
          //
          // ‎videoTracks‎ הוא רשימה **מסוננת** של מה שהמכשיר יכול להציג
          // (ראה scripts/exoplayer-video-track-support.sh), ולכן רשימה
          // ריקה בזמן שהקול כן מתנגן היא אבחנה ולא ניחוש: בקובץ יש מה
          // לנגן, ובווידאו — לא. מכאן למסלול ההמרה בשרת, אותו ‎/vt‎ שכבר
          // פותר AVI.
          //
          // שידור חי לא נכנס לכאן: שם פרטי הרצועות מגיעים מאוחר ולפעמים
          // בכלל לא, ויש לו שומר-זמן ושרשרת נגנים משלו.
          const vtr = d?.videoTracks || [];
          if (debug) {
            const a = (d?.audioTracks || []).map(
              t => `${t.index}:${t.type || '?'}${t.selected ? '*' : ''}`).join(' ');
            const v = (d?.videoTracks || []).map(
              t => `${t.index}:${t.codecs || '?'}${t.selected ? '*' : ''}`).join(' ');
            // איזה מסלול מנגן עכשיו. בלי זה אי אפשר לדעת אם המעבר להמרה
            // בשרת בכלל קרה, או שאנחנו עדיין על הקובץ המקורי.
            const cur = vtSrc || src || '';
            const route = cur.includes('/vt/') ? 'vt'
                        : cur.includes('/vh/') ? 'vh'
                        : cur.includes('/fs/') ? 'fs' : 'stream';
            setDiag(`[${route}] אודיו[${a || 'אין'}] וידאו[${v || 'אין'}] ${dd > 0 ? Math.round(dd) + 'ש' : 'חי'}`);
          }
          // [transientError] המיקום האמיתי קודם ל-startTime: אחרי ניסיון
          // חוזר באמצע סרט, startTime הוא המיקום מהכניסה למסך ולא מהמקום
          // שבו הצופה נמצא.
          // [EXACT_HANDOVER_POSITION] מיקום הוא ערך, לא שיא: מי שגרר
          // אחורה ל-20:00 לא מוקפץ חזרה ל-60:00 בכל החלפת מסלול.
          // בשידור חי לא מדלגים בכלל — החלון זז.
          const wantAt = resumeFromRef.current > 0
            ? resumeFromRef.current : (startTime || 0);
          if (!isLive && wantAt > 1) {
            seekTo(wantAt);
            // [SEEK_LANDING_VERIFIED] יש מיכלים שבהם seek מיד אחרי
            // onLoad נבלע בשקט והסרט מתחיל מההתחלה. אם הטיק הראשון
            // רחוק מהיעד, מדלגים שוב פעם אחת.
            verifySeekRef.current = {target: wantAt, at: Date.now()};
          }
        }}
        onProgress={p => {
          const reported = p.currentTime || 0;
          if (p.seekableDuration > 0) seekableRef.current = p.seekableDuration;
          // [PENDING_SEEK_ARBITRATION] טיק שצולם לפני נחיתת הדילוג
          // לא דורס את היעד — לא בתצוגה, לא בשמירה, לא בבסיס ±10.
          const pend = pendingSeekRef.current;
          const stale = pend && Math.abs(reported - pend.target) > 1.5
            && Date.now() - pend.at < 4000;
          if (pend && !stale) pendingSeekRef.current = null;
          const verify = verifySeekRef.current;
          if (verify && !isLive) {
            if (Math.abs(reported - verify.target) <= 2) {
              verifySeekRef.current = null;
            } else if (Date.now() - verify.at > 1500) {
              verifySeekRef.current = null;
              seekTo(verify.target);
            }
          }
          if (!dragging.current && !stale) {
            posRef.current = reported;
            // [transientError] נגינה רצופה מאפסת את מונה הניסיונות.
            // גם לפי זמן: בלייב המיקום הוא בתוך חלון זז ולא מתקדם
            // ב-30 שניות לעולם, ולכן התקציב לא התאפס והשגיאה הרביעית
            // בכל ההפעלה החליפה מנוע.
            if (ioRetries.current &&
                ((posRef.current - lastErrPos.current) > 30 ||
                 (lastErrAtRef.current && Date.now() - lastErrAtRef.current > 60000))) {
              ioRetries.current = 0;
            }
            if (!isLive) setPos(posRef.current);
          }
          const d2 = Math.max(durRef.current || 0, knownDuration || 0,
                              isLive ? 0 : (p.seekableDuration || 0));
          if (d2 && d2 !== durRef.current) { durRef.current = d2; setDur(d2); }
          onProgress && onProgress(stale ? pend.target : reported, d2);
        }}
        onEnd={() => {
          // [LIVE_REPLAY_WITHOUT_REMOUNT] ספקי TS סוגרים את תגובת
          // ה-HTTP כל כמה שניות ו-ExoPlayer מדווח ENDED. קודם זה
          // עלה ל-PlayerScreen, שהרכיב את כל NativePlayer מחדש
          // (liveReload ב-key) — פקדים, מצב וספינר מאפס, "בעיטה"
          // כל כמה שניות. עכשיו רק ה-Video נבנה מחדש בתוך אותו
          // רכיב, ready נשאר דלוק, ואין ספינר. הסלמה להורה רק
          // אם הניגון מעולם לא התחיל או שהסיום חוזר מהר מדי.
          if (isLive && everReadyRef.current) {
            const now = Date.now();
            if (now - lastEndRef.current < 2000) {
              endStreakRef.current += 1;
            } else {
              endStreakRef.current = 0;
            }
            lastEndRef.current = now;
            if (endStreakRef.current < 5) {
              setRetryKey(k => k + 1);
              return;
            }
          }
          onEnd && onEnd();
        }}
        onError={e => {
          // [HANDOVER_KEEPS_THE_PLACE] קודם כל — לזכור איפה היינו.
          //
          // כל מסלול התאוששות כאן מחליף ‎key‎ ובונה ‎<Video>‎ מחדש, ואז
          // ‎onLoad‎ קופץ ל-‎Math.max(resumeFromRef, startTime)‎. עד כה רק
          // ענף תקלת הרשת עדכן את ‎resumeFromRef‎, ולכן מעבר ל-‎/vt‎ או
          // החלפת סוג זרם באמצע סרט חזרו ל-‎startTime‎ — כלומר להתחלה.
          // בשידור חי אין לאן לחזור, ושם זה נשאר 0.
          if (!isLive) {
            // [EXACT_HANDOVER_POSITION] לא מקסימום — המיקום הנוכחי.
            resumeFromRef.current = posRef.current || 0;
          }
          // ── [IO_IS_NOT_A_VERDICT_ON_THE_FILE] תקלת רשת קודמת לכול ─────
          //
          // דווח על ערוץ Xtream בזרם ‎MPEG-TS‎ גולמי
          // (‎…/<id>.ts‎): "אחרי כמה שניות זה נתקע וטוען מחדש".
          //
          // הסיבה היא סדר הענפים שהיה כאן. ל-‎.ts‎ יש שתי דרכים ברשימה
          // (progressive, ואז HLS), ולכן ‎srcVariant + 1 < 2‎ היה אמת —
          // והענף הזה רץ **ראשון, על כל שגיאה שהיא**. כלומר גמגום רשת
          // אחד על זרם חי תקין הפיל את הנגן אל הדרך השנייה, שעל זרם TS
          // גולמי לא יכולה לעבוד בהגדרה. משם השרשרת התפרקה: נגן נבנה
          // מחדש, נכשל, ועוד אחד. וזרם חי אינסופי מגמגם כדבר שבשגרה.
          //
          // ההיגיון שהיה כתוב כאן נכון כשלעצמו — "אין טעם בניסיון חוזר
          // כשהזרם הוגש בסוג הלא נכון" — אבל הוא חל על **שגיאת ניתוח**
          // (‎3xxx‎), לא על שגיאת קלט/פלט. ‎2xxx‎ לא אומר כלום על המיכל;
          // הוא אומר שהבתים לא הגיעו. לכן קודם מנסים שוב את אותו הדבר,
          // ורק אם זה חוזר שלוש פעמים מסיקים שאולי הסוג שגוי.
          //
          // זו אותה משפחת באגים של ‎[RNV_PREFIXES_EVERY_CODE_WITH_2]‎:
          // שם ‎isTransient‎ לא התאים לאף שגיאה, וכאן הוא כן מתאים אבל
          // לא מגיעים אליו. תוקן הקוד, לא הגיעו לקוד.
          const _code = errCode(e);
          if (isTransient(_code, e) && ioRetries.current < MAX_IO_RETRIES) {
            ioRetries.current += 1;
            lastErrAtRef.current = Date.now();
            lastErrPos.current = posRef.current || 0;
            // בשידור חי אין לאן לחזור, ו-‎seekTo‎ על זרם חי אינסופי
            // מזיק: ‎onLoad‎ היה קופץ אל המיקום הישן שכבר לא קיים.
            if (!isLive) resumeFromRef.current = posRef.current || 0;
            note(`תקלת רשת (${_code}) — ניסיון ` +
                 `${ioRetries.current}/${MAX_IO_RETRIES}` +
                 (isLive ? '' : ` מ-${Math.floor(resumeFromRef.current)}ש'`));
            setReady(false);
            setRetryKey(k => k + 1);
            return;
          }
          // נשארה עוד דרך לנגן את אותה כתובת? (progressive מול HLS).
          // [VARIANT_ONLY_ON_PARSE] החלפת סוג זרם רק כשהסוג באמת חשוד:
          // שגיאת ניתוח (3xxx) או כשל לפני שהניגון התחיל. גמגום רשת
          // באמצע שידור שמנגן לא שולח אותנו לנסות HLS על TS גולמי.
          const variantSuspect = (_code >= 3000 && _code < 4000) || !everReadyRef.current;
          if (variantSuspect && srcVariant + 1 < variantCount(curSrc, isLive)) {
            note(`מחליף סוג זרם (${srcVariant + 1}) — ${variantLabel(curSrc, srcVariant + 1, isLive)}`);
            setReady(false);
            setSrcVariant(v => v + 1);
            return;
          }
          if (isLive && !liveRetried.current) {
            liveRetried.current = true;
            note('שידור חי: ניסיון חוזר');
            setReady(false);
            setRetryKey(k => k + 1);
            return;
          }
          // כשל אמיתי בקובץ (3xxx ניתוח, 4xxx מפענח) או שנגמרו הניסיונות:
          // ניסיון אחד למסלול ההמרה לפני שמדווחים כשלון. המחיר של ניסיון
          // מיותר הוא שנייה אחת, בזמן שהמחיר של פספוס הוא סרט שלא נפתח.
          if (!vtSrc) {
            const alt = vtFallbackSrc(src);
            if (alt) {
              note('נפילה ל-/vt (המרה בשרת)');
              setVtSrc(alt);
              // ה-key חייב להשתנות יחד עם המקור. ExoPlayer ממשיך עם
              // המקור הישן כשהוא מקבל source חדש בלבד — זה מתועד כאן
              // כבר ב-PlayerScreen, שמחליף key בכל מעבר מסלול, אבל
              // המעבר הפנימי הזה החליף רק את ה-source. התוצאה: קובץ
              // AVI אמנם נפל ל-/vt, אבל הנגן נשאר על ה-AVI שהוא לא
              // יודע לפתוח — ולכן "AVI לא מתנגן" למרות שההמרה קיימת
              // בשרת ועובדת.
              setReady(false);
              setRetryKey(k => k + 1);
              return;
            }
          }
          {
            const x = e?.error || {};
            note(`שגיאה: ${x.errorCode || ''} ` +
              `${x.errorString || x.errorException || JSON.stringify(x).slice(0, 160)}`);
          }
          // [ERROR_SAYS_WHERE_IT_DIED] השגיאה נושאת את המסלול איתה.
          //
          // עד כה ההודעה על המסך הייתה ‎23003 ERROR_CODE_…‎ בלבד, ומזה
          // אי אפשר לדעת אם הנגן נשבר על הקובץ המקורי או על ‎/vt‎ אחריו —
          // שתי תקלות שונות לגמרי עם אותה הודעה בדיוק. צילום מסך אחד
          // צריך להספיק, ולכן המסלול והניסיון נוסעים עם האירוע למעלה.
          try {
            const cur = vtSrc || curSrc || src || '';
            e.zvRoute = cur.includes('/vt/') ? 'vt'
                      : cur.includes('/vh/') ? 'vh'
                      : cur.includes('/fs/') ? 'fs' : 'ישיר';
            e.zvVariant = variantCount(curSrc, isLive) > 1
              ? `${srcVariant + 1}/${variantCount(curSrc, isLive)}` : '';
            e.zvCode = errCode(e);
          } catch (_) {}
          onError && onError(e);
        }}
      />

      {/* [PIP_HIDES_OUR_CONTROLS] מכאן ועד סוף ה-render — פקדים בלבד, וכולם
          מיותרים בחלון צף. */}
      {!inPip && (<>
      {/* שכבת הקשה: מציגה ומסתירה את הפקדים */}
      <Pressable style={StyleSheet.absoluteFill}
        onPress={() => {
          // [HOLD_RELEASE_IS_NOT_A_TAP] שחרור לחיצה ארוכה (×2) גם
          // מפעיל onPress — בלי הדגל הזה כל החזקה הסתיימה בהסתרת פקדים.
          if (Date.now() - heldEndRef.current < 350) return;
          if (rateSheet) { setRateSheet(false); return; }
          shown ? setShown(false) : poke();
        }}
        onLongPress={() => setHeld(true)}
        delayLongPress={450}
        onPressOut={() => {
          if (held) heldEndRef.current = Date.now();
          setHeld(false);
        }} />
      {/* ── תג ה-×2 ───────────────────────────────────────────────────────────
          היה: מלבן שחור אטום עם "×2 ⏩". ה-⏩ הוא אימוג'י — כל מכשיר מצייר
          אותו בצבע ובגודל שלו, לרוב כריבוע כתום — ולכן זה נראה כמו מדבקה
          שהודבקה על הסרט ולא כמו חלק מהנגן. עכשיו: גלולה שקופה בגובה קבוע
          עם "2x" בגופן של הנגן ושני שברונים מצוירים (אותם משולשים של
          כפתור ההפעלה), בלי שום תו שתלוי בגופן המכשיר. */}
      {held && (
        <View style={styles.holdBadge} pointerEvents="none">
          <Text style={styles.hold2x}>2x</Text>
          <View style={styles.holdChevs}>
            <Text style={styles.holdChev}>▶</Text>
            <Text style={[styles.holdChev, styles.holdChev2]}>▶</Text>
          </View>
        </View>
      )}

      {/* ── חיווי הדילוג ─────────────────────────────────────────────────── */}
      {skipSide !== 0 && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.skipDisc,
            skipSide > 0 ? styles.skipDiscR : styles.skipDiscL,
            {
              opacity: skipAnim.interpolate({
                inputRange: [0, 0.18, 0.62, 1], outputRange: [0, 1, 1, 0],
              }),
              transform: [{
                scale: skipAnim.interpolate({
                  inputRange: [0, 0.18, 0.62, 1], outputRange: [0.82, 1, 1, 1.12],
                }),
              }],
            },
          ]}>
          {/* האייקון עצמו לא מסתובב: הוא כולל את הספרות "10" במרכזו, וסיבוב
              היה מטה אותן. התנועה היא של הדיסקית, והאייקון נשאר קריא. */}
          <Image source={skipSide > 0 ? FWD10 : BACK10} resizeMode="contain"
            style={styles.skipDiscIcon} />
        </Animated.View>
      )}

      {(!ready || buffering) && (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator color={ACCENT} size="large" />
          {/* ספינר עירום לא אומר לצופה כלום, ובשידור חי ההמתנה ארוכה
              ממילא. טקסט קצר מבדיל בין "עובד" לבין "נתקע". */}
          {!!liveMsg && <Text style={styles.liveMsg}>{liveMsg}</Text>}
        </View>
      )}

      {shown && (
        <>
          <View
          // הסרגל נקרא שמאל-לימין בשתי השפות, ולא לפי כיוון הכתיבה. ה-✕
          // נעול משמאל וסמל השידור לטלוויזיה בימין (CastLayer) — הצדדים
          // הנגדיים, תמיד. קודם הכיוון נגזר מהשפה, ואז החלפת שפה הפילה את
          // שניהם לאותה פינה. אין כאן טקסט שצריך יישור: הכותרת ממורכזת.
          style={[styles.topbar, ltrRow()]}
          pointerEvents="box-none">
            <TouchableOpacity style={styles.xbtn} onPress={onClose} hitSlop={12}>
              <Text style={styles.xtxt}>✕</Text>
            </TouchableOpacity>
            <View style={styles.ttl} pointerEvents="none">
              <Text style={styles.ttlMain} numberOfLines={1}>{title || ''}</Text>
              {!!subtitle && <Text style={styles.ttlSub} numberOfLines={1}>{subtitle}</Text>}
            </View>
            <View style={styles.xbtn} />
          </View>

          {/* אחורה תמיד משמאל וקדימה תמיד מימין. תחת היפוך הפריסה השניים
              התחלפו ביניהם, וזה היה מבלבל יותר מכל: הכפתור השמאלי קידם. */}
          <View style={[styles.mid, ltrRow()]} pointerEvents="box-none">
            {!isLive && (
              <TouchableOpacity style={styles.cbtn} onPress={() => skip(-10)} hitSlop={8}>
                <Image source={BACK10} style={styles.skipIcon} resizeMode="contain" />
              </TouchableOpacity>
            )}
            {/* ── הספינר במקום כפתור ההפעלה, לא מעליו ──────────────────
                דווח: "הכפתור של הפליי לא משתתף פעולה עם הגלגלת שמסתובבת,
                הוא גם יותר גדול מזה".

                נכון, ושניהם היו מצוירים: שכבת ה-‎!ready‎ ממורכזת על המסך
                וגם השורה הזאת ממורכזת, ולכן הטבעת המסתובבת והכפתור נחתו
                בדיוק אחד על השני — כפתור ששובר את הטבעת, בשני גדלים.

                כפתור הפעלה לפני שיש מה להפעיל גם לא עושה כלום. לכן בזמן
                הטעינה יושב כאן מקום ריק בדיוק בגודל הכפתור, והספינר של
                השכבה שמעל נוחת לתוכו. הכפתורים שלצדדים לא זזים. */}
            {ready && !buffering ? (
              <TouchableOpacity style={styles.cbtn}
                onPress={() => {
                  // [SYSTEM_OWNS_PLAYBACK_TOO] גם פקודה ישירה לנגן, לא רק
                  // שינוי ‎state‎: אם המערכת עצרה מבחוץ וההודעה על כך
                  // התפספסה, היפוך ה-state לבדו לא היה משנה את ה-prop
                  // ולחיצה על ▶ לא הייתה עושה כלום.
                  const next = !pausedRef.current;
                  setPaused(next);
                  try {
                    if (next) ref.current && ref.current.pause();
                    else ref.current && ref.current.resume();
                  } catch (_) {}
                  poke();
                }}>
                <Text style={styles.play}>{paused ? '▶' : '❚❚'}</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.cbtn} />
            )}
            {!isLive && (
              <TouchableOpacity style={styles.cbtn} onPress={() => skip(10)} hitSlop={8}>
                <Image source={FWD10} style={styles.skipIcon} resizeMode="contain" />
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.bottombar} pointerEvents="box-none">
            {!isLive && (
              <View style={[styles.progwrap, !(dur > 0) && styles.progwrapOff]}
                {...pan.panHandlers}
                onLayout={e => { barWRef.current = e.nativeEvent.layout.width || 1;
                                 setBarW(barWRef.current); }}>
                {/* pinLeft: הפס והנקודה נמדדים מהקצה השמאלי הפיזי. תחת היפוך
                    הפריסה left הפך ל-right, והפס התמלא מהצד ההפוך לכיוון
                    שבו הסרט מתקדם. */}
                <View style={styles.track}>
                  <View style={[styles.fill, pinLeft(0), {width: `${frac * 100}%`}]} />
                  <View style={[styles.dot, pinLeft(Math.max(0, frac * barW - 6.5))]} />
                </View>
              </View>
            )}
            <View style={[styles.brow, ltrRow()]}>
              {isLive
                ? <Text style={[styles.time, {color: '#ff4d5e', fontWeight: '800'}]}>● LIVE</Text>
                : <Text style={styles.time}>{fmt(pos)} / {fmt(dur)}</Text>}
              <View style={[styles.bright, ltrRow()]}>
                {/* ‎!nearEnd‎: בחלון שלקראת הסוף הכרטיס הגדול ממילא על המסך,
                    ושני כפתורי "פרק הבא" בבת אחת זה רעש. מחוץ לחלון הכפיל
                    הקטן נשאר — הוא הדרך לדלג קדימה באמצע פרק. */}
                {hasNext && !nearEnd && (
                  <TouchableOpacity style={styles.nextBtn} onPress={() => onNext && onNext()}>
                    <Text style={styles.nextTxt}>
                      {nextLabel ? `${t('player.nextLabel')}: ${nextLabel}` : t('player.nextEpisode')}
                    </Text>
                  </TouchableOpacity>
                )}
                {!isLive && (
                  <TouchableOpacity style={[styles.gearBtn, ltrRow()]} hitSlop={8}
                    onPress={() => { setRateSheet(v => !v); poke(); }}>
                    <Text style={styles.gearTxt}>⚙</Text>
                    {rate !== 1 && <Text style={styles.gearRate}>{rate}x</Text>}
                  </TouchableOpacity>
                )}
                {!!onFullscreen && (
                  <TouchableOpacity style={styles.fsBtn} onPress={toggleFs} hitSlop={8}>
                    <Image source={fs ? FS_EXIT : FS_ENTER} style={styles.fsIcon}
                      resizeMode="contain" />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>

          {rateSheet && (
            <View style={[styles.sheet, pinRight(16)]}>
              <Text style={styles.sheetHead}>{t('player.speed')}</Text>
              {RATES.map(r => (
                <TouchableOpacity key={r}
                  style={[styles.sheetOpt, ltrRow(), r === rate && styles.sheetOptSel]}
                  onPress={() => { setRate(r); setRateSheet(false); poke(); }}>
                  <Text style={[styles.sheetTxt, r === rate && styles.sheetTxtSel]}>
                    {r === 1 ? t('player.speedNormal') : `${r}x`}
                  </Text>
                  <Text style={styles.sheetTxtSel}>{r === rate ? '✓' : ''}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </>
      )}

      {/* ── כרטיס "המשך לפרק הבא" ──────────────────────────────────────────
          מחוץ ל-{shown} בכוונה: הפקדים נעלמים אחרי ארבע שניות, והכרטיס
          הזה צריך להישאר עד סוף הפרק — כמו בנטפליקס. */}
      {nearEnd && (
        <View style={styles.nextCard}>
          <Text style={styles.nextCardLbl}>{t('player.nextLabel')}</Text>
          {!!nextLabel && (
            <Text style={styles.nextCardTitle} numberOfLines={1}>{nextLabel}</Text>
          )}
          <TouchableOpacity style={styles.nextCardBtn} activeOpacity={0.85}
            onPress={() => onNext && onNext()}>
            <Text style={styles.nextCardBtnTxt}>{t('player.nextEpisode')}</Text>
          </TouchableOpacity>
        </View>
      )}

      {debug && !!diag && (
        <View style={styles.diag} pointerEvents="none">
          <Text style={styles.diagTxt}>{diag}</Text>
        </View>
      )}
      </>)}
    </View>
  );
}

const styles = StyleSheet.create(tvStyles({
  // הכיוון נקבע ב-render דרך ltrRow, אחרת "1.5x" והגלגל התחלפו ביניהם.
  gearBtn: {paddingHorizontal: 10, paddingVertical: 4, alignItems: 'center',
            justifyContent: 'center'},
  gearTxt: {color: '#fff', fontSize: 18},
  gearRate: {color: '#8db4ff', fontSize: 11, fontWeight: '700', marginLeft: 3},
  // הצד נקבע ב-render דרך pinRight — ראה ההערה שם.
  sheet: {position: 'absolute', bottom: 92, zIndex: 60, minWidth: 170,
          backgroundColor: 'rgba(22,24,30,0.97)', borderRadius: 14, paddingVertical: 10,
          paddingHorizontal: 8},
  sheetHead: {color: '#9aa0a6', fontSize: 12, paddingHorizontal: 10, paddingBottom: 6,
              textAlign: 'center'},
  // הכיוון נקבע ב-render דרך ltrRow: התווית משמאל וה-✓ מימין, בשתי השפות.
  sheetOpt: {alignItems: 'center', justifyContent: 'space-between',
             paddingVertical: 10, paddingHorizontal: 12, borderRadius: 9},
  sheetOptSel: {backgroundColor: 'rgba(47,109,246,0.22)'},
  sheetTxt: {color: '#e8eaed', fontSize: 15},
  sheetTxtSel: {color: '#8db4ff', fontWeight: '700'},
  // תג שמופיע כל עוד מחזיקים — משוב שהמהירות אכן השתנתה.
  holdBadge: {position: 'absolute', top: 26, alignSelf: 'center', zIndex: 60,
              flexDirection: 'row', alignItems: 'center', height: 34,
              paddingHorizontal: 15, borderRadius: 999,
              backgroundColor: 'rgba(18,18,20,0.72)',
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: 'rgba(255,255,255,0.16)'},
  hold2x: {color: '#fff', fontSize: 14, fontWeight: '800', letterSpacing: 0.6},
  holdChevs: {flexDirection: 'row', marginLeft: 8},
  holdChev: {color: '#fff', fontSize: 11, lineHeight: 13},
  holdChev2: {marginLeft: -2, opacity: 0.55},

  // דיסקית הדילוג. 74 נקודות, מרוכזת אנכית, 7% מהקצה — אותם מספרים של
  // נגן ה-WebView, כדי ששני הנגנים יראו זהים.
  skipDisc: {position: 'absolute', top: '50%', marginTop: -37, zIndex: 20,
             width: 74, height: 74, borderRadius: 37,
             alignItems: 'center', justifyContent: 'center',
             backgroundColor: 'rgba(18,18,20,0.5)',
             borderWidth: StyleSheet.hairlineWidth,
             borderColor: 'rgba(255,255,255,0.1)'},
  skipDiscL: {left: '7%'},
  skipDiscR: {right: '7%'},
  skipDiscIcon: {width: 40, height: 40},

  // כרטיס הפרק הבא. פינה תחתונה-ימנית, מעל הסרגל התחתון.
  nextCard: {position: 'absolute', right: 16, bottom: 92, zIndex: 40,
             maxWidth: '62%', minWidth: 190, paddingHorizontal: 16,
             paddingVertical: 13, borderRadius: 14,
             backgroundColor: 'rgba(14,14,16,0.92)',
             borderWidth: StyleSheet.hairlineWidth,
             borderColor: 'rgba(255,255,255,0.12)'},
  nextCardLbl: {color: 'rgba(255,255,255,0.5)', fontSize: 11, marginBottom: 3,
                textAlign: 'right'},
  nextCardTitle: {color: '#fff', fontSize: 13, fontWeight: '700',
                  textAlign: 'right'},
  nextCardBtn: {marginTop: 10, backgroundColor: ACCENT, paddingVertical: 9,
                borderRadius: 9, alignItems: 'center'},
  nextCardBtnTxt: {color: '#fff', fontSize: 13, fontWeight: '700'},
  wrap: {flex: 1, backgroundColor: '#000'},
  center: {position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
    justifyContent: 'center', alignItems: 'center'},
  liveMsg: {color: 'rgba(255,255,255,0.75)', fontSize: 14, marginTop: 14,
    fontWeight: '600'},

  topbar: {
    position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16,
    paddingTop: 14, paddingBottom: 34,
    // הכיוון נקבע בזמן הציור דרך ltrRow ולא כאן.
    alignItems: 'flex-start', backgroundColor: 'rgba(0,0,0,0.55)'},
  xbtn: {width: 34, alignItems: 'center', justifyContent: 'center'},
  xtxt: {color: '#fff', fontSize: 24, lineHeight: 26},
  ttl: {flex: 1, alignItems: 'center', paddingTop: 2},
  ttlMain: {color: '#fff', fontSize: 15, fontWeight: '700'},
  ttlSub: {color: 'rgba(255,255,255,0.7)', fontSize: 12, marginTop: 2},

  // הכיוון נקבע ב-render דרך ltrRow.
  mid: {position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
    alignItems: 'center', justifyContent: 'center', gap: 34},
  cbtn: {width: 62, height: 62, borderRadius: 31, alignItems: 'center',
    justifyContent: 'center'},
  // 44 מול 144 פיקסל במקור — כלומר פי 3.3, חד גם ב-xxhdpi בלי להימתח.
  skipIcon: {width: 44, height: 44},
  play: {color: '#fff', fontSize: 30, lineHeight: 34},

  bottombar: {position: 'absolute', left: 0, right: 0, bottom: 0,
    paddingHorizontal: 20, paddingTop: 30, paddingBottom: 18,
    backgroundColor: 'rgba(0,0,0,0.45)'},
  progwrap: {paddingVertical: 10, marginBottom: 6},
  // [SEEK_WITHOUT_DURATION] בלי אורך אין לאן לגרור, והפס עומם כדי
  // שלא ייראה כמו פקד שלא מגיב. הוא חוזר לעצמו ברגע שהאורך ידוע.
  progwrapOff: {opacity: 0.35},
  track: {height: 3, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)',
    justifyContent: 'center'},
  // left נקבע ב-render דרך pinLeft — ראה ההערה שם.
  fill: {position: 'absolute', top: 0, height: 3, borderRadius: 3,
    backgroundColor: ACCENT},
  dot: {position: 'absolute', width: 13, height: 13, borderRadius: 7,
    backgroundColor: ACCENT, top: -5},
  brow: {alignItems: 'center', justifyContent: 'space-between'},
  bright: {alignItems: 'center', gap: 6},
  fsBtn: {width: 40, height: 40, alignItems: 'center', justifyContent: 'center'},
  fsIcon: {width: 21, height: 21},
  time: {color: 'rgba(255,255,255,0.75)', fontSize: 12},
  nextBtn: {backgroundColor: ACCENT, paddingHorizontal: 14, paddingVertical: 7,
    borderRadius: 8},
  nextTxt: {color: '#fff', fontSize: 12, fontWeight: '700'},

  diag: {position: 'absolute', top: 0, left: 0, right: 0,
    backgroundColor: 'rgba(0,0,0,0.75)', paddingHorizontal: 8, paddingVertical: 6},
  diagTxt: {color: '#9ad', fontSize: 11, textAlign: 'left'},
}));
