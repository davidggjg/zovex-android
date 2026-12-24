// ── כל קובץ ב-src חייב להתקמפל ──────────────────────────────────────────
//
// נולד מטעות שלי: הערת JSX בתוך רשימת המאפיינים של תג
// (‎<X a={1} {/* הערה */} b={2} />‎) — תחביר לא חוקי. ההודעה שבאה ממנו
// היא "Unexpected token, expected ..." עם מספר שורה, כלומר ברורה מאוד
// — אבל רק אם מישהו מריץ את המהדר. שאר הבדיקות קוראות קוד כטקסט,
// ובדיקת הרינדור נפלה בשקט כי הקובץ בכלל לא נטען.
//
// שנייה אחת של ריצה, והיא חוסכת בנייה שלמה שנופלת ב-Metro.

const fs = require('fs'), path = require('path');
const babel = require('@babel/core');
const ROOT = path.join(__dirname, '..');

function walk(dir, out) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else if (f.endsWith('.js')) out.push(p);
  }
  return out;
}

const bad = [];
let n = 0;
for (const file of walk(path.join(ROOT, process.argv[2] || 'src'), [])) {
  n++;
  try {
    babel.transformSync(fs.readFileSync(file, 'utf8'), {
      filename: file, sourceType: 'module',
      presets: [[require.resolve('@babel/preset-env'), {targets: {node: '18'}}],
                [require.resolve('@babel/preset-react')]],
      configFile: false, babelrc: false,
    });
  } catch (e) {
    bad.push(path.relative(ROOT, file) + ': ' + String(e.message).split('\n')[0]);
  }
}

if (bad.length) {
  console.error('קבצים שאינם מתקמפלים (' + bad.length + '):');
  for (const b of bad) console.error('  ' + b);
  process.exit(1);
}
console.log(`check-syntax: ${n} קבצים, כולם מתקמפלים`);
