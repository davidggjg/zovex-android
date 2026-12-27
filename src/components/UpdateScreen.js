// ─────────────────────────────────────────────────────────────────────────────
// ZOVEX · מסך "גרסה חדשה".
//
// ## העיצוב הוא התמונה של דוד — לא חיקוי שלה
//
// דוד שלח תמונה של המסך ואמר: "בדיוק כמו בתמונה, בלי לשנות שום תזוזה של
// כפתור או עיצוב של משהו". לכן שום דבר כאן לא "מצויר מחדש" בקוד. כל מה
// שנראה במסך הוא הפיקסלים של התמונה עצמה (design/update-design.jpg),
// חתוכים לשכבות על ידי scripts/make-update-screen.py:
//
//   update-bg-top/mid/bot  הרקע: סרטי הצילום בפינות, קרני האור והעשן,
//                          כשכל התוכן נמחק ממנו.
//   update-content         התג, הסמל על הבמה, הכותרת, הגלולות ומסגרת
//                          "מה חדש" — עם חורים רק במקום של מה שמשתנה.
//   update-btn             הכפתור האדום, בלי הכיתוב.
//   update-btn-label       הכיתוב המקורי "עדכון עכשיו" עם החץ.
//   update-later           "אחר כך" המקורי עם שני הקווים.
//   update-check           עיגול ה-✓ המקורי, לכל שורה ב"מה חדש".
//
// כל השכבות נשארות במיקום היחסי שלהן בתמונה, בדיוק. הקואורדינטות למטה
// נמדדו על התמונה (1086 רוחב) ומוכפלות בקנה מידה אחד.
//
// ## מה מגיע מהשרת בכל עדכון, ולא מהקוד
//
//   מספר הגרסה        ← ‎/app/version → latest
//   גודל הקובץ        ← ‎/app/version → size, ואם אין — נמדד מהקובץ עצמו
//   שורות "מה חדש"    ← ‎/app/version → notes
//   פסקת ההסבר        ← ‎/app/version → sub (לא חובה; יש ברירת מחדל)
//
// ## מסך גבוה מהתמונה
//
// התמונה היא 3:4 וטלפון הוא בערך 9:20. כל העיצוב נשאר גוש אחד בלי שום
// מרווח שזז בתוכו, והרקע מתמתח סביבו: סרטי הצילום נשארים בפינות המסך,
// ורק העשן הכהה שבאמצע מתארך. בטלוויזיה (לרוחב) הגוש מוקטן כדי להיכנס
// כולו לגובה.
//
// ## הזרימה
//
// מכונת מצבים ולא שרשרת if: start → settings → downloading → reinstall,
// ומכל מצב אפשר ליפול ל-retry. בזמן הורדה ובכל הודעה, המקום של שורות
// "מה חדש" מציג את ההתקדמות או את ההודעה — המסגרת עצמה לא זזה.
//
// שגיאות: המשתמש מקבל משפט אחד בעברית שאומר מה לעשות, והטקסט הטכני יושב
// מתחת בשורה קטנה. לזרוק "HTTP 404" למי שרק רוצה לצפות בסרט זה לא יושר.
// ─────────────────────────────────────────────────────────────────────────────
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AppState,
  Image,
  Linking,
  Modal,
  NativeModules,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import RNFS from 'react-native-fs';
import AsyncStorage from '@react-native-async-storage/async-storage';
import TvFocusable from './TvFocusable';
import {IS_TV} from '../theme/isTv';
import {OVERSCAN_Y} from '../theme/tvScale';
import {ltrRow} from '../i18n';

const {ApkInstaller, ApkDownloader} = NativeModules;

// ── למה ההורדה לא רצה כאן ──────────────────────────────────────────────
//
// דוד: "אם אני יוצא מהאפליקציה וחוזר זה מתבטל — אני רוצה שזה יפעל ברקע".
//
// הורדה שרצה בתוך האפליקציה חיה בדיוק כל עוד התהליך חי, ואנדרואיד רשאי
// להרוג תהליך ברקע מתי שבא לו. ‎ApkDownloader‎ מוסר את העבודה ל-
// ‎DownloadManager‎ של מערכת ההפעלה: הוא ממשיך כשיוצאים, שורד הרג של
// התהליך, מתחבר מחדש אחרי נפילת רשת, ומציג התראה משלו עם התקדמות.
//
// המסך הזה רק שואל אותו "מה המצב" כל חצי שנייה כשהוא פתוח, ושואל פעם
// אחת גם בפתיחה — ככה חזרה לאפליקציה מוצאת הורדה שכבר רצה במקום להתחיל
// אותה מחדש. ‎RNFS‎ נשאר כגיבוי למכשיר שבו שירות ההורדות כבוי.
const POLL_MS = 500;

