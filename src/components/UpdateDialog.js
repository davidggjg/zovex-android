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
// ─────────────────────────────────────────────────────────────────────────────
import React, {useEffect, useState} from 'react';
import {fetchAppVersion, cmpVersion, APP_VERSION} from '../api/movies';
import UpdateScreen, {isSnoozed, snooze} from './UpdateScreen';

// קובץ העדכון מוגש מהשרת שלנו — המשתמש לעולם לא נחשף למקור החיצוני שממנו
// הקובץ מגיע. אם השרת לא החזיר כתובת, נשארים בדומיין שלנו ולא יוצאים החוצה.
const APK_FALLBACK = 'https://zovex.duckdns.org/app/apk';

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
      const forced = cmpVersion(APP_VERSION, v.min) < 0;
      const behind = forced || cmpVersion(APP_VERSION, v.latest) < 0;
      if (!behind) return;
      if (!forced && (await isSnoozed(v.latest))) return;
      if (!alive) return;
      setState({
        forced,
        info: {
          url: apkUrl(v),
          latest: v.latest || '',
          notes: v.notes || '',
          size: Number(v.size) || 0,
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
