#!/usr/bin/env node
/**
 * test-update-screen — החלקים של מסך העדכון שאפשר לבדוק בלי מכשיר.
 *
 * שתי הפונקציות כאן הן מה שהמשתמש באמת קורא: הפירוק של "מה חדש" לשורות,
 * והתרגום של תקלה טכנית למשפט שאומר מה לעשות. שתיהן טהורות, ולכן אין סיבה
 * לגלות בהן באג רק אחרי בנייה והתקנה על מכשיר.
 *
 *     node scripts/test-update-screen.js
 */
const babel = require('@babel/core');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const root = path.resolve(__dirname, '..');
const f = path.join(root, 'src/components/UpdateScreen.js');
let src = fs.readFileSync(f, 'utf8');
// הקובץ מייבא react-native ו-RNFS, שאינם נטענים ב-node. הפונקציות הנבדקות
// אינן נוגעות בהם, ולכן הייבוא מוסר במקום להעמיד mock לכל ספרייה.
src = src.replace(/^import[\s\S]*?from '[^']+';\n/gm, '');
// שתי הפונקציות יושבות לפני הרכיבים; כל מה שמ-Ring והלאה הוא JSX.
src = src.slice(0, src.indexOf('function Ring('));
src = src.replace(/^const \{[\s\S]*?\} = NativeModules;$/m, '');
const out = babel.transformSync(src, {
  configFile: false, babelrc: false, filename: f,
  presets: [[require.resolve('@babel/preset-env'), {targets: {node: 'current'}, modules: 'commonjs'}]],
}).code;
const m = new Module(f, null);
m.filename = f; m.paths = Module._nodeModulePaths(path.dirname(f));
m._compile(out, f);
const {splitNotes, failText} = m.exports;

let pass = 0, fail = 0;
const t = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log(`  ✗ ${name}\n      התקבל  ${a}\n      ציפינו ${b}`); }
};

console.log('\n1. "מה חדש" — פסקה אחת הופכת לשורות');
// זה הטקסט האמיתי שהשרת מחזיר היום.
t('הטקסט של השרת',
  splitNotes('האפליקציה קטנה ומהירה יותר, עם תיקוני יציבות. שימו לב: הורדות קודמות יימחקו ויהיה צריך להוריד אותן מחדש.'),
  ['האפליקציה קטנה ומהירה יותר, עם תיקוני יציבות.',
   'שימו לב: הורדות קודמות יימחקו ויהיה צריך להוריד אותן מחדש.']);
t('שורות', splitNotes('א\nב\nג'), ['א', 'ב', 'ג']);
t('נקודות־רשימה', splitNotes('• ראשון • שני'), ['ראשון', 'שני']);
t('מקפים נחתכים', splitNotes('- ראשון\n- שני'), ['ראשון', 'שני']);
t('מערך עובר כמו שהוא', splitNotes(['א', 'ב']), ['א', 'ב']);

console.log('\n2. מה שלא צריך להישבר');
// "1.0.81" הוא גרסה; חיתוך עליו היה מייצר שלוש שורות שבורות.
t('נקודה במספר גרסה', splitNotes('עודכן ל-1.0.81 בלי שינוי'), ['עודכן ל-1.0.81 בלי שינוי']);
t('ריק', splitNotes(''), []);
t('null', splitNotes(null), []);
t('עד שש שורות', splitNotes('א\nב\nג\nד\nה\nו\nז').length, 6);

console.log('\n3. שגיאה → מה לעשות');
t('404', failText('HTTP 404'), 'הגרסה החדשה עדיין לא מוכנה בשרת. נסו שוב בעוד כמה דקות.');
t('403', failText('HTTP 403'), 'אין הרשאה להוריד את הקובץ. נסו שוב בעוד רגע.');
t('מתקין', failText('install: Activity not found'),
  'ההורדה הצליחה, אבל מסך ההתקנה לא נפתח. אפשר להוריד בדפדפן ולהתקין משם.');
t('רשת', failText('Network request timeout'),
  'ההורדה נכשלה. בדקו את החיבור לאינטרנט ונסו שוב.');
t('קובץ פגום', failText('הקובץ שהתקבל אינו תקין'),
  'ההורדה נכשלה. בדקו את החיבור לאינטרנט ונסו שוב.');
t('לא מוכר', failText('???'), 'העדכון לא הצליח. אפשר לנסות שוב, או להוריד בדפדפן.');

console.log('\n4. אף שגיאה לא מציגה טקסט טכני למשתמש');
// שורת הפרטים קיימת בנפרד; המשפט עצמו חייב להיות עברית בלבד.
for (const e of ['HTTP 500', 'ECONNRESET', 'java.io.IOException', 'HTTP 404']) {
  t(`"${e}" לא דולף`, /[A-Za-z0-9]{3}/.test(failText(e)), false);
}

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