// ── השכבות (נוצרות מהתמונה של דוד ע"י scripts/make-update-screen.py) ─────
const BG_TOP = require('../../assets/update-bg-top.webp');
const BG_MID = require('../../assets/update-bg-mid.webp');
const BG_BOT = require('../../assets/update-bg-bot.webp');
const CONTENT_SRC = require('../../assets/update-content.webp');
const BTN_SRC = require('../../assets/update-btn.webp');
const BTN_LABEL_SRC = require('../../assets/update-btn-label.webp');
const LATER_SRC = require('../../assets/update-later.webp');
const CHECK_SRC = require('../../assets/update-check.webp');

// הגופן שבתמונה, ארוז עם האפליקציה (android/app/src/main/assets/fonts),
// כדי שהטקסט שמשתנה ייראה זהה בכל מכשיר ולא לפי גופן היצרן.
const FONT = 'ZovexUpd-Regular';
const FONT_MED = 'ZovexUpd-Medium';
const FONT_BOLD = 'ZovexUpd-Bold';

// ── הגאומטריה של התמונה ─────────────────────────────────────────────────
// הכול ביחידות של התמונה המקורית (1086×1448). זהה ל-make-update-screen.py.
export const DESIGN_W = 1086;
export const DESIGN_H = 1448;
// הגוש: מראש התג ועד תחתית "אחר כך".
const GROUP_TOP = 16;
const GROUP_BOT = 1398;
// הרקע נחתך לשלוש: העליון והתחתון בקנה מידה רגיל, האמצעי נמתח.
const BG_CUT_TOP = 520;
const BG_CUT_BOT = 1150;

const CONTENT = {x: 0, y: 0, w: 1086, h: 1250};
const BTN = {x: 136, y: 1186, w: 815, h: 156};
const BTN_LABEL = {x: 392, y: 1232, w: 388, h: 70};
const BTN_TEXT = {x: 160, y: 1208, w: 767, h: 112};
// אזור הלחיצה של "אחר כך" גבוה מהשורה עצמה, כדי שיהיה נוח לאצבע.
const LATER_HIT = {x: 250, y: 1328, w: 574, h: 90};
const LATER = {x: 250, y: 1340, w: 574, h: 66};

// הטקסט שמשתנה. גדלי הגופן נמדדו על האותיות בתמונה (גובה האות העברית
// הוא 0.635 מהגודל בגופן הזה), ו-lineHeight גדול מספיק כדי שהאות תישב
// בדיוק במרכז השורה. האותיות בתמונה רחבות מעט יותר משל הגופן, ולכן
// ls (ריווח בין אותיות) — כך שורה באותו טקסט תופסת אותו רוחב כמו בתמונה.
const SUB = {x: 150, y: 629, w: 786, fs: 33, lh: 44.6, ls: 1.73};
const PILL_VER = {x: 286, y: 784, w: 184, h: 60, fs: 31.7};
const PILL_MB = {x: 596, y: 784, w: 140, h: 60, fs: 31.7};
const ROWS = {x: 282, y: 956, w: 716, h: 182};
const ROW = {step: 60.5, fs: 31.5, lh: 44, ls: 0.65, check: 68, gap: 17, edge: 2, pad: 8};
const LABEL_FS = 47;
const LATER_FS = 31.5;

const DEFAULT_SUB =
  'שדרגנו את האפליקציה. העדכון מתקין מעל הגרסה\n' +
  'הקיימת — ההתחברות, הרשימה שלך וההיסטוריה\n' +
  'נשארים.';

/**
 * "מה חדש" כרשימה.
 *
 * השרת מחזיר את התיאור כמחרוזת אחת, ופסקה אחת ארוכה היא בדיוק מה שאנשים
 * מדלגים עליו. חיתוך לשורות קצרות הוא מה שגורם לזה להיקרא — לכן קודם לפי
 * שורות ונקודות-רשימה, ורק אם אין כאלה לפי סוף משפט.
 *
 * נשמר כפונקציה טהורה ומיוצא כדי שאפשר יהיה לבדוק אותו.
 */
export function splitNotes(raw) {
  if (Array.isArray(raw)) {
    return raw.map(x => String(x).trim()).filter(Boolean).slice(0, 6);
  }
  const s = String(raw || '').trim();
  if (!s) return [];
  let parts = s.split(/\s*(?:\r?\n|[•·])\s*/);
  if (parts.length < 2) {
    // ‎. ‎אחרי מספר הוא "1. " או גרסה, לא סוף משפט — ולכן דורשים שלפני
    // הנקודה תהיה אות.
    parts = s.split(/(?<=\p{L}[.!])\s+/u);
  }
  return parts.map(x => x.trim().replace(/^[-–—]\s*/, '')).filter(Boolean).slice(0, 6);
}

