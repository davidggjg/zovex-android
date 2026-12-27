// ─────────────────────────────────────────────────────────────────────────────
// ZOVEX · בדיקת גרסה.
//
// הרכיב הזה רק שואל את השרת ומחליט אם להציג. כל מה שקשור להורדה, להרשאות
// ולהתקנה חי ב-UpdateScreen. ההפרדה הזו היא מה שמאפשר לבדוק את מסך העדכון
// בלי רשת, ולשנות את העיצוב בלי לגעת בלוגיקה.
//
//   גרסה נמוכה מ-min     → חובה לעדכן, אי אפשר לסגור
//   גרסה נמוכה מ-latest  → הצעה, ו"אחר כך" משתיק אותה ל-12 שעות
//
// למה 12 שעות ולא "עד ההפעלה הבאה": משתמש שסוגר אפליקציה ופותח אותה שוב
// כעבור דקה קיבל את אותו מסך שוב, וזה הפך את ההצעה למטרד — ומטרד מלמד
// אנשים ללחוץ "אחר כך" בלי לקרוא.
//
// ── מי מחליט אם מותר לדחות ──────────────────────────────────────────────
//
// דוד: "אני לא עומד לעשות כל פעם 'בסדר, לא לעדכן עכשיו' — כנראה הכפתור
// הזה צריך לדעת לפי האתר, כי לא תמיד זה יעדכן בפעם אחרת".
//
// ההחלטה הזו לא שייכת לאפליקציה. אפליקציה מותקנת לא יודעת אם העדכון
// הנוכחי מתקן קריסה או מוסיף אייקון, ולכן אין לה שום בסיס להחליט אם
// מותר לדחות אותו. השרת יודע, ולכן הוא שולט:
//
//   force: true     → אין "אחר כך" בכלל, גם בלי לגעת ב-min
//   later_hours: n  → כמה זמן שקט אחרי "אחר כך" (ברירת מחדל 12)
//
// ‎force‎ קיים בנוסף ל-‎min‎ ולא במקומו, כי הם לא אותו דבר: ‎min‎ אומר
// "הגרסה הזו כבר לא עובדת מול השרת" וחל לנצח גם על כל מי שמאחור,
// ואילו ‎force‎ אומר "את המעבר הזה אני רוצה שכולם יעשו עכשיו".
// השדות אופציונליים — שרת שלא מחזיר אותם מתנהג בדיוק כמו קודם.
// ─────────────────────────────────────────────────────────────────────────────
import React, {useEffect, useRef, useState} from 'react';
import {AppState} from 'react-native';
import {fetchAppVersion, cmpVersion, APP_VERSION} from '../api/movies';
import UpdateScreen, {isSnoozed, snooze} from './UpdateScreen';

// קובץ העדכון מוגש מהשרת שלנו — המשתמש לעולם לא נחשף למקור החיצוני שממנו
// הקובץ מגיע. אם השרת לא החזיר כתובת, נשארים בדומיין שלנו ולא יוצאים החוצה.
const APK_FALLBACK = 'https://zovex.duckdns.org/app/apk';

// השרת עלול להחזיר ‎true‎, ‎1‎ או ‎"true"‎ — תלוי איך השדה נכתב בפאנל.
// שלושתם אותה כוונה, ואי אפשר לצפות שמי שמעדכן את השרת יזכור את ההבדל.
const isOn = x => x === true || x === 1 || x === '1' ||
  (typeof x === 'string' && x.toLowerCase() === 'true');

/** כמה שעות שקט אחרי "אחר כך". 0 מהשרת = לשאול שוב בפתיחה הבאה. */
function laterHours(v) {
  const n = Number(v && (v.later_hours ?? v.laterHours));
  return Number.isFinite(n) && n >= 0 ? n : 12;
}

function apkUrl(v) {
  if (v && v.apk) return v.apk;
  const u = (v && v.url) || '';
  return /\.apk$/i.test(u) ? u : APK_FALLBACK;
}

// ── מתי שואלים את השרת  [UPDATE_KEEPS_ASKING] ───────────────────────────
//
// דווח: "פתאום לא מעודכן". הבדיקה רצה פעם אחת, בפתיחת מסך הבית. אם הרשת
// לא הייתה מוכנה באותה שנייה (טלוויזיה שרק נדלקה), או שהאפליקציה נשארה
// פתוחה ימים ברקע, לא הייתה בדיקה נוספת והעדכון לא הוצע.
//
// לכן: אחרי כישלון שואלים שוב כעבור דקה, ואחרי הצלחה כעבור חצי שעה.
// ‎active‎ הוא false בזמן צפייה, כדי שמסך העדכון לא יקפוץ באמצע סרט.
export const RETRY_MS = 60 * 1000;
export const RECHECK_MS = 30 * 60 * 1000;

export default function UpdateDialog({active = true}) {
  const [state, setState] = useState(null);
  const nextAt = useRef(0);          // לא לשאול לפני הרגע הזה
  const busy = useRef(false);
  const closed = useRef(null);       // גרסה שנסגרה ידנית בהפעלה הזאת
  const shown = !!state;

  useEffect(() => {
    if (!active || shown) return undefined;
    let alive = true;
    const check = async () => {
      if (busy.current || Date.now() < nextAt.current) return;
      busy.current = true;
      try {
        const v = await fetchAppVersion();
        nextAt.current = Date.now() + (v ? RECHECK_MS : RETRY_MS);
        if (!v) return;
        // התשובה הגיעה אחרי שהתחילו לצפות: לשאול שוב כשיחזרו לבית.
        if (!alive) { nextAt.current = 0; return; }
        const forced = isOn(v.force) || cmpVersion(APP_VERSION, v.min) < 0;
        const behind = forced || cmpVersion(APP_VERSION, v.latest) < 0;
        if (!behind) return;
        if (!forced && closed.current === (v.latest || '')) return;
        if (!forced && (await isSnoozed(v.latest, laterHours(v)))) return;
        if (!alive) { nextAt.current = 0; return; }
        setState({
          forced,
          info: {
            url: apkUrl(v),
            latest: v.latest || '',
            notes: v.notes || '',
            size: Number(v.size) || 0,
            // פסקת ההסבר שמתחת לכותרת. לא חובה: בלעדיה מוצג הנוסח הקבוע.
            sub: v.sub || v.subtitle || '',
          },
        });
      } finally {
        busy.current = false;
      }
    };
    check();
    const timer = setInterval(check, RETRY_MS);
    const sub = AppState.addEventListener('change', s => { if (s === 'active') check(); });
    return () => { alive = false; clearInterval(timer); sub.remove(); };
  }, [active, shown]);

  if (!state) return null;

  return (
    <UpdateScreen
      info={state.info}
      forced={state.forced}
      onClose={viaLater => {
        if (viaLater) snooze(state.info.latest);
        closed.current = state.info.latest;
        setState(null);
      }}
    />
  );
}
