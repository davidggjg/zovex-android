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


// ── גרסה שלישית: ערכי החזרה של רכיבים ────────────────────────────────
//
// 2750 אלמנטים נבדקו ואף אחד לא החזיק מחרוזת. נשאר מקור אחד שבדיקה
// בזמן יצירת אלמנט לא יכולה לראות: **רכיב שמחזיר מחרוזת**. אם פונקציית
// render מחזירה ‎'טקסט'‎ או ‎cond && 'טקסט'‎, לא נוצר שום אלמנט עם ילד
// מחרוזתי — ריאקט מקבל את המחרוזת ישירות ובונה ממנה צומת טקסט. זה גם
// מסביר את ה-Unknown בשרשרת הרכיבים: עטיפת forwardRef/memo בלי שם.
//
// לכן אנחנו עוטפים כל רכיב-פונקציה בזמן היצירה ובודקים מה הוא החזיר.
// העטיפה נשמרת ב-Map כדי שזהות הטיפוס תישאר יציבה בין רינדורים — אחרת
// ריאקט היה מפרק ובונה מחדש את כל העץ בכל רינדור. מחלקות לא נעטפות
// (הן לא יכולות להחזיר מחרוזת בלי לשבור דברים אחרים), ו-forwardRef/memo
// נעטפים דרך השדה הפנימי שלהם כדי לא לשבור העברת ref.

const wrapped = new Map();

function retCheck(name, out) {
  if (global.__zvStray.length >= 5) return;
  const found = [];
  sweep(out, found);
  if (!found.length) return;
  global.__zvStray.push({
    text: found[0].slice(0, 50),
    at: `return <- ${name}`,
  });
}

function wrapFn(fn, name) {
  const w = function (...a) {
    const out = fn.apply(this, a);
    try { retCheck(name, out); } catch (_) {}
    return out;
  };
  w.displayName = name;
  try { Object.assign(w, fn); } catch (_) {}
  return w;
}

function proxyType(type) {
  if (!type || typeof type === 'string') return type;
  if (wrapped.has(type)) return wrapped.get(type);
  let out = type;
  try {
    const nm = type.displayName || type.name || 'anon';
    if (typeof type === 'function') {
      // מחלקה: יש prototype.render. לא נוגעים.
      if (!(type.prototype && type.prototype.isReactComponent)) {
        out = wrapFn(type, nm);
      }
    } else if (type.$$typeof && typeof type.render === 'function') {
      out = {...type, render: wrapFn(type.render, nm + '.render')};
    } else if (type.$$typeof && typeof type.type === 'function') {
      out = {...type, type: proxyType(type.type)};
    }
  } catch (_) { out = type; }
  wrapped.set(type, out);
  wrapped.set(out, out);
  return out;
}

function wrap(obj, name) {
  const orig = obj && obj[name];
  if (typeof orig !== 'function') return false;
  obj[name] = function (type, props, ...rest) {
    check(type, props);
    return orig.call(this, proxyType(type), props, ...rest);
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
  return origCreate.call(this, proxyType(type), props, ...children);
};
hooked++;
global.__zvHooked = hooked;

export default true;