/** מה אומרים למשתמש על תקלה. הטקסט הטכני נשאר בשורת הפרטים. */
export function failText(m) {
  const s = String(m || '');
  if (/HTTP 404/.test(s)) return 'הגרסה החדשה עדיין לא מוכנה בשרת. נסו שוב בעוד כמה דקות.';
  if (/HTTP 40[13]/.test(s)) return 'אין הרשאה להוריד את הקובץ. נסו שוב בעוד רגע.';
  if (/install|provider|Activity/i.test(s)) return 'ההורדה הצליחה, אבל מסך ההתקנה לא נפתח. אפשר להוריד בדפדפן ולהתקין משם.';
  if (/HTTP|download|incomplete|timeout|network|connect|תקין/i.test(s)) return 'ההורדה נכשלה. בדקו את החיבור לאינטרנט ונסו שוב.';
  return 'העדכון לא הצליח. אפשר לנסות שוב, או להוריד בדפדפן.';
}

/**
 * איפה הגוש יושב במסך בגודל נתון. טהורה ומיוצאת, כדי שאפשר יהיה לבדוק
 * שהעיצוב נשאר שלם בכל מסך — טלפון רגיל, טלפון ארוך וטלוויזיה.
 *
 * k   — קנה המידה: רוחב המסך חלקי רוחב התמונה, אלא אם הגובה לא מספיק.
 * gx  — היסט אופקי (0 בטלפון; בטלוויזיה הגוש ממורכז).
 * oy  — איפה יושבת שורה 0 של התמונה, כדי שכל קואורדינטה תהיה oy + y·k.
 */
export function layoutFor(width, height, inset = 0) {
  const span = GROUP_BOT - GROUP_TOP;
  const k = Math.min(width / DESIGN_W, Math.max(0.05, (height - inset - 24) / span));
  const gx = (width - DESIGN_W * k) / 2;
  const groupH = span * k;
  const free = height - groupH;
  // קצת מעל האמצע: כך העין קוראת גוש כממורכז.
  let top = Math.max(inset + 10, free * 0.43);
  top = Math.min(top, height - 12 - groupH);
  const oy = top - GROUP_TOP * k;

  // הרקע תמיד ברוחב מלא. אם המסך נמוך מדי בשבילו (טלוויזיה לרוחב) —
  // שלושת החלקים בקנה מידה אחיד שמכסה את המסך, בלי מתיחה.
  const pk = width / DESIGN_W;
  const topH = BG_CUT_TOP * pk;
  const botH = (DESIGN_H - BG_CUT_BOT) * pk;
  const midH = height - topH - botH;
  const cover = midH < (BG_CUT_BOT - BG_CUT_TOP) * pk * 0.35;
  return {k, gx, oy, pk, topH, botH, midH, cover};
}

const mb = n => (Number(n) / 1048576).toFixed(1);
/** מספרים בתוך טקסט עברי מתהפכים; הסימנים האלה נועלים את הכיוון שלהם. */
const ltr = s => '⁦' + s + '⁩';

/**
 * מסך העדכון. מקבל את מה שהשרת אמר ומחזיר onClose כשסוגרים אותו.
 * ההורדה עצמה חיה כאן, כדי שהרכיב שבודק גרסאות יישאר בדיקה בלבד.
 */
