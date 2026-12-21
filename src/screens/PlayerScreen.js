import React, {useCallback, useEffect, useRef, useMemo, useState} from 'react';
import {View, Text, TouchableOpacity, StyleSheet, StatusBar, NativeModules, Platform, AppState} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import {colors} from '../theme/tokens';
import {WebView} from 'react-native-webview';
import TvNativePlayer from '../components/TvNativePlayer';
import NativePlayer, {vtFallbackSrc} from '../components/NativePlayer';
import TvFocusable from '../components/TvFocusable';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {GoogleSignin} from '@react-native-google-signin/google-signin';
import {saveProgress, saveHistory, loadProgress} from '../api/movies';
// שים לב: CastLayer (ואיתו react-native-google-cast) *לא* מיובא כאן ברמת המודול
// בכוונה — הוא נטען עצלנית (require) רק אחרי שווידאנו GMS, כדי שעל מכשירים בלי
// Google Play Services המודול של Cast לא ייטען בכלל.
import SHAKA_PLAYER_SOURCE from '../assets/shakaPlayerSource';
import {getPlayerDiag} from '../utils/playerDiag';
import {onPipControl, onPipMode, PIP_BACK, PIP_FWD, PIP_TOGGLE} from '../api/pip';
import HLS_JS_SOURCE from '../assets/hlsJsSource';
import {TG_PROXY, TG_CHANNELS, cleanVideoRef} from '../utils/videoSource';
import {nextEpLead, NEXT_EP_MIN_LEAD, NEXT_EP_MAX_LEAD, NEXT_EP_LEAD_RATIO} from '../utils/nextEpLead';
import {IS_TV} from '../theme/isTv';
import {browserCantOpen, channelSources} from '../utils/liveSource';
import {SITE_ORIGIN} from '../config/links';
import {scrubUrls} from '../utils/srcTag';
import {
  createLiveWatch, switchMessage, maxSwitches,
  LIVE_ENGINE_MS, LIVE_START_MS, LIVE_STALL_MS, LIVE_ERR_MS, LIVE_TICK_MS,
  LIVE_TOAST_MS, LIVE_SAME_RETRIES,
} from '../utils/liveFailover';

// Live streams used to feel like they hung forever on some networks. Root
// cause: the player waited on fetching shaka-player.compiled.js (~560KB) and,
// on fallback, hls.js (~370KB) from an external CDN *every time it opened* -
// if that CDN was slow or briefly unreachable for the user's network, there
// was no timeout, so it just sat on the loading spinner indefinitely, even
// though the actual stream URL itself loaded instantly elsewhere. Both
// libraries are now bundled into the app (see src/assets/) and inlined
// straight into the page, so playback never depends on a third-party CDN
// being reachable at all - only the actual video CDN does.
function escapeForInlineScript(js) {
  return js.replace(/<\/script/gi, '<\\/script');
}

const {PipModule} = NativeModules;

// TG_PROXY / TG_CHANNELS / cleanVideoRef עברו ל-src/utils/videoSource.js:
// בדיקת ההורדה הייתה חייבת את אותה לוגיקה בדיוק, והעתק שני היה נפרד
// מהראשון ביום הראשון. ראה ההערה שם.

// ── מסלול תיקון-קול ─────────────────────────────────────────────────────────
// ממיר קישור /stream לקישור /vh — HLS עם הווידאו כמו שהוא (-c:v copy, אפס
// עומס) והאודיו מומר ל-AAC בשרת. אותה גישה של Jellyfin ו-Plex, ואותה שהופעלה
// באתר. החתימה זהה (_stream_sig על אותם chat/msg/exp), ולכן ה-?exp=&sig=
// שכבר בקישור עובר כמו שהוא.
//
// נבחר על פני תוסף FFmpeg ל-Media3: זה עובד על כל מכשיר, כולל הטלוויזיה
// החלשה, לא מגדיל את ה-APK, לא דורש בניית NDK, ומשתמש בנתיב שכבר הוכח
// בייצור. אם בעתיד נרצה לפענח על המכשיר כדי להוריד עומס מהשרת — הדרך
// ההיא עדיין פתוחה.
function audioFixSrc(src) {
  if (!src) return null;
  const m = String(src).match(/^(.*)\/stream\/(-?\d+)\/(\d+)(\?.*)?$/);
  if (!m) return null;
  return `${m[1]}/vh/${m[2]}/${m[3]}/index.m3u8${m[4] || ''}`;
}

// ── לאן ללכת כשאין קול, לפי השרת ─────────────────────────────────────────
//
// ‎/vh לבדו הוא מסלול ללא מוצא על חלק מהקטלוג. נמדד על הקובץ שדוד שלח:
//
//     GET /vh/-1003936100530/7170/index.m3u8  →  415
//     {"detail":"אין ftyp — לא קובץ MP4"}
//
// ‎/vh בונה את נקודות החיתוך מה-moov של MP4, ולכן הוא מסרב ל-MKV —
// כלומר דווקא לקבצים שהכי צריכים אותו. זה מה שהשאיר סרט שלם בלי קול גם
// כשהזיהוי עבד מצוין: היעד היה שבור, לא הזיהוי.
//
// ‎/vodinfo יודע לענות: ‎/vh לקובץ MP4 (בדיוק כמו קודם) ו-‎/vt לכל השאר.
// אין תשובה — נשארים על ‎/vh, שזו ההתנהגות הישנה.
function vodInfoSrc(src) {
  if (!src) return null;
  const m = String(src).match(/^(.*)\/stream\/(-?\d+)\/(\d+)(\?.*)?$/);
  if (!m) return null;
  return `${m[1]}/vodinfo/${m[2]}/${m[3]}${m[4] || ''}`;
}

// ── למה זה מנסה יותר מפעם אחת ────────────────────────────────────────────
//
// נמדד מול השרת החי, מדגם אקראי מהקטלוג: חלק לא קטן מהקריאות ל-/vodinfo
// נופל ב-"Connection reset by peer" אחרי 11.1 שניות — באופן עקבי, אותו
// זמן בדיוק. אותם פריטים עונים תוך 2-4 שניות בניסיון חוזר. בקרה של ארבע
// משיכות מקטע גדולות במקביל עברה במלואה, כלומר זו לא הרשת ולא העומס.
//
// מה שזה עשה באפליקציה: כל כישלון כזה נפל אחורה ל-/vh **בניחוש**. ל-AVI
// ול-MKV בלי Cues זה נתיב שאינו יכול לנגן, והתוצאה היא בדיוק
// "לא הצלחתי לנגן את הפריט הזה" על פריט תקין לגמרי.
//
// לכן: מנסים שלוש פעמים לפני שמוותרים, ורק אחר כך נופלים אחורה. השרת
// עדיין צריך תיקון — זה מטפל בתסמין, ובצדק, כי צופה לא אמור לשלם על
// תקלת רשת חולפת.
const VODINFO_TRIES = 3;

async function fetchVodInfo(url) {
  for (let i = 0; i < VODINFO_TRIES; i++) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 20000);
      const r = await fetch(url, {signal: ctl.signal});
      clearTimeout(t);
      if (r.ok) return await r.json();
      // 4xx הוא תשובה, לא תקלה — אין טעם לשאול שוב את אותה שאלה
      if (r.status >= 400 && r.status < 500) return null;
    } catch (_) { /* ניתוק או timeout — מנסים שוב */ }
    if (i < VODINFO_TRIES - 1) {
      await new Promise(res => setTimeout(res, 700 * (i + 1)));
    }
  }
  return null;
}

// ── [FS_IS_ROUTED_NOW] ‎/fs‎ תוקן בשרת, ו-‎d.url‎ עדיין אינו תיקון קול ──
//
// רקע: ‎/vodinfo‎ מחזיר שדה ‎url‎ שמצביע ל-‎/fs‎. עד 2026-12-21 ‎/fs‎ לא
// היה מנותב ב-nginx ונפל ל-SPA fallback, כלומר החזיר את **דף הבית של
// האתר** עם ‎200 text/html‎. ExoPlayer קיבל HTML והחזיר, בצדק,
// ‎ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED‎ (3003) — זו הייתה ההודעה
// ‎"הנגן הראשי ויתר ([fs] 3003 …)"‎ שהצופה צילם.
//
// הניתוב תוקן בשרת (‎vodfix_faststart‎ + ‎fix_nginx_fs.sh‎), ואומת כאן
// מול השרת החי:
//
//     GET /fs/…            בלי חתימה  → 403 application/json
//     GET /fs/…            עם חתימה   → 206 video/mp4
//     Range: bytes=0-4095             → 206, accept-ranges: bytes,
//                                       content-range: …/2550026554
//     ושני האטומים הראשונים: ftyp(32) ואז moov(5,212,646) ← faststart אמיתי
//
// **אבל ‎d.url‎ עדיין אינו היעד הנכון כאן.** ‎resolveFixSrc‎ נקראת כשחסר
// **קול**, ו-‎/fs‎ הוא אותו קובץ בדיוק עם אותם קודקים — רק עם ה-‎moov‎
// מקדימה. הוא לא יתקן קול שהמכשיר לא מפענח, והמעבר אליו היה עולה
// בניה מחדש של הנגן בלי שום תועלת.
//
// היעד לתיקון קול הוא ‎/vh‎, שממיר את הקול בשרת. מהסשן של השרת:
// "native_ok קיים רק עבור MKV/WebM. עבור MP4 הקובע הוא audio_ok" —
// ו-‎/vh‎ בנוי מה-‎moov‎ של MP4 ולכן מסרב ל-MKV ("אין ftyp"). מכאן
// החלוקה: MP4 → ‎/vh‎, וכל השאר → ‎d.url‎, שהוא היעד היחיד שם.
//
async function resolveFixSrc(src) {
  const info = vodInfoSrc(src);
  const fallback = audioFixSrc(src);   // /vh — המרת קול בשרת
  if (!info) return fallback;
  try {
    const d = await fetchVodInfo(info);
    if (!d) return fallback;
    // [FS_IS_ROUTED_NOW] ב-MP4 ‎d.url‎ היא ‎/fs‎ — אותם קודקים, ולכן
    // היא לא מתקנת קול. ‎/vh‎ כן.
    if (d.kind === 'mp4' && fallback) return fallback;
    return d.url || fallback;
  } catch (_) {
    return fallback;
  }
}

// ── זיכרון של פריטים אילמים ──────────────────────────────────────────────
// בלי זה כל צפייה מתחילה באותו טקס: מנגן בלי קול, אחרי 3.5 שניות מזוהה,
// ורק אז עובר. פעם אחת זה סביר; בכל פרק מחדש זה פשוט מעצבן.
//
// נשמר גם לפי שם הסדרה ולא רק לפי מזהה הפריט: כל 16 פרקי ונסדיי מקודדים
// ב-ec-3, ואין סיבה לגלות את זה מחדש בכל פרק. פרק אחד מלמד על כולם.
const SILENT_KEY = 'zovex_silent_items';

async function loadSilentSet() {
  try {
    return new Set(JSON.parse(await AsyncStorage.getItem(SILENT_KEY) || '[]'));
  } catch (_) { return new Set(); }
}

async function rememberSilent(movie) {
  try {
    const s = await loadSilentSet();
    if (movie.id) s.add(String(movie.id));
    if (movie.series_name) s.add('s:' + movie.series_name);
    await AsyncStorage.setItem(SILENT_KEY,
      JSON.stringify([...s].slice(-500)));
  } catch (_) {}
}

// "1:23:45" לסרט ארוך, "23:45" לפרק. משמש בחלון "להמשיך מאיפה שעצרת".
function fmtClock(sec) {
  const t = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60;
  const pad = n => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
}

// ── יציאה מרשימת האילמים ─────────────────────────────────────────────────
// הסימון נשמר לדיסק, שורד הפעלות מחדש, ואין לו תוקף. פרק אחד שזוהה
// בטעות מסמן את כל הסדרה ('s:' + series_name), וכל פרקיה מנותבים מאז
// למסלול תיקון-הקול. אם המסלול הזה נכשל על התוכן הזה — הסדרה מתה
// לתמיד, וזה מה שקרה לסמולוויל: 215 פרקים, וכל השאר בקטלוג עובד.
//
// לכן כשל במסלול תיקון-הקול מוחק את הסימון. הניסיון הבא ייצא מהמסלול
// הרגיל; אם באמת אין שם קול, הזיהוי יסמן שוב. עלות טעות: בדיקה אחת
// של 3.5 שניות. עלות היעדר היציאה: סדרה שבורה בלי דרך לתקן.
async function forgetSilent(movie) {
  try {
    const s = await loadSilentSet();
    let changed = false;
    for (const k of silentKeys(movie)) {
      if (s.delete(k)) changed = true;
    }
    if (changed) {
      await AsyncStorage.setItem(SILENT_KEY, JSON.stringify([...s]));
    }
  } catch (_) {}
}

function silentKeys(movie) {
  const k = [];
  if (movie.id) k.push(String(movie.id));
  if (movie.series_name) k.push('s:' + movie.series_name);
  return k;
}

// ── [AVI_IS_OPENDML] AVI גדול באמת לא מתנגן, ועכשיו יש לזה הוכחה ────────
//
// דווח: "הקבצים של הזרמה AVI לא עובדים, מלא סרטים — זה מנגן, מראה את
// התצוגה המקדימה, ואז קורס אחרי שזה נהיה מופעל".
//
// זה לא המכשיר ולא הרשת. זה באג ידוע ב-extractor של Media3, ואימתתי
// אותו בקוד המקור של 1.3.1 עצמה — בדיוק הגרסה שאנחנו מביאים:
//
//   AviExtractor.java (1.3.1), שורות 74 ו-272-280:
//     public static final int FOURCC_idx1 = 0x31786469;   ← ורק הוא
//     moviEnd = moviStart + chunkHeaderHolder.size + 8;
//
//   ושורה 382:
//     durationUs = aviHeader.totalFrames * frameDurationUs;
//
// אין בקובץ הזה שום אזכור של AVIX, של indx או של OpenDML. וזה כל הסיפור:
//
// קובץ AVI שגדול מ-1GB אינו יכול להיות AVI רגיל — מגבלת 32 הסיביות של
// הפורמט. הוא נכתב כ-OpenDML (AVI 2.0): מקטע RIFF ראשון קטן, וכל שאר
// הסרט בחלקי "RIFF AVIX" נפרדים, עם אינדקס-על משלהם.
//
// ‎AviExtractor‎ של Media3 קורא את ‎idx1‎ בלבד ועוצר ב-‎moviEnd‎ של המקטע
// הראשון. התוצאה המדויקת: הסרט מתחיל, מנגן כמה שניות או דקות, ואז
// "נגמר" — ו-‎durationUs‎ שמגיע מ-‎avih‎ סופר גם הוא רק את המקטע הראשון.
//
// והכי גרוע מבחינתנו: זה **לא שגיאה**. מבחינת ExoPlayer הקובץ פשוט
// נגמר. לכן ‎onError‎ לא נורה, שום מדרגה בסולם הנפילה-אחורה לא נדרכת,
// ושום דבר לא מסלים ל-‎/vt‎. הסרט פשוט נעצר.
//
// ולכן, בניגוד למה שכתבתי כאן קודם ([AVI_GOES_NATIVE], הוסר): כן צריך
// לנתב AVI מראש. לא כניחוש, אלא כי הנגן שלנו מוכח שאינו יכול לנגן את
// הקבצים האלה עד הסוף, ואין לו דרך לגלות שהוא נכשל.
//
// הרשימה צרה בכוונה ואינה כוללת matroska/webm: ExoPlayer מנגן MKV
// מצוין, וכבר נמדד ש"להמיר כל מה שהדפדפן לא פותח" החזיר 503 לכל צופה
// שלישי (fix_vodinfo_audio.py בשרת). 'unknown' גם אינו כאן.
//
// התיקון הנכון הוא בשרת ולא כאן: ‎remux‎ של AVI ל-MP4 עם ‎-c copy‎ —
// בלי קידוד מחדש, כלומר כמעט בלי מעבד — ואז הקובץ נפתח מקומית ומדלג
// מצוין. ראה server/PROMPT_VT_SEEK.md §3.5.
const DEVICE_CANT_OPEN = ['avi', 'asf', 'mpeg-ps'];

// ── [AVI_WAIT_FOR_THE_CUT] שני הספים של ההמתנה ──────────────────────────
//
// EARLY_END_MOVED_S: מעבר לשנייה אחת של ניגון בפועל נחשב "הסרט רץ",
// ומכאן והלאה אסור לקטוע אותו. פחות מזה זה עדיין פתיחה, ואז המעבר
// להמרה מיידי כמו קודם — בלי להמתין לכלום.
const EARLY_END_MOVED_S = 1;
// EARLY_END_GAP_S: כמה חסר בסוף כדי שזה ייחשב "נקטע" ולא "נגמר".
// AviExtractor של Media3 עוצר בסוף המקטע הראשון של קובץ OpenDML, וזה
// תמיד הפרש של דקות ארוכות — לא של שניות. שתי דקות הן מרווח בטוח:
// סרט שנגמר באמת מגיע לשניות הבודדות האחרונות, וקרדיטים חתוכים לא
// יגררו המרה מיותרת.
const EARLY_END_GAP_S = 120;

// ── [FS_IS_READY_PER_FILE] מנותק שוב. ההפעלה הייתה טעות שלי ─────────────
//
// הפעלתי את ‎/fs‎ כמקור הראשי לכל סרט, על סמך מדידה של **קובץ אחד**.
// התוצאה בשדה, מיד: "ברוב הדברים והתוכן" הנגן הראשי הציג מסך שחור עם
// ‎0:00 / 0:00‎, שומר-הזמן פג אחרי 12 שניות, והסרט עבר לנגן המשני.
// כלומר שברתי את רוב הקטלוג.
//
// הטעות היא בהכללה, לא במדידה. ‎/vodinfo‎ מחזיר ‎faststart_ready‎ **לכל
// קובץ בנפרד** — זה דגל על מצב הקובץ, לא על מצב השרת. הקובץ שמדדתי
// היה מוכן; רובם אינם. ‎/fs‎ על קובץ שלא הוכן אינו מגיש וידאו בזמן,
// והנגן יושב מולו עד שהשומר פג.
//
// ראיתי את השדה הזה ב-‎/vodinfo‎ וקראתי אותו כאילו הוא מתאר את הניתוב.
// הוא מתאר את הקובץ.
//
// מה שצריך קודם כדי להחזיר את זה:
//   • או שהשרת יכין faststart לכל הקבצים מראש,
//   • או שנבדוק ‎faststart_ready‎ לפני הניגון — וזה סותר את המטרה,
//     כי ‎/vodinfo‎ עצמו עולה זמן, ובמדידה כאן הוא נמשך 11 שניות.
//
// החיסכון שעמד על הפרק היה 1.8 שניות. המחיר בפועל היה 12 שניות על
// רוב הקטלוג.
//
// ── המדידה עצמה, שנשארת נכונה ──────────────────────────────────────────
//
// ‎/fs‎ נותב בשרת, נמדד, והוא עכשיו המקור הראשי לסרטים. מה שנמדד מול
// השרת החי אחרי התיקון, עם כתובת חתומה מ-‎/vodinfo‎:
//
//     GET /fs/…  בלי חתימה      → 403 application/json   (מגיע ל-API)
//     GET /fs/…  חתומה          → 206 video/mp4
//     Range: bytes=0-4095       → 206, accept-ranges: bytes,
//                                  content-range: bytes 0-4095/2550026554
//     הבתים הראשונים            → ftyp(32) ואז moov(5,212,646) ב-32
//     אותו קובץ דרך /stream     → ftyp → free → mdat
//
// כלומר ‎/fs‎ הוא faststart אמיתי: טבלת האינדקס בהתחלה במקום בסוף.
// החיסכון הנמדד הוא סיבוב רשת אחד, בערך 1.8 שניות על קובץ של 2.5GB —
// לא ארבע שניות, ולא "פי כמה". זה מה שיש.
//
// מה שעדיין לא נבדק: Range באמצע הקובץ. נבדק רק מהתחלה (0-4095),
// והשרת החזיר את האורך המלא ב-content-range, מה שאומר שהוא מכיר את
// הקובץ כולו. אם קפיצה באמצע סרט תתחיל לעשות בעיות — זה החשוד הראשון,
// וההחזרה היא שורה אחת: ‎src={src}‎ במקום ‎src={fsSrc(src) || src}‎.
//
// למה זה בטוח למסלולים האחרים: הביטוי דורש ‎/stream/<צאט>/<הודעה>‎.
// ‎/vh‎ (תיקון קול), ‎/vt‎ (המרה), שידור חי והורדה מקומית כולם לא
// מתאימים לו, ולכן ‎fsSrc‎ מחזיר עליהם null והכתובת עוברת כמות שהיא.
//
// ── ההיסטוריה: למה זה היה מנותק [FS_IS_NOT_ROUTED] ─────────────────────
//
// הרעיון היה נכון מלכתחילה: אותו קובץ, עם ה-moov בהתחלה. השרת מדווח
// moov_at_end=true
// על קבצים של 1.65GB, כלומר טבלת האינדקס בסוף ונגן שמתחיל לנגן חייב
// קודם למשוך את הזנב. ‎/fs‎ מגיש כותרת בנויה מראש וחוסך את הסיבוב.
//
// הבעיה: **‎/fs‎ אינו מנותב ב-nginx בכלל.** נמדד מול השרת החי:
//
//     GET /fs/-1003936100530/7170   → 200  text/html   (3947 בייט)
//     GET /stream/-1003936100530/7170 → 403 application/json
//     GET /vh/-1001/1/index.m3u8      → 403 application/json
//
// ‎/stream‎ ו-‎/vh‎ מגיעים ל-API ונבלמים בבדיקת החתימה. ‎/fs‎ לא מגיע
// לשום מקום: הוא נופל ל-SPA fallback ומקבל את **דף הבית של האתר**,
// עם 200 ועם ‎Content-Type: text/html‎.
//
// ומה שזה עשה: ‎src={fsSrc(src) || src}‎ הפך **כל** כתובת ‎/stream‎ שהגיעה
// לנגן הנייטיב בטלפון לכתובת ‎/fs‎. כלומר הנגן קיבל דף HTML במקום סרט,
// על כל פריט בקטלוג, תמיד. ExoPlayer מריח 3947 בייט של HTML, נכשל
// בזיהוי מכולה, זורק שגיאה — ומשם מתחילה כל שרשרת הנפילה-אחורה:
// החלפת סוג זרם, שלושה ניסיונות חוזרים, ‎/vt‎, ה-WebView. זה מה שדוד
// ראה כ"נגן נפתח, קורס, נפתח, קורס".
//
// זה גם מסביר למה הטלוויזיה הייתה תקינה: שם ‎fsSrc‎ הופעל רק במסלול
// תיקון-הקול, ולכן הנגן קיבל ‎/stream‎ אמיתי.
//
// וזה מסביר את ההוכחה של דוד: VLC פתח את אותו פריט מ-‎/stream‎ והציג
// מיד 1:34:20 וניגן. הקובץ תקין, השרת תקין — הכתובת שהעברנו לא הייתה.
//
// נשארת לשימוש עתידי, כשיהיה faststart לכל הקבצים.
// eslint-disable-next-line no-unused-vars
function fsSrc(src) {
  if (!src) return null;
  const m = String(src).match(/^(.*)\/stream\/(-?\d+)\/(\d+)(\?.*)?$/);
  if (!m) return null;
  return `${m[1]}/fs/${m[2]}/${m[3]}${m[4] || ''}`;
}

