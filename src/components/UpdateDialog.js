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
import React, {useEffect, useState} from 'react';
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

export default function UpdateDialog() {
  const [state, setState] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const v = await fetchAppVersion();
      if (!alive || !v) return;
      const forced = isOn(v.force) || cmpVersion(APP_VERSION, v.min) < 0;
      const behind = forced || cmpVersion(APP_VERSION, v.latest) < 0;
      if (!behind) return;
      if (!forced && (await isSnoozed(v.latest, laterHours(v)))) return;
      if (!alive) return;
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
    })();
    return () => { alive = false; };
  }, []);

  if (!state) return null;

  return (
    <UpdateScreen
      info={state.info}
      forced={state.forced}
      onClose={viaLater => {
        if (viaLater) snooze(state.info.latest);
        setState(null);
      }}
    />
  );
}