export default function UpdateScreen({info, forced, onClose}) {
  const win = useWindowDimensions();
  // הגודל האמיתי של החלון שה-Modal קיבל (בלי סרגל הניווט, אם הוא מוצג).
  // עד המדידה הראשונה — גודל החלון, כדי שלא יהיה הבהוב.
  const [box, setBox] = useState(null);
  const width = box ? box.w : win.width;
  const height = box ? box.h : win.height;

  const [mode, setMode] = useState('start');   // start|settings|downloading|reinstall|retry
  const [pct, setPct] = useState(0);
  const [bytes, setBytes] = useState({loaded: 0, total: Number(info.size) || 0});
  const [msg, setMsg] = useState(null);        // {text, kind}
  const [detail, setDetail] = useState('');

  const resumeStart = useRef(false);
  const pollRef = useRef(null);
  const cancelled = useRef(false);
  // ‎say('')‎ בכל שאילתה היה מאפס את ההודעה חמש פעמים בשנייה ומרנדר מחדש
  // את כל המסך. ה-ref אומר אם בכלל יש מה לנקות.
  const msgRef = useRef(null);
  const jobRef = useRef(null);      // מזהה ההורדה של RNFS, למסלול הגיבוי
  const donePath = useRef('');
  const notes = splitNotes(info.notes);
  const busy = mode === 'downloading';

  const say = (text, kind) => {
    msgRef.current = text ? {text, kind} : null;
    setMsg(msgRef.current);
    setDetail('');
  };

  // השרת לא שלח גודל — שואלים את הקובץ עצמו. כך גם הגלולה של הגודל
  // מתעדכנת לבד בכל גרסה, בלי שמישהו יזכור לכתוב אותו.
  useEffect(() => {
    if (Number(info.size) > 0 || !info.url) return;
    let alive = true;
    fetch(info.url, {method: 'HEAD'})
      .then(r => {
        const n = Number(r && r.headers && r.headers.get && r.headers.get('content-length'));
        if (alive && n > 0) setBytes(b => (b.total > 0 ? b : {loaded: b.loaded, total: n}));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [info.size, info.url]);

  const openBrowser = useCallback(() => {
    Linking.openURL(info.url).catch(() => {});
    say('הקובץ יורד בדפדפן. כשההורדה מסתיימת פותחים אותו ולוחצים "התקנה".', 'ok');
  }, [info.url]);

  const fail = useCallback(m => {
    setMode('retry');
    setMsg({text: failText(m), kind: 'bad'});
    setDetail('פרטים: ' + String(m).slice(0, 160));
  }, []);

  const openInstaller = useCallback(async dest => {
    try {
      await ApkInstaller.install(dest);
      setMode('reinstall');
      say('נפתח מסך ההתקנה של אנדרואיד. לוחצים "עדכון" או "התקנה", והאפליקציה תיפתח מחדש בגרסה החדשה.', 'ok');
    } catch (e) {
      fail('install: ' + (e && e.message));
    }
  }, [fail]);

  const dest = `${RNFS.CachesDirectoryPath}/zovex-update.apk`;

  // ── המעקב אחרי ההורדה שרצה במערכת ────────────────────────────────────
  //
  // אין כאן callback: ‎DownloadManager‎ רץ בתהליך אחר ולא מדווח ל-JS.
  // שאילתה כל חצי שנייה היא זולה (שורה אחת ממסד נתונים מקומי) והיא רצה
  // רק כל עוד המסך פתוח — ברגע שיוצאים ממנו ההורדה ממשיכה בלעדינו.
  const stopPoll = useCallback(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
  }, []);

  const onStatus = useCallback(st => {
    if (!st || st.state === 'none') return false;
    const total = st.total > 0 ? st.total : Number(info.size) || 0;
    setBytes({loaded: st.bytes || 0, total});
    if (total > 0) setPct(Math.min(100, ((st.bytes || 0) / total) * 100));

    if (st.state === 'success') {
      stopPoll();
      donePath.current = st.path;
      setPct(100);
      say('ההורדה הסתיימה. פותחים את ההתקנה…');
      // ‎clear‎ ולא ‎cancel‎: הקובץ נשאר, רק הרישום אצל המערכת נמחק —
      // אחרת שאילתה הבאה תדווח שוב "הסתיים" ותפתח את המתקין פעמיים.
      ApkDownloader.clear().catch(() => {});
      setTimeout(() => openInstaller(st.path), 250);
      return true;
    }
    if (st.state === 'failed') {
      stopPoll();
      ApkDownloader.cancel().catch(() => {});
      fail(st.reason || 'download');
      return true;
    }
    // ‎paused‎ הוא מצב לגיטימי: אין רשת, או שהמערכת מחכה ל-Wi-Fi. הפס
    // עומד, ולכן חייבים לומר למה — אחרת זה נראה כמו תקיעה.
    if (st.state === 'paused') say(st.reason || 'ההורדה מושהית');
    else if (msgRef.current) say('');
    return true;
  }, [fail, info.size, openInstaller, stopPoll]);

  const watch = useCallback(() => {
    stopPoll();
    pollRef.current = setInterval(() => {
      ApkDownloader.status().then(onStatus).catch(() => {});
    }, POLL_MS);
  }, [onStatus, stopPoll]);

  // ── ההורדה עצמה ──────────────────────────────────────────────────────
  //
  // מסלול הגיבוי: מכשיר שבו אפליקציית ההורדות של המערכת כבויה. שם אין
  // ברירה אלא להוריד בתוך האפליקציה, עם כל מה שזה אומר — אבל לפחות יש
  // ביטול, ולא מסך שלא מגיב.
  const startLegacy = useCallback(async () => {
    try {
      if (await RNFS.exists(dest)) await RNFS.unlink(dest).catch(() => {});
      const task = RNFS.downloadFile({
        fromUrl: info.url,
        toFile: dest,
        progressDivider: 1,
        progress: r => {
          const total = r.contentLength > 0 ? r.contentLength : Number(info.size) || 0;
          setBytes({loaded: r.bytesWritten, total});
          if (total > 0) setPct((r.bytesWritten / total) * 100);
        },
      });
      jobRef.current = task.jobId;
      const res = await task.promise;
      jobRef.current = null;
      if (res.statusCode !== 200) throw new Error('HTTP ' + res.statusCode);
      const st = await RNFS.stat(dest);
      // APK אמיתי שוקל עשרות מגה. קובץ זעיר הוא דף שגיאה שהורד בטעות, ואם
      // נעביר אותו למתקין המשתמש יראה "האפליקציה לא הותקנה" בלי סיבה.
      if (Number(st.size) < 1000000) throw new Error('הקובץ שהתקבל אינו תקין');
      setPct(100);
      donePath.current = dest;
      say('ההורדה הסתיימה. פותחים את ההתקנה…');
      setTimeout(() => openInstaller(dest), 250);
    } catch (e) {
      jobRef.current = null;
      // ביטול יזום אינו תקלה, ואין מה להציג עליו.
      if (cancelled.current) { cancelled.current = false; return; }
      fail((e && e.message) || 'download');
    }
  }, [dest, fail, info.size, info.url, openInstaller]);

  const start = useCallback(async skipCheck => {
    if (!ApkInstaller) return openBrowser();
    say('בודקים הרשאות…');
    let allowed = true;
    try { allowed = await ApkInstaller.canInstall(); } catch (_) { allowed = true; }
    if (!allowed && skipCheck !== true) {
      setMode('settings');
      say('פעם אחת בלבד: אנדרואיד מבקש אישור להתקין עדכונים מהאפליקציה. לוחצים "פתיחת ההגדרות", מפעילים "התרה ממקור זה" וחוזרים לכאן — העדכון ימשיך לבד.');
      return;
    }
    cancelled.current = false;
    setMode('downloading');
    setPct(0);
    setBytes({loaded: 0, total: Number(info.size) || 0});
    say('');
    if (ApkDownloader) {
      try {
        await ApkDownloader.start(info.url);
        watch();
        return;
      } catch (_) {
        // שירות ההורדות כבוי במכשיר. ממשיכים במסלול הגיבוי בשקט.
      }
    }
    startLegacy();
  }, [info.size, info.url, openBrowser, startLegacy, watch]);

  // ── ביטול ────────────────────────────────────────────────────────────
  const cancel = useCallback(async () => {
    cancelled.current = true;
    stopPoll();
    if (jobRef.current != null) {
      try { RNFS.stopDownload(jobRef.current); } catch (_) {}
      jobRef.current = null;
    }
    if (ApkDownloader) await ApkDownloader.cancel().catch(() => {});
    setMode('start');
    setPct(0);
    setBytes({loaded: 0, total: Number(info.size) || 0});
    say('');
  }, [info.size, stopPoll]);

  // ── פתיחת המסך: אולי כבר יש הורדה שרצה ───────────────────────────────
  //
  // זה הלב של "שימשיך ברקע". בלי זה אפשר להוריד ברקע כמה שרוצים —
  // ברגע שחוזרים, המסך לא יודע על כך ומציג "עדכון עכשיו" כאילו כלום.
  useEffect(() => {
    if (!ApkDownloader) return undefined;
    let alive = true;
    ApkDownloader.status().then(st => {
      if (!alive || !st || st.state === 'none') return;
      if (st.state === 'success') {
        // הורדה שהסתיימה ברקע ושייכת לגרסה קודמת: מתחילים נקי.
        const want = Number(info.size) || 0;
        const have = Number(st.bytes) || 0;
        if (want && have && want !== have) { ApkDownloader.cancel().catch(() => {}); return; }
        onStatus(st);
        return;
      }
      if (st.state === 'failed') { ApkDownloader.cancel().catch(() => {}); return; }
      setMode('downloading');
      onStatus(st);
      watch();
    }).catch(() => {});
    return () => { alive = false; stopPoll(); };
  }, [onStatus, watch, stopPoll, info.size]);

  // חזרה מההגדרות ממשיכה לבד. בלי זה המשתמש נותן אישור, חוזר, ורואה את אותו
  // מסך בדיוק — ולא ברור לו שמשהו השתנה.
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active' && resumeStart.current) { resumeStart.current = false; start(); }
    });
    return () => sub.remove();
  }, [start]);

  const onPrimary = () => {
    if (mode === 'settings') {
      resumeStart.current = true;
      say('מחכים שתחזרו מההגדרות…');
      // [NO_SETTINGS_SCREEN] יש קופסאות טלוויזיה בלי מסך ההגדרות הזה.
      // קודם הכישלון נבלע, והמסך נתקע על "מחכים שתחזרו" בלי דרך הלאה.
      // מורידים בכל זאת: המתקין של אנדרואיד מבקש את האישור בעצמו.
      ApkInstaller.openInstallSettings().catch(() => {
        resumeStart.current = false;
        start(true);
      });
      return;
    }
    if (mode === 'reinstall') { openInstaller(donePath.current || dest); return; }
    start();
  };

  const primaryLabel =
    mode === 'settings' ? 'פתיחת ההגדרות'
    : mode === 'reinstall' ? 'לפתוח שוב את ההתקנה'
    : mode === 'retry' ? 'לנסות שוב'
    : mode === 'downloading' ? 'מוריד ברקע…'
    : 'עדכון עכשיו';

  const secondary =
    // בזמן הורדה השורה הזו היא הביטול. קודם היא נעלמה בדיוק אז, וזה היה
    // המסך היחיד באפליקציה שאי אפשר לצאת ממנו.
    mode === 'downloading' ? {label: 'ביטול ההורדה', onPress: cancel}
    : mode === 'retry' ? {label: 'הורדה בדפדפן', onPress: openBrowser}
    : mode === 'reinstall' ? {label: 'סגירה', onPress: () => onClose(false)}
    : forced ? null
    : {label: 'אחר כך', onPress: () => onClose(true)};

  // ── מיקום ────────────────────────────────────────────────────────────
  const inset = IS_TV ? OVERSCAN_Y : Math.max(0, Number(StatusBar.currentHeight) || 24);
  const L = layoutFor(width, height, inset);
  const {k} = L;
  const at = r => ({
    position: 'absolute',
    left: L.gx + r.x * k, top: L.oy + r.y * k,
    width: r.w * k, height: r.h * k,
  });
  const fs = n => n * k;

  // שורות "מה חדש": שלוש נכנסות בדיוק כמו בתמונה; מעבר לזה מעט קטן יותר
  // והמסגרת נגללת מבפנים — המסגרת עצמה היא חלק מהתמונה ולא זזה.
  const rows = notes.length ? notes : ['גרסה חדשה זמינה להתקנה.'];
  const rs = rows.length <= 3 ? 1 : 0.85;
  const rowsFit = rows.length * ROW.step * rs <= ROWS.h;

  const sub = String(info.sub || '').trim() || DEFAULT_SUB;
  const showLabelArt = mode === 'start';
  const showLaterArt = !!secondary && secondary.label === 'אחר כך';

  return (
    <Modal visible animationType="fade" statusBarTranslucent
           onRequestClose={() => { if (!forced && !busy) onClose(true); }}>
      <View
        style={styles.root}
        onLayout={e => {
          const {width: w, height: h} = e.nativeEvent.layout;
          if (w > 0 && h > 0 && (!box || box.w !== w || box.h !== h)) setBox({w, h});
        }}>
        {/* הרקע: העליון והתחתון בקנה מידה של התמונה, האמצעי נמתח לגובה. */}
        {L.cover ? (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <BgStack width={width} height={height} />
          </View>
        ) : (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Image source={BG_TOP} resizeMode="stretch" pointerEvents="none"
                   style={{position: 'absolute', left: 0, top: 0, width, height: L.topH + 1}} />
            <Image source={BG_MID} resizeMode="stretch" pointerEvents="none"
                   style={{position: 'absolute', left: 0, top: L.topH, width, height: L.midH + 1}} />
            <Image source={BG_BOT} resizeMode="stretch" pointerEvents="none"
                   style={{position: 'absolute', left: 0, top: height - L.botH, width, height: L.botH}} />
          </View>
        )}

        {/* התג, הסמל על הבמה, הכותרת, הגלולות ומסגרת "מה חדש" — מהתמונה. */}
        <Image source={CONTENT_SRC} resizeMode="stretch" pointerEvents="none"
               style={at(CONTENT)} />

        {/* פסקת ההסבר. */}
        <Text allowFontScaling={false} numberOfLines={3}
              style={[styles.sub, {left: L.gx + SUB.x * k, top: L.oy + SUB.y * k,
                                   width: SUB.w * k, fontSize: fs(SUB.fs),
                                   lineHeight: fs(SUB.lh), letterSpacing: fs(SUB.ls)}]}>
          {sub}
        </Text>

        {/* גלולת הגרסה: בתמונה "גרסה" משמאל והמספר מימין, צמוד לסמל. */}
        <View pointerEvents="none" style={[at(PILL_VER), ltrRow(), styles.pillRow]}>
          <Text allowFontScaling={false}
                style={[styles.pillTxt, {fontSize: fs(PILL_VER.fs), lineHeight: fs(PILL_VER.h)}]}>
            גרסה
          </Text>
          <Text allowFontScaling={false}
                style={[styles.pillTxt, {fontSize: fs(PILL_VER.fs), lineHeight: fs(PILL_VER.h),
                                         marginLeft: fs(9)}]}>
            {info.latest ? ltr(info.latest) : '—'}
          </Text>
        </View>

        {/* גלולת הגודל. */}
        <View pointerEvents="none" style={[at(PILL_MB), ltrRow(), styles.pillRow]}>
          <Text allowFontScaling={false}
                style={[styles.pillTxt, {fontSize: fs(PILL_MB.fs), lineHeight: fs(PILL_MB.h)}]}>
            {bytes.total > 0 ? ltr(mb(bytes.total) + ' MB') : '—'}
          </Text>
        </View>

        {/* בתוך מסגרת "מה חדש": השורות, או — בזמן הורדה — ההתקדמות, או
            הודעה. המסגרת עצמה לא משתנה. */}
        <View style={at(ROWS)}>
          {busy ? (
            <View style={styles.center}>
              <View style={[ltrRow(), styles.pctRow, {marginBottom: fs(14)}]}>
                <Text allowFontScaling={false}
                      style={[styles.pctSmall, {fontSize: fs(28), lineHeight: fs(40)}]}>
                  {bytes.total > 0 ? ltr(`${mb(bytes.loaded)} / ${mb(bytes.total)} MB`) : ''}
                </Text>
                <Text allowFontScaling={false}
                      style={[styles.pctBig, {fontSize: fs(44), lineHeight: fs(60)}]}>
                  {ltr(`${Math.round(pct)}%`)}
                </Text>
              </View>
              <View style={[styles.track, {height: fs(24), borderRadius: fs(12),
                                           marginHorizontal: fs(ROW.pad)}]}>
                <View style={[styles.fill, {width: `${Math.max(2, Math.min(100, pct))}%`,
                                            borderRadius: fs(12)}]} />
              </View>
              {/* ההורדה שייכת למערכת ההפעלה, לא למסך הזה. בלי המשפט הזה
                  אין שום דרך לדעת שבטוח לצאת. */}
              <Text allowFontScaling={false} numberOfLines={2}
                    style={[styles.hint, {fontSize: fs(23), lineHeight: fs(32),
                                          marginTop: fs(12)}]}>
                אפשר לצאת מהאפליקציה — ההורדה ממשיכה ברקע
              </Text>
            </View>
          ) : msg ? (
            <ScrollView contentContainerStyle={styles.msgWrap} overScrollMode="never"
                        showsVerticalScrollIndicator={false}>
              <Text allowFontScaling={false}
                    style={[styles.msg, msg.kind === 'bad' && styles.msgBad,
                            msg.kind === 'ok' && styles.msgOk,
                            {fontSize: fs(29), lineHeight: fs(42)}]}>
                {msg.text}
              </Text>
              {!!detail && (
                <Text allowFontScaling={false}
                      style={[styles.detail, {fontSize: fs(21), lineHeight: fs(30)}]}>
                  {detail}
                </Text>
              )}
            </ScrollView>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false} overScrollMode="never"
                        contentContainerStyle={rowsFit ? styles.rowsFit : null}>
              {rows.map((n, i) => (
                <View key={i} style={[ltrRow(), styles.row, {minHeight: fs(ROW.step * rs)}]}>
                  <Text allowFontScaling={false} numberOfLines={2}
                        style={[styles.noteTxt, {fontSize: fs(ROW.fs * rs),
                                                 lineHeight: fs(ROW.lh * rs),
                                                 letterSpacing: fs(ROW.ls * rs),
                                                 paddingLeft: fs(ROW.pad)}]}>
                    {n}
                  </Text>
                  <Image source={CHECK_SRC} resizeMode="stretch"
                         style={{width: fs(ROW.check * rs), height: fs(ROW.check * rs),
                                 // העיגול (68) גבוה מהשורה (60.5) — הוא בולט ממנה
                                 // לשני הצדדים כמו בתמונה, ולא מגדיל אותה.
                                 marginVertical: fs(-(ROW.check - ROW.step) * rs / 2),
                                 marginLeft: fs(ROW.gap * rs),
                                 marginRight: fs(ROW.edge)}} />
                </View>
              ))}
            </ScrollView>
          )}
        </View>

        {/* הכפתור: הציור שלו מהתמונה, והכיתוב — המקורי במצב הרגיל, ובכל
            מצב אחר טקסט באותו מקום. */}
        <TvFocusable
          style={[at(BTN), busy && styles.dim]}
          disabled={busy}
          hasFocus={IS_TV}
          activeOpacity={0.9}
          accessibilityRole="button"
          accessibilityLabel={primaryLabel}
          onPress={onPrimary}>
          <Image source={BTN_SRC} resizeMode="stretch" style={styles.fillAbs} />
          {showLabelArt ? (
            <Image source={BTN_LABEL_SRC} resizeMode="stretch"
                   style={{position: 'absolute',
                           left: (BTN_LABEL.x - BTN.x) * k, top: (BTN_LABEL.y - BTN.y) * k,
                           width: BTN_LABEL.w * k, height: BTN_LABEL.h * k}} />
          ) : (
            <View style={{position: 'absolute',
                          left: (BTN_TEXT.x - BTN.x) * k, top: (BTN_TEXT.y - BTN.y) * k,
                          width: BTN_TEXT.w * k, height: BTN_TEXT.h * k,
                          alignItems: 'center', justifyContent: 'center'}}>
              <Text allowFontScaling={false} numberOfLines={1}
                    style={[styles.label, {fontSize: fs(LABEL_FS), lineHeight: fs(LABEL_FS * 1.4),
                                           textShadowRadius: fs(6),
                                           textShadowOffset: {width: 0, height: fs(2)}}]}>
                {primaryLabel}
              </Text>
            </View>
          )}
        </TvFocusable>

        {/* "אחר כך" המקורי, או — בשגיאה ובסיום — אותה שורה עם טקסט אחר. */}
        {!!secondary && (
          <TvFocusable
            style={at(LATER_HIT)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={secondary.label}
            onPress={secondary.onPress}>
            {showLaterArt ? (
              <Image source={LATER_SRC} resizeMode="stretch"
                     style={{position: 'absolute', left: 0, top: (LATER.y - LATER_HIT.y) * k,
                             width: LATER.w * k, height: LATER.h * k}} />
            ) : (
              <View style={[ltrRow(), styles.laterRow]}>
                <View style={[styles.hair, {height: Math.max(1, fs(2))}]} />
                <Text allowFontScaling={false} numberOfLines={1}
                      style={[styles.laterTxt, {fontSize: fs(LATER_FS), lineHeight: fs(LATER_FS * 1.4),
                                                marginHorizontal: fs(30)}]}>
                  {secondary.label}
                </Text>
                <View style={[styles.hair, {height: Math.max(1, fs(2))}]} />
              </View>
            )}
          </TvFocusable>
        )}
      </View>
    </Modal>
  );
}

