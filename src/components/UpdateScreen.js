// ─────────────────────────────────────────────────────────────────────────────
// ZOVEX · מסך "גרסה חדשה".
//
// קודם זה היה כרטיס קטן באמצע מסך אפור: אימוג'י, שתי שורות, וכפתור. זה נראה
// כמו הודעת שגיאה, לא כמו משהו שרוצים ללחוץ עליו. עדכון הוא הרגע שבו המשתמש
// צריך להרגיש שמשהו טוב קורה, ואם המסך לא משדר את זה — הוא לוחץ "אחר כך"
// ונשאר בגרסה ישנה.
//
// המבנה כאן הוא מסך מלא שבנוי בשלוש קומות, והאמצעית היא היחידה שמתכווצת:
//
//   עליונה (קבועה)  — תג, סמל עם טבעות, כותרת, שורת הסבר, גלולות גרסה/גודל
//   אמצעית (גמישה)  — "מה חדש", פס ההתקדמות, ההודעה
//   תחתונה (קבועה)  — הכפתורים
//
// הכפתורים לעולם לא נדחקים מחוץ למסך, כי רק "מה חדש" מוותר על מקום (והוא
// נגלל בפנים). במסך נמוך — טלפון שמוחזק לרוחב — הסמל ואז שורת ההסבר יורדים,
// באותו סדר. זה מה שמחליף "להתפלל שזה ייכנס".
//
// הזרימה היא מכונת מצבים ולא שרשרת if: start → settings → downloading →
// reinstall, ומכל מצב אפשר ליפול ל-retry. הסיבה היא שכל מצב משנה את שני
// הכפתורים גם יחד, ובלי זה נוצר מצב שבו הכפתור הראשי כבר השתנה והשני עוד
// מציג את הטקסט הקודם.
//
// שגיאות: המשתמש מקבל משפט אחד בעברית שאומר מה לעשות, והטקסט הטכני יושב
// מתחת בשורה קטנה. לזרוק "HTTP 404" למי שרק רוצה לצפות בסרט זה לא יושר, זה
// רק מעביר אליו את הבעיה.
// ─────────────────────────────────────────────────────────────────────────────
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AppState,
  Image,
  Linking,
  Modal,
  NativeModules,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import RNFS from 'react-native-fs';
import AsyncStorage from '@react-native-async-storage/async-storage';
import TvFocusable from './TvFocusable';
import {colors} from '../theme/tokens';
import {tvStyles} from '../theme/tvScale';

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

// ── הלוח: העיצוב של דוד עצמו ───────────────────────────────────────────
//
// דוד: "תשימי בדיוק את התמונה הזאת, תמחקי ממנה את הכפתורים, ותשימי
// כפתורים משלך שעובדים — ככה התמונה תהיה בדיוק אותו דבר".
//
// זה בדיוק מה שקורה. ‎update-panel.webp‎ הוא הקובץ שהוא שלח, שממנו נמחקו
// רק הדברים שאי אפשר לצרוב: פסקת ההסבר (בתמונה יש בה שגיאות כתיב),
// מספר הגרסה והגודל, שורות "מה חדש" — והכפתורים. כל השאר, כולל הסמל,
// הבמה, הכותרת ומסגרות הגלולות, הוא התמונה שלו פיקסל בפיקסל.
// ‎scripts/make-update-panel.py‎ מייצר אותו מחדש מ-‎design/update-design.jpg‎.
const PANEL_SRC = require('../../assets/update-panel.webp');

// רקע מסך מלא. הלוח הוא ביחס 3:4 וטלפון הוא בערך 9:19 — בלי רקע שממשיך
// את האווירה מעליו ומתחתיו, הלוח היה נראה כמו תמונה מודבקת על שחור.
const BG_SRC = require('../../assets/update-bg.jpg');

// ── הגאומטריה של הלוח ──────────────────────────────────────────────────
//
// כל הקואורדינטות כאן נמדדו על התמונה המקורית (1086 רוחב). הן נשמרות
// בפיקסלים שלה ומוכפלות בקנה המידה, ולכן הטקסט שלנו נוחת בדיוק בתוך
// החורים שנמחקו — בכל גודל מסך.
const PANEL_W = 1086;
const PANEL_H = 1420;      // כולל פס הדעיכה התחתון
const DESIGN_H = 1180;     // עד כאן העיצוב עצמו; מתחת זו רק דעיכה
const SUB = {x: 150, y: 618, w: 785, h: 150};              // פסקת ההסבר
const PILL_VER = {x: 272, y: 788, w: 192, h: 59};          // טקסט הגרסה
const PILL_MB = {x: 598, y: 788, w: 152, h: 59};           // טקסט הגודל
const ROWS = {x: 252, y: 950, w: 750, h: 195};             // שורות "מה חדש"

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

