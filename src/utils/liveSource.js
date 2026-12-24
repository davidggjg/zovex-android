import {SITE_ORIGIN} from '../config/links';
import {cleanVideoRef} from './videoSource';

// ── איך מגישים כתובת זרם ל-ExoPlayer ────────────────────────────────────────
//
// התקלה: ערוץ IPTV בכתובת מהצורה
//
//     http://host/<user>/<pass>/<id>
//
// לא התנגן בכלל. זו הצורה של פאנלי Xtream Codes, והיא הנפוצה ביותר
// בעולם ה-IPTV.
//
// הסיבה **אינה** ספרייה חסרה. ExoPlayer/Media3 שהאפליקציה כבר מביאה
// כולל את TsExtractor ומנגן MPEG-TS גולמי מצוין. הבעיה היא שאמרנו לו
// את הדבר הלא נכון: הקוד הקודם, בשלושת הנגנים, הניח שכל כתובת שידור חי
// בלי סיומת היא HLS —
//
//     return {uri, type: 'm3u8'};          // LiveMedia3Player
//     const liveHls = isLive && !NOT_HLS.test(curSrc);   // NativePlayer
//     const isHls = isLive || /\.m3u8|…/.test(src);      // TvNativePlayer
//
// ‎type:'m3u8'‎ גורם ל-ExoPlayer לבנות HlsMediaSource, שמתחיל בקריאת
// הפלייליסט ומצפה ל-‎#EXTM3U‎ בבתים הראשונים. נקודת קצה של Xtream בלי
// סיומת מגישה כברירת מחדל **MPEG-TS גולמי**, שמתחיל בבית 0x47. הפרסר
// נופל מיד, ולכן "לא מצליח לנגן" — בלי קשר לאיכות הזרם או לרשת.
//
// הפתרון כאן בשתי שכבות:
//
//   1. ניחוש ראשון טוב יותר. כתובת בצורת Xtream (שלושה מקטעים, האחרון
//      מספרי, בלי סיומת) מנוגנת קודם כזרם ישיר, ולא כ-HLS.
//   2. נפילה-אחורה שמתקנת את עצמה. כל כתובת מקבלת **רשימה** של דרכים
//      לנסות; הנגן מתקדם בה בכל onError. גם אם הניחוש הראשון שגוי,
//      הניסיון השני תופס. זה מה שהופך את זה לעמיד: אין צורך לנחש נכון,
//      רק לא להיתקע על ניחוש אחד.
//
// למה לא לבדוק את הבתים הראשונים לפני הניגון: ‎fetch‎ ב-React Native
// לא נותן גישה לגוף התשובה בזרימה, ו-‎res.text()‎ על זרם חי אינסופי
// שמתעלם מ-Range לא יחזור לעולם. נפילה-אחורה לפי onError משיגה את אותו
// דבר בלי הסיכון הזה.

// ‎VLC/3.0.20‎: לא קישוט. חלק משרתי ה-IPTV מחזירים 403 ל-User-Agent
// של OkHttp (ברירת המחדל של ExoPlayer) ומגישים רק ללקוחות שנראים כמו
// נגן אמיתי. NativePlayer כבר שלח את זה; LiveMedia3Player, שהוא הנגן
// שמשמש בפועל לשידור חי בטלפון, לא — וזו סיבת כישלון שנייה ובלתי
// תלויה לאותה כתובת בדיוק.
export const LIVE_UA = 'VLC/3.0.20 LibVLC/3.0.20';