// הרקע במסך נמוך (טלוויזיה לרוחב): שלושת החלקים יחד בקנה מידה אחיד
// שמכסה את המסך, ממורכזים — כמו תמונה אחת ב-cover.
function BgStack({width, height}) {
  const s = Math.max(width / DESIGN_W, height / DESIGN_H);
  const w = DESIGN_W * s;
  const left = (width - w) / 2;
  const top = (height - DESIGN_H * s) / 2;
  return (
    <>
      <Image source={BG_TOP} resizeMode="stretch"
             style={{position: 'absolute', left, top, width: w, height: BG_CUT_TOP * s + 1}} />
      <Image source={BG_MID} resizeMode="stretch"
             style={{position: 'absolute', left, top: top + BG_CUT_TOP * s, width: w,
                     height: (BG_CUT_BOT - BG_CUT_TOP) * s + 1}} />
      <Image source={BG_BOT} resizeMode="stretch"
             style={{position: 'absolute', left, top: top + BG_CUT_BOT * s, width: w,
                     height: (DESIGN_H - BG_CUT_BOT) * s}} />
    </>
  );
}

/**
 * שקט אחרי "אחר כך" — על אותה גרסה בלבד, ולמשך מה שהשרת ביקש.
 * ברירת המחדל היא 12 שעות; ‎0‎ פירושו לשאול שוב בפתיחה הבאה.
 */
