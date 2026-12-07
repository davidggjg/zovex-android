// ── גלאי מחרוזת חשופה (זמני, גרסה שנייה) ────────────────────────────────
//
// הגרסה הראשונה לא תפסה כלום, והקריסה נשארה. שתי סיבות אפשריות, ושתיהן
// מטופלות כאן:
//
//   1. **ילדים מקוננים.** ‎<View>{a}{list.map(...)}</View>‎ נותן מערך בתוך
//      מערך. הגרסה הקודמת שיטחה רמה אחת בלבד, ולכן מחרוזת שיושבת בתוך
//      מערך פנימי חמקה. עכשיו השיטוח רקורסיבי.
//
//   2. **רשימת הורים צרה מדי.** היא כללה View/ScrollView/Pressable
//      וכמה Animated. אם ההורה הוא רכיב אחר — רכיב נייטיב, עטיפה של
//      ספרייה, או רכיב שלנו שמעביר children הלאה אל View — לא נבדק דבר.
//      עכשיו ההיגיון הפוך: **כל** אלמנט נבדק, ורק משפחת Text מוחרגת.
//      זה רועש יותר, אבל רעש עדיף על שתיקה כשהאפליקציה לא נפתחת.
//
// נספר גם כמה אלמנטים נבדקו, כדי שיהיה אפשר להבדיל בין "אין מחרוזת
// חשופה" לבין "הקרס בכלל לא רץ" — שני מצבים שנראים זהים על המסך.
//
// למה בזמן היצירה: שם עדיין יש מחסנית קריאות שמצביעה על הקוד שיצר את
// האלמנט. הקריסה עצמה מתרחשת מאוחר יותר, בהרכבה, הרחק מהמקור.
//
// למה גם jsx וגם createElement: הבנייה ב-automatic runtime, כלומר JSX
// מתקמפל ל-jsx/jsxs. createElement נשאר לקוד ישן ולספריות.
//
// למה ראשון ב-index.js: מודולים קושרים את jsx בזמן הטעינה.
//
// זמני. מוסר ברגע שהמקור יימצא.

import React from 'react';

global.__zvStray = [];
global.__zvChecked = 0;

// משפחת Text: כל מה שמותר לו להחזיק מחרוזת. ההשוואה היא לפי שם ולא לפי
// זהות האובייקט, כי Text עובר דרך forwardRef ו-memo ויש לו כמה עטיפות.
function isTextish(type) {
  if (!type) return true;
  const n = typeof type === 'string'
    ? type
    : (type.displayName || type.name ||
       (type.type && (type.type.displayName || type.type.name)) ||
       (type.render && (type.render.displayName || type.render.name)) || '');
  return /text/i.test(String(n));
}

function sweep(x, out) {
  if (x == null || out.length) return;
  if (Array.isArray(x)) { for (const y of x) sweep(y, out); return; }
  if (typeof x === 'string' && x.trim()) out.push(x);
}

function check(type, props) {
  try {
    global.__zvChecked++;
    if (global.__zvStray.length >= 5 || isTextish(type)) return;
    const found = [];
    sweep(props && props.children, found);
    if (!found.length) return;
    const name = typeof type === 'string'
      ? type
      : (type.displayName || type.name || 'anon');
    global.__zvStray.push({
      text: found[0].slice(0, 50),
      at: `<${name}>  ` + String(new Error().stack || '')
        .split('\n').slice(2, 6).map(l => l.trim()).join(' | ').slice(0, 300),
    });
  } catch (_) {}
}

function wrap(obj, name) {
  const orig = obj && obj[name];
  if (typeof orig !== 'function') return false;
  obj[name] = function (type, props, ...rest) {
    check(type, props);
    return orig.call(this, type, props, ...rest);
  };
  return true;
}

let hooked = 0;
try {
  // eslint-disable-next-line
  const rt = require('react/jsx-runtime');
  if (wrap(rt, 'jsx')) hooked++;
  if (wrap(rt, 'jsxs')) hooked++;
} catch (_) {}

const origCreate = React.createElement;
React.createElement = function (type, props, ...children) {
  check(type, children.length
    ? {children: children.length === 1 ? children[0] : children}
    : props);
  return origCreate.apply(this, arguments);
};
hooked++;
global.__zvHooked = hooked;

export default true;
