// ── גלאי מחרוזת חשופה (זמני) ────────────────────────────────────────────
//
// נולד מקריסה אחת שלא הצלחתי לשחזר: "Text strings must be rendered within
// a <Text> component". שרשרת הרכיבים אמרה איפה בערך — RCTView בתוך רכיב
// Animated בתוך EdgeSwipe — אבל לא **איזה** טקסט ולא מאיזו שורה. חיפוש
// סטטי בכל הקוד לא מצא מחרוזת כזאת, ורינדור של כל המסכים לא שחזר אותה.
//
// לכן תופסים אותה ברגע שהיא נוצרת: בבניית האלמנט עדיין יש מחסנית קריאות
// שמצביעה על הקוד שיצר אותו. הקריסה עצמה מתרחשת מאוחר יותר, בהרכבה,
// הרחק מהמקור — ולכן המחסנית שלה חסרת ערך.
//
// למה גם ‎jsx‎ וגם ‎createElement‎: הבנייה משתמשת ב-automatic runtime, כלומר
// JSX מתקמפל ל-‎jsx/jsxs‎ מ-‎react/jsx-runtime‎ ולא ל-‎React.createElement‎.
// קוד ישן או ספרייה שעדיין קוראת ל-createElement תיתפס גם היא.
//
// למה זה חייב להיטען ראשון: מודולים קושרים את ‎jsx‎ בזמן הטעינה. הקובץ
// הזה מיובא לפני App ב-index.js, ולכן התיקון קודם לכל מי שמשתמש בו.
//
// העלות: בדיקת ‎typeof‎ אחת לכל אלמנט. מוסר ברגע שהמקור יימצא.

import React from 'react';
import {Animated, Pressable, ScrollView, TouchableOpacity, View} from 'react-native';

// רק רכיבים שאינם יכולים להחזיק טקסט. רכיב משלנו עשוי לקבל מחרוזת
// כ-children ולצייר אותה בתוך Text, וזה תקין לגמרי.
const HOSTILE = new Set([View, ScrollView, Pressable, TouchableOpacity,
                         Animated.View, Animated.ScrollView]);

global.__zvStray = [];

function check(type, props) {
  try {
    if (!HOSTILE.has(type) || global.__zvStray.length >= 4) return;
    const kids = props && props.children;
    const list = Array.isArray(kids) ? kids : [kids];
    for (const c of list) {
      if (typeof c !== 'string' || !c.trim()) continue;
      global.__zvStray.push({
        text: c.slice(0, 60),
        at: String(new Error().stack || '').split('\n').slice(2, 6)
          .map(l => l.trim()).join(' | ').slice(0, 320),
      });
      return;
    }
  } catch (_) {}
}

function wrap(obj, name) {
  const orig = obj && obj[name];
  if (typeof orig !== 'function') return;
  obj[name] = function (type, props, ...rest) {
    check(type, props);
    return orig.call(this, type, props, ...rest);
  };
}

try {
  // eslint-disable-next-line
  wrap(require('react/jsx-runtime'), 'jsx');
  // eslint-disable-next-line
  wrap(require('react/jsx-runtime'), 'jsxs');
} catch (_) {}

const origCreate = React.createElement;
React.createElement = function (type, props, ...children) {
  check(type, children.length ? {children: children.length === 1 ? children[0] : children}
                              : props);
  return origCreate.apply(this, arguments);
};

export default true;