const SNOOZE_KEY = 'zovex_update_later';
export async function isSnoozed(latest, hours = 12) {
  if (!(hours > 0)) return false;
  try {
    const raw = await AsyncStorage.getItem(SNOOZE_KEY);
    const o = raw && JSON.parse(raw);
    return !!(o && o.v === latest && Date.now() - o.at < hours * 3600e3);
  } catch (_) { return false; }
}
export async function snooze(latest) {
  try {
    await AsyncStorage.setItem(SNOOZE_KEY, JSON.stringify({v: latest, at: Date.now()}));
  } catch (_) {}
}

// הצבעים נדגמו מהתמונה. כל הגדלים מחושבים בזמן ריצה (‎fs()‎), ולכן אין
// כאן tvStyles: קנה המידה כבר מגיע מהתמונה עצמה, גם בטלוויזיה.
const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#050203', overflow: 'hidden'},
  fillAbs: {position: 'absolute', left: 0, top: 0, right: 0, bottom: 0,
            width: '100%', height: '100%'},
  center: {flex: 1, justifyContent: 'center'},
  dim: {opacity: 0.55},

  sub: {position: 'absolute', color: '#F5F5F5', fontFamily: FONT_MED, textAlign: 'center',
        includeFontPadding: false},
  pillRow: {alignItems: 'center', justifyContent: 'flex-end'},
  pillTxt: {color: '#FFFFFF', fontFamily: FONT_MED, includeFontPadding: false},

  rowsFit: {flexGrow: 1, justifyContent: 'center'},
  row: {alignItems: 'center'},
  noteTxt: {flex: 1, color: '#FFFFFF', fontFamily: FONT_MED, textAlign: 'right',
            includeFontPadding: false},

  pctRow: {alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4},
  pctBig: {color: '#FFFFFF', fontFamily: FONT_BOLD, includeFontPadding: false},
  pctSmall: {color: '#C9CCD4', fontFamily: FONT, includeFontPadding: false},
  track: {backgroundColor: 'rgba(0,0,0,0.6)', overflow: 'hidden',
          borderWidth: 1, borderColor: 'rgba(255,45,70,0.6)'},
  fill: {height: '100%', backgroundColor: '#E50924'},

  msgWrap: {flexGrow: 1, justifyContent: 'center', paddingHorizontal: 6},
  msg: {color: '#FFFFFF', fontFamily: FONT, textAlign: 'center', includeFontPadding: false},
  msgOk: {color: '#9BF3CF'},
  msgBad: {color: '#FFB1BC'},
  detail: {color: '#8A8D96', fontFamily: FONT, textAlign: 'center', writingDirection: 'ltr',
           includeFontPadding: false, marginTop: 4},

  label: {color: '#FFFFFF', fontFamily: FONT_BOLD, includeFontPadding: false,
          textShadowColor: 'rgba(0,0,0,0.35)'},

  hint: {color: '#A9ACB4', fontFamily: FONT, textAlign: 'center', includeFontPadding: false},

  laterRow: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  hair: {flex: 1, maxWidth: '32%', backgroundColor: 'rgba(255,255,255,0.28)'},
  laterTxt: {color: '#BAB9B9', fontFamily: FONT, includeFontPadding: false},
});