function buildSrc(movie, startTime = 0) {
  const vid = cleanVideoRef(movie.video_id || movie.video_url || '');
  const type = movie.type || 'direct';
  const t = Math.max(0, Math.floor(startTime || 0));
  if (!vid) return null;
  // Decrypted offline downloads are served from a local file:// path - play
  // it directly as a native video, skip every remote-service pattern below.
  if (vid.startsWith('file://')) return vid;
  if (vid.includes('kaltura.com')) return vid;
  const kalturaMatch = vid.match(/^(\d+)\/(\d+)\/([a-zA-Z0-9_]+)$/);
  if (type === 'kaltura' || kalturaMatch) {
    const parts = vid.split('/');
    if (parts.length >= 3)
      return `https://cdnapisec.kaltura.com/p/${parts[0]}/embedPlaykitJs/uiconf_id/${parts[1]}?iframeembed=true&entry_id=${parts[2]}`;
    return null;
  }
  if (type === 'youtube' || vid.includes('youtube.com') || vid.includes('youtu.be')) {
    const m = vid.match(/(?:v=|youtu\.be\/)([^&/?]+)/);
    const base = `https://www.youtube.com/embed/${m ? m[1] : vid}?autoplay=1`;
    return t > 0 ? `${base}&start=${t}` : base;
  }
  if (type === 'drive' || vid.includes('drive.google.com')) {
    const m = vid.match(/\/d\/([^/?]+)/);
    return `https://drive.google.com/file/d/${m ? m[1] : vid}/preview`;
  }
  if (type === 'vimeo' || vid.includes('vimeo.com')) {
    const m = vid.match(/vimeo\.com\/(\d+)/);
    const base = `https://player.vimeo.com/video/${m ? m[1] : vid}?autoplay=1`;
    return t > 0 ? `${base}#t=${t}s` : base;
  }
  if (type === 'dailymotion' || vid.includes('dailymotion.com')) {
    const m = vid.match(/(?:video\/|dai\.ly\/)([a-zA-Z0-9]+)/);
    return `https://www.dailymotion.com/embed/video/${m ? m[1] : vid}?autoplay=1`;
  }
  if (type === 'streamable' || vid.includes('streamable.com')) {
    const m = vid.match(/streamable\.com\/([a-zA-Z0-9]+)/);
    return `https://streamable.com/e/${m ? m[1] : vid}?autoplay=1`;
  }
  if (type === 'rumble' || vid.includes('rumble.com')) {
    const m = vid.match(/(?:embed\/|video\/)([a-zA-Z0-9]+)/);
    return `https://rumble.com/embed/${m ? m[1] : vid}/`;
  }
  if (type === 'archive' || vid.includes('archive.org')) {
    const m = vid.match(/archive\.org\/(?:embed|details)\/([^/?]+)/);
    return `https://archive.org/embed/${m ? m[1] : vid}`;
  }
  if (type === 'kan' || vid.includes('kan.org.il'))
    return `https://www.kan.org.il/General/Embed.aspx?id=${vid}`;
  if (type === 'okru' || vid.includes('ok.ru')) {
    const m = vid.match(/ok\.ru\/video\/(\d+)/);
    return `https://ok.ru/videoembed/${m ? m[1] : vid}`;
  }
  if (type === 'telegram' || vid.includes('t.me')) {
    if (vid.startsWith('http') && !vid.includes('t.me')) return vid;
    const tgId = vid.replace(/^https?:\/\/t\.me\//, '');
    const parts = tgId.split('/').filter(Boolean);
    const chanRaw = parts[0] || '';
    const msgId = parts[parts.length - 1];
    if (/^\d+$/.test(chanRaw) && msgId) return `${TG_PROXY}/stream/${chanRaw}/${msgId}`;
    const numericId = TG_CHANNELS[chanRaw] || TG_CHANNELS[chanRaw.toLowerCase()];
    if (numericId && msgId) return `${TG_PROXY}/stream/${numericId}/${msgId}`;
    return `https://t.me/${tgId}?embed=1&mode=tme`;
  }
  if (type === 'jellyfin') {
    const server = (movie.jellyfin_server || '').replace(/\/$/, '');
    const apiKey = movie.jellyfin_api_key || '';
    return server && vid ? `${server}/web/index.html#!/video?id=${vid}&api_key=${apiKey}` : null;
  }
  return vid.startsWith('http') ? vid : null;
}

// ── [WHO_FAILED] מה ExoPlayer אמר, לפני שה-WebView לקח את המקום ──────────
//
// כשניגון נייטיבי נכשל אנחנו נופלים ל-WebView, וההודעה שהצופה רואה בסוף
// היא של ה-WebView בלבד ("shaka … | hls …"). מה שהנגן הנייטיבי דיווח —
// קוד השגיאה של ExoPlayer, או שומר-הזמן שלו — נעלם בדרך, וזה בדיוק
// החלק שחסר כדי לדעת מי משניהם נכשל ולמה.
//
// הפונקציה הזאת מקצרת את האירוע לשורה אחת שנכנסת למסך השגיאה. צילום
// מסך אחד מספר עכשיו את כל הסיפור: מה הכתובת שמתנגנת בפועל, מה
// ExoPlayer החזיר, ומה הדפדפן החזיר אחריו.
function errBrief(e) {
  if (!e) return '';
  if (e.watchdog) return 'watchdog (לא נפתח בזמן)';
  const x = e.error || e;
  // [ERROR_SAYS_WHERE_IT_DIED] המסלול שעליו זה נשבר, כשהנגן צירף אותו.
  const where = [e.zvRoute, e.zvVariant].filter(Boolean).join(' ');
  // [RNV_PREFIXES_EVERY_CODE_WITH_2] ‎react-native-video‎ מדביק "2" לכל
  // קוד, ולכן ‎23003‎ שעל המסך הוא ‎3003‎ של media3. מציגים את הקוד
  // האמיתי כדי שמה שכתוב יתאים למה שמחפשים בתיעוד.
  const code = e.zvCode || x.errorCode;
  // [SCRUB_URLS_OUT_OF_ERRORS] ‎ExoPlayer‎ שותל את הכתובת בטקסט השגיאה
  // שלו ("Response code: 403, URL: http://…"), וההודעה הזו מוצגת על
  // הסרט. מחליפים כל כתובת בטביעת אצבע.
  return scrubUrls([where && `[${where}]`, code,
          x.errorString || x.errorException || x.message]
    .filter(Boolean).join(' ')).slice(0, 120);
}

function isHlsUrl(src) {
  return src?.includes('.m3u8') || src?.includes('Manifest.ism');
}

function isIframeUrl(src, type) {
  if (!src) return false;
  const iframeTypes = ['youtube', 'drive', 'vimeo', 'dailymotion', 'streamable', 'rumble', 'archive', 'kan', 'okru', 'kaltura', 'jellyfin'];
  if (iframeTypes.includes(type)) return true;
  return ['youtube.com', 'youtu.be', 'drive.google.com', 'vimeo.com', 'dailymotion.com',
    'streamable.com', 'rumble.com', 'archive.org', 'kan.org.il', 'ok.ru', 't.me', 'kaltura.com']
    .some(d => src.includes(d));
}

// בריחת HTML לתוכן ולתכונות. שדות התוכן (title, episode_title, וכתובת
// ה-src של ה-iframe) מגיעים מהקטלוג ומוזרקים ל-HTML של הנגן; בלי בריחה,
// גרש כפול בכתובת שובר מתוך התכונה ומאפשר הזרקת סקריפט — מסוכן במיוחד כאן
// כי ל-WebView יש הרשאות גישה לקבצים מקומיים.
const escHtml = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = s => escHtml(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function buildPlayerHtml(movie, src, startTime, isLive, hasNext, isTv,
                         nextEpTitle, liveMulti, nativeErr) {
  const movieJson = JSON.stringify(movie).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  const hls = isHlsUrl(src);
  const iframe = isIframeUrl(src, movie.type || 'direct');
  const episodeLabel = movie.episode_title
    ? `פרק ${escHtml(movie.episode_number)} - ${escHtml(movie.episode_title)}`
    : movie.episode_number ? `פרק ${escHtml(movie.episode_number)}` : '';

  if (iframe) {
    return `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">
<style>*{margin:0;padding:0;box-sizing:border-box}body{background:#000;display:flex;flex-direction:column;height:100vh;overflow:hidden}
.bar{flex-shrink:0;height:56px;background:rgba(0,0,0,.85);display:flex;align-items:center;padding:0 14px;direction:rtl;gap:12px}
.x{background:none;border:none;color:#fff;font-size:22px;cursor:pointer;padding:8px;line-height:1;flex-shrink:0}
.ttl{flex:1;text-align:center;color:#fff;font:700 14px/1.3 Arial;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ep{color:rgba(255,255,255,.6);font-size:11px;font-family:Arial}
iframe{flex:1;border:none;width:100%;min-height:0}
</style></head><body>
<div class="bar">
  <button class="x" onclick="postMsg({type:'close'})">✕</button>
  <div style="flex:1;text-align:center">
    <div class="ttl">${escHtml(movie.title)}</div>
    ${episodeLabel ? `<div class="ep">${episodeLabel}</div>` : ''}
  </div>
  <div style="width:36px"></div>
</div>
<iframe src="${escAttr(src)}" allowfullscreen allow="autoplay;encrypted-media;picture-in-picture;fullscreen"></iframe>
<script>
function postMsg(m){try{window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(m));}catch{}}
</script>
</body></html>`;
  }

  // Native video — HLS via Shaka Player (→ HLS.js fallback → native), or direct MP4/stream
  return `<!DOCTYPE html><html><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">
<style>
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes fadeInOut{0%{opacity:0;transform:translateY(-50%) scale(.7)}25%{opacity:1;transform:translateY(-50%) scale(1.1)}70%{opacity:1}100%{opacity:0}}
@keyframes resumeFade{0%{opacity:0;transform:translateX(-50%) translateY(-8px)}15%{opacity:1;transform:translateX(-50%) translateY(0)}80%{opacity:1}100%{opacity:0}}
@keyframes liveDot{0%,100%{box-shadow:0 0 0 0 rgba(229,9,36,.6)}50%{box-shadow:0 0 0 6px rgba(229,9,36,0)}}
/* דילוג: הדיסקית נכנסת רכה וגדלה קלות ביציאה — אותה תנועה שיש לנגן
   הנייטיב, כדי ששני הנגנים יראו זהים. אין יותר ריבוע קופץ. */
@keyframes skipPulse{0%{opacity:0;transform:scale(.82)}18%{opacity:1;transform:scale(1)}62%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.12)}}
@keyframes skipRingL{0%{transform:rotate(0)}100%{transform:rotate(-38deg)}}
@keyframes skipRingR{0%{transform:rotate(0)}100%{transform:rotate(38deg)}}
@keyframes holdIn{0%{opacity:0;transform:translateX(-50%) translateY(-6px)}100%{opacity:1;transform:translateX(-50%) translateY(0)}}
@keyframes holdChev{0%,100%{opacity:.35}50%{opacity:1}}
@keyframes nextIn{0%{opacity:0;transform:translateY(14px)}100%{opacity:1;transform:translateY(0)}}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:100%;height:100%;background:#000;overflow:hidden}
#wrap{position:relative;width:100vw;height:100vh;background:#000;overflow:hidden}
video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
#loader{position:absolute;inset:0;z-index:5;background:#000;display:flex;align-items:center;justify-content:center}
/* הודעת כשל ניגון. עד עכשיו כשל של Shaka ושל HLS.js הסתיים בספינר שמסתובב
   לנצח, בלי שום דרך לדעת מה קרה — לא לצופה ולא לנו. */
#playerr{position:absolute;inset:0;z-index:7;background:#000;display:none;
  flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;
  color:#fff;font-family:Arial;text-align:center;direction:rtl}
#playerr .t{font-size:16px;font-weight:700}
#playerr .d{font-size:12px;color:#888;direction:ltr;word-break:break-all;max-width:90%}
.spin{width:44px;height:44px;border:4px solid rgba(255,255,255,.2);border-top:4px solid #e91e8c;border-radius:50%;animation:spin 1s linear infinite}
#overlay{position:absolute;inset:0;z-index:10}
/* direction:ltr במכוון, ולא לפי כיוון הכתיבה: ה-✕ הוא הילד הראשון ולכן
   נשאר תמיד בשמאל — אותו מקום כמו בנגן הנייטיב. סמל השידור לטלוויזיה
   (CastLayer) יושב בימין הפיזי מעל ה-WebView, ולכן הפער מימין: בלעדיו
   כפתור השיתוף נוחת בדיוק מתחתיו. הכותרת יוצאת ~20px מהמרכז בגלל הפער,
   וזה מחיר סביר על סרגל מדורג בנגן-גיבוי. */
#topbar{position:absolute;top:0;left:0;right:0;z-index:30;padding:14px 58px 40px 16px;
  background:linear-gradient(to bottom,rgba(0,0,0,.82) 0%,transparent 100%);
  display:flex;align-items:flex-start;justify-content:space-between;direction:ltr;
  opacity:1;transition:opacity .3s}
.xbtn{background:none;border:none;color:#fff;cursor:pointer;padding:4px;line-height:1;
  display:flex;align-items:center;justify-content:center;-webkit-tap-highlight-color:transparent;outline:none;font-size:26px}
#ttl{flex:1;text-align:center;padding-top:2px}
#ttl .main{color:#fff;font:700 15px/1.3 Arial;text-shadow:0 1px 6px rgba(0,0,0,.9)}
#ttl .sub{color:rgba(255,255,255,.7);font:12px Arial;margin-top:2px}
#bottombar{position:absolute;bottom:0;left:0;right:0;z-index:30;padding:40px 20px 20px;
  background:linear-gradient(to top,rgba(0,0,0,.55) 0%,transparent 100%);
  transition:opacity .3s;opacity:1;direction:ltr}
#progwrap{width:100%;padding:8px 0;margin-bottom:12px;cursor:pointer;touch-action:none}
#progtrack{position:relative;height:3px;background:rgba(255,255,255,.25);border-radius:3px}
#progfill{position:absolute;top:0;left:0;height:100%;width:0%;background:#e91e8c;border-radius:3px}
#progdot{position:absolute;top:50%;left:0%;transform:translate(-50%,-50%);width:13px;height:13px;border-radius:50%;background:#e91e8c;box-shadow:0 0 6px rgba(233,30,140,.7)}
.brow{display:flex;align-items:center;justify-content:space-between}
.bleft{display:flex;align-items:center;gap:16px}
.bright{display:flex;align-items:center;gap:8px}
.ibtn{background:none;border:none;color:#fff;width:42px;height:42px;border-radius:50%;cursor:pointer;
  display:flex;align-items:center;justify-content:center;-webkit-tap-highlight-color:transparent;font-size:20px}
#timestr{color:rgba(255,255,255,.75);font:12px Arial;white-space:nowrap}
.livedot{display:inline-flex;align-items:center;gap:6px;color:#fff;font:900 12px Arial}
.livedot span{width:8px;height:8px;border-radius:50%;background:#E50924;display:inline-block;animation:liveDot 1.5s ease-in-out infinite}
/* חלון המהירות. יושב מעל הפקדים ונסגר בלחיצה מחוץ לו. */
#ratesheet{display:none;position:absolute;right:16px;bottom:96px;z-index:60;
  background:rgba(22,24,30,0.97);border-radius:14px;padding:12px 10px;min-width:170px;
  box-shadow:0 10px 30px rgba(0,0,0,0.5);}
#ratesheet.on{display:block}
.rshead{color:#9aa0a6;font-size:12px;padding:2px 10px 8px;text-align:right}
.rsopt{display:flex;align-items:center;justify-content:space-between;gap:10px;
  color:#e8eaed;font-size:15px;padding:10px 12px;border-radius:9px;cursor:pointer}
.rsopt.sel{background:rgba(47,109,246,0.22);color:#8db4ff;font-weight:700}
#ratelbl{position:absolute;bottom:-2px;left:50%;transform:translateX(-50%);
  font-size:9px;font-weight:700;color:#8db4ff;letter-spacing:-0.3px}
#ratebtn{position:relative}
/* ── תג ה-×2 ───────────────────────────────────────────────────────────────
   היה: מלבן שחור אטום עם "×2 ⏩" — אימוג'י שכל מכשיר מצייר אחרת, ולכן
   נראה כמו מדבקה שהודבקה על הסרט. עכשיו: גלולה שקופה-מטושטשת בגובה קבוע,
   עם "2x" בספרות הגופן עצמו ושני שברונים מצוירים שמהבהבים — אותה שפה
   עיצובית של שאר הפקדים, ובלי שום תו שתלוי בגופן המכשיר. */
#holdbadge{display:none;position:absolute;top:26px;left:50%;transform:translateX(-50%);
  z-index:60;background:rgba(18,18,20,.62);-webkit-backdrop-filter:blur(14px);
  backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.14);
  box-shadow:0 6px 22px rgba(0,0,0,.42);border-radius:999px;padding:0 15px;height:34px;
  align-items:center;gap:8px}
#holdbadge.on{display:flex;animation:holdIn .18s ease-out forwards}
#holdbadge .hb2x{color:#fff;font:800 14px/1 Arial;letter-spacing:.6px}
#holdbadge .hbchev{display:flex;align-items:center;gap:1px}
#holdbadge .hbchev svg:nth-child(1){animation:holdChev .9s ease-in-out infinite}
#holdbadge .hbchev svg:nth-child(2){animation:holdChev .9s ease-in-out .15s infinite}
#ctrls{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);
  display:flex;align-items:center;gap:32px;z-index:20;transition:opacity .3s}
.cbtn{background:none;border:none;color:#fff;width:62px;height:62px;border-radius:50%;cursor:pointer;
  display:flex;align-items:center;justify-content:center;position:relative;-webkit-tap-highlight-color:transparent;outline:none}
/* המספר יושב בתוך ה-SVG עצמו, ולכן אין יותר .num למקם */
/* ── חיווי הדילוג ±10 ─────────────────────────────────────────────────────
   היה: ריבוע עם "▶▶" ו-"+10 שניות" מתחתיו — שני אימוג'ים וקופסה, בדיוק
   מה שנראה זול. עכשיו: דיסקית עגולה שקופה עם אותו אייקון חץ-מעגלי של
   כפתורי הדילוג (אותה גאומטריה בדיוק: קשת סביב (24,24) והמספר במרכז),
   שמסתובב קלות לכיוון הדילוג. העין רואה את אותו סמל שנלחץ, זז. */
#skipanim{position:absolute;top:50%;margin-top:-37px;z-index:20;display:none;
  width:74px;height:74px;border-radius:50%;background:rgba(18,18,20,.5);
  -webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);
  border:1px solid rgba(255,255,255,.1);align-items:center;justify-content:center}
#skipanim.on{display:flex;animation:skipPulse .62s cubic-bezier(.22,.61,.36,1) forwards}
#skipanim svg{width:40px;height:40px}
#nextcard{display:none;position:absolute;bottom:92px;right:16px;z-index:40;
  background:rgba(14,14,16,.9);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);
  border:1px solid rgba(255,255,255,.12);box-shadow:0 10px 32px rgba(0,0,0,.5);
  border-radius:14px;padding:13px 16px;direction:rtl;min-width:190px;max-width:62%}
#nextcard.on{display:block;animation:nextIn .24s ease-out forwards}
#nextcard .nclbl{color:rgba(255,255,255,.5);font:11px Arial;letter-spacing:.3px;margin-bottom:3px}
#nextcard .nctitle{color:#fff;font:700 13px/1.35 Arial;overflow:hidden;
  text-overflow:ellipsis;white-space:nowrap}
#nextcard .nctitle:empty{display:none}
#nextcard .ncbtn{display:flex;align-items:center;justify-content:center;gap:7px;
  margin-top:10px;background:#e91e8c;border:none;color:#fff;padding:9px 0;border-radius:9px;
  font:700 13px Arial;cursor:pointer;width:100%;-webkit-tap-highlight-color:transparent}
#nextcard .ncbtn:active{background:#c81878}
#resumetoast{display:none;position:absolute;top:70px;left:50%;transform:translateX(-50%);z-index:50;
  background:rgba(0,0,0,.72);border-radius:20px;padding:8px 18px;color:#fff;font:600 13px Arial;
  white-space:nowrap;pointer-events:none;border:1px solid rgba(255,255,255,.15)}
</style>
</head><body>
<div id="wrap">
  <div id="loader"><div class="spin"></div></div>
  <div id="playerr"><div class="t">לא הצלחתי לנגן את הפריט הזה</div><div class="d" id="playerrd"></div></div>
  <div id="overlay">
    <div id="topbar">
      <button class="xbtn" id="closebtn">✕</button>
      <div id="ttl">
        <div class="main">${escHtml(movie.title)}</div>
        ${episodeLabel ? `<div class="sub">${episodeLabel.replace(/</g, '&lt;')}</div>` : ''}
      </div>
      <button class="xbtn" id="sharebtn" style="font-size:18px">⤴</button>
    </div>
    <div id="ctrls">
      ${isLive ? '' : `<button class="cbtn" id="skipback">
        <svg width="44" height="44" viewBox="0 0 48 48" fill="none"><g transform="scale(-1,1) translate(-48,0)"><path d="M 37.86 16 A 16 16 0 1 1 24 8" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none"/><path d="M 24 3.5 L 30.5 8 L 24 12.5 Z" fill="#fff"/></g><text x="24" y="27.5" text-anchor="middle" font-family="Arial" font-size="13" font-weight="700" fill="#fff">10</text></svg></button>`}
      <button class="cbtn" style="width:58px;height:58px" id="playbtn">
        <svg id="pauseIcon" width="28" height="28" viewBox="0 0 28 28" fill="white"><rect x="3" y="3" width="8" height="22" rx="2"/><rect x="17" y="3" width="8" height="22" rx="2"/></svg>
        <svg id="playIcon" width="28" height="28" viewBox="0 0 28 28" fill="white" style="display:none"><polygon points="5,2 26,14 5,26"/></svg>
      </button>
      ${isLive ? '' : `<button class="cbtn" id="skipfwd">
        <svg width="44" height="44" viewBox="0 0 48 48" fill="none"><path d="M 37.86 16 A 16 16 0 1 1 24 8" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none"/><path d="M 24 3.5 L 30.5 8 L 24 12.5 Z" fill="#fff"/><text x="24" y="27.5" text-anchor="middle" font-family="Arial" font-size="13" font-weight="700" fill="#fff">10</text></svg></button>`}
    </div>
    <div id="bottombar">
      ${isLive ? '' : `<div id="progwrap"><div id="progtrack"><div id="progfill"></div><div id="progdot"></div></div></div>`}
      <div class="brow">
        <div class="bleft">
          <button class="ibtn" id="mutebtn"></button>
          ${isLive
            ? '<div class="livedot"><span></span>LIVE</div>'
            : '<div id="timestr">0:00 / 0:00</div>'}
        </div>
        <div class="bright">
          ${isLive ? '' : '<button class="ibtn" id="ratebtn" title="מהירות"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg><span id="ratelbl"></span></button>'}
          <button class="ibtn" id="pipbtn" style="display:none"></button>
          <button class="ibtn" id="fsbtn"></button>
        </div>
      </div>
    </div>
    <div id="skipanim"></div>
    ${hasNext ? `<div id="nextcard"><div class="nclbl">הפרק הבא</div><div class="nctitle" id="nexttitle">${escHtml(nextEpTitle || '')}</div><button class="ncbtn" id="ncbtn"><svg width="13" height="13" viewBox="0 0 24 24" fill="#fff"><polygon points="4,3 17,12 4,21"/><rect x="18" y="3" width="3" height="18" rx="1.2"/></svg><span>המשך לפרק הבא</span></button></div>` : ''}
    <div id="resumetoast"></div>
    <div id="ratesheet">
      <div class="rshead">מהירות הפעלה</div>
      <div class="rsopts" id="rsopts"></div>
    </div>
    <div id="holdbadge"><span class="hb2x">2x</span><span class="hbchev"><svg width="9" height="12" viewBox="0 0 9 12" fill="#fff"><polygon points="0,0 9,6 0,12"/></svg><svg width="9" height="12" viewBox="0 0 9 12" fill="#fff"><polygon points="0,0 9,6 0,12"/></svg></span></div>
  </div>
</div>
${hls ? `<script>${escapeForInlineScript(SHAKA_PLAYER_SOURCE)}</script>
<script>${escapeForInlineScript(HLS_JS_SOURCE)}</script>` : ''}
<script>
(function(){
var MOVIE = ${movieJson};
var START = ${Math.max(0, Math.floor(startTime || 0))};
var IS_LIVE = ${isLive ? 'true' : 'false'};
// [LIVE_FAILOVER] ערוץ חי עם מקורות גיבוי. הקבועים מגיעים מ-
// src/utils/liveFailover.js, כדי שלא תהיה הגדרה שנייה ל"מת".
var LIVE_MULTI = ${liveMulti ? 'true' : 'false'};
var LF_START_MS = ${LIVE_START_MS};
var LF_STALL_MS = ${LIVE_STALL_MS};
var LF_ERR_MS = ${LIVE_ERR_MS};
var LF_TICK_MS = ${LIVE_TICK_MS};
// [WHO_FAILED] מה הנגן הנייטיבי דיווח לפני שהגענו לכאן, אם הגענו מכשל
// שלו. נכנס למסך השגיאה כדי שצילום מסך אחד יספיק לאבחון.
var NATIVE_ERR = ${JSON.stringify(nativeErr || '')};
var IS_TV = ${isTv ? 'true' : 'false'};
var SRC = ${JSON.stringify(src)};
var IS_HLS = ${hls ? 'true' : 'false'};
// שומר-הזמן שבין שלב לשלב בשרשרת הנגנים — אותו מספר שהצד הנייטיבי
// משתמש בו כדי להחליף מנוע, ואותו מספר שהאתר מריץ. ראה liveFailover.js.
var ENGINE_MS = ${LIVE_ENGINE_MS};
var STREAM_BACKEND_URL = 'https://zovex.duckdns.org';

function postMsg(m){try{window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(m));}catch{}}

// [LINKS_NEVER_REACH_THE_SCREEN] חייב להישאר זהה ל-srcTag שב-utils/srcTag.js,
// אחרת אותו קישור יקבל שני מספרים שונים ואי אפשר יהיה להשוות דיווחים.
function srcTag(u){
  u=String(u||'');if(!u)return 'ללא מקור';
  var r=u.indexOf('/vt/')>=0?'vt':u.indexOf('/vh/')>=0?'vh':
        u.indexOf('/fs/')>=0?'fs':u.indexOf('/stream/')>=0?'stream':
        (u.indexOf('127.0.0.1')>=0||u.indexOf('localhost')>=0)?'הורדה':'חיצוני';
  var pa=u.split('?')[0].split('#')[0];
  var m=pa.match(/\\.([a-z0-9]{2,5})$/i), ex=m?m[1].toLowerCase():'';
  var h=5381;for(var i=0;i<u.length;i++){h=((h*33)^u.charCodeAt(i))>>>0;}
  return r+(ex?' '+ex:'')+' #'+('000'+(h%65536).toString(16)).slice(-4);
}
function scrubUrls(x){
  return String(x||'').replace(/\\b(?:https?|rtmp|rtsp):\\/\\/[^\\s"'<>)\\]]+/gi,
    function(m){return '<'+srcTag(m)+'>';});
}

// ── MediaSession (lock-screen controls) ──────────────────────
function setupMediaSession(videoEl){
  if(!('mediaSession' in navigator))return;
  var art=MOVIE.poster_url?[{src:MOVIE.poster_url,sizes:'512x512',type:'image/jpeg'}]:[];
  try{navigator.mediaSession.metadata=new MediaMetadata({title:MOVIE.title||'ZOVEX',artist:MOVIE.year?String(MOVIE.year):'',artwork:art});}catch{}
  var seek=function(s){try{videoEl.currentTime=Math.max(0,videoEl.currentTime+s);}catch{}};
  var safe=function(a,h){try{navigator.mediaSession.setActionHandler(a,h);}catch{}};
  safe('play',function(){videoEl.play().catch(function(){});});
  safe('pause',function(){videoEl.pause();});
  safe('seekbackward',function(d){seek(-((d&&d.seekOffset)||10));});
  safe('seekforward',function(d){seek((d&&d.seekOffset)||10);});
  safe('stop',function(){videoEl.pause();videoEl.currentTime=0;});
  try{navigator.mediaSession.playbackState='playing';}catch{}
}
function clearMediaSession(){
  if(!('mediaSession' in navigator))return;
  try{navigator.mediaSession.metadata=null;}catch{}
  ['play','pause','seekbackward','seekforward','stop'].forEach(function(a){
    try{navigator.mediaSession.setActionHandler(a,null);}catch{}
  });
  try{navigator.mediaSession.playbackState='none';}catch{}
}

// ── HLS auto-refresh every 25 min (updates stream URL without page reload) ──
var _refreshTimer=null;
var _currentSrc=[SRC];
function _startRefresh(shakaPl){
  if(_refreshTimer)clearInterval(_refreshTimer);
  _refreshTimer=setInterval(function(){
    fetch(STREAM_BACKEND_URL+'/api/refresh-stream',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({current_src:_currentSrc[0]})})
    .then(function(r){return r.ok?r.json():null;}).then(function(d){
      if(!d)return;
      var ns=d.hls_url||d.url;
      if(!ns||ns===_currentSrc[0])return;
      _currentSrc[0]=ns;
      if(shakaPl){
        // [REFRESH_KEEPS_THE_PLACE] טעינת כתובת מחודשת בלי מיקום
        // החזירה סרט להתחלה כל 25 דקות.
        var _at=(!IS_LIVE&&vid)?vid.currentTime:0;
        var _rate=vid?vid.playbackRate:1;
        try{shakaPl.load(ns).then(function(){
          try{if(_at>1)vid.currentTime=_at;if(_rate&&_rate!==1)vid.playbackRate=_rate;}catch{}
        }).catch(function(){});}catch{}
      }
    }).catch(function(){});
  },25*60*1000);
}

var HAS_NEXT=${hasNext ? 'true' : 'false'};
// ראה src/utils/nextEpLead.js — אותו חישוב בדיוק, כדי ששני הנגנים יציגו
// את הכרטיס באותו רגע. נגזר מהאורך האמיתי כשהוא נודע, ולא מספר קבוע.
var NEXT_LEAD_MIN=${NEXT_EP_MIN_LEAD}, NEXT_LEAD_MAX=${NEXT_EP_MAX_LEAD}, NEXT_LEAD_RATIO=${NEXT_EP_LEAD_RATIO};
function nextLead(d){
  if(!d||!isFinite(d)||d<=0)return NEXT_LEAD_MIN;
  return Math.min(NEXT_LEAD_MAX,Math.max(NEXT_LEAD_MIN,Math.round(d*NEXT_LEAD_RATIO)));
}
var vid=null, dragging=false, hideTimer=null, ctrlsVisible=true, isFullscreen=false, nextShown=false;

var overlay=document.getElementById('overlay');
var loader=document.getElementById('loader');
var ctrls=document.getElementById('ctrls');
var topbar=document.getElementById('topbar');
var bottombar=document.getElementById('bottombar');
var progwrap=document.getElementById('progwrap');
var progfill=document.getElementById('progfill');
var progdot=document.getElementById('progdot');
var timestr=document.getElementById('timestr');
var playIcon=document.getElementById('playIcon');
var pauseIcon=document.getElementById('pauseIcon');
var skipanim=document.getElementById('skipanim');
var NEAR_END=60, NEAR_RATIO=0.95;

function fmt(s){if(!s||isNaN(s)||!isFinite(s))return'0:00';var m=Math.floor(s/60);return m+':'+(Math.floor(s%60)+'').padStart(2,'0');}
function usableDur(v){if(!v)return 0;if(Number.isFinite(v.duration)&&v.duration>0)return v.duration;try{if(v.seekable&&v.seekable.length>0){var e=v.seekable.end(v.seekable.length-1);if(Number.isFinite(e)&&e>0)return e;}}catch{}return 0;}

function onProgress(){
  var dur=usableDur(vid);
  if(!dur||!Number.isFinite(dur))return;
  var finished=(dur-vid.currentTime)<=NEAR_END||(vid.currentTime/dur)>=NEAR_RATIO;
  postMsg({type:'progress',position:finished?0:Math.floor(vid.currentTime),duration:Math.floor(dur)});
}

setInterval(function(){if(vid&&!vid.paused&&!vid.ended)onProgress();},5000);

function updateUI(){
  if(!vid)return;
  var dur=usableDur(vid);
  var ct=vid.currentTime;
  // [WEB_SEEK_PREVIEW_COMMIT] בזמן גרירה האצבע קובעת את התצוגה;
  // timeupdate לא נלחם בה.
  if(!IS_LIVE&&progfill&&dur>0&&!dragging){var pct=(ct/dur)*100;progfill.style.width=pct+'%';if(progdot)progdot.style.left=pct+'%';}
  if(!IS_LIVE&&timestr)timestr.textContent=fmt(ct)+' / '+fmt(dur);
  playIcon.style.display=vid.paused?'block':'none';
  pauseIcon.style.display=vid.paused?'none':'block';
  renderMuteIcon(vid.muted);
  checkNextEp();
}

// כפתור השידור לטלוויזיה הוא רכיב נייטיב מעל ה-WebView, ולכן הוא לא מושפע
// מהשקיפות של הסרגל כאן. מדווחים כל שינוי החוצה כדי שהוא ייעלם ויופיע יחד איתו.
function reportCtrls(v){postMsg({type:'ctrls',visible:!!v});}
function hideCtrls(){
  ctrlsVisible=false;
  [topbar,bottombar,ctrls].forEach(function(el){el.style.opacity=0;el.style.pointerEvents='none';});
  reportCtrls(false);
}

function showCtrls(){
  ctrlsVisible=true;
  overlay.style.opacity=1;topbar.style.opacity=1;bottombar.style.opacity=1;ctrls.style.opacity=1;
  overlay.style.pointerEvents='auto';topbar.style.pointerEvents='auto';bottombar.style.pointerEvents='auto';ctrls.style.pointerEvents='auto';
  reportCtrls(true);
  clearTimeout(hideTimer);
  hideTimer=setTimeout(hideCtrls,3500);
}

function toggleCtrls(){if(ctrlsVisible){clearTimeout(hideTimer);hideCtrls();}else{showCtrls();}}
function checkNextEp(){
  if(!HAS_NEXT||!vid||IS_LIVE)return;
  var card=document.getElementById('nextcard');
  if(!card)return;
  var dur=usableDur(vid);if(!dur||dur<30)return;
  // מוצג כשנכנסים לחלון ומוסתר כשיוצאים ממנו. קודם nextShown היה דלת
  // אחת בלבד: גרירה אחורה השאירה את הכרטיס על המסך עד סוף הפרק.
  var inWindow = vid.currentTime>0 && (dur-vid.currentTime)<=nextLead(dur);
  if(inWindow===nextShown)return;
  nextShown=inWindow;
  card.classList.toggle('on',inWindow);
  if(inWindow)showCtrls();
}
function goNextEp(){postMsg({type:'next_episode'});}
// addEventListener ולא onclick בתוך ה-HTML: כל הסקריפט הזה עטוף ב-IIFE,
// ולכן goNextEp אינה על window — ‎onclick="goNextEp()"‎ נפתר מול הסקופ
// הגלובלי וזרק ReferenceError בכל לחיצה. זה היה **הכפתור המרכזי של
// המשך-לפרק-הבא, מתחיל ועד סוף, בלי שום פעולה**.
(function(){
  var b=document.getElementById('ncbtn');
  if(b)b.addEventListener('click',function(e){e.stopPropagation();goNextEp();});
})();

overlay.addEventListener('click',function(e){if(e.target===overlay)toggleCtrls();});
showCtrls();

function togglePlay(){if(!vid)return;vid.paused?vid.play():vid.pause();}
function toggleMute(){
  if(!vid)return;
  vid.muted=!vid.muted;
  updateUI();
}
function renderMuteIcon(muted){
  var btn=document.getElementById('mutebtn');
  if(!btn)return;
  if(muted){
    btn.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="1" y1="1" x2="23" y2="23"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"/><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="8" y1="22" x2="16" y2="22"/></svg>';
  } else {
    btn.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';
  }
}

function goFullscreen(){
  isFullscreen=!isFullscreen;
  postMsg({type:'fullscreen',enter:isFullscreen});
  renderFsIcon(isFullscreen);
}
function renderFsIcon(fs){
  var btn=document.getElementById('fsbtn');
  if(!btn)return;
  if(fs){
    btn.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>';
  } else {
    btn.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>';
  }
}

// ── PiP button ────────────────────────────────────────────────
var pipbtn=document.getElementById('pipbtn');
if(pipbtn&&document.pictureInPictureEnabled){
  pipbtn.style.display='flex';
  pipbtn.innerHTML='<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="2"/><rect x="12" y="12" width="8" height="6" rx="1"/></svg>';
  pipbtn.addEventListener('click',function(){
    if(!vid)return;
    try{if(document.pictureInPictureElement){document.exitPictureInPicture().catch(function(){});}
    else{vid.requestPictureInPicture().catch(function(){});}}catch{}
  });
}

function skip(s){
  if(!vid)return;
  vid.currentTime=Math.max(0,vid.currentTime+s);
  var anim=document.getElementById('skipanim');
  if(!anim)return;
  // אותו חץ-מעגלי של כפתורי הדילוג, מסובב לכיוון הדילוג. ה-g הפנימי הוא
  // מה שמסתובב, כדי שהמספר במרכז יישאר קריא ולא יתהפך איתו.
  var arc='<path d="M 37.86 16 A 16 16 0 1 1 24 8" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none"/><path d="M 24 3.5 L 30.5 8 L 24 12.5 Z" fill="#fff"/>';
  var num='<text x="24" y="28" text-anchor="middle" font-family="Arial" font-size="14" font-weight="700" fill="#fff">10</text>';
  if(s>0){
    anim.style.right='7%';anim.style.left='';
    anim.innerHTML='<svg viewBox="0 0 48 48" fill="none"><g style="transform-origin:24px 24px;animation:skipRingR .62s ease-out forwards">'+arc+'</g>'+num+'</svg>';
  }else{
    anim.style.left='7%';anim.style.right='';
    anim.innerHTML='<svg viewBox="0 0 48 48" fill="none"><g style="transform-origin:24px 24px;animation:skipRingL .62s ease-out forwards"><g transform="scale(-1,1) translate(-48,0)">'+arc+'</g></g>'+num+'</svg>';
  }
  anim.classList.remove('on');anim.offsetHeight;anim.classList.add('on');
  clearTimeout(skip._t);
  skip._t=setTimeout(function(){anim.classList.remove('on');},620);
}
function doShare(){try{navigator.share&&navigator.share({title:MOVIE.title||'ZOVEX'});}catch{}}

var playbtn=document.getElementById('playbtn');
var skipbackbtn=document.getElementById('skipback');
var skipfwdbtn=document.getElementById('skipfwd');
var sharebtn=document.getElementById('sharebtn');
var closebtn=document.getElementById('closebtn');
if(playbtn)playbtn.addEventListener('click',togglePlay);
if(skipbackbtn)skipbackbtn.addEventListener('click',function(){skip(-10);});
if(skipfwdbtn)skipfwdbtn.addEventListener('click',function(){skip(10);});
if(sharebtn)sharebtn.addEventListener('click',doShare);
if(closebtn)closebtn.addEventListener('click',function(){postMsg({type:'close'});});
document.getElementById('mutebtn').addEventListener('click',toggleMute);
document.getElementById('fsbtn').addEventListener('click',goFullscreen);

/* ── מהירות הפעלה ─────────────────────────────────────────────────────────
   curRate היא המהירות שהצופה בחר. holdRate היא הזמנית של הלחיצה הארוכה;
   היא לא דורסת את הבחירה, ולכן שחרור האצבע חוזר בדיוק למה שנבחר.
   שומרים גם כי הנגן נוצר מחדש במעברים (תיקון קול, פרק הבא) וה-playbackRate
   מתאפס לאחד — setRate נקרא שוב ב-initVideo.                              */
var RATES=[0.5,0.75,1,1.25,1.5,1.75,2];
var curRate=1, holding=false, holdTimer=null, suppressTap=false;
function applyRate(r){try{if(vid)vid.playbackRate=r;}catch(e){}}
function renderRate(){
  var lbl=document.getElementById('ratelbl');
  if(lbl) lbl.textContent = curRate===1 ? '' : (curRate+'x');
  var box=document.getElementById('rsopts'); if(!box) return;
  box.innerHTML = RATES.map(function(r){
    return '<div class="rsopt'+(r===curRate?' sel':'')+'" data-r="'+r+'">'
         + '<span>'+(r===1?'רגיל':r+'x')+'</span><span>'+(r===curRate?'✓':'')+'</span></div>';
  }).join('');
  Array.prototype.forEach.call(box.querySelectorAll('.rsopt'),function(el){
    el.addEventListener('click',function(){
      curRate=parseFloat(el.getAttribute('data-r'));
      if(!holding) applyRate(curRate);
      renderRate(); toggleSheet(false);
    });
  });
}
function toggleSheet(on){
  var sh=document.getElementById('ratesheet'); if(!sh) return;
  var show = (on===undefined) ? !sh.classList.contains('on') : !!on;
  sh.classList.toggle('on',show);
  if(show) showCtrls();
}
var rb=document.getElementById('ratebtn');
if(rb) rb.addEventListener('click',function(e){e.stopPropagation();toggleSheet();});

/* לחיצה ארוכה על המסך = ×2 כל עוד מחזיקים. מתעלמים מנגיעות על הפקדים
   עצמם, אחרת החזקה על כפתור הייתה משנה מהירות במקום ללחוץ עליו.        */
function inControls(t){
  while(t&&t!==document.body){
    var id=t.id||'';
    if(id==='bottombar'||id==='ctrls'||id==='ratesheet'||id==='nextcard') return true;
    t=t.parentNode;
  }
  return false;
}
document.addEventListener('touchstart',function(e){
  if(inControls(e.target)) return;
  var sh=document.getElementById('ratesheet');
  if(sh&&sh.classList.contains('on')){toggleSheet(false);return;}
  holdTimer=setTimeout(function(){
    holding=true; suppressTap=true; applyRate(2);
    var b=document.getElementById('holdbadge'); if(b) b.classList.add('on');
  },450);
},{passive:true});
function endHold(){
  clearTimeout(holdTimer);
  if(holding){
    holding=false; applyRate(curRate);
    var b=document.getElementById('holdbadge'); if(b) b.classList.remove('on');
  }
}
document.addEventListener('touchend',endHold,{passive:true});
document.addEventListener('touchcancel',endHold,{passive:true});
document.addEventListener('touchmove',function(){clearTimeout(holdTimer);},{passive:true});
renderRate();

// ── Seek bar ──────────────────────────────────────────────────
// [WEB_SEEK_PREVIEW_COMMIT] גרירה היא תצוגה מקדימה בלבד; הדילוג
// עצמו קורה פעם אחת בשחרור. קודם כל touchmove כתב currentTime —
// סופת דילוגים שכל אחד מבטל את בקשת ה-Range של קודמו, וזה נראה
// כמו נגן שבור בכל גרירה.
var _seekPreview=null;
function seekRatio(e){
  var rect=progwrap.getBoundingClientRect();
  var x=(e.clientX!=null?e.clientX:(e.touches&&e.touches[0]?e.touches[0].clientX:(e.changedTouches&&e.changedTouches[0]?e.changedTouches[0].clientX:0)))-rect.left;
  return Math.max(0,Math.min(1,x/rect.width));
}
function previewSeek(e){
  if(!vid||!progwrap)return;
  var dur=usableDur(vid);if(!dur)return;
  _seekPreview=Math.min(seekRatio(e)*dur,Math.max(0,dur-2));
  var pct=(_seekPreview/dur)*100;
  if(progfill)progfill.style.width=pct+'%';
  if(progdot)progdot.style.left=pct+'%';
  if(timestr)timestr.textContent=fmt(_seekPreview)+' / '+fmt(dur);
}
function commitSeek(e){
  if(!vid||!progwrap)return;
  var dur=usableDur(vid);if(!dur)return;
  var at=_seekPreview!=null?_seekPreview:Math.min(seekRatio(e)*dur,Math.max(0,dur-2));
  _seekPreview=null;
  try{vid.currentTime=at;}catch{}
}
if(progwrap){
  progwrap.addEventListener('mousedown',function(e){dragging=true;previewSeek(e);});
  document.addEventListener('mousemove',function(e){if(dragging)previewSeek(e);});
  document.addEventListener('mouseup',function(e){if(dragging){dragging=false;commitSeek(e);}});
  progwrap.addEventListener('touchstart',function(e){e.preventDefault();dragging=true;previewSeek(e);},{passive:false,capture:true});
  progwrap.addEventListener('touchmove',function(e){if(dragging){e.preventDefault();previewSeek(e);}},{passive:false});
  progwrap.addEventListener('touchend',function(e){if(dragging){dragging=false;commitSeek(e);}});
  progwrap.addEventListener('touchcancel',function(){dragging=false;_seekPreview=null;updateUI();});
}

function initVideo(el){
  // הנגן נוצר מחדש במעברים (תיקון קול, פרק הבא) וה-playbackRate מתאפס.
  try{setTimeout(function(){if(el&&curRate!==1)el.playbackRate=curRate;},0);}catch(e){}
  vid=el;
  function showResume(t){
    var rt=document.getElementById('resumetoast');if(!rt)return;
    var m=Math.floor(t/60);var s=Math.floor(t%60);
    rt.textContent='ממשיך מ-'+m+':'+(s<10?'0'+s:s);
    rt.style.display='block';rt.style.animation='none';rt.offsetHeight;
    rt.style.animation='resumeFade 3s ease forwards';
    setTimeout(function(){rt.style.display='none';},3000);
  }
  window._seekTo=function(t){
    if(!vid)return;
    var doShow=function(){if(t>5)showResume(t);};
    if(vid.readyState>=1){try{vid.currentTime=t;}catch{}doShow();}
    else{vid.addEventListener('loadedmetadata',function(){try{vid.currentTime=t;}catch{}doShow();},{once:true});}
  };
  renderMuteIcon(false);
  renderFsIcon(false);
  updateUI();
  vid.addEventListener('timeupdate',updateUI);
  vid.addEventListener('loadedmetadata',updateUI);
  vid.addEventListener('durationchange',updateUI);
  vid.addEventListener('play',function(){updateUI();postMsg({type:'video_playing',value:true});});
  vid.addEventListener('pause',function(){updateUI();postMsg({type:'video_playing',value:false});});
  vid.addEventListener('ended',function(){onProgress();postMsg({type:'video_playing',value:false});clearMediaSession();});
  vid.addEventListener('waiting',function(){loader.style.display='flex';});
  vid.addEventListener('playing',function(){loader.style.display='none';showCtrls();setupMediaSession(vid);probeAudio();probeVideo();});
  // ── קול שנזרק בשקט ─────────────────────────────────────────────────────
  // תוכן מקודד ב-Dolby Digital Plus (ec-3) לא מתפענח כאן, וה-WebView משמיט
  // את הרצועה **בלי שום אירוע error**: הווידאו מנגן ואין קול. נמדד: 16
  // מתוך 16 פרקי ונסדיי. בדיקה ב-VLC לא מגלה את זה — יש לו מפענח Dolby
  // משלו והוא ניגן אותם כל הזמן.
  // webkitAudioDecodedByteCount הוא הסימן היחיד: הוא נשאר 0 בזמן שהווידאו
  // מתקדם.
  //
  // קודם זו הייתה בדיקה **אחת** 3.5 שניות אחרי 'playing', עם התנאי
  // currentTime>1. זה מרוץ שהבדיקה מפסידה בו: משיכה מטלגרם מתחילה איטי
  // (נמדד TTFB של 6–15 שניות), והניגון בהתחלה מקרטע. אם באותה שנייה
  // בדיוק הזמן עוד לא עבר 1 או שהנגן ממתין — audioProbed כבר דלוק,
  // ההסקלציה לא תקרה לעולם, והצופה מקבל סרט שלם בלי קול. בדיוק זה דווח.
  //
  // עכשיו דוגמים כל שנייה עד שיש תשובה חד-משמעית, ומוסיפים תנאי:
  // webkitVideoDecodedByteCount>0, כלומר הפענוח באמת עובד. ההבחנה הזאת
  // היא מה שמפריד "אין קול" מ"עוד לא התחיל", והיא נכונה גם כשהניגון
  // מקרטע — בלי להישען על הרגע שבו נדגם.
  // ── תמונה שנזרקת בשקט ──────────────────────────────────────────────────
  // התאום של הבדיקה שמתחתיה, ובדיוק מאותו סוג: קודק וידאו שה-WebView לא
  // מפענח (HEVC, AV1, 10 ביט) לא מייצר שום error — הקול מתנגן והמסך שחור.
  // ‎webkitVideoDecodedByteCount‎ נשאר 0 בזמן שהקול כן מתקדם, וזה הסימן.
  // ‎videoWidth‎ נבדק גם הוא: יש מכשירים שמדווחים בייטים ולא מציגים כלום.
  var vidProbeTimer=null,vidProbeDone=false;
  function stopVidProbe(){
    if(vidProbeTimer)clearInterval(vidProbeTimer);
    vidProbeTimer=null;
  }
  function probeVideo(){
    if(vidProbeTimer||vidProbeDone)return;
    var ticks=0;
    vidProbeTimer=setInterval(function(){
      ticks++;
      var v=vid.webkitVideoDecodedByteCount;
      var a=vid.webkitAudioDecodedByteCount;
      // אין מדידה בדפדפן הזה, או שיש תמונה — אין מה לבדוק יותר.
      if(v===undefined||(v>0&&vid.videoWidth>0)){vidProbeDone=true;stopVidProbe();return;}
      // הקול מתפענח והזמן מתקדם, ובווידאו אפס. זו לא טעינה איטית.
      if(a>0&&vid.currentTime>2.5&&!vid.paused){
        vidProbeDone=true;stopVidProbe();
        postMsg({type:'no_video',position:vid.currentTime});
        return;
      }
      if(ticks>90){vidProbeDone=true;stopVidProbe();}
    },1000);
  }
  var audioProbeTimer=null,audioProbeDone=false;
  function stopAudioProbe(){
    if(audioProbeTimer)clearInterval(audioProbeTimer);
    audioProbeTimer=null;
  }
  function probeAudio(){
    // audioProbeDone נפרד מהטיימר בכוונה: בלעדיו מזהה שכבר סיים היה
    // משאיר id דלוק ו-'playing' הבא לא היה מדליק דגימה מחדש, או להפך —
    // מדליק שוב אחרי שכבר דיווחנו.
    if(audioProbeTimer||audioProbeDone)return;
    var ticks=0;
    audioProbeTimer=setInterval(function(){
      ticks++;
      var a=vid.webkitAudioDecodedByteCount;
      var v=vid.webkitVideoDecodedByteCount;
      // אין מדידה בדפדפן הזה, או שנמצא קול — אין מה לבדוק יותר.
      if(a===undefined||a>0){audioProbeDone=true;stopAudioProbe();return;}
      if(v>0&&vid.currentTime>1.5&&!vid.paused){
        audioProbeDone=true;stopAudioProbe();
        postMsg({type:'no_audio',position:vid.currentTime});
        return;
      }
      // תקרה: 90 שניות של קרטוע ואין תשובה — מפסיקים לדגום ולא מסיקים.
      if(ticks>90){audioProbeDone=true;stopAudioProbe();}
    },1000);
  }
  vid.addEventListener('canplay',function(){loader.style.display='none';});
}

// ── כשל ניגון: להגיד מה קרה, לא להסתובב לנצח ─────────────────────────────
// היה: Shaka נכשל, HLS.js נכשל אחריו, והמסך נשאר עם ספינר. הצופה רואה
// "טוען בלי סוף", ואין שום מידע — לא על המסך ולא אצלנו. עכשיו מציגים את
// הקוד ומדווחים ל-RN, שמחליט אם לחזור למסלול המקורי.
var _errShown=false, _shakaErr='';
function playFailed(detail){
  // [LIVE_FAILOVER] פותח את חלון שלוש השניות. שגיאה חולפת שהנגן מתאושש
  // ממנה לא תחליף מקור, כי כל תזוזה של זמן הנגינה סוגרת את החלון.
  try{if(window._lfErr)window._lfErr();}catch(e){}
  if(_errShown)return;_errShown=true;
  var full=(NATIVE_ERR?'exo: '+NATIVE_ERR+'\\n':'')+scrubUrls(detail)+
    '\\n'+srcTag(SRC);
  try{
    loader.style.display='none';
    document.getElementById('playerrd').textContent=full.slice(0,420);
    document.getElementById('playerr').style.display='flex';
  }catch{}
  postMsg({type:'play_error',detail:scrubUrls(detail).slice(0,240)});
}

// שומר-סף: התקלה שדווחה היא *תקיעה*, לא שגיאה — שום אירוע error לא נורה,
// והספינר פשוט נשאר. אחרי 30 שניות בלי שהניגון התקדם, מציגים את מצב הנגן
// כדי שיהיה מה לקרוא. מסומן soft: זה לא מחזיר את הנגן למסלול המקורי, כי
// טעינה איטית באמת קורית כאן (משיכה מטלגרם) וחבל להרוס אותה בטעות.
// [LIVE_POS_IS_NOT_PROGRESS] דגימת פתיחה. בשידור חי הנגן קופץ מיד אל
// הקצה החי, ולכן currentTime הוא כבר 20 ומשהו לפני שפוענח ולו פריים
// אחד. התנאי הישן ("יותר מחצי שנייה = מתנגן") היה נכון רק לקובץ, ובשידור
// חי הוא השתיק את האבחון לגמרי: הצופה ראה ספינר לנצח ואני לא ראיתי כלום.
var _t0=null;
setTimeout(function(){try{_t0=vid?(vid.currentTime||0):0;}catch(e){_t0=0;}},2000);
setTimeout(function(){
  if(_errShown)return;
  var _now=0;try{_now=vid?(vid.currentTime||0):0;}catch(e){}
  if(_t0===null)_t0=0;
  if(_now>_t0+0.5)return;
  var b='ריק';
  try{if(vid&&vid.buffered.length)b=vid.buffered.start(0).toFixed(1)+'→'+
    vid.buffered.end(vid.buffered.length-1).toFixed(1);}catch{}
  var d=(NATIVE_ERR?'exo: '+NATIVE_ERR+'\\n':'')+
    'נתקע: t='+(vid?vid.currentTime.toFixed(2):'אין וידאו')+
    ' ready='+(vid?vid.readyState:'-')+' net='+(vid?vid.networkState:'-')+
    ' buf='+b+' aud='+(vid?vid.webkitAudioDecodedByteCount:'-')+
    (_shakaErr?' | '+_shakaErr:'')+
    '\\n'+srcTag(SRC);
  _errShown=true;
  try{
    document.getElementById('playerrd').textContent=d;
    document.getElementById('playerr').style.display='flex';
  }catch{}
  // empty: האם נכנס ולו בית אחד לבאפר. 'טעינה איטית מטלגרם' תמיד מגיעה
  // עם משהו בבאפר; מיכל שהדפדפן לא יודע לפתוח (AVI) נשאר על ריק מוחלט.
  // זה ההבדל שמאפשר להסלים להמרה בלי להרוס טעינה איטית לגיטימית.
  postMsg({type:'play_error',detail:d,soft:true,empty:b==='ריק'});
},30000);

if(IS_HLS){
  // ── [THREE_ENGINES_LIKE_THE_SITE] שרשרת של שלושה מנועים ────────────────
  //
  // עד כה היו כאן שניים בלבד: Shaka ואחריו HLS.js — ושניהם מנגנים דרך
  // MSE, כלומר ממירים את ה-MPEG-TS בתוך ה-JavaScript ומזינים את התוצאה
  // ל-MediaSource. באתר יש שלושה: Shaka, אחריו ‎<video src=m3u8>‎ מובנה,
  // ואחריו video.js. השלב האמצעי — הנגן המובנה — מוסר את הכתובת ישירות
  // למערכת המדיה של אנדרואיד (MediaCodec), בלי MSE ובלי המרה בדפדפן.
  //
  // זה בדיוק השלב שחסר לנו, וזה מסביר את הדיווח "באתר עובד, באפליקציה
  // נתקע": המקטעים של הפאנלים הם H.264 High@4.0 בשידור שורות (1080i50)
  // עם חמישה פריימי ייחוס — יותר ממה שרמה 4.0 מתירה. נמדד כאן על המקטעים
  // האמיתיים: Shaka 4.16.59 *וגם* HLS.js מכניסים את הווידאו ל-buffer
  // (0.6→20.5 שניות, 1920×1084) ואז הפענוח נופל. הנגן המובנה של אנדרואיד
  // סלחן בהרבה כלפי רמה חורגת, כי הוא לא עובר דרך MSE.
  //
  // סדר השלבים:
  //   • שידור חי — HLS.js, אחריו המובנה, ואחרון Shaka.
  //     נקרא הקוד של israel-tv-plus (אפליקציית שידורים חיים ישראלית שרצה
  //     על פאנלים מאותו סוג): הנגן שלה הוא HLS.js *בלבד*, בלי Shaka. גם
  //     אצלנו Shaka לא הצליח להתחיל שידור חי אף פעם — הוא רק בלע 12
  //     שניות לפני ש-HLS.js קיבל הזדמנות.
  //   • סרט/פרק — Shaka ראשון כמו קודם (שם הוא עובד ויודע לבחור איכות),
  //     אחריו HLS.js, ואחרון המובנה.
  //
  // לכל שלב שומר-זמן זהה של ENGINE_MS, בדיוק כמו באתר, כדי שאף שלב לא
  // יוכל להשאיר ספינר נצחי. השלב ש-HLS.js היה בו חסר שומר-זמן לגמרי:
  // עם manifestLoadingTimeOut של 35 שניות וארבעה ניסיונות הוא היה מסוגל
  // להסתובב בשקט שתי דקות וחצי. זה מה שנראה בצילום המסך.
  var _engErr=[],_chain=[],_ci=-1;
  function _note(s){_engErr.push(s);_shakaErr=_engErr.join(' | ');}
  function mkVideo(){
    var v=document.createElement('video');
    v.setAttribute('playsinline','');v.setAttribute('autoplay','');
    v.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000';
    document.getElementById('wrap').insertBefore(v,loader);
    initVideo(v);
    return v;
  }
  // "התחיל לנגן" = הזמן זז וגם יש תמונה. ‎readyState>=2‎ לבדו לא מספיק:
  // הוא נדלק גם על מטא-דאטה בלי שהניגון יצא לדרך.
  function _started(v){
    try{return !!(v&&v.currentTime>0.1&&v.readyState>=2);}catch(e){return false;}
  }
  function _gate(v,drop,label){
    var t=setTimeout(function(){
      if(_started(v))return;
      drop('לא התחיל תוך '+Math.round(ENGINE_MS/1000)+' שניות');
    },ENGINE_MS);
    v.addEventListener('timeupdate',function _tu(){
      if(_started(v)){clearTimeout(t);v.removeEventListener('timeupdate',_tu);}
    });
    return function(){clearTimeout(t);};
  }
  function _next(){
    _ci++;
    if(_ci>=_chain.length){playFailed(_engErr.join(' | ')||'כל הנגנים נכשלו');return;}
    try{_chain[_ci]();}catch(e){_note('crash '+((e&&e.message)||'?'));_next();}
  }

  // ── Shaka Player ──────────────────────────────────────────
  function startWithShaka(){
    if(!window.shaka){_note('shaka חסר');_next();return;}
    var v=mkVideo();
    window.shaka.polyfill.installAll();
    var player=new window.shaka.Player();
    // buffer/זיכרון:
    // • שידור חי מ-CDN חיצוני: חלון buffer גדול נגד קפיצות/קפיצה-אחורה
    //   (ברירת המחדל של Shaka מכוונת ל-VOD, פחות יציבה לשידור חי מ-CDN).
    // • טלוויזיה חכמה (WebView חלש): מגבילים רזולוציה ל-720p וממעיטים buffer,
    //   כדי לצמצם זיכרון פענוח וידאו ולמנוע קריסת ה-renderer שמוציאה מהאפליקציה.
    var _cfg={};
    if(IS_LIVE){
      // 8 ניסיונות ו-20 שניות לכל מקטע, כמו באתר. ספק IPTV שמגיש מקטע
      // של 4MB דרך ממסר נופל מדי פעם על מקטע בודד, ושמונה ניסיונות הם
      // ההבדל בין גמגום לבין נפילה.
      _cfg.streaming={bufferingGoal:30,rebufferingGoal:4,retryParameters:{maxAttempts:8,baseDelay:400,backoffFactor:1.8,timeout:20000}};
      // הערכת רוחב-פס התחלתית, כדי שבזרם רב-איכויות לא תיבחר האיכות
      // הנמוכה ביותר בפנייה הראשונה. על זרם של איכות אחת זה חסר משמעות.
      _cfg.abr={defaultBandwidthEstimate:8000000};
      // manifest.retryParameters הוא *נפרד* מ-streaming: הראשון חל על
      // טעינת ה-m3u8 והשני על הסגמנטים.
      _cfg.manifest={retryParameters:{maxAttempts:4,baseDelay:1000,backoffFactor:2,timeout:35000}};
    }
    if(IS_TV){
      _cfg.restrictions={maxHeight:720};
      _cfg.streaming=Object.assign({bufferingGoal:16,rebufferingGoal:2},_cfg.streaming||{});
    }
    if(Object.keys(_cfg).length)player.configure(_cfg);

    // שלוש הדרכים שבהן Shaka נכשל, וכולן מגיעות ל-drop:
    //   1. ‎load()‎ נדחה.
    //   2. אירוע ‎error‎ חמור (severity 2) לפני שהניגון התחיל.
    //   3. שומר-הזמן של ENGINE_MS.
    var _gone=false,_ungate=null;
    function drop(code){
      if(_gone)return;_gone=true;
      if(_ungate)_ungate();
      _note('shaka '+code);
      try{player.destroy().catch(function(){});}catch(e){}
      try{if(v.parentNode)v.parentNode.removeChild(v);}catch(e){}
      vid=null;
      _next();
    }
    _ungate=_gate(v,drop,'shaka');
    player.addEventListener('error',function(ev){
      var err=(ev&&ev.detail)||ev||{};
      // severity 1 = RECOVERABLE: Shaka מתאושש לבד, ואסור לגעת.
      if(err.severity!==2)return;
      var code='err '+(err.code!=null?err.code:'?');
      if(_started(v)){
        // כבר ניגן. להתחיל נגן מחדש כאן זה לקטוע צפייה; מדווחים, ושומר-הסף
        // של השידור החי (אם יש מקורות גיבוי) יעביר למקור הבא.
        playFailed('shaka '+code);
        return;
      }
      drop(code);
    });
    player.attach(v).then(function(){
      return player.load(SRC);
    }).then(function(){
      if(_gone)return;
      if(START>1){try{v.currentTime=START;}catch{}}
      v.play().catch(function(){});
      loader.style.display='none';
      _startRefresh(player);
    }).catch(function(e){
      drop('load '+(e&&e.code!=null?e.code:'?')+
        (e&&e.data?' '+JSON.stringify(e.data).slice(0,90):''));
    });
  }

  // ── HLS.js ────────────────────────────────────────────────
  function startWithHlsJs(){
    if(!(window.Hls&&Hls.isSupported())){_note('hls.js לא נתמך');_next();return;}
    var v=mkVideo();
    // ברירת המחדל של hls.js למניפסט היא 10 שניות ונסיון אחד — קצר מדי
    // לפנייה ראשונה שמעירה את הרלה.
    // [HLS_FALLBACK_HYGIENE] באפר אחורי חסום (ברירת המחדל אינסופית
    // וצוברת זיכרון עד קפיאה), ומעקב אחרי קצה השידור החי.
    var hls=new Hls({maxBufferLength:IS_TV?16:30,backBufferLength:30,
      maxMaxBufferLength:60,liveSyncDurationCount:3,liveMaxLatencyDurationCount:6,
      maxLiveSyncPlaybackRate:1.5,capLevelToPlayerSize:true,enableWorker:false,
      manifestLoadingTimeOut:35000,manifestLoadingMaxRetry:4,manifestLoadingRetryDelay:1000,
      levelLoadingTimeOut:35000,levelLoadingMaxRetry:4,
      fragLoadingTimeOut:40000,fragLoadingMaxRetry:6});
    var _gone=false,_ungate=null,_recovered=0;
    // [A_MISSED_SEGMENT_IS_NOT_A_DEAD_CHANNEL] מונה התאוששויות הרשת
    // והמיקום שבו הייתה האחרונה — ראה ההערה בתוך מטפל השגיאות.
    var _netN=0,_netPos=-1;
    function drop(code){
      if(_gone)return;_gone=true;
      if(_ungate)_ungate();
      _note('hls '+code);
      try{hls.destroy();}catch(e){}
      try{if(v.parentNode)v.parentNode.removeChild(v);}catch(e){}
      vid=null;
      _next();
    }
    _ungate=_gate(v,drop,'hls');
    hls.loadSource(SRC);hls.attachMedia(v);
    hls.on(Hls.Events.MANIFEST_PARSED,function(){
      if(START>1){try{v.currentTime=START;}catch{}}
      v.play().catch(function(){});loader.style.display='none';
      _startRefresh(null);
    });
    hls.on(Hls.Events.ERROR,function(ev,d){
      if(!d.fatal)return;
      var code=d.type+'/'+d.details+(d.reason?' '+d.reason:'');
      if(_started(v)){
        // ── [A_MISSED_SEGMENT_IS_NOT_A_DEAD_CHANNEL] ────────────────
        //
        // כבר ניגן — נפילה באמצע צפייה. דווח: "כל דקה תקיעה של כמה
        // שניות, ואז זה ממשיך. זה לא שהמקור לא עובד, זה פשוט שהמקור
        // צריך להוריד עוד קובץ. במלא תוכנות וידאו זה לא קרה לי ככה."
        //
        // האבחנה נכונה, וזה בדיוק מה שהיה חסר כאן. שגיאת **פענוח**
        // קיבלה התאוששות (‎recoverMediaError‎), אבל שגיאת **רשת** —
        // כלומר המקטע הבא לא ירד — הלכה ישר ל-‎playFailed‎, בלי ניסיון
        // אחד. ומשם: חלון שלוש השניות של ‎[LIVE_FAILOVER]‎ נפתח, המקור
        // הוכרז מת, והנגן נטען מחדש על מקור אחר — על ערוץ שמנגן מצוין.
        //
        // ‎hls.startLoad()‎ היא ההתאוששות שהספרייה עצמה מגדירה לשגיאת
        // רשת קטלנית: היא חוזרת למשוך מהמקום הנוכחי בלי לבנות מחדש
        // כלום. זה מה שעושים הנגנים ש"אצלם זה לא קרה".
        //
        // המונים מתאפסים אחרי 30 שניות של ניגון רצוף, בדיוק כמו
        // ‎ioRetries‎ בנגן הנייטיבי: בלי זה, ערב שלם של צפייה היה מגיע
        // לתקרה וקורס על הגמגום הרביעי, גם אם הוא קרה שעה אחרי השלישי.
        var _p=0;try{_p=v.currentTime||0;}catch(e){}
        if(_netPos>=0&&_p-_netPos>30){_netN=0;_recovered=0;}
        if(d.type===Hls.ErrorTypes.NETWORK_ERROR&&_netN<4){
          _netN++;_netPos=_p;
          try{hls.startLoad();return;}catch(e){}
        }
        if(d.type===Hls.ErrorTypes.MEDIA_ERROR&&_recovered<2){
          _recovered++;_netPos=_p;
          try{hls.recoverMediaError();return;}catch(e){}
        }
        loader.style.display='none';
        playFailed('hls '+code);
        return;
      }
      drop(code);
    });
  }

  // ── הנגן המובנה של ה-WebView ──────────────────────────────
  // ‎<video src="…m3u8">‎ בלי MSE: אנדרואיד מוסר את הזרם ל-MediaCodec
  // בעצמו. זה השלב שהאתר מריץ אחרי Shaka, והוא היחיד כאן שלא תלוי
  // בהמרה בתוך הדפדפן.
  function startNative(){
    var v=mkVideo();
    var _gone=false,_ungate=null;
    function drop(code){
      if(_gone)return;_gone=true;
      if(_ungate)_ungate();
      _note('native '+code);
      try{v.pause();v.removeAttribute('src');v.load();}catch(e){}
      try{if(v.parentNode)v.parentNode.removeChild(v);}catch(e){}
      vid=null;
      _next();
    }
    var can='';
    try{can=v.canPlayType('application/vnd.apple.mpegurl')||
            v.canPlayType('application/x-mpegURL')||'';}catch(e){}
    // ה-WebView אומר במפורש שאין לו HLS מובנה — אין טעם לבזבז עליו
    // את שומר-הזמן.
    if(!can){drop('אין HLS מובנה');return;}
    _ungate=_gate(v,drop,'native');
    v.addEventListener('error',function(){
      var e=v.error;
      drop(String(e?e.code+' '+(e.message||''):'?').slice(0,60));
    });
    v.addEventListener('loadedmetadata',function(){
      if(START>1){try{v.currentTime=START;}catch{}}
      v.play().catch(function(){});
      loader.style.display='none';
    });
    v.src=SRC;
    try{v.load();}catch(e){}
  }

  _chain=IS_LIVE?[startWithHlsJs,startNative,startWithShaka]
                :[startWithShaka,startWithHlsJs,startNative];
  _next();
} else {
  // ── Direct video (MP4, stream, telegram proxy, etc.) ─────
  var v=document.createElement('video');
  v.setAttribute('playsinline','');v.setAttribute('autoplay','');
  v.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000';
  v.src=SRC;
  document.getElementById('wrap').insertBefore(v,loader);
  initVideo(v);
  v.addEventListener('loadedmetadata',function(){
    if(START>1){try{v.currentTime=START;}catch{}}
    v.play().catch(function(){});loader.style.display='none';
  });
  v.addEventListener('error',function(){
    loader.style.display='none';
    playFailed('direct '+(v.error?v.error.code+' '+(v.error.message||''):'?'));
  });
}
// ── [LIVE_FAILOVER] שומר-סף של ערוץ חי עם מקורות גיבוי ──────────────────
//
// שלושת התנאים, בדיוק כמו בנגנים הנייטיביים (src/utils/liveFailover.js):
// לא התחיל תוך LF_START_MS, נתקע LF_STALL_MS אחרי שהתחיל, או שגיאה
// שנמשכת LF_ERR_MS. מדווח פעם אחת, ו-RN מעביר למקור הבא.
//
// הדגימה הראשונה **רושמת בלבד** ואינה נחשבת תזוזה. אחרת מקור מת היה
// מקבל קריאה אחת של currentTime=0, זה היה נספר כהתחלה, ושום דבר לא היה
// מזוהה לעולם.
if(IS_LIVE&&LIVE_MULTI){(function(){
  var sent=false,startedAt=Date.now(),seen=false,moved=false;
  var lastPos=0,lastMoveAt=Date.now(),errAt=0;
  window._lfErr=function(){if(!errAt)errAt=Date.now();};
  setInterval(function(){
    if(sent)return;
    var now=Date.now();
    var t=0;try{t=vid?(vid.currentTime||0):0;}catch(e){}
    if(!seen){seen=true;lastPos=t;}
    else if(t>lastPos+0.15){lastPos=t;lastMoveAt=now;moved=true;errAt=0;}
    // [LIVE_POS_CAN_GO_BACK] ירידה במיקום היא חלון שידור שזז, לא תקיעה.
    // מאפסת את נקודת הייחוס בלבד, בלי להיחשב תזוזה. אותו תיקון בדיוק
    // כמו ב-src/utils/liveFailover.js — ראה ההערה המלאה שם.
    else if(t<lastPos-0.15){lastPos=t;}
    // עצירה מכוונת אינה תקיעה.
    if(moved&&vid&&vid.paused)lastMoveAt=now;
    var reason=null;
    // [AN_ERROR_MID_CHANNEL_IS_NOT_A_DEAD_SOURCE] רק לפני שהערוץ ניגן.
    // ההערה המלאה ב-src/utils/liveFailover.js.
    if(!moved&&errAt&&now-errAt>=LF_ERR_MS)reason='error';
    else if(!moved&&now-startedAt>=LF_START_MS)reason='start';
    else if(moved&&now-lastMoveAt>=LF_STALL_MS)reason='stall';
    if(!reason)return;
    sent=true;
    postMsg({type:'live_fail',reason:reason});
    // [LAST_STOP_MUST_SPEAK] הדיווח נשלח, אבל ייתכן שאין למסך לאן
    // להחליף: נגמרו שני הסיבובים. במקרה הזה הדף הוא התחנה האחרונה,
    // ושתיקה שלו משאירה ספינר נצחי — בדיוק מה שדווח. שש שניות אחרי
    // הדיווח, אם הניגון לא זז בינתיים (והמסך לא טען אותנו מחדש עם
    // מקור אחר), מציגים את מסך השגיאה עם כל האבחון שיש.
    var _atFail=t;
    setTimeout(function(){
      var now2=0;try{now2=vid?(vid.currentTime||0):0;}catch(e){}
      if(now2>_atFail+0.15)return;
      playFailed('live: '+reason);
    },6000);
  },LF_TICK_MS);
})();}
window.addEventListener('beforeunload',function(){clearMediaSession();if(_refreshTimer)clearInterval(_refreshTimer);});
})();
</script>
</body></html>`;
}

// ── שמירת נקודת הצפייה, אותו כלל בכל הנגנים ──────────────────────────────
//
// לנגן ה-WebView היה כלל: בדקה האחרונה או אחרי 95% הפרק נחשב נצפה ונשמר
// 0, כך שבפעם הבאה הוא מתחיל מההתחלה. לשני הנגנים הנייטיביים — הטלפון
// והטלוויזיה — לא היה. הם שמרו את המיקום הגולמי, ומי שסיים פרק בטלוויזיה
// קיבל בפעם הבאה "להמשיך מ-43:00?" — מהכתוביות.
const NEAR_END_S = 60;
const NEAR_RATIO = 0.95;
// הנגן בטלפון שלח שמירה לשרת פעמיים בשנייה (progressUpdateInterval=500),
// וכל שמירה בשרת קוראת וכותבת את כל קובץ ההתקדמות. עשר שניות מספיקות:
// ביציאה ממילא נשמר המיקום המדויק.
const SAVE_EVERY_MS = 10000;

function progressToSave(pos, dur) {
  if (!(dur > 0)) return pos;
  return (dur - pos <= NEAR_END_S || pos / dur >= NEAR_RATIO) ? 0 : pos;
}

export default function PlayerScreen({route, navigation}) {
  const {movie, startTime = 0, userId = null, seriesEpisodes = null, onLeaveCleanup = null} = route.params;
  const progressRef = useRef({position: startTime, duration: 0});

  // [resumePoint] המיקום האחרון הידוע.
  //
  // שרשרת הנפילה (VLC → ExoPlayer → המרה בשרת → WebView) העבירה הלאה את
  // המיקום שבו הנגינה *התחילה*, לא את זה שבו הצופה נמצא. אחרי עשרים דקות
  // צפייה זה היה 0, ולכן כל נפילה החזירה את הסרט להתחלה.
  //
  // progressRef מתעדכן בכל onProgress ויודע תמיד איפה אנחנו; resumeAt הוא
  // נקודת ההחלטה בכניסה. הגדול מביניהם הוא התשובה הנכונה בכל מצב.
  // [EXACT_RESUME_POINT] לא מקסימום: מי שגרר אחורה מ-60:00 ל-20:00
  // נשאר ב-20:00 גם אחרי החלפת מסלול. המקסימום הישן הקפיץ אותו
  // קדימה בכל מעבר — "פתאום קופץ לי קדימה". המיקום המאושר האחרון
  // מנצח; לפני שיש כזה, נקודת ההחלטה.
  const resumePoint = () => {
    const pos = progressRef.current.position || 0;
    return pos > 1 ? pos : (resumeAt || 0);
  };
  const lastSaveRef = useRef({at: 0, finished: false});
  const persistSeenRef = useRef({last: 0, seekedBack: false});
  const persistProgress = useCallback((pos, dur) => {
    // [LIVE_HAS_NO_RESUME] שידור חי לא שומר מיקום: אין לאן לחזור,
    // והשמירה רק דרסה נתוני המשך של פריטים אחרים באותו מזהה.
    if (!userId || !(dur > 0) || movie.is_live) return;
    // גרירה אחורה מכוונת מזוהה מקפיצת מיקום — מאז מותר לשמור מתחת
    // לנקודת ההתחלה, אחרת ההמשך הבא חוזר למקום הישן.
    if (pos < persistSeenRef.current.last - 10) {
      persistSeenRef.current.seekedBack = true;
    }
    persistSeenRef.current.last = pos;
    const save = progressToSave(pos, dur);
    const finished = save === 0;
    if (!finished && pos <= 5) return;
    // [resume] וגם: לא דורסים מיקום שמור לפני שהדילוג אליו קרה.
    //
    // ‎pos <= 5‎ לבדו הגן רק על הטיקים הראשונים. אם הדילוג מתעכב —
    // רשת איטית, מניפסט שנבנה, המרה שמתחילה — הטיק של שנייה 10 או 26
    // כבר עובר אותו ושומר **במקום** המיקום האמיתי. נמדד ב-progress.json
    // שבשרת: מיקומים שמורים של 10, 14, 17, 21 ו-26 שניות על סרטים
    // באורך שעתיים.
    //
    // כל עוד יש יעד חזרה ולא הגענו אליו, הטיק הזה הוא מלפני הדילוג.
    if (!finished && !persistSeenRef.current.seekedBack &&
        startTime > 1 && pos < startTime - 10) return;
    const now = Date.now();
    // המעבר ל"נצפה" נשמר מיד — אם יוצאים בדיוק עכשיו, הוא לא יאבד
    const justFinished = finished && !lastSaveRef.current.finished;
    if (!justFinished && now - lastSaveRef.current.at < SAVE_EVERY_MS) return;
    lastSaveRef.current = {at: now, finished};
    saveProgress(movie.id, Math.floor(save), Math.floor(dur), userId);
  }, [movie.id, movie.is_live, userId, startTime]);
  const seriesEpisodesRef = useRef(seriesEpisodes);
  const isLive = !!movie.is_live;
  // ‎IS_TV‎ (כולל מצב הבדיקה) ולא ‎Platform.isTV‎: זה בוחר את נגן
  // הטלוויזיה ואת הפקדים שלו, וזה בדיוק מה שצריך לבדוק.
  const isTv = IS_TV;
  const webViewRef = useRef(null);
  const nextEpIdx = seriesEpisodes ? seriesEpisodes.findIndex(e => e.id === movie.id) : -1;
  const hasNext = nextEpIdx >= 0 && nextEpIdx < (seriesEpisodes?.length ?? 0) - 1;
  // כותרת הפרק הבא, לכרטיס שבנגן ה-WebView. ‎#nexttitle‎ היה div ריק שאף
  // קוד לא מילא, ולכן הכרטיס הראה "הפרק הבא" ומתחתיו שורה ריקה.
  const nextEpTitle = hasNext
    ? (seriesEpisodes[nextEpIdx + 1]?.episode_title
       || (seriesEpisodes[nextEpIdx + 1]?.episode_number
           ? `פרק ${seriesEpisodes[nextEpIdx + 1].episode_number}` : ''))
    : '';

  // כשהתגלה שהקול נזרק, מנגנים את אותו פריט דרך /vh — מהמקום שבו הצופה
  // היה, לא מההתחלה.
  const [audioFix, setAudioFix] = useState(null); // {src, at} או null
  // נדלק כשמסלול התיקון עצמו נכשל, וחוסם חזרה אליו. בלעדיו: חוזרים למקור,
  // הבדיקה מזהה שוב שאין קול, מחליפים שוב — ולולאה.
  const audioFixFailedRef = useRef(false);
  // המדרגה הראשונה כשמתגלה שאין קול: לנגן את אותו קובץ בנגן הנייטיב, שבו
  // מפענחי ה-FFmpeg שהאפליקציה מביאה איתה מטפלים ב-ec-3. {at} או null.
  const [nativeAudio, setNativeAudio] = useState(null);
  // מכולה שה-WebView לא פותח בכלל (AVI וכו'). ה-WebView הוא דפדפן, ולכן
  // הוא נכשל על אותם קבצים שהאתר נכשל עליהם — ובדיוק כמו באתר, הפתרון
  // הוא /vt, שממיר בשרת. {src, at} או null.
  const [vtFix, setVtFix] = useState(null);
  // אורך הסרט לפי השרת. ראה knownDuration ב-NativePlayer: בהמרה זורמת
  // הנגן לבדו מראה אורך שמטפס בכמה שניות כל פעם.
  const [knownDuration, setKnownDuration] = useState(0);
  // נדלק כשגם ההמרה נכשלה, כדי שלא ננסה אותה שוב ושוב.
  const vtFixFailedRef = useRef(false);
  // ── [AVI_WAIT_FOR_THE_CUT] כתובת ההמרה שמחכה בצד ─────────────────────
  //
  // דווח: "סרט מתנגן חלק, ופתאום האפליקציה טוענת אותו מחדש — חוזר
  // להתחלה, והטעינה לוקחת המון זמן. באתר זה לא קורה."
  //
  // זה היה כאן, ואין בזה שום ניחוש: ‎/vodinfo‎ עונה חמש שניות (ולעיתים
  // יותר) אחרי שהניגון כבר רץ, וכל מכולה מ-DEVICE_CANT_OPEN גררה
  // ‎setVtFix‎ מיידי. ‎VT_AT‎ הוא 0 תמיד (ראה [VT_STARTS_AT_ZERO]), ולכן
  // סרט שהתנגן תקין נקטע, חזר להתחלה, וקיבל במקומו המרה בזמן אמת
  // שמגישה רק את השניות ש-ffmpeg כבר הספיק — כלומר "טעינה אין-סופית".
  //
  // הסיבה שבגללה הניתוב קיים נשארה נכונה ([AVI_IS_OPENDML]): הנגן
  // **באמת** לא מנגן AVI גדול עד הסוף. אבל הכשל ההוא אינו שגיאה — הקובץ
  // פשוט "נגמר" מוקדם. זה סימן מדויק ואפשר לחכות לו.
  //
  // לכן: כשהניגון כבר זז, הכתובת נשמרת כאן ולא מחליפה כלום. אם הקובץ
  // ייגמר הרבה לפני האורך האמיתי — עוברים להמרה. אם הוא יתנגן עד הסוף,
  // הכתובת לא תשמש אף פעם, וזה בדיוק הסרט שנקטע לשווא עד היום.
  const pendingVtRef = useRef(null);

  // ── "להמשיך מאיפה שעצרת?" ────────────────────────────────────────────────
  // שלושת מסלולי הנגינה (WebView, נגן נייטיב, נפילת-קול) קראו כל אחד
  // loadProgress בנפרד ודילגו בשקט. זה גם שכפל קריאות רשת וגם לא השאיר שום
  // מקום לשאול את הצופה. עכשיו יש החלטה אחת שכולם קוראים ממנה:
  //   resumeAt === null → עוד לא הוכרע (החלון פתוח)
  //   resumeAt === 0    → מההתחלה
  //   resumeAt > 0      → להמשיך משם
  const resumeSettled = startTime > 0 || isLive || !userId;
  const [resumeAt, setResumeAt] = useState(resumeSettled ? (startTime || 0) : null);
  const [resumeAsk, setResumeAsk] = useState(null);   // המיקום שעליו שואלים
  useEffect(() => {
    if (resumeSettled) return;
    let alive = true;
    loadProgress(movie.id, userId)
      .then(pos => {
        if (!alive) return;
        // שואלים רק על מיקום משמעותי. חלון על עשר שניות הוא הפרעה, לא שירות.
        if (pos > 60) setResumeAsk(pos);
        else setResumeAt(0);
      })
      .catch(() => { if (alive) setResumeAt(0); });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // כל עוד החלון פתוח הווידאו מושתק ועוצר, כדי שלא ינגן מההתחלה מאחוריו.
  const answerResume = pos => {
    setResumeAt(pos);
    setResumeAsk(null);
    try {
      webViewRef.current?.injectJavaScript(
        'try{var v=document.querySelector("video");v&&v.play();}catch(e){};true;');
    } catch (_) {}
  };
  useEffect(() => {
    if (resumeAsk == null) return;
    try {
      webViewRef.current?.injectJavaScript(
        'try{var v=document.querySelector("video");v&&v.pause();}catch(e){};true;');
    } catch (_) {}
  }, [resumeAsk]);
  // אם כבר ידוע שהפריט (או הסדרה שלו) אילם — נכנסים ישר לנגן הנייטיב, עם
  // קול מהשנייה הראשונה, בלי ההמתנה של הבדיקה.
  useEffect(() => {
    if (isLive || isTv || resumeAt === null) return;
    let alive = true;
    loadSilentSet().then(set => {
      if (!alive || !silentKeys(movie).some(k => set.has(k))) return;
      // המיקום מגיע מנקודת ההחלטה המשותפת: בכניסה ישירה לנגן הנייטיב אין
      // WebView שיקבל הזרקת דילוג, ולכן הוא חייב להיוולד עם המיקום הנכון.
      setNativeAudio({at: resumeAt || 0});
    });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeAt]);

  // ── לשאול את השרת מה יש בקובץ, בלי להסתמך על שום זיהוי ────────────────
  //
  // כל מנגנון שניסינו עד כה שאל את **הנגן** אם יש קול: webkitAudioDecoded-
  // ByteCount ב-WebView, ורצועה שנבחרה ב-ExoPlayer. שניהם נכשלו על אותו
  // קובץ, כל אחד מסיבה אחרת, ובשניהם הכישלון שקט — אין שגיאה, יש תמונה,
  // ואין קול. אי אפשר לבנות על תשובה שהנגן לא תמיד נותן.
  //
  // השרת יודע בוודאות, אבל **צריך לשאול אותו את השאלה הנכונה.** קודם
  // נבדק כאן browser_ok, וזו הייתה טעות: browser_ok הוא פסק דין על
  // דפדפנים, והוא false לכל MKV — בעוד שהנגן הנייטיבי מנגן MKV מצוין
  // ורק קודקי קול מסוימים מפילים אותו. התוצאה הייתה שכל קובץ MKV
  // בקטלוג נשלח להמרה בשרת, שמוגבלת ל-VT_MAX_CONCURRENT מקבילים,
  // וכל צופה מעל התקרה קיבל 503 — "מסך שחור עם וידיאו שבור".
  //
  // native_ok היא השאלה הנכונה: האם הקול בקובץ הזה מפוענח בנגן נייטיבי
  // באנדרואיד. false רק ל-AC-3/E-AC-3/DTS/TrueHD, שאנדרואיד אינו מחייב
  // יצרנים לספק להם מפענח. רק הם מגיעים להמרה; כל השאר מתנגן מקומית.
  //
  // חמש שניות ולא מיד: התשובה הראשונה על פריט עולה לשרת משיכה של 2MB
  // מטלגרם, וזה בדיוק המשאב שהצופה מחכה לו בשניות הראשונות. התשובה
  // נשמרת בשרת לשש שעות, ולכן הצופה הבא מקבל אותה מיד.
  // ── [VT_STARTS_AT_ZERO] למה כל מעבר ל-/vt מתחיל מאפס ──────────────────
  //
  // ‎_vt_start‎ בשרת מריץ ‎ffmpeg -i <src>‎ **בלי ‎-ss‎**, ומגיש
  // ‎-hls_playlist_type event‎. משמעות ‎event‎ ב-HLS: הרשימה גדלה תוך כדי
  // ואין בה ‎#EXT-X-ENDLIST‎ עד שההמרה נגמרת. כלומר בכל רגע נתון קיימות
  // בפלייליסט רק השניות ש-ffmpeg כבר הספיק לקודד.
  //
  // זה בדיוק "מגיע לשתי שניות, מוסיף עוד כמה שניות, מוסיף עוד כמה
  // שניות" — זה לא באג בנגן, זאת הרשימה שגדלה מול העיניים.
  //
  // ומכאן הלולאה: צופה שחוזר לסרט מ-01:12:00 גרם ל-‎setVtFix‎ לבקש דילוג
  // ל-72 דקות **בתוך רשימה שבה קיימות 20 שניות**. הנגן נתקע בקצה, מדווח
  // כשל, המסלול מתחלף, ה-key מתחלף, הנגן נטען מחדש — ושוב.
  //
  // לכן ‎at: 0‎ בכל מעבר ל-‎/vt‎. צופה שחוזר ל-AVI באמצע מתחיל מההתחלה,
  // וזה פחות טוב — אבל זה סרט שמתנגן במקום לולאה אינסופית.
  //
  // התיקון האמיתי הוא בשרת: ‎-ss <at>‎ לפני ‎-i‎, ואורך אמיתי מ-ffprobe כדי
  // שסרגל ההתקדמות לא יהיה בדל שגדל. ראה server/PROMPT_APK_MIRROR.md.
  const VT_AT = 0;

  useEffect(() => {
    if (isLive || resumeAt === null || audioFix || vtFix) return;
    const info = vodInfoSrc(buildSrc(movie, 0));
    if (!info) return;
    pendingVtRef.current = null;
    let alive = true;
    const timer = setTimeout(() => {
      // fetchVodInfo ולא fetch: הקריאה הזאת נופלת מדי פעם בניתוק אחרי
      // 11 שניות (נמדד), וכשהיא נופלת הפריט מנוגן בלי הפסק דין על הקול —
      // כלומר לפעמים בלי קול בכלל. ראה VODINFO_TRIES.
      fetchVodInfo(info)
        .then(d => {
          if (!alive || !d) return;
          if (d.duration) setKnownDuration(d.duration);
          // ── מכולה שהנגן מוכח שלא ינגן עד הסוף ─────────────────────
          // ראה [AVI_IS_OPENDML]. זו לא העדפה אלא מגבלה מוכחת של
          // AviExtractor ב-Media3 1.3.1, ובלי הניתוב הזה הסרט פשוט
          // נעצר באמצע בלי שאף אחד ידווח על כך.
          if (d.url && d.kind === 'hls' && d.container &&
              DEVICE_CANT_OPEN.includes(d.container)) {
            // [AVI_WAIT_FOR_THE_CUT] הניגון כבר רץ — לא נוגעים בו.
            // הכתובת מחכה בצד עד שהקובץ ייגמר מוקדם, אם ייגמר.
            if ((progressRef.current.position || 0) > EARLY_END_MOVED_S) {
              pendingVtRef.current = d.url;
              return;
            }
            setNativeAudio(null);
            setVtFix({src: d.url, at: VT_AT});
            setWvKey(k => k + 1);
            return;
          }
          // המרה **רק** כשהשרת אומר במפורש שהקול לא מפוענח כאן.
          // native_ok חסר (שרת ישן, או קובץ שלא ניתן לברר) → לא נוגעים:
          // עדיף ניגון מקומי שאולי אילם מקובץ שלא מתנגן בכלל.
          // [FS_IS_ROUTED_NOW] ‎native_ok‎ חוזר רק ל-MKV/WebM, ושם ‎/vh‎
          // מסרב ("אין ftyp") — ‎d.url‎ הוא היעד היחיד.
          if (d.native_ok !== false || !d.url) return;
          // ממשיכים מהמקום שבו הצופה נמצא עכשיו, לא מההתחלה.
          const at = resumePoint();
          rememberSilent(movie);
          setNativeAudio(null);
          setAudioFix({src: d.url, at});
          setWvKey(k => k + 1);
        })
        .catch(() => {});
    }, 5000);
    return () => { alive = false; clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeAt]);

  // ── [LIVE_FAILOVER] מקורות גיבוי לערוץ שידור חי ─────────────────────────
  //
  // לכל ערוץ בפאנל יש ‎backup_urls‎ — כתובות נוספות לפי סדר עדיפות. כאן
  // מורכבת הרשימה (כתובת ראשית ואחריה הגיבויים) ומנוהל המעבר ביניהן.
  //
  // **ערוץ עם מקור אחד לא נוגע באף מסלול כאן**: ‎liveMulti‎ כבוי, שום
  // טיימר לא נדלק, ו-‎liveIdx‎ נשאר 0 — כלומר ‎src‎ נבנה בדיוק כמו קודם,
  // דרך ‎buildSrc‎. אותו דבר לסרטים ולסדרות.
  const liveSources = useMemo(
    () => (isLive ? channelSources(movie) : []), [isLive, movie]);
  const liveMulti = liveSources.length > 1;
  const [liveIdx, setLiveIdx] = useState(0);
  // [THE_STREAM_ENDS_AND_THAT_IS_NORMAL] מונה בנייה-מחדש על אותה כתובת.
  // הוא חלק מה-‎key‎ של הנגנים הנייטיביים ומהתלויות של שומר-הסף, ולכן כל
  // העלאה שלו שקולה בדיוק ל-‎release(); play(אותה כתובת)‎ של הספק: מופע
  // נגן נקי, שעון נקי, אותו מקור.
  const [liveReload, setLiveReload] = useState(0);
  // כמה פעמים כבר נבנה מחדש **המקור הנוכחי**. מתאפס ברגע שהניגון רץ.
  const liveRetryRef = useRef(0);
  const liveMovedSinceRef = useRef(0);
  // כמה החלפות כבר בוצעו. מותרות ‎maxSwitches‎ — שני סיבובים מלאים על
  // הרשימה — ואחריהן חוזרים להתנהגות הרגילה (ה-WebView, ואז השגיאה שלו).
  const liveSwitches = useRef(0);
  const liveDoneRef = useRef(false);
  const [liveToast, setLiveToast] = useState('');
  const liveToastTimer = useRef(null);
  const liveWatchRef = useRef(null);
  // כמה סיבובים מלאים על רשימת המקורות כבר נעשו — ‎[BROWSER_FIRST_FOR_LIVE]‎.
  const liveRoundRef = useRef(0);

  // [SAY_WHY_IT_SWITCHED] הסיבה האחרונה שהתקבלה משומר-הזמן, כדי
  // שההודעה על המסך תגיד מי משלושת התנאים הפעיל אותה. ראה ההערה
  // המלאה ליד switchMessage ב-utils/liveFailover.js.
  const liveReasonRef = useRef('');
  const advanceLiveSource = useCallback(() => {
    if (!liveMulti || liveDoneRef.current) return false;
    const n = liveSources.length;
    const next = liveSwitches.current + 1;
    if (next > maxSwitches(n)) { liveDoneRef.current = true; return false; }
    liveSwitches.current = next;
    const idx = next % n;
    // ── [ROUND_TWO_CHANGES_ENGINE] סיבוב שני = מנוע אחר ─────────────────
    //
    // חזרה למקור הראשון פירושה שכל המקורות נכשלו **על אותו נגן**. לנסות
    // את אותם מקורות שוב על אותו נגן זה לחכות עוד דקה לאותה תוצאה —
    // וזה בדיוק מה שדווח: "העביר כמה נגנים, ניסה שש פעמים, ובסוף נתקע".
    //
    // ExoPlayer וה-WebView הם שני מנועים שונים לגמרי: קורא TS אחר, מפענח
    // אחר, שכבת רשת אחרת. זרם שאחד מהם לא מסתדר איתו עולה אצל השני.
    // לכן הסיבוב הראשון רץ על הנייטיב, והשני על ה-WebView.
    //
    // זה לא נוגע בערוץ עם מקור אחד (אין לו סיבובים בכלל) ולא בסרטים.
    if (idx === 0) {
      liveRoundRef.current += 1;
      forgetSilent(movie);
    }
    // כל מקור חדש מתחיל מהמנוע הראשון של הפלטפורמה; מהסיבוב
    // השני ואילך מתחילים מהשני, כי הראשון כבר נכשל על כולם.
    // בטלוויזיה הראשון הוא הנייטיב ובטלפון הדפדפן — אותו כלל,
    // שתי פלטפורמות. ראה ‎[BROWSER_FIRST_FOR_LIVE]‎.
    const secondRound = liveRoundRef.current >= 1;
    setLiveBrowserFailed(!isTv && secondRound);
    if (isTv && secondRound) {
      setNativeErr('live-watch: כל המקורות נכשלו בנגן הנייטיבי');
      setNativeFailed(true);
    } else if (!isTv && secondRound) {
      setNativeErr('live-watch: כל המקורות נכשלו במנוע הדפדפן');
    }
    setLiveIdx(idx);
    // ה-WebView נטען מחדש; לנגנים הנייטיביים ה-key כולל את liveIdx.
    setWvKey(k => k + 1);
    setLiveToast(switchMessage(idx, n, liveReasonRef.current));
    if (liveToastTimer.current) clearTimeout(liveToastTimer.current);
    liveToastTimer.current = setTimeout(() => setLiveToast(''), LIVE_TOAST_MS);
    return true;
  }, [liveMulti, liveSources, movie, isTv]);

  useEffect(() => () => {
    if (liveToastTimer.current) clearTimeout(liveToastTimer.current);
  }, []);

  const {src, html, isIframe} = useMemo(() => {
    // [HANDOVER_KEEPS_THE_PLACE] הנגן המשני ממשיך מאיפה שהראשי נפל.
    //
    // ‎startTime‎ הוא הפרמטר שאיתו נכנסנו למסך — כלומר המקום מלפני
    // הצפייה, בדרך כלל 0. כשהנגן הראשי מת בדקה 47 הנגן המשני נבנה
    // איתו וחזר להתחלה, והצופה ראה "נגן חדש שמתחיל מאפס" במקום
    // המשך של אותו סרט. ‎progressRef‎ יודע תמיד איפה אנחנו באמת,
    // ולכן הוא מנצח. (המסלולים ‎vtFix‎/‎audioFix‎ כבר עשו בדיוק את
    // זה בעצמם — ראה את חישוב ה-‎at‎ שלהם; זה מיישר את השאר.)
    const at = vtFix ? vtFix.at
             : audioFix ? audioFix.at
             : isLive ? 0
             : Math.max(progressRef.current.position || 0, startTime || 0);
    const s = vtFix ? vtFix.src
            : audioFix ? audioFix.src
            // [LIVE_FAILOVER] ‎liveIdx > 0‎ בלבד: המקור הראשון עובר
            // בדיוק באותו מסלול כמו קודם, ולכן שום ערוץ קיים לא משנה
            // התנהגות עד שהוא באמת נכשל.
            : (isLive && liveIdx > 0) ? liveSources[liveIdx]
            : buildSrc(movie, isLive ? 0 : startTime);
    if (!s) return {src: null, html: null, isIframe: false};
    const iframe = isIframeUrl(s, movie.type || 'direct');
    return {
      src: s,
      html: buildPlayerHtml(movie, s, at, isLive, hasNext, isTv, nextEpTitle,
                            liveMulti, nativeErr),
      isIframe: iframe,
    };
  }, [movie, startTime, isLive, hasNext, isTv, nextEpTitle, audioFix, vtFix,
      liveIdx, liveSources, liveMulti, nativeErr]);

  // ── Chromecast: כפתור שידור לטלוויזיה ──
  // מוצג רק לתוכן ישיר (mp4/HLS) — לא ל-embeds (יוטיוב/דרייב/קלטורה).
  // קריטי: Google Cast נשען על Google Play Services + Cast SDK. במכשירים בלי GMS
  // (טלפוני Qin, חלק מהטלוויזיות) עצם הטעינה של Cast מקריסה את האפליקציה כשנכנסים
  // לנגן. לכן מרכיבים את שכבת ה-Cast (CastLayer) *רק* אחרי שווידאנו ש-GMS זמין.
  const castable = !!src && !isIframe;
  const [castOk, setCastOk] = useState(false);
  // סרגל הבקרה חי בתוך ה-WebView; הוא מדווח על כל הצגה/הסתרה כדי שכפתור
  // השידור הנייטיב שמעליו יופיע וייעלם באותו רגע בדיוק.
  const [ctrlsVisible, setCtrlsVisible] = useState(true);
  // התאוששות מקריסת renderer בטלוויזיה: במקום לזרוק את המשתמש החוצה מיד,
  // טוענים מחדש את הנגן (renderer טרי) עד פעמיים. רק אם גם זה נכשל — יוצאים.
  const [wvKey, setWvKey] = useState(0);
  const crashCountRef = useRef(0);
  useEffect(() => {
    let alive = true;
    // חובה לבדוק את *הערך* שחוזר ולא רק שההבטחה לא נדחתה: במכשירים בלי GMS
    // hasPlayServices לא תמיד זורק — הוא פשוט מחזיר false. הקוד הקודם הדליק
    // את ה-Cast בכל מקרה שלא נזרקה שגיאה, ואז נטענה ספריית Cast שכבר הוסרה
    // מהאפליקציה במכשירים האלה (ראה MainApplication) — והאפליקציה קרסה
    // בכניסה לנגן. ב-App.js אותה בדיקה כבר נעשית נכון.
    // בטלוויזיה אין טעם ב-Chromecast (היא היעד עצמה), ואתחול ה-Cast SDK הוא
    // מקור קריסה ידוע בכניסה לנגן על מכשירי TV — לכן פשוט לא מדליקים אותו שם.
    if (isTv) { setCastOk(false); return () => { alive = false; }; }
    GoogleSignin.hasPlayServices({showPlayServicesUpdateDialog: false})
      .then(ok => { if (alive) setCastOk(ok === true); })
      .catch(() => { if (alive) setCastOk(false); });
    return () => { alive = false; };
  }, [isTv]);
  // טעינה עצלנית: מושכים את react-native-google-cast רק כשיש GMS. על מכשירים בלי
  // GMS (Qin F22/F21 Pro) המודול הזה לא נטען כלל — אפס נגיעה ב-Cast.
  // ה-require עטוף גם ב-try: אם בכל זאת נגיע לכאן בלי המודול המקורי (הוא מוסר
  // מהאפליקציה כשאין GMS), עדיף שכפתור השידור פשוט לא יופיע מאשר שהנגן ייפול.
  const CastLayer = useMemo(() => {
    if (!castOk) return null;
    try {
      return require('../components/CastLayer').default;
    } catch (e) {
      return null;
    }
  }, [castOk]);
  // ל-Chromecast: זרם מהשרת שלנו (/stream) נשלח דרך /cast שממיר אודיו ל-AAC
  // (Chromecast לא מפענח AC3/DTS → אחרת אין קול ב-TV). שאר המקורות כמו שהם.
  const castUrl =
    src && !isHlsUrl(src) && src.includes('/stream/')
      ? src.replace('/stream/', '/cast/')
      : src;
  const pauseLocalForCast = () =>
    webViewRef.current?.injectJavaScript(
      "var v=document.querySelector('video');if(v)v.pause();true;",
    );

  useEffect(() => {
    if (userId) saveHistory(movie.id, movie.title, movie.thumbnail_url, userId);
    return () => {
      StatusBar.setHidden(false, 'fade');
      // בטלוויזיה לא נוגעים בכיוון המסך: היציאה מהנגן החזירה את הפעילות
      // ל"לא-לרוחב", והחלון נפתח מחדש כמו של טלפון — בדיוק ה"מסך קטן כמו
      // של טלפון" שדווח אחרי לחיצה על חזור. טלוויזיה ממילא תמיד לרוחב.
      if (!isTv) {
        PipModule?.setFullscreen(false);
        PipModule?.setLandscape(false);
      }
      PipModule?.setVideoPlaying(false);
      // [LIVE_HAS_NO_NOTIFICATION] יציאה מהנגן מורידה גם את ההתראה. בלי
      // זה נשארת התראה עם כפתור השהיה על ניגון שכבר אינו קיים.
      PipModule?.hideMediaNotif();
      if (!userId || movie.is_live) return;
      const {position, duration} = progressRef.current;
      // [EXIT_SAVE_USES_THE_GUARD] לא דורסים מיקום שמור במיקום שלפני
      // דילוג ההמשך (יציאה בזמן שהדילוג עוד בבאפר שמרה ~10 שניות
      // על פני 60:00 אמיתיות).
      const preResume = startTime > 1 && position < startTime - 10
        && !persistSeenRef.current.seekedBack;
      if (position > 5 && duration > 0 && !preResume)
        saveProgress(movie.id, Math.floor(progressToSave(position, duration)),
                     Math.floor(duration), userId);
    };
    // isTv הוא Platform.isTV — קבוע לאורך חיי האפליקציה, ולכן הוספתו כאן לא
    // מריצה את ה-effect מחדש אף פעם. נכלל רק כדי שהרשימה תהיה מלאה ואמיתית.
  }, [movie.id, movie.title, movie.thumbnail_url, userId, isTv]);

  // ── שמירת המיקום כשיוצאים מהאפליקציה ──────────────────────────────
  //
  // התלונה הנפוצה ביותר על אפליקציות סטרימינג היא שההמשך לא מדויק —
  // חוזרים ומוצאים את עצמם לפני המקום שבו עצרו. אצלנו המיקום נשמר
  // ביציאה מהנגן ובטיק כל 10 שניות, אבל **לא** במעבר לרקע: מי שלוחץ
  // Home באמצע סרט ואנדרואיד הורג את האפליקציה אחר כך — ניקוי היציאה
  // לא רץ מעולם, ומה שנשמר הוא הטיק האחרון.
  //
  // הרגע שבו האפליקציה יורדת לרקע הוא ההזדמנות האחרונה לכתוב, ולכן
  // כותבים שם מיד ובלי ההשהיה של עשר השניות.
  useEffect(() => {
    const sub = AppState.addEventListener('change', st => {
      if (st === 'active' || !userId || movie.is_live) return;
      const {position, duration} = progressRef.current;
      const preResume = startTime > 1 && position < startTime - 10
        && !persistSeenRef.current.seekedBack;
      if (position > 5 && duration > 0 && !preResume) {
        saveProgress(movie.id, Math.floor(progressToSave(position, duration)),
                     Math.floor(duration), userId);
      }
    });
    return () => sub.remove();
  }, [movie.id, userId]);

  // Offline-download playback decrypts to a short-lived temp file before
  // navigating here (see HomeScreen's playDownloadedItem) - delete it once
  // this screen unmounts, whether the user backs out or plays something else.
  useEffect(() => {
    return () => {
      onLeaveCleanup?.();
    };
  }, [onLeaveCleanup]);

  // Load saved progress in background and seek once the video is ready
  useEffect(() => {
    // [resumePoint] תלוי גם ב-wvKey.
    //
    // האפקט רץ קודם רק כש-resumeAt משתנה. נפילה מגדילה את wvKey ומרכיבה
    // WebView חדש בלי ש-resumeAt זז — ולכן האפקט לא נורה, ואיש לא הקפיץ
    // את הנגן החדש קדימה בכלל.
    const at = resumePoint();
    if (!at || !webViewRef.current) return;
    progressRef.current.position = at;
    webViewRef.current.injectJavaScript(
      `window._seekTo&&window._seekTo(${Math.floor(at)});true;`,
    );
  }, [resumeAt, wvKey]);

  // מעבר לפרק הבא (משמש גם ל-WebView וגם לנגן הנייטיב כשפרק נגמר). מחזיר
  // true אם עבר לפרק הבא, false אם אין (סרט בודד / פרק אחרון).
  const goNextEpisode = () => {
    const eps = seriesEpisodesRef.current;
    if (!eps) return false;
    const idx = eps.findIndex(e => e.id === movie.id);
    const next = idx >= 0 && idx < eps.length - 1 ? eps[idx + 1] : null;
    if (next) {
      navigation.replace('Player', {movie: next, startTime: 0, userId, seriesEpisodes: eps});
      return true;
    }
    return false;
  };

  // ── [AVI_WAIT_FOR_THE_CUT] "הקובץ נגמר" שהוא בעצם "הקובץ נקטע" ─────────
  //
  // ExoPlayer לא מדווח שגיאה על AVI מסוג OpenDML — הוא פשוט מגיע לסוף
  // המקצת הראשון ומסיים. זה מגיע לכאן כ-onEnd רגיל, ובלי הבדיקה הזאת
  // הצופה היה מוחזר למסך הקודם באמצע הסרט.
  //
  // מחזיר true אם ההמרה הופעלה ואין לעשות שום דבר אחר עם האירוע.
  const rescueEarlyEnd = useCallback(() => {
    const vt = pendingVtRef.current;
    if (!vt) return false;
    const {position, duration} = progressRef.current;
    // ‎knownDuration‎ מגיע מ-‎/vodinfo‎ (ffprobe בשרת), והוא האורך האמיתי.
    // ‎duration‎ של הנגן על קובץ כזה הוא **האורך הקטוע** — avih סופר רק
    // את המקטע הראשון — ולכן הוא לא יכול לשמש להכרעה, רק כגיבוי אחרון
    // שבפועל ימנע המרה במקום לגרור אחת מיותרת.
    const real = knownDuration || duration || 0;
    if (!real || real - (position || 0) <= EARLY_END_GAP_S) return false;
    pendingVtRef.current = null;
    setNativeAudio(null);
    setVtFix({src: vt, at: VT_AT});
    setWvKey(k => k + 1);
    return true;
  }, [knownDuration]);

  // ── שני נגנים, ועכשיו בסדר הנכון ────────────────────────────────────────
  //
  // הנגן הנייטיב (ExoPlayer) מפענח דרך מפענחי ה-FFmpeg של Media3 שהאפליקציה
  // מביאה איתה — אותה משפחת מפענחים של VLC. ה-WebView מוגבל למה שהדפדפן
  // המוטמע יודע, וזה פחות.
  //
  // עד כאן הנייטיב שימש רק בטלוויזיה או כנפילה כשזוהה שאין קול, וכל השאר
  // עבר ב-WebView. בפועל התמונה הפוכה: הנייטיב מנגן, וה-WebView נותן מסך
  // שחור עם מטא-דאטה תקינה (duration מוצג, המיקום נשאר 0:00). דוד זיהה
  // את זה בעצמו — "יש שני נגנים, אחד עובד והשני לא".
  //
  // לכן הסדר התהפך: תוכן ישיר (mp4/HLS) הולך לנייטיב, וה-WebView נשאר
  // למה שהנייטיב לא יכול — iframe embeds (יוטיוב, Kaltura, דרייב) — וגם
  // כנפילה-אחורה אם הנייטיב נכשל, מה שלא היה קיים קודם.
  // ── [DOWNLOAD_HAS_NO_WEBVIEW] הורדה לא נופלת ל-WebView ─────────────────
  //
  // דווח: סרט שהורד עד הסוף הציג "לא הצלחתי לנגן את הפריט הזה — direct 4".
  //
  // ‎direct 4‎ הוא ‎MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED‎ של ה-WebView,
  // כלומר הסרט כבר הגיע לנפילה-אחורה האחרונה בשרשרת. ושם אין לו סיכוי:
  // הורדה מוגשת מהשרת המקומי שלנו (‎127.0.0.1‎), ו-SecureDownloadModule
  // מכריז עליה ‎Content-Type: video/mp4‎ תמיד — גם כשהקובץ MKV או AVI.
  // כרום מסרב, וזה בדיוק קוד 4.
  //
  // וגם אין לאן להסלים משם: ‎vtFallbackSrc‎ דורש כתובת ‎/stream/‎ ולכן
  // מחזיר null על כתובת מקומית. כלומר ה-WebView כאן הוא לא נפילה-אחורה
  // אלא רק החלפה של הודעת שגיאה אחת באחרת, פחות מובנת.
  //
  // הסיבה שהנגן הנייטיב נכשל מלכתחילה תוקנה בנפרד — ראה [NOT_XTREAM]:
  // כתובת מקומית היא ‎/<token>‎ בלי סיומת, ולכן הניסיון הראשון היה
  // ‎type:'m3u8'‎ על קובץ וידאו רגיל. עכשיו יש ניסיון אחד, progressive.
  const isDownload = !!movie.__isDownload;
  const [nativeFailed, setNativeFailed] = useState(false);
  // [WHO_FAILED] מה הנגן הנייטיבי דיווח רגע לפני הנפילה ל-WebView. נכנס
  // למסך השגיאה של ה-HTML, כי אחרת המידע הזה מת כאן ואי אפשר לדעת
  // מצילום מסך אם ExoPlayer נכשל, ובאיזה קוד, או בכלל לא ניסה.
  const [nativeErr, setNativeErr] = useState('');

  // ── [WHO_FAILED_OUT_LOUD] הקוד של הכשל גם כשהנפילה הצליחה ────────────
  //
  // ‎nativeErr‎ נכנס עד כה **רק** למסך השגיאה של ה-HTML, כלומר הוא נראה
  // רק כשגם ה-WebView נכשל. וזה בדיוק הפוך ממה שצריך: המקרה המעניין
  // הוא כשהנפילה דווקא מצליחה — הסרט עולה בסוף, אבל אחרי שהנגן הראשי
  // ויתר, והצופה שילם על זה שניות.
  //
  // נמדד בהקלטה של דוד, פריים-פריים: הנגן הנייטיבי הציג
  // ‎0:00 / 2:30:02‎ בשנייה 7.1 — כלומר פתח את הקובץ והכיר את אורכו —
  // ובשנייה 7.5 כבר רץ ה-WebView. הסרט עלה רק ב-13.7. 6.2 שניות על
  // מסירה, ואי אפשר היה לדעת מהסרטון **למה** הנגן הראשון ויתר: שלושת
  // הענפים ב-‎onError‎ (החלפת סוג זרם, תקלה חולפת, ‎/vt‎) נראים זהים
  // מבחוץ, והקוד היחיד שמבדיל ביניהם מת כאן.
  //
  // עכשיו הוא יוצא החוצה לשתי שניות, באותה הודעה שכבר משמשת את החלפת
  // המקורות בשידור חי. צילום מסך אחד מספיק לאבחון, בלי להיכנס להגדרות.
  useEffect(() => {
    if (!nativeErr) return;
    setLiveToast(`הנגן הראשי ויתר (${nativeErr}) — עובר לנגן המשני`);
    if (liveToastTimer.current) clearTimeout(liveToastTimer.current);
    liveToastTimer.current = setTimeout(() => setLiveToast(''), LIVE_TOAST_MS);
  }, [nativeErr]);
  // ── [BROWSER_FIRST_FOR_LIVE] בטלפון, שידור חי מתחיל בדפדפן ─────────
  //
  // דוד הקליט את המסך: 0ש' "מתחבר לערוץ…", 14ש' "מנסה
  // שובנ", 22ש' מגיע נגן אחר לגמרי, ובו הערוץ עולה תוך כ-5 שניות.
  //
  // זה הניסוי שלו, לא שלי: שתי ההזדמנויות של הנגן הנייטיבי
  // נכשלו, ומנוע הדפדפן הצליח מיד. זה גם מה שקורה באתר, שהוא
  // hls.js בלבד ועובד על המקור הראשון. כל שנייה שניתנת לנייטיב
  // לפני כן היא שנייה שהצופה מביט במסך שחור בחינם.
  //
  // לכן הסדר התהפך **בטלפון בלבד**: הדפדפן ראשון, והנגן הנייטיבי
  // הוא הנפילה-אחורה. זה לא מוותר על כלום: יש ערוצים (Xtream
  // שמגישים MPEG-TS גולמי) ש-hls.js לא יודע לפתוח ו-ExoPlayer כן,
  // והם מגיעים אליו דרך ‎live_fail‎ — הודעה שמגיעה מהר, כי מנוע
  // שלא מזהה את הפורמט נכשל בשניות ולא במתינה לתפוגה.
  //
  // בטלוויזיה לא נגעתי: שם ה-WebView חלש וקורס על 1080p, ו-ExoPlayer
  // הוא הנגן הנכון — ראה ‎[ENGINE_BEFORE_SOURCE]‎.
  const [liveBrowserFailed, setLiveBrowserFailed] = useState(false);
  // [NATIVE_FIRST_FOR_LIVE] היפוך ההחלטה של [BROWSER_FIRST_FOR_LIVE].
  //
  // דוד בנה איתנו נגן עצמאי על אותו Media3 ExoPlayer בדיוק — באפר
  // 50/50, בלי שרשרת מנועים — והוא "עובד מטורף" על אותם קישורים,
  // בעוד כאן הלייב נתקע כל דקה. ההבדל: כאן הטלפון התחיל במנוע
  // הדפדפן (hls.js על חוט ה-WebView הראשי, באפר MSE בלי גבול אחורי,
  // בלי התאוששות מתקיעת מקטע, חשוף ל-CORS ולפענוח MSE של מקטעי
  // 1080i שהקוד עצמו מתעד כשוברים אותו), ורק אחרי שומר-סף של
  // 12–25 שניות הגיע לנייטיבי.
  //
  // מעכשיו: נייטיבי ראשון בטלפון כמו בטלוויזיה, וה-WebView הוא
  // הנפילה האחרונה אחרי מיצוי המקורות (liveGiveUp → nativeFailed).
  const browserFirstLive = false;
  const useNative = !isIframe && !!src && !nativeFailed && !browserFirstLive;
  // הורדה שנכשלה מקבלת מסך שגיאה משלה במקום ה-WebView.
  const downloadFailed = isDownload && nativeFailed;
  // שידור חי בטלפון משתמש באותו Media3 / ExoPlayer כמו שאר התוכן הישיר.
  // אין יותר libVLC ואין שומר-קריסה ייעודי למנוע נפרד.
  // ── נגן אחד לשידור חי ולסרטים ──────────────────────────────────────────
  // היה כאן מסלול נפרד ל-LiveMedia3Player, כלומר נגן שני עם פקדים
  // משלו: אותו ExoPlayer, אותה לוגיקה, מראה אחר לגמרי. המעבר מסרט
  // לערוץ חי החליף למשתמש את הממשק מתחת לידיים.
  //
  // NativePlayer כבר מטפל בשידור חי במלואו — באפר ייעודי, שומר-זמן
  // נגד ספינר נצחי, הסתרת סרגל הגרירה והדילוג, תג ● LIVE, ואותה
  // נפילה-אחורה של סוג הזרם. הנגן השני היה מימוש כפול, ולכן נמחק.
  // מיקום התחלה לנגן הנייטיב: startTime מפורש, אחרת "המשך צפייה" שנטען מהשרת.
  const [nativeStart, setNativeStart] = useState(startTime || 0);
  // [SESSION_OWNS_RATE_PAUSED] ראה NativePlayer: שורדים החלפת מסלול.
  const sessionRateRef = useRef(1);
  const sessionPausedRef = useRef(false);
  // [PLAYER_DIAG] חלונית האבחון. ‎debug={false}‎ היה כתוב קשיח כאן, כלומר
  // בטלפון היא לא נדלקה אף פעם — ושם בדיוק נבדקות התקלות. עכשיו זו
  // הגדרה בהגדרות, כבויה כברירת מחדל.
  const [diagOn, setDiagOn] = useState(false);
  useEffect(() => { getPlayerDiag().then(setDiagOn).catch(() => {}); }, []);

  // ── [LIVE_PIP_HAS_NO_SEEK] איזה כפתורים יופיעו בחלון הצף ──────────────
  // ערוץ חי מקבל הפעל/השהה בלבד. 10- ו-10+ לא עושים שם כלום.
  useEffect(() => { PipModule?.setLiveMode(!!isLive); }, [isLive]);

  // ── [PIP_HIDES_OUR_CONTROLS] הפקדים שלנו נעלמים בחלון צף ──────────────
  //
  // אותו תיקון כמו ב-NativePlayer, בצד הזה: גם כפתור השידור-לטלוויזיה
  // (CastLayer) וגם סרגל הבקרה שבתוך ה-WebView נדחסו לחלון הצף. בנגן
  // ה-WebView אי אפשר להסתיר אותם מ-React — הם HTML בתוך הדף — ולכן
  // מזריקים ‎visibility‎. דווקא ‎visibility‎ ולא ‎display‎: הדף עצמו משחק
  // עם ‎opacity‎ ו-‎pointerEvents‎ (showCtrls/hideCtrls), ואיפוס ל-'' מחזיר
  // את השליטה אליו בלי לשבור את ההיגיון שלו.
  const [inPip, setInPip] = useState(false);
  useEffect(() => onPipMode(setInPip), []);
  useEffect(() => {
    try {
      webViewRef.current?.injectJavaScript(
        "(function(){var o=document.getElementById('overlay');" +
        "if(o)o.style.visibility=" + (inPip ? "'hidden'" : "''") + ";})();true;",
      );
    } catch (_) {}
  }, [inPip]);

  // ── [PIP_CONTROLS_WERE_DEAD_IN_THE_WEBVIEW] ───────────────────────────
  //
  // דווח: "שידורים חיים עובדים מטורף, הבעיה... אני לוחץ עצור זה לא מגיב".
  //
  // הכפתורים של החלון הצף נבנו ונמסרו למערכת כמו שצריך, וה-broadcast אכן
  // הגיע ל-JS — אבל המאזין היחיד לו היה ב-‎NativePlayer‎. בטלפון שידור חי
  // לא עובר שם בכלל (‎browserFirstLive‎), ולכן בערוץ חי אף אחד לא שמע את
  // הלחיצה: כפתור השהיה שנראה אמיתי ואינו עושה דבר.
  //
  // כאן יושב המאזין של מסלול ה-WebView. פועלים ישירות על ‎<video>‎ ולא על
  // ‎togglePlay‎ שבדף — הפונקציה ההיא חיה בתוך IIFE ואינה נגישה להזרקה.
  // המאזינים ‎play‎/‎pause‎ שבדף מדווחים חזרה ‎video_playing‎, ולכן האייקון
  // בחלון הצף ובהתראה מתחלף מעצמו.
  useEffect(() => {
    if (useNative) return undefined;
    return onPipControl(control => {
      const js =
        control === PIP_TOGGLE
          ? "var v=document.querySelector('video');if(v){v.paused?v.play():v.pause();}"
          : control === PIP_BACK || control === PIP_FWD
          ? "var v=document.querySelector('video');" +
            "if(v&&isFinite(v.duration)&&v.duration>0)" +
            "v.currentTime=Math.max(0,Math.min(v.duration," +
            (control === PIP_FWD ? '+10' : '-10') + "+v.currentTime));"
          : '';
      if (!js) return;
      try { webViewRef.current?.injectJavaScript('(function(){' + js + '})();true;'); }
      catch (_) {}
    });
  }, [useNative]);
  // אין כאן עוד מסך שגיאה משלנו: כשהנייטיב נכשל הוא נופל ל-WebView,
  // ואם גם הוא נכשל הוא מציג הודעה משלו מתוך ה-HTML — עם האבחנה
  // (shaka/hls וקוד השגיאה), שמועילה יותר מ"הניגון נכשל" גנרי.
  useEffect(() => {
    if (!useNative || resumeAt === null || isLive) return;
    // [RESUME_DECISION_AFTER_LOAD] גם "מההתחלה" (0) הוא החלטה:
    // בלי זה הנגן המשיך מהמקום שאליו הגיע מאחורי החלון.
    progressRef.current.position = resumeAt;
    setNativeStart(resumeAt);
  }, [useNative, resumeAt, isLive]);
  // ── [LIVE_FAILOVER] שומר-הסף של הנגנים הנייטיביים ───────────────────────
  //
  // בנגן ה-WebView הבדיקה חיה בתוך ה-HTML (חפש ‎LIVE_MULTI‎ שם) ומדווחת
  // בהודעת ‎live_fail‎. כאן זו אותה בדיקה בדיוק, מאותו קובץ, לנגן הטלפון
  // ולנגן הטלוויזיה — הם אלה שמנגנים שידור חי בפועל ברוב המקרים.
  //
  // הטיימר הוא של המסך ולא של הנגן בכוונה: מקור מת לא קורא ל-onProgress
  // אף פעם, ולכן בדיקה שנשענת רק על אירועים מהנגן לא הייתה נדלקת כלל.
  //
  // ה-effect נבנה מחדש בכל החלפת מקור (‎liveIdx‎ בתלויות) — כל מקור מקבל
  // שעון נקי.
  const liveGiveUp = useCallback(reason => {
    // נגמרו שני הסיבובים. חוזרים בדיוק להתנהגות שהייתה: ה-WebView מקבל
    // הזדמנות, ואם גם הוא נכשל מוצגת הודעת השגיאה שלו מתוך ה-HTML.
    forgetSilent(movie);
    // [WHO_FAILED] איך בדיוק הנגן הנייטיבי נכשל: לא התחיל / נתקע /
    // שגיאה — ועל כמה מקורות עברנו. בלי זה מסך השגיאה מספר רק מה
    // שקרה ב-WebView, והחלק המעניין יותר נעלם.
    setNativeErr(`live-watch: ${reason || '?'} · ${liveSources.length} מקורות`);
    setNativeFailed(true);
    setWvKey(k => k + 1);
  }, [movie, liveSources]);
  // ── [ENGINE_BEFORE_SOURCE] קודם מנוע אחר, ורק אז מקור אחר ───────────
  //
  // דווח: "באתר זה עובד על המקור הראשון; באפליקציה נכשל 2 מתוך 5 ואני
  // עדיין מחכה". וזה היה מדויק — הסדר כאן היה הפוך מהאתר. האתר מנסה
  // **שלושה נגנים על אותו מקור** עם שער של 12 שניות; אנחנו ניסינו
  // חמישה מקורות על אותו נגן, 25 שניות כל אחד, ורק אחרי שתי דקות
  // הגענו למנוע שבאתר הצליח כבר בהתחלה.
  //
  // כלומר המקור כנראה בסדר גמור, ומה שנכשל הוא הנגן — ולכן המנוע
  // מתחלף ראשון. טלוויזיה יוצאת מהכלל: שם ה-WebView חלש וקורס על
  // 1080p, ו-ExoPlayer הוא הנגן הנכון; שם נשאר הסדר של מעבר מקורות.
  // ── [THE_STREAM_ENDS_AND_THAT_IS_NORMAL] אותו מקור שוב ────────────────
  //
  // ‎release(); play(אותה כתובת)‎ של הספק, בלי שום הודעה על המסך: הצופה
  // אמור לראות שנייה של טעינה וזהו. ‎hard‎ = הגיע משגיאה אמיתית ולכן
  // נספר מול ‎LIVE_SAME_RETRIES‎; ‎false‎ = הזרם פשוט נגמר, וזה המצב
  // הרגיל של ‎.ts‎ גולמי — שם הספק לא סופר בכלל, וגם אנחנו לא.
  const liveReplay = useCallback(hard => {
    if (!isLive) return false;
    // "נגמר" בלי שהניגון התחיל בכלל אינו סגירת תגובה רגילה אלא מקור
    // ריק, ובנייה מחדש ללא הגבלה עליו היא לולאה בלי תמונה. במצב הזה
    // הוא נספר כמו שגיאה.
    const played = !!(liveWatchRef.current && liveWatchRef.current.state.moved);
    if (hard || !played) {
      if (liveRetryRef.current >= LIVE_SAME_RETRIES) return false;
      liveRetryRef.current += 1;
    }
    liveMovedSinceRef.current = 0;
    setLiveReload(k => k + 1);
    return true;
  }, [isLive]);
  const liveFailRef = useRef(null);
  liveFailRef.current = reason => {
    // [BROWSER_FIRST_FOR_LIVE] בטלפון מנוע הדפדפן כבר רץ ראשון, ולכן
    // כשמגיעים לכאן הנגן הנייטיבי הוא האחרון בשרשרת המנועים —
    // מה שנותר הוא מקור אחר, ואז ויתור.
    // [THE_STREAM_ENDS_AND_THAT_IS_NORMAL] קודם אותה כתובת שוב. מקור 2
    // בערוץ בלי גיבויים הוא ה-relay, שעל TS גולמי לא מתחיל — ולכן
    // החלפה מיידית החליפה מקור שמנגן במקור שלא.
    if (liveReplay(true)) return;
    liveReasonRef.current = reason || '';
    if (!advanceLiveSource()) liveGiveUp(reason);
  };
  // ‎isLive‎ ולא ‎liveMulti‎: מאז [ENGINE_BEFORE_SOURCE] השומר הזה משרת
  // גם ערוץ עם מקור יחיד — שם אי אפשר להחליף מקור, אבל אפשר ובהחלט
  // כדאי להחליף מנוע. בלי זה השער של 12 השניות לא היה יודע אם הניגון
  // בכלל התחיל, והיה מחליף מנוע גם לערוץ שמתנגן מצוין.
  useEffect(() => {
    if (!isLive || !useNative || liveDoneRef.current) {
      liveWatchRef.current = null;
      return undefined;
    }
    const w = createLiveWatch({onFail: r => liveFailRef.current(r)});
    liveWatchRef.current = w;
    const id = setInterval(() => w.tick(), LIVE_TICK_MS);
    return () => { clearInterval(id); liveWatchRef.current = null; };
  }, [isLive, useNative, liveIdx, liveReload]);

  // [BROWSER_FIRST_FOR_LIVE] השער שהעביר מהנגן הנייטיבי לדפדפן הוסר
  // כאן: הדפדפן כבר ראשון, ואין לאן להעביר ממנו. מה שמחליף מנוע
  // עכשיו הוא ‎live_fail‎ מתוך ה-HTML — ראה ‎onMessage‎ למטה.


  const onMessage = event => {
    try {
      const m = JSON.parse(event.nativeEvent.data);
      if (m.type === 'close') {
        navigation.goBack();
      } else if (m.type === 'fullscreen') {
        StatusBar.setHidden(m.enter, 'fade');
        // אותה סיבה כמו בניקוי: בטלוויזיה כפיית כיוון מסך משנה את גודל
        // החלון ומקלקלת את הפריסה. הטלוויזיה כבר לרוחב ומסך-מלא.
        if (!isTv) {
          PipModule?.setFullscreen(!!m.enter);
          PipModule?.setLandscape(!!m.enter);
        }
      } else if (m.type === 'play_error') {
        // הנגן דיווח שהוא לא הצליח. אם זה קרה במסלול תיקון-הקול — חוזרים
        // למקור: סרט בלי קול עדיף על סרט שלא מתחיל. הדגל מונע פינג-פונג,
        // כי אחרי החזרה הבדיקה תזהה שוב שאין קול ותרצה להחליף בחזרה.
        // soft = שומר-הסף, לא שגיאה אמיתית. מציגים ולא מחזירים, כי טעינה
        // איטית מטלגרם היא מצב לגיטימי כאן.
        // תקיעה רכה שבה *שום דבר* לא נכנס לבאפר אינה טעינה איטית אלא
        // מיכל שהדפדפן לא פותח — וזה בדיוק המקרה של AVI. מסלימים להמרה
        // בשרת פעם אחת, בדיוק כמו בשגיאה קשה. תקיעה רכה שכן התחילה
        // לצבור בייטים ממשיכה להתנהג כמו קודם: מציגים ולא נוגעים.
        const hardOrEmptyStall = !m.soft || (m.empty && !vtFix && !vtFixFailedRef.current);
        if (hardOrEmptyStall) {
          if (vtFix) {
            // גם ההמרה נכשלה. משאירים את השגיאה על המסך ולא חוזרים למקור,
            // שממילא ייכשל — טעינה נוספת רק מאריכה את ההמתנה לשום דבר.
            vtFixFailedRef.current = true;
          } else if (audioFix) {
            audioFixFailedRef.current = true;
            setAudioFix(null);
            setWvKey(k => k + 1);
          } else if (!vtFixFailedRef.current) {
            // ה-WebView לא פתח את הקובץ. זה מה שקורה על AVI ("direct 4"),
            // ובדיוק המקרה שבו /vt פותר באתר. ניסיון אחד דרך ההמרה בשרת,
            // עם אותה חתימה שכבר בקישור.
            const alt = vtFallbackSrc(buildSrc(movie, 0));
            if (alt) {
              // היה [resumePoint] — "מהמיקום הנוכחי, לא מהכניסה למסך".
              // זה נכון לכל מסלול חוץ מ-‎/vt‎, שבו המיקום הזה פשוט לא
              // קיים ברשימה והנגן נתקע עליו. ראה VT_STARTS_AT_ZERO.
              setVtFix({src: alt, at: VT_AT});
              setWvKey(k => k + 1);
            }
          }
        }
      } else if (m.type === 'live_fail') {
        // [LIVE_FAILOVER] שומר-הסף שבתוך ה-HTML דיווח שהמקור הזה מת
        // (‎reason‎: start / stall / error). אותה החלטה בדיוק כמו
        // בנגנים הנייטיביים, רק שכאן הטיימר רץ בדף.
        //
        // אין כאן ‎liveGiveUp‎: אנחנו כבר בנגן האחרון בשרשרת, ואין לאן
        // ליפול. כשנגמרו הסיבובים ה-HTML כבר מציג את הודעת השגיאה שלו.
        //
        // ‎m.reason‎ (start / stall / error) נשלח כדי שיהיה מה לקרוא כשזה
        // נבדק מול מכשיר; ההחלטה עצמה זהה בשלושת המקרים.
        // [BROWSER_FIRST_FOR_LIVE] בטלפון זה המנוע הראשון, ולכן יש לאן
        // ליפול: הנגן הנייטיבי, שמנגן MPEG-TS גולמי ש-hls.js לא
        // יודע לפתוח. החלפת מקור באה אחריו, ולא במקומו.
        if (browserFirstLive) {
          setNativeErr(`web: ${m.reason || 'נכשל'} — מעבר לנגן הנייטיבי`);
          setLiveBrowserFailed(true);
          return;
        }
        // [SAY_WHY_IT_SWITCHED] הסיבה של **הדף**, ולא זו שנשארה מהנגן
        // הנייטיבי. בלי השורה הזאת ההודעה הציגה סיבה ישנה מכישלון
        // קודם — כלומר אבחון שמטעה, וזה גרוע מאבחון שאין.
        liveReasonRef.current = m.reason || '';
        advanceLiveSource();
      } else if (m.type === 'no_audio') {
        // ה-WebView זרק את רצועת הקול. מדרגה ראשונה: אותו קובץ בדיוק, בנגן
        // הנייטיב — שם יש מפענח FFmpeg ל-ec-3, ולכן אין צורך להמיר כלום
        // בשרת ואין איבוד איכות. אם גם הוא ייכשל, onError יוריד אותנו
        // למסלול /vh.
        if (!nativeAudio && !audioFix && !audioFixFailedRef.current) {
          rememberSilent(movie);       // בפעם הבאה ניכנס ישר, בלי ההמתנה
          setNativeAudio({at: Math.max(0, m.position || 0)});
        }
      } else if (m.type === 'no_video') {
        // ה-WebView מפענח קול ולא מפענח תמונה. אותה מדרגה שפותרת AVI:
        // המרה בשרת ל-H.264. ניסיון אחד, ואם גם הוא ייכשל — ‎play_error‎
        // ימשיך מכאן כרגיל.
        if (!vtFix && !vtFixFailedRef.current) {
          const alt = vtFallbackSrc(buildSrc(movie, 0));
          if (alt) {
            // ולא m.position — ראה VT_STARTS_AT_ZERO
            setVtFix({src: alt, at: VT_AT});
            setWvKey(k => k + 1);
          }
        }
      } else if (m.type === 'video_playing') {
        PipModule?.setVideoPlaying(!!m.value);
        // [LIVE_HAS_NO_NOTIFICATION] ה-WebView אינו מפרסם MediaSession
        // למערכת, ולכן בלי זה אין שום פקד בהתראה ובמרכז השליטה — וזה
        // המסלול שבו רצים הערוצים החיים בטלפון.
        // ‎movie.episode_title‎ ולא ‎episodeLabel‎: זה מוגדר בגוף הרכיב אחרי
        // return מוקדם, ו-onMessage נסגר עליו. בפועל אי אפשר להגיע לכאן
        // במסלול ההוא (אין WebView), אבל אין סיבה להישען על זה.
        PipModule?.showMediaNotif(
          movie.title || 'ZOVEX',
          isLive ? 'שידור חי' : (movie.episode_title || ''),
          !!m.value,
        );
      } else if (m.type === 'ctrls') {
        setCtrlsVisible(!!m.visible);
      } else if (m.type === 'next_episode') {
        goNextEpisode();
      } else if (m.type === 'progress' && userId) {
        progressRef.current = {position: m.position, duration: m.duration};
        saveProgress(movie.id, m.position, m.duration, userId);
      }
    } catch (_) {}
  };

  if (!src) {
    // קודם הוצג כאן ריבוע ריק בלי שום טקסט, ולכן כשל בבניית הקישור נראה
    // בדיוק כמו "לחצתי הפעל ולא קרה כלום". עכשיו אומרים מה קרה ומאיפה לצאת.
    return (
      <View style={styles.error}>
        <Text style={styles.errorTitle}>לא נמצא קישור לניגון</Text>
        <Text style={styles.errorBody}>
          לפריט הזה אין כתובת וידאו תקינה. נסה פרק אחר, או דווח לנו כדי שנתקן.
        </Text>
        <TvFocusable style={styles.errorBtn} hasFocus onPress={() => navigation.goBack()}>
          <Text style={styles.errorBtnTxt}>חזרה</Text>
        </TvFocusable>
      </View>
    );
  }

  const episodeLabel = movie.episode_title
    ? `פרק ${movie.episode_number} - ${movie.episode_title}`
    : movie.episode_number ? `פרק ${movie.episode_number}` : '';

  return (
    <View style={styles.container}>
      {/* [LIVE_FAILOVER] ההודעה על החלפת מקור. היא מצוירת כאן, מעל כל
          שלושת הנגנים, כי המעבר עצמו הוא החלטה של המסך — והצופה צריך
          לדעת שמשהו קורה במקום לראות עוד סיבוב של גלגל טעינה.
          pointerEvents=none: לא חוסמת אף לחיצה על הפקדים שמתחת. */}
      {!!liveToast && (
        <View style={styles.liveSwitch} pointerEvents="none">
          <Text style={styles.liveSwitchTxt} numberOfLines={2}>{liveToast}</Text>
        </View>
      )}
      {resumeAsk != null ? (
        <View style={styles.resumeWrap}>
          <View style={styles.resumeCard}>
            <Text style={styles.resumeTitle}>להמשיך מאיפה שעצרת?</Text>
            <Text style={styles.resumeSub} numberOfLines={2}>{movie.title || ''}</Text>
            <Text style={styles.resumeTime}>{fmtClock(resumeAsk)}</Text>
            {/* TvFocusable ולא TouchableOpacity: בטלוויזיה Touchable אינו
                יעד focus כלל, ולכן שני הכפתורים האלה היו **בלתי נגישים
                לשלט**. החלון הזה נפתח על כל סרט שיש לו התקדמות שמורה,
                ועוצר את הניגון עד שעונים — כלומר בטלוויזיה הוא פשוט חסם
                את הצפייה. hasFocus מציב את השלט על "המשך מכאן". */}
            <TvFocusable
              hasFocus
              dimUnfocused
              style={[styles.resumeBtn, styles.resumeBtnMain]}
              onPress={() => answerResume(resumeAsk)}>
              <Text style={styles.resumeBtnMainTxt}>המשך מכאן</Text>
            </TvFocusable>
            <TvFocusable dimUnfocused style={styles.resumeBtn}
              onPress={() => answerResume(0)}>
              <Text style={styles.resumeBtnTxt}>התחל מההתחלה</Text>
            </TvFocusable>
          </View>
        </View>
      ) : null}
      {/* בטלפון: ExoPlayer עם מפענחי ה-FFmpeg, אבל עם הפקדים שלנו — דילוג
          ±10, גלגל המהירות וסרגל הגרירה. זה היה עד כה רק מסלול תיקון-הקול,
          ומעכשיו זה המסלול הרגיל: אחרת תוכן רגיל היה נופל לענף הטלוויזיה
          ומקבל את הפקדים המובנים של ExoPlayer, שנראים כמו אפליקציה אחרת.
          בטלוויזיה עדיין רצים הפקדים המובנים של ExoPlayer — הם אלה
          שעובדים עם השלט, והחלפתם דורשת להפוך את הפקדים שלנו לנגישים
          ל-D-pad. זה השלב הבא, והוא צריך בדיקה על מכשיר. */}
      {useNative && !isTv ? (
        <NativePlayer
          // ה-key חייב להשתנות בכל מעבר מסלול. ExoPlayer ממשיך עם המקור
          // הישן כשהוא מקבל רק source חדש, ולכן מעבר ל-/vh היה נראה
          // כאילו לא קרה כלום — עוד שעתיים בלי קול.
          // ‎:liveIdx‎ — [LIVE_FAILOVER] החלפת מקור חייבת לבנות נגן חדש,
          // מאותה סיבה בדיוק: ExoPlayer ממשיך עם המקור הישן כשמשתנה רק
          // ה-source. לערוץ עם מקור אחד הערך קבוע 0 ולכן ה-key לא זז.
          key={`${audioFix ? 'native-ours-vh' : vtFix ? 'native-ours-vt'
               : nativeAudio ? 'native-ours-audiofix' : 'native-ours'}:${liveIdx}:${liveReload}`}
          // [FS_IS_READY_PER_FILE] ‎src‎ ולא ‎fsSrc(src)‎: ‎/fs‎ תקף רק
          // לקובץ שהוכן, ורובם לא. ראה ההערה על fsSrc.
          src={src}
          title={movie.title}
          subtitle={episodeLabel}
          poster={movie.poster_url || ''}
          // כל מסלול והמיקום שלו. בלי audioFix.at המעבר ל-/vh היה חוזר
          // ל-nativeStart, כלומר מקפיץ את הצופה אחורה לתחילת הסרט.
          startTime={audioFix ? audioFix.at
                   : vtFix ? vtFix.at
                   : nativeAudio ? nativeAudio.at : nativeStart}
          hasNext={hasNext}
          nextLabel={nextEpTitle}
          knownDuration={knownDuration}
          isLive={isLive}
          initialRate={sessionRateRef.current}
          initialPaused={sessionPausedRef.current || resumeAsk != null}
          onRateChange={r => { sessionRateRef.current = r; }}
          // כבוי. שורת האבחון עשתה את שלה — הקול עובד — ואין סיבה שצופה
          // יראה שמות קודקים על המסך.
          debug={diagOn}
          onClose={() => navigation.goBack()}
          onNext={goNextEpisode}
          // [CAST_BUTTON_FOLLOWS_THE_CONTROLS] הנגן הנייטיבי לא דיווח על
          // הצגת/הסתרת הפקדים, ולכן ‎ctrlsVisible‎ נשאר true מרגע הפתיחה
          // וכפתור השידור נשאר תלוי על הסרט אחרי שכל השאר נמוג.
          onControlsChange={setCtrlsVisible}
          onPlayingChange={v => {
            sessionPausedRef.current = !v;
            // [LIVE_FAILOVER] עצירה מכוונת אינה תקיעה. בלי זה, עצירה של
            // 20 שניות בשידור חי הייתה מחליפה מקור על ערוץ שעובד.
            liveWatchRef.current && liveWatchRef.current.paused(!v);
            PipModule?.setVideoPlaying(!!v);
          }}
          // אותו מסלול בדיוק של כפתור המסך המלא ב-WebView (הודעת
          // 'fullscreen' ב-onMessage). בטלוויזיה לא מעבירים את הקריאה
          // בכלל — המסך שם מלא ולרוחב, וכפיית כיוון משנה את גודל החלון
          // ומקלקלת את הפריסה. בלי onFullscreen הכפתור לא מוצג.
          onFullscreen={isTv ? undefined : enter => {
            StatusBar.setHidden(enter, 'fade');
            PipModule?.setFullscreen(enter);
            PipModule?.setLandscape(enter);
          }}
          onProgress={(pos, dur) => {
            // [LIVE_FAILOVER] זה מה שמזין את שומר-הסף. ‎position‎ מתעלם
            // מהדגימה הראשונה בכוונה — ראה ההערה בראש liveFailover.js.
            liveWatchRef.current && liveWatchRef.current.position(pos);
            // [THE_STREAM_ENDS_AND_THAT_IS_NORMAL] ‎errorCount = 0‎ של
            // הספק: ברגע שהניגון באמת רץ, התקלות הקודמות היו חולפות
            // ומכסת הניסיונות על המקור הזה מתחילה מחדש.
            // [REPLAY_BUDGET_NEEDS_A_MINUTE] איפוס רק אחרי דקה רצופה
            // של ניגון: איפוס על כל תזוזה נתן לזרם שמנגן 40ש, נתקע
            // 20ש, וחוזר — לולאה אינסופית של תקיעה כל דקה בלי לעבור
            // למקור גיבוי לעולם.
            if (liveWatchRef.current && liveWatchRef.current.state.moved) {
              if (!liveMovedSinceRef.current) {
                liveMovedSinceRef.current = Date.now();
              } else if (Date.now() - liveMovedSinceRef.current > 60000) {
                liveRetryRef.current = 0;
              }
            }
            progressRef.current = {position: pos, duration: dur};
            persistProgress(pos, dur);
          }}
          onEnd={() => {
            // [THE_STREAM_ENDS_AND_THAT_IS_NORMAL] בשידור חי "נגמר" הוא
            // סגירת תגובת ה-HTTP, לא סוף הצפייה. בונים נגן חדש על אותה
            // כתובת — בדיוק ‎STATE_ENDED -> release(); play(url)‎ של
            // הספק — במקום להוציא את הצופה מהערוץ.
            if (isLive && liveReplay(false)) return;
            // [AVI_WAIT_FOR_THE_CUT] "נגמר" מוקדם מדי = נקטע. עוברים להמרה
            // במקום להוציא את הצופה מהסרט.
            if (rescueEarlyEnd()) return;
            if (!goNextEpisode()) { try { navigation.goBack(); } catch (_) {} }
          }}
          // הנגן הנייטיב הודיע שיש רצועת קול שהוא לא בחר בה, כלומר אין
          // במכשיר מפענח עבורה. אין כאן שגיאה שתפיל אותנו לענף onError,
          // ולכן זו הדרך היחידה לרדת להמרה בשרת — המדרגה שממילא נועדה
          // בדיוק למקרה הזה. השרת מחליט אם זה /vh או /vt.
          // ── קול כן, תמונה לא ──────────────────────────────────────────
          //
          // דוד: "יש דברים שכן שומעים אבל לא רואים את הווידאו, ואני הלכתי
          // לאותו וידאו ואני כן רואה" — כלומר הקובץ תקין והמכשיר הוא
          // ההבדל. ExoPlayer לא בוחר רצועת וידאו שאין לה מפענח במכשיר
          // (HEVC על שבב שאין בו, AV1, 10 ביט, 4K מעל יכולת המפענח), מנגן
          // את הקול, ולא זורק שום שגיאה — ולכן אף מדרגה בסולם הנפילה-
          // אחורה לא נדרכה והצופה נשאר עם מסך שחור.
          //
          // ‎/vt‎ ממיר בשרת ל-H.264, שכל מכשיר מפענח. אותו מסלול בדיוק
          // שפותר AVI, רק שכאן מגיעים אליו מאבחנה ולא משגיאה.
          onNoVideo={() => {
            if (vtFix || vtFixFailedRef.current) return;
            const alt = vtFallbackSrc(buildSrc(movie, 0));
            if (!alt) return;
            // המיקום נזנח בכוונה — ראה VT_STARTS_AT_ZERO
            setVtFix({src: alt, at: VT_AT});
            setWvKey(k => k + 1);
          }}
          onNoAudio={at => {
            if (audioFix || audioFixFailedRef.current) return;
            resolveFixSrc(buildSrc(movie, 0)).then(fixed => {
              if (!fixed) return;
              rememberSilent(movie);     // בפעם הבאה ניכנס ישר, בלי ההמתנה
              setNativeAudio(null);
              setAudioFix({src: fixed, at: Math.max(0, at || 0)});
              setWvKey(k => k + 1);
            });
          }}
          onError={e => {
            // [LIVE_FAILOVER] ערוץ חי עם גיבויים: הנגן כבר מיצה את
            // שרשרת הניסיונות שלו על הכתובת הזאת, ולכן זו שגיאה אמיתית
            // של המקור. פותחים את חלון שלוש השניות; אם הניגון לא
            // מתאושש, המקור הבא עולה. כשהשומר כבר לא קיים (נגמרו שני
            // הסיבובים) נופלים להתנהגות הרגילה שמתחת.
            if (liveWatchRef.current) { liveWatchRef.current.error(); return true; }
            // nativeAudio נבדק במפורש: הענף הזה משמש עכשיו גם לתוכן רגיל,
            // שבו הוא null. בלי הבדיקה הקריאה ל-nativeAudio.at מקריסה את
            // המסך במקום להציג שגיאה — וזה היה תחת onError, כלומר דווקא
            // ברגע שכבר משהו לא בסדר.
            const toWebView = () => {
              // מוחקים את סימון האילמות: אם הגענו לכאן, המסלול שהסימון
              // מנתב אליו לא עבד. בלי זה הסדרה נשארת נעולה עליו לנצח.
              forgetSilent(movie);
              setNativeErr(errBrief(e)); // [WHO_FAILED]
              setNativeFailed(true);
              setWvKey(k => k + 1);
            };
            if (nativeAudio && !audioFix) {
              // [resumePoint] nativeAudio.at הוא המיקום שבו הנגינה התחילה;
            // אחרי צפייה ארוכה הוא כבר לא המקום שבו הצופה נמצא.
            const at = isLive ? 0 : resumePoint();
              resolveFixSrc(buildSrc(movie, 0)).then(fixed => {
                // בלי הענף הזה כשל בבניית הכתובת היה משאיר את המסך תקוע
                // בשקט, במקום ליפול ל-WebView כמו שהיה קודם.
                if (!fixed) return toWebView();
                setNativeAudio(null);
                setAudioFix({src: fixed, at});
                setWvKey(k => k + 1);
              }).catch(toWebView);
            } else {
              // נפילה-אחורה ל-WebView במקום מסך שגיאה ללא מוצא. לא
              // מציבים nativeError: הוא היה מצייר מסך שגיאה מעל ה-WebView
              // שרק התחיל לנסות. ל-WebView יש הודעת שגיאה משלו בתוך
              // ה-HTML (playFailed), וזו שתוצג אם גם הוא ייכשל.
              // מוחקים את סימון האילמות: אם הגענו לכאן, המסלול שהסימון
              // מנתב אליו לא עבד. בלי זה הסדרה נשארת נעולה עליו לנצח.
              forgetSilent(movie);
              setNativeErr(errBrief(e)); // [WHO_FAILED]
              setNativeFailed(true);
              setWvKey(k => k + 1);
            }
          }}
        />
      ) : useNative ? (
        <TvNativePlayer
          // key: כשעוברים לכאן באמצע צפייה (תיקון קול) צריך מופע נקי, אחרת
          // ExoPlayer ממשיך עם המקור הישן.
          // ה-key חייב להשתנות בכל מעבר מסלול, אחרת ExoPlayer ממשיך עם
          // המקור הישן כשהוא מקבל רק source חדש — והמעבר להמרה בשרת נראה
          // כאילו לא קרה כלום. בטלפון זה כבר תוקן; כאן זה נשאר, ובדיוק
          // המסך הזה הוא מה שהטלוויזיה מריצה.
          key={`${audioFix ? 'native-vh' : vtFix ? 'native-vt'
               : nativeAudio ? 'native-audiofix' : 'native'}:${liveIdx}:${liveReload}`}
          // [FS_IS_READY_PER_FILE] כמו בנגן הטלפון — מנותק.
          src={src}
          isLive={isLive}
          startTime={audioFix ? audioFix.at
                   : vtFix ? vtFix.at
                   : nativeAudio ? nativeAudio.at : nativeStart}
          debug={diagOn || !!nativeAudio}
          // [LIVE_FAILOVER] בטלוויזיה הפקדים הם של ExoPlayer, ולכן העצירה
          // מגיעה משם ולא מאיתנו. אותו כלל: עצירה אינה תקיעה.
          onPlayingChange={v => {
            liveWatchRef.current && liveWatchRef.current.paused(!v);
          }}
          onProgress={(pos, dur) => {
            // [LIVE_FAILOVER] זה מה שמזין את שומר-הסף. ‎position‎ מתעלם
            // מהדגימה הראשונה בכוונה — ראה ההערה בראש liveFailover.js.
            liveWatchRef.current && liveWatchRef.current.position(pos);
            // [THE_STREAM_ENDS_AND_THAT_IS_NORMAL] ‎errorCount = 0‎ של
            // הספק: ברגע שהניגון באמת רץ, התקלות הקודמות היו חולפות
            // ומכסת הניסיונות על המקור הזה מתחילה מחדש.
            // [REPLAY_BUDGET_NEEDS_A_MINUTE] איפוס רק אחרי דקה רצופה
            // של ניגון: איפוס על כל תזוזה נתן לזרם שמנגן 40ש, נתקע
            // 20ש, וחוזר — לולאה אינסופית של תקיעה כל דקה בלי לעבור
            // למקור גיבוי לעולם.
            if (liveWatchRef.current && liveWatchRef.current.state.moved) {
              if (!liveMovedSinceRef.current) {
                liveMovedSinceRef.current = Date.now();
              } else if (Date.now() - liveMovedSinceRef.current > 60000) {
                liveRetryRef.current = 0;
              }
            }
            progressRef.current = {position: pos, duration: dur};
            persistProgress(pos, dur);
          }}
          onEnd={() => {
            // [THE_STREAM_ENDS_AND_THAT_IS_NORMAL] בשידור חי "נגמר" הוא
            // סגירת תגובת ה-HTTP, לא סוף הצפייה. בונים נגן חדש על אותה
            // כתובת — בדיוק ‎STATE_ENDED -> release(); play(url)‎ של
            // הספק — במקום להוציא את הצופה מהערוץ.
            if (isLive && liveReplay(false)) return;
            // [AVI_WAIT_FOR_THE_CUT] "נגמר" מוקדם מדי = נקטע. עוברים להמרה
            // במקום להוציא את הצופה מהסרט.
            if (rescueEarlyEnd()) return;
            if (!goNextEpisode()) { try { navigation.goBack(); } catch (_) {} }
          }}
          // קודם כשל ניגון החזיר את המשתמש אחורה בשקט, וזה נראה בדיוק כמו
          // "לוחץ הפעל וזה מחזיר אותי". עכשיו נשארים במסך ומראים מה נכשל.
          onError={e => {
            // [LIVE_FAILOVER] אותו כלל בדיוק כמו בטלפון. ראה שם.
            // ‎true‎ אומר לנגן לא להציג "לא ניתן לנגן": המסך מחליף מקור.
            if (liveWatchRef.current) { liveWatchRef.current.error(); return true; }
            // הגענו לנגן הנייטיב רק בגלל תיקון קול? אז יש עוד מדרגה אחת
            // מתחת: ההמרה בשרת. יורדים אליה במקום להיתקע, והשרת מחליט
            // אם זה /vh (קובץ MP4) או /vt (כל השאר).
            if (nativeAudio && !audioFix) {
              // [resumePoint] nativeAudio.at הוא המיקום שבו הנגינה התחילה;
            // אחרי צפייה ארוכה הוא כבר לא המקום שבו הצופה נמצא.
            const at = isLive ? 0 : resumePoint();
              resolveFixSrc(buildSrc(movie, 0)).then(fixed => {
                if (!fixed) return;
                // שמונה שניות לפני שיורדים למדרגה הבאה, כדי שהשגיאה שמוצגת
                // על המסך תישאר מספיק זמן כדי לקרוא אותה. בלי זה המסך מתחלף
                // מיד וההודעה נעלמת — וזה בדיוק המידע שחסר לנו.
                setTimeout(() => {
                  setNativeAudio(null);
                  setAudioFix({src: fixed, at});
                  setWvKey(k => k + 1);
                }, 8000);
              });
              return;
            }
            // מה שהנייטיב לא הצליח — ה-WebView יקבל הזדמנות, ורק אם גם
            // הוא ייכשל תוצג הודעה (שלו, מתוך ה-HTML). לא מציבים
            // nativeError כדי שלא יכסה את הנגן שרק התחיל לנסות.
            // מוחקים את סימון האילמות: אם הגענו לכאן, המסלול שהסימון
            // מנתב אליו לא עבד. בלי זה הסדרה נשארת נעולה עליו לנצח.
            forgetSilent(movie);
            setNativeErr(errBrief(e)); // [WHO_FAILED]
            setNativeFailed(true);
            setWvKey(k => k + 1);
          }}
        />
      ) : downloadFailed ? (
      /* [DOWNLOAD_HAS_NO_WEBVIEW] ראה ההערה ליד nativeFailed. ה-WebView
         לא יכול לנגן קובץ שהורד, ולכן הוא היה מחליף הודעת שגיאה אחת
         ("direct 4") באחרת שאומרת עוד פחות. */
      <View style={styles.dlErr}>
        <Text style={styles.dlErrTtl}>לא הצלחתי לנגן את ההורדה הזאת</Text>
        <Text style={styles.dlErrSub}>
          הקובץ שמור במכשיר, אבל הנגן לא הצליח לפתוח אותו.{'\n'}
          אפשר למחוק את ההורדה ולהוריד שוב, או לנגן את הסרט מהקטלוג.
        </Text>
        <TouchableOpacity style={styles.dlErrBtn} onPress={() => navigation.goBack()}>
          <Text style={styles.dlErrBtnTxt}>חזרה</Text>
        </TouchableOpacity>
      </View>
      ) : (
      <WebView
        key={wvKey}
        ref={webViewRef}
        // [SAME_ORIGIN_AS_THE_SITE] הדף נטען עד כה בלי כתובת בסיס, ולכן
        // המקור שלו היה null: הבקשות של הנגן יצאו בלי Referer ועם
        // ‎Origin: null‎. באתר אותו קוד בדיוק יוצא עם
        // ‎Origin: https://zovex.duckdns.org‎ ועם Referer — וספקי IPTV
        // רבים בודקים בדיוק את שתי הכותרות האלה. baseUrl משווה את
        // הבקשות של האפליקציה לאלה של האתר, בלי לשנות שום דבר בדף עצמו.
        source={{html, baseUrl: `${SITE_ORIGIN}/`}}
        style={styles.player}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        allowsFullscreenVideo
        javaScriptEnabled
        domStorageEnabled
        allowFileAccess
        allowFileAccessFromFileURLs
        allowUniversalAccessFromFileURLs
        startInLoadingState={false}
        onMessage={onMessage}
        // אם ה-renderer של ה-WebView קורס (בעיקר מחוסר זיכרון בטלוויזיה),
        // מנסים לטעון מחדש renderer טרי עד פעמיים; רק אם גם זה נכשל — יוצאים
        // בעדינות במקום שכל האפליקציה תיפול ותיסגר.
        onRenderProcessGone={() => {
          if (crashCountRef.current < 2) {
            crashCountRef.current += 1;
            setWvKey(k => k + 1);
          } else {
            try { navigation.goBack(); } catch (_) {}
          }
        }}
        onMessageForMainFrameOnly={false}
        injectedJavaScriptForMainFrameOnly={false}
        injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}
        mixedContentMode="always"
        originWhitelist={['*']}
      />
      )}

      {castOk && castable && CastLayer ? (
        <CastLayer
          castUrl={castUrl}
          contentType={isHlsUrl(src) ? 'application/x-mpegurl' : 'video/mp4'}
          isLive={isLive}
          title={movie.title || 'ZOVEX'}
          images={movie.thumbnail_url ? [{url: movie.thumbnail_url}] : []}
          startTime={startTime}
          onCasting={pauseLocalForCast}
          // [PIP_HIDES_OUR_CONTROLS] גם הוא פקד, וגם הוא אינו לחיץ בחלון צף.
          visible={ctrlsVisible && !inPip}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create(tvStyles({
  // [LIVE_FAILOVER] ההודעה על מעבר בין מקורות. למעלה ובמרכז, מתחת
  // לסרגל העליון של הנגן, עם zIndex מעל שכבות הפקדים.
  liveSwitch: {
    position: 'absolute', top: 74, left: 16, right: 16, zIndex: 95,
    alignItems: 'center',
  },
  liveSwitchTxt: {
    color: '#fff', fontSize: 13, fontWeight: '700', textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.78)', borderRadius: 10,
    paddingHorizontal: 14, paddingVertical: 8, overflow: 'hidden',
  },
  // חלון "להמשיך מאיפה שעצרת". יושב מעל הנגן (zIndex גבוה) כי הווידאו
  // ממשיך להתקיים מתחתיו — הוא רק מושהה עד שהצופה עונה.
  resumeWrap: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 90,
    backgroundColor: 'rgba(0,0,0,0.82)', alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 24,
  },
  resumeCard: {
    width: '100%', maxWidth: 380, backgroundColor: '#15181f', borderRadius: 18,
    paddingVertical: 26, paddingHorizontal: 22, alignItems: 'center',
  },
  resumeTitle: {color: '#fff', fontSize: 19, fontWeight: '700', textAlign: 'center'},
  resumeSub: {color: '#9aa0a6', fontSize: 13, marginTop: 6, textAlign: 'center'},
  resumeTime: {color: '#4d8dff', fontSize: 30, fontWeight: '800', marginTop: 12,
               marginBottom: 20, fontVariant: ['tabular-nums']},
  resumeBtn: {width: '100%', paddingVertical: 14, borderRadius: 12, marginTop: 10,
              alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.09)'},
  resumeBtnMain: {backgroundColor: '#2f6df6', marginTop: 0},
  resumeBtnMainTxt: {color: '#fff', fontSize: 16, fontWeight: '700'},
  resumeBtnTxt: {color: '#e8eaed', fontSize: 15, fontWeight: '600'},
  container: {flex: 1, backgroundColor: '#000'},
  player: {flex: 1, backgroundColor: '#000'},
  // [DOWNLOAD_HAS_NO_WEBVIEW] מסך השגיאה של הורדה שלא נפתחה.
  dlErr: {flex: 1, backgroundColor: '#000', alignItems: 'center',
          justifyContent: 'center', paddingHorizontal: 28},
  dlErrTtl: {color: '#fff', fontSize: 19, fontWeight: '800',
             textAlign: 'center', marginBottom: 12},
  dlErrSub: {color: 'rgba(255,255,255,0.7)', fontSize: 14, lineHeight: 22,
             textAlign: 'center', marginBottom: 26},
  dlErrBtn: {paddingHorizontal: 30, paddingVertical: 12, borderRadius: 12,
             backgroundColor: 'rgba(255,255,255,0.12)'},
  dlErrBtnTxt: {color: '#fff', fontSize: 15, fontWeight: '700'},
  castBtn: {position: 'absolute', top: 10, right: 12, width: 40, height: 40, tintColor: '#fff', zIndex: 20},
  error: {flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#000', padding: 28},
  errOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center', alignItems: 'center', padding: 28, zIndex: 30,
  },
  errorTitle: {color: '#fff', fontSize: 20, fontWeight: '800', marginBottom: 10, textAlign: 'center'},
  errorBody: {color: '#bbb', fontSize: 14, lineHeight: 21, textAlign: 'center', marginBottom: 20},
  errorBtn: {
    backgroundColor: colors.primary, borderRadius: 10,
    paddingHorizontal: 30, paddingVertical: 11, marginTop: 8,
  },
  errorBtnTxt: {color: '#fff', fontSize: 15, fontWeight: '700'},
  errorBox: {width: 60, height: 60, borderRadius: 30, backgroundColor: '#1a1a1a', justifyContent: 'center', alignItems: 'center'},
  errorClose: {width: 24, height: 3, backgroundColor: '#555', borderRadius: 2},
}));