const mb = n => (Number(n) / 1048576).toFixed(1);
/** מספרים בתוך טקסט עברי מתהפכים; הסימנים האלה נועלים את הכיוון שלהם. */
const ltr = s => '⁦' + s + '⁩';

/**
 * מסך העדכון. מקבל את מה שהשרת אמר ומחזיר onClose כשסוגרים אותו.
 * ההורדה עצמה חיה כאן, כדי שהרכיב שבודק גרסאות יישאר בדיקה בלבד.
 */
export default function UpdateScreen({info, forced, onClose}) {
  const {width, height} = useWindowDimensions();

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

  const start = useCallback(async () => {
    if (!ApkInstaller) return openBrowser();
    say('בודקים הרשאות…');
    let allowed = true;
    try { allowed = await ApkInstaller.canInstall(); } catch (_) { allowed = true; }
    if (!allowed) {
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
      if (st.state === 'success') { onStatus(st); return; }
      if (st.state === 'failed') { ApkDownloader.cancel().catch(() => {}); return; }
      setMode('downloading');
      onStatus(st);
      watch();
    }).catch(() => {});
    return () => { alive = false; stopPoll(); };
  }, [onStatus, watch, stopPoll]);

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
      ApkInstaller.openInstallSettings().catch(() => {});
      return;
    }
    // ‎donePath‎ ולא ‎dest‎: כשההורדה רצה במערכת הקובץ יושב בתיקייה אחרת,
    // ופתיחה חוזרת של המתקין על הנתיב הישן נכשלת ב"קובץ לא נמצא".
    if (mode === 'reinstall') { openInstaller(donePath.current || dest); return; }
    start();
  };

  const primaryLabel =
    mode === 'settings' ? 'פתיחת ההגדרות'
    : mode === 'reinstall' ? 'לפתוח שוב את ההתקנה'
    : mode === 'retry' ? 'לנסות שוב'
    : mode === 'downloading' ? 'מוריד ברקע…'
    : 'עדכון עכשיו';

  // בזמן הורדה הכפתור השני הוא ביטול, וגם בעדכון מחויב: אחרת המשתמש
  // לוחץ "עדכון עכשיו" בטעות ונשאר תקוע מול פס שאי אפשר לעצור.
  const secondary =
    mode === 'downloading' ? {label: 'ביטול ההורדה', onPress: cancel}
    : mode === 'retry' ? {label: 'הורדה בדפדפן', onPress: openBrowser}
    : mode === 'reinstall' ? {label: 'סגירה', onPress: () => onClose(false)}
    : forced ? null
    : {label: 'אחר כך', onPress: () => onClose(true)};

  // ── פריסת הלוח ───────────────────────────────────────────────────────
  //
  // קנה המידה נקבע לפי הרוחב, אבל לא יותר ממה שנשאר לגובה אחרי הכפתורים
  // — אחרת במסך נמוך (טלפון לרוחב, טלוויזיה) חצי מהעיצוב יוצא מהמסך.
  const ACTIONS_H = 158;
  const k = Math.min(width / PANEL_W, (height - ACTIONS_H - 40) / DESIGN_H);
  const panelW = PANEL_W * k;
  const designH = DESIGN_H * k;
  // כמה אוויר מעל הלוח: מעט, כדי שהתג לא ייצמד לשעון, אבל לא כל החלל
  // הפנוי — העיצוב אמור להיות בחלק העליון ולא באמצע.
  const topGap = Math.max(20, Math.min(80, (height - ACTIONS_H - designH) * 0.22));
  const at = (r, extra) => ({
    position: 'absolute', left: r.x * k, top: r.y * k, width: r.w * k, height: r.h * k,
    ...extra,
  });
  const fs = n => n * k;

  return (
    <Modal visible animationType="fade" statusBarTranslucent
           onRequestClose={() => { if (!forced && !busy) onClose(true); }}>
      <View style={styles.root}>
        <Image source={BG_SRC} resizeMode="cover" pointerEvents="none" style={styles.bg} />

        <View style={{height: topGap}} />

        {/* הלוח עצמו. ‎marginBottom‎ שלילי מבטל את פס הדעיכה התחתון מבחינת
            הפריסה: הוא שקוף, ואסור לו לדחוף את הכפתורים למטה. */}
        <View style={{width: panelW, height: PANEL_H * k, alignSelf: 'center',
                      marginBottom: -(PANEL_H - DESIGN_H) * k}}>
          <Image source={PANEL_SRC} resizeMode="stretch" pointerEvents="none"
                 style={{width: '100%', height: '100%'}} />

          {/* פסקת ההסבר. בתמונה היא כתובה עם שגיאות, ולכן היא נמחקה משם
              ונכתבת כאן. */}
          <Text style={[at(SUB), styles.sub,
                        {fontSize: fs(37), lineHeight: fs(53)}]}>
            שדרגנו את האפליקציה. העדכון מתקין מעל הגרסה הקיימת — ההתחברות,
            הרשימה שלך וההיסטוריה נשארים.
          </Text>

          {!!info.latest && (
            <Text numberOfLines={1}
                  style={[at(PILL_VER), styles.pillTxt, {fontSize: fs(32), lineHeight: fs(59)}]}>
              גרסה {ltr(info.latest)}
            </Text>
          )}
          {bytes.total > 0 && (
            <Text numberOfLines={1}
                  style={[at(PILL_MB), styles.pillTxt, {fontSize: fs(32), lineHeight: fs(59)}]}>
              {ltr(mb(bytes.total) + ' MB')}
            </Text>
          )}

          {/* בתוך מסגרת "מה חדש": בזמן הורדה אותו מקום מציג את ההתקדמות.
              זה המקום שהעין כבר נמצאת בו, ולכן אין צורך בשורה נוספת. */}
          <View style={at(ROWS)}>
            {busy ? (
              <View style={{flex: 1, justifyContent: 'center'}}>
                <View style={[styles.track, {height: fs(26), borderRadius: fs(99)}]}>
                  <View style={[styles.fill, {width: `${Math.max(2, Math.min(100, pct))}%`}]} />
                </View>
                <View style={styles.pctRow}>
                  <Text style={[styles.pctBig, {fontSize: fs(46)}]}>{Math.round(pct)}%</Text>
                  {bytes.total > 0 && (
                    <Text style={[styles.pctSmall, {fontSize: fs(32)}]}>
                      {ltr(`${mb(bytes.loaded)} / ${mb(bytes.total)} MB`)}
                    </Text>
                  )}
                </View>
              </View>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false}>
                {(notes.length ? notes : ['גרסה חדשה זמינה להתקנה.']).map((n, i) => (
                  <View key={i} style={[styles.noteRow, {marginBottom: fs(17)}]}>
                    <View style={[styles.noteCheckWrap, {width: fs(42), height: fs(42),
                                                         borderWidth: Math.max(1, fs(3))}]}>
                      <Text style={[styles.noteCheck, {fontSize: fs(22)}]}>✓</Text>
                    </View>
                    <Text style={[styles.noteTxt, {fontSize: fs(30), lineHeight: fs(42),
                                                   marginRight: fs(18)}]}>{n}</Text>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </View>

        {/* הכפתורים. הם לא חלק מהתמונה אלא רכיבים אמיתיים, ולכן הם
            בגודל שאפשר ללחוץ עליו באצבע ולא בגודל שנגזר מקנה המידה. */}
        <View style={styles.actions}>
          {!!msg && (
            <Text style={[styles.msg, msg.kind === 'bad' && styles.msgBad,
                          msg.kind === 'ok' && styles.msgOk]}>
              {msg.text}
            </Text>
          )}
          {!!detail && <Text style={styles.detail}>{detail}</Text>}
          {/* השורה הזו היא כל ההבדל בין "אפשר לצאת" לבין משתמש שיושב
              ומחכה מול פס, כי אין שום דרך אחרת לדעת שזה בטוח. */}
          {busy && !msg && (
            <Text style={styles.hint}>אפשר לצאת מהאפליקציה — ההורדה ממשיכה ברקע</Text>
          )}

          <TvFocusable
            style={[styles.primary, busy && styles.primaryOff]}
            disabled={busy}
            onPress={onPrimary}>
            <View style={styles.primaryRow}>
              {mode === 'start' && <Text style={styles.primaryIcon}>↓</Text>}
              <Text style={styles.primaryTxt}>{primaryLabel}</Text>
            </View>
          </TvFocusable>
          {/* שני קווי שׂער סביב הכפתור המשני, כמו בעיצוב: בלעדיהם "אחר כך"
              נראה כמו טקסט שנשכח מתחת לכפתור ולא כמו בחירה שנייה. */}
          {!!secondary && (
            <TvFocusable style={styles.secondary} onPress={secondary.onPress}>
              <View style={styles.secondaryRow}>
                <View style={styles.hair} />
                <Text style={styles.secondaryTxt}>{secondary.label}</Text>
                <View style={styles.hair} />
              </View>
            </TvFocusable>
          )}
        </View>
      </View>
    </Modal>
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

const styles = StyleSheet.create(tvStyles({
  root: {flex: 1, backgroundColor: '#08060C', overflow: 'hidden'},
  bg: {...StyleSheet.absoluteFillObject, width: undefined, height: undefined},

  // ── מה שנכתב בתוך החורים שנמחקו מהתמונה ──────────────────────────
  // כל הגדלים כאן מגיעים מבחוץ, מוכפלים בקנה המידה של הלוח, כדי
  // שהטקסט יישאר בדיוק בפרופורציה של העיצוב בכל מסך.
  sub: {color: '#C9CCD4', textAlign: 'center'},
  pillTxt: {color: colors.text, fontWeight: '700', textAlign: 'center'},
  noteRow: {flexDirection: 'row-reverse', alignItems: 'flex-start'},
  noteCheckWrap: {borderRadius: 999, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: 'rgba(229,9,36,0.25)', borderColor: 'rgba(255,45,70,0.9)'},
  noteCheck: {color: '#fff', fontWeight: '900'},
  noteTxt: {flex: 1, color: colors.text, textAlign: 'right'},

  track: {backgroundColor: 'rgba(0,0,0,0.6)', overflow: 'hidden',
          borderWidth: 1, borderColor: 'rgba(229,9,36,0.45)'},
  fill: {height: '100%', borderRadius: 99, backgroundColor: colors.primary},
  pctRow: {flexDirection: 'row-reverse', justifyContent: 'space-between',
           alignItems: 'baseline', marginTop: 8},
  pctBig: {color: '#fff', fontWeight: '800'},
  pctSmall: {color: colors.textSecondary},

  // ── הכפתורים ─────────────────────────────────────────────────────
  actions: {flex: 1, width: '100%', maxWidth: 460, alignSelf: 'center',
            justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 18, gap: 8},
  msg: {color: colors.text, fontSize: 15, lineHeight: 23, textAlign: 'center'},
  msgOk: {color: '#9BF3CF'},
  msgBad: {color: '#FFB1BC'},
  detail: {color: colors.textMuted, fontSize: 12, textAlign: 'center', writingDirection: 'ltr'},
  hint: {color: colors.textSecondary, fontSize: 13.5, textAlign: 'center'},

  // גלולה זוהרת, כמו בעיצוב — רק שזו גלולה אמיתית שאפשר ללחוץ עליה.
  primary: {minHeight: 58, borderRadius: 99, backgroundColor: colors.primary,
            alignItems: 'center', justifyContent: 'center',
            shadowColor: colors.primary, shadowOpacity: 0.55, shadowRadius: 18,
            shadowOffset: {width: 0, height: 8}, elevation: 10},
  primaryOff: {opacity: 0.55},
  primaryRow: {flexDirection: 'row-reverse', alignItems: 'center', gap: 9},
  primaryIcon: {color: '#fff', fontSize: 20, fontWeight: '900'},
  primaryTxt: {color: '#fff', fontSize: 18, fontWeight: '800'},
  secondary: {minHeight: 46, alignItems: 'center', justifyContent: 'center'},
  secondaryRow: {flexDirection: 'row', alignItems: 'center', gap: 12, width: '100%',
                 justifyContent: 'center'},
  hair: {flex: 1, maxWidth: 90, height: 1, backgroundColor: 'rgba(255,255,255,0.14)'},
  secondaryTxt: {color: colors.textSecondary, fontSize: 15.5},
}));