const lastSegment = url => {
  const noQuery = String(url || '').split(/[?#]/)[0];
  const segs = noQuery.replace(/^[a-z]+:\/\/[^/]*/i, '').split('/').filter(Boolean);
  return {segs, last: segs[segs.length - 1] || ''};
};

const hasExt = name => /\.[a-z0-9]{2,5}$/i.test(name);

/**
 * האם הכתובת היא בצורת Xtream Codes — ‎/<user>/<pass>/<id>‎ בלי סיומת.
 * זו הצורה שכמעט תמיד מגישה MPEG-TS גולמי.
 */
export function isXtreamStyle(url) {
  const {segs, last} = lastSegment(url);
  if (!last || hasExt(last)) return false;
  if (!/^\d+$/.test(last)) return false;
  return segs.length >= 3;
}

/**
 * רשימת הדרכים לנסות לנגן, לפי סדר. כל איבר הוא ‎{url, type?}‎ —
 * **גם הכתובת יכולה להשתנות**, לא רק הסוג.
 *
 * למה הכתובת: בפאנלי Xtream, ‎/user/pass/id‎ החשוף לא תמיד מגיש את
 * הזרם בעצמו. הצורות שעובדות בפועל הן ‎…/id.m3u8‎ (HLS) ו-‎…/id.ts‎
 * (MPEG-TS), וחלק מהפאנלים מגישים **רק** איתן ומחזירים דף HTML או
 * הפניה על הכתובת החשופה. נגני IPTV מוסיפים את הסיומות האלה כדבר
 * שבשגרה, וזו הסיבה שאותו קישור "עובד ב-VLC ולא אצלנו".
 *
 * ‎type‎ חסר פירושו "בלי type" — ExoPlayer בונה ProgressiveMediaSource
 * ומריץ את ה-extractors שלו, שכוללים את TsExtractor. זה המסלול שמנגן
 * MPEG-TS גולמי.
 */
export function streamVariants(url, {isLive = false} = {}) {
  const u = String(url || '');
  const {last} = lastSegment(u);

  if (/\.m3u8?(?:$|[?#])/i.test(u)) return [{url: u, type: 'm3u8'}, {url: u}];
  if (/\.mpd(?:$|[?#])/i.test(u)) return [{url: u, type: 'mpd'}];
  if (/\.ism|Manifest\.ism/i.test(u)) return [{url: u, type: 'ism'}, {url: u, type: 'm3u8'}];
  // מיכלים ישירים: קודם progressive, ו-HLS רק כגיבוי — יש שרתים
  // שמגישים פלייליסט מכתובת שנגמרת ב-.ts.
  // [VOD_CONTAINER_ONE_VARIANT] בסרט/סדרה אין גיבוי HLS על קובץ: mkv/avi
  // כ-HLS נכשל בהגדרה, וכל ניסיון כזה הוא בניית נגן נוספת מול הצופה
  // באמצע שרשרת השגיאות. ללייב הגיבוי נשאר — שם באמת יש פלייליסטים
  // שמסתתרים מאחורי סיומת .ts.
  if (/\.(?:ts|mpeg|mpg|mkv|avi|webm)(?:$|[?#])/i.test(u)) {
    return isLive ? [{url: u}, {url: u, type: 'm3u8'}] : [{url: u}];
  }
  if (/\.(?:mp4|m4v|mov)(?:$|[?#])/i.test(u)) return [{url: u, type: 'mp4'}, {url: u}];

  // ── בלי סיומת ──────────────────────────────────────────────────────────
  // ‎withExt‎ שומר על ה-query string: בכתובות Xtream חתומות הוא נושא
  // טוקן, והדבקת הסיומת בסוף הכתובת כולה הייתה הורסת אותו.
  const withExt = ext => {
    const m = u.match(/^([^?#]*)(.*)$/);
    return (m ? m[1] : u).replace(/\/+$/, '') + ext + (m ? m[2] : '');
  };

  // ── [NOT_XTREAM] הקבצים שלנו אינם פאנל IPTV ─────────────────────────────
  //
  // כל הניחושים שלמטה נבנו לשידור חי, ובמיוחד לפאנלי Xtream Codes. אבל
  // כתובת הסרט שלנו נראית בדיוק אותו דבר:
  //
  //     https://zovex.duckdns.org/stream/-1003936100530/7170?exp=…&sig=…
  //
  // המקטע האחרון מספרי, אין סיומת, ויש שלושה מקטעים — כלומר
  // ‎isXtreamStyle‎ החזיר **true על כל סרט בקטלוג**. התוצאה:
  //
  //     0  /stream/-100…/7170           ← נכון
  //     1  /stream/-100…/7170.m3u8      ← לא קיים (message_id אינו int)
  //     2  /stream/-100…/7170.ts        ← לא קיים
  //     3  /stream/-100…/7170 כ-HLS     ← מזין AVI לפרסר של m3u8
  //
  // שלוש טעינות נגן על כתובות שאינן קיימות, אחרי כל כישלון של הראשונה.
  // כל אחת מהן היא נגן שנפתח ונסגר מול הצופה — חלק מ"כל ההדלקות".
  //
  // הניחושים האלה שייכים לשידור חי בלבד. בווידאו לפי דרישה הכתובת היא
  // של השרת שלנו ואנחנו יודעים מה היא מגישה: קובץ ישיר. ניסיון אחד,
  // ואם הוא נכשל — ‎/vt‎ מטפל בזה, וזה מסלול שבאמת קיים.
  if (!isLive) return [{url: u}];

  if (isXtreamStyle(u)) {
    return [
      {url: u},                              // TS גולמי על הכתובת החשופה
      {url: withExt('.m3u8'), type: 'm3u8'},  // הצורה הסטנדרטית ל-HLS
      {url: withExt('.ts')},                  // הצורה הסטנדרטית ל-TS
      {url: u, type: 'm3u8'},                 // HLS על הכתובת החשופה
    ];
  }

  if (!hasExt(last)) {
    // לא Xtream: נשאר HLS ראשון כדי לא לשבור ערוצים שכבר עובדים,
    // אבל עם אותן דרכים נוספות אחריו.
    return [
      {url: u, type: 'm3u8'},
      {url: u},
      {url: withExt('.m3u8'), type: 'm3u8'},
    ];
  }

  return [{url: u}, {url: u, type: 'm3u8'}];
}

/**
 * ה-source המלא לניסיון מספר [attempt], או null כשנגמרו הדרכים — כדי
 * שהנגן יעבור לנגן הבא בשרשרת במקום להסתובב.
 */
export function buildStreamSource(url, attempt = 0, {isLive = false, extra = {}} = {}) {
  const variants = streamVariants(url, {isLive});
  if (attempt >= variants.length) return null;
  const v = variants[attempt];
  return {
    uri: v.url,
    ...(v.type ? {type: v.type} : {}),
    ...(isLive ? {headers: {'User-Agent': LIVE_UA}} : {}),
    ...extra,
  };
}

/** תיאור קצר של הניסיון, להודעת השגיאה. */
export function variantLabel(url, attempt, isLive = false) {
  const variants = streamVariants(url, {isLive});
  const v = variants[attempt];
  if (!v) return '?';
  const kind = v.type === 'm3u8' ? 'HLS' : v.type ? v.type : 'ישיר';
  const same = v.url === String(url || '');
  return same ? kind : `${kind}+${v.url.slice(v.url.lastIndexOf('.'))}`;
}

export function variantCount(url, isLive = false) {
  return streamVariants(url, {isLive}).length;
}

// ── [LIVE_BACKUP_URLS] רשימת המקורות של ערוץ שידור חי ───────────────────
//
// בפאנל הניהול יש לכל ערוץ שדה ‎backup_urls‎ — מערך של כתובות נוספות,
// כבר מסודר לפי עדיפות (https ואז http). השדה מגיע בתוך פריט הערוץ ליד
// ‎video_url‎, ולכן הוא שורד את ‎{...ch}‎ שבדרך למסך הנגן בלי שום שינוי
// ב-API.
//
// **http לא מסונן כאן, בכוונה.** יש ערוצים שיש להם רק http, הם מוצגים
// רק באפליקציה, ו-‎usesCleartextTraffic‎ כבר פעיל ב-AndroidManifest.
// סינון היה מוחק בדיוק את הערוצים שהגיבוי נועד להם.
//
// הכתובות עוברות את אותו ‎cleanVideoRef‎ כמו הכתובת הראשית: בקטלוג יש
// בפועל כתובות שנשמרו כ-‎ttps://‎ או עם ‎&amp;‎, וכתובת גיבוי שבורה היא
// בדיוק הדבר שאיש לא יבדוק ידנית.

// [RTSP_IS_A_LIVE_SOURCE] rtsp לא נזרק יותר בשקט: react-native-video
// מביא את מודול ה-RTSP של Media3, וערוץ rtsp שנמחק מהרשימה נראה
// לצופה כ"אין קישור" בלי שום הסבר.
const httpOnly = u => /^(?:https?|rtsp):\/\//i.test(u);

// השדה אמור להיות מערך. בפועל שדה שנערך ידנית חוזר לפעמים כמחרוזת —
// JSON, או כמה שורות/פסיקים. זה זול לקבל, והחלופה היא ערוץ בלי גיבוי
// בלי שאף אחד ידע למה.
function toList(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return [];
    if (s.startsWith('[')) {
      try {
        const parsed = JSON.parse(s);
        if (Array.isArray(parsed)) return parsed;
      } catch (_) {}
    }
    return s.split(/[\n,]+/);
  }
  return [];
}

const asUrl = v => {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object') return v.url || v.src || v.video_url || '';
  return '';
};

// ── [RELAY_AS_LAST_RESORT] הממסר של השרת כמקור גיבוי אוטומטי ───────────
//
// נמדד על הקישורים שבפאנל. כתובת ישירה של הספק מחזירה רשימת מקטעים
// שבה **כל מקטע יושב על תת-דומיין אקראי אחר**:
//
//   https://529befc7a815469a.ilook.ink/iptv/.../1797451703000.ts
//   https://921c2765c5664b08.ilook.ink/iptv/.../1797451714000.ts
//
// כלומר כל עשר שניות הנגן נדרש לפתרון DNS חדש, חיבור TCP חדש ולחיצת-יד
// TLS חדשה למארח שלא ראה מעולם. מאגר החיבורים — מה שמחזיק ניגון HLS
// חלק — לא נותן כאן שום דבר, וכל תקלת DNS בודדת היא מקטע חסר.
//
// אותה כתובת דרך הממסר של השרת חוזרת עם מקטעים כנתיבים יחסיים על
// מארח אחד, ועם כותרות CORS מלאות (origin *, Range, Content-Range) —
// כלומר חיבור אחד עם keep-alive, ו-MSE בתוך ה-WebView יכול לקרוא אותם.
//
// לכן הממסר נוסף כאן כמקור **אחרון**, אחרי הכתובת הישירה ואחרי כל
// הגיבויים שהוגדרו בפאנל: ערוץ שעובד היום ימשיך לעבוד בדיוק באותו
// מסלול ולא יעבור דרך השרת, וערוץ שנופל מקבל עוד הזדמנות אחת לפני
// הודעת השגיאה. ערוץ שכבר ממוסר בפאנל לא מקבל כפילות.
const RELAY_PREFIX = `${SITE_ORIGIN}/hls-relay/`;
const RELAY_HOST = SITE_ORIGIN.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();

export function relayVariant(u) {
  const m = /^https?:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i.exec(String(u || ''));
  if (!m) return '';
  const host = m[1];
  // כבר אצלנו (ממסר או כל נתיב אחר בשרת) — אין מה לעטוף.
  if (host.toLowerCase() === RELAY_HOST) return '';
  return RELAY_PREFIX + host + (m[2] || '/') + (m[3] || '');
}

/**
 * כל הכתובות שאפשר לנסות לערוץ, לפי סדר: הכתובת הראשית ואחריה
 * ‎backup_urls‎, ובסוף גרסת-ממסר לכל אחת מהן. בלי כפילויות, בלי ריקים.
 *
 * ערוץ עם מקור אחד מחזיר מערך באורך 1, וזה מה שמחזיק את ההבטחה
 * ש"ערוץ עם מקור אחד מתנהג בדיוק כמו היום": מסך הנגן לא נוגע באף מסלול
 * כשהאורך קטן מ-2.
 */
export function channelSources(item) {
  if (!item) return [];
  const out = [];
  const add = raw => {
    const u = cleanVideoRef(asUrl(raw));
    if (!u || !httpOnly(u)) return;
    if (!out.includes(u)) out.push(u);
  };
  add(item.video_url || item.video_id || item.url || '');
  toList(item.backup_urls).forEach(add);
  // [RELAY_AS_LAST_RESORT] אחרי כל מה שהוגדר, ורק אחריו.
  const direct = out.slice();
  direct.forEach(u => {
    // [RELAY_ONLY_FOR_HLS] הממסר הוא ממסר HLS: על TS גולמי / Xtream /
    // מיכל ישיר הוא לא מתחיל, וכל ביקור בו הוא 12–20 שניות של ספינר
    // בתוך סיבוב ההחלפות. הוא נוסף רק לכתובות שיכולות להיות פלייליסט.
    if (browserCantOpen(u) || isXtreamStyle(u)) return;
    const r = relayVariant(u);
    if (r && !out.includes(r)) out.push(r);
  });
  return out;
}

// ── [BROWSER_CANT_OPEN_RAW_TS] מיכלים שאין טעם למסור למנוע דפדפן ────────
//
// דווח, עם הקישור: ערוץ בצורה ‎http://host/live/<user>/<pass>/<id>.ts‎ —
// כלומר **MPEG-TS גולמי**, זרם אחד אינסופי, לא פלייליסט ולא מקטעים.
//
// בטלפון, שידור חי מתחיל בנגן ה-WebView ([BROWSER_FIRST_LIVE]) — החלטה
// נכונה, כי על ‎m3u8‎ מנוע הדפדפן באמת מנצח את הנייטיבי. אבל על TS גולמי
// שלושת המנועים שם לא יכולים להצליח, לא "בדרך כלל" אלא **בהגדרה**:
//
//   • Shaka ו-hls.js מתחילים בקריאת מניפסט. כאן אין מניפסט, יש בית 0x47.
//   • ‎<video src="….ts">‎ — כרום באנדרואיד לא תומך ב-MPEG-TS. התוצאה היא
//     ‎MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED‎, כלומר בדיוק ‎direct 4‎
//     שהופיע בצילום המסך.
//
// ולכן כל זמן ההמתנה שם הוא בזבוז ודאי — הצופה מביט במסך שחור עד שכל
// השרשרת מתייאשת, ורק אז מגיע הנגן הנייטיבי, שמנגן את זה מצוין
// (ExoPlayer כולל TsExtractor). זה מה שתואר: "אחרי זה הוא החליף נגן
// והוא כן עובד".
//
// זה לא מוותר על כלום: ‎.m3u8‎, ‎.mpd‎ וכתובות בלי סיומת לא נוגעים בזה
// ונשארים בדיוק כפי שהיו.
export function browserCantOpen(url) {
  const {last} = lastSegment(url);
  return /\.(?:ts|mpeg|mpg|m2ts|mts|avi|mkv)$/i.test(last);
}
