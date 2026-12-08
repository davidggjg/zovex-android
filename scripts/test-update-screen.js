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
// ‎require‎ של תמונה: ב-Metro זה מזהה נכס, ב-node זה ניסיון להריץ PNG כקוד.
src = src.replace(/^const \w+ = require\('[^']+\.(png|jpe?g|webp|gif|svg)'\);$/gm, '');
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

// ── 5. העיצוב שדוד שלח ────────────────────────────────────────────────────
//
// הוא שלח תמונה של איך המסך אמור להיראות, ובנפרד את קובץ הסמל. אלה
// פרטים שאי אפשר לבדוק ברינדור — הם חיים בטקסט של הקובץ — אבל הם גם
// בדיוק הדברים שנעלמים בלי שאף אחד ישים לב בשינוי הבא.
const raw = fs.readFileSync(f, 'utf8');
const has = x => raw.includes(x);

console.log('\n5. העיצוב של מסך העדכון');
t('הסמל האמיתי ולא ריבוע מצויר', has("require('../../assets/app-logo.png')"), true);
t('קובץ הסמל קיים', fs.existsSync(path.join(root, 'assets/app-logo.png')), true);
t('אין יותר משולש Play מצויר', /styles\.play\b/.test(raw), false);
t('השם בשורה נפרדת וגדולה', has('styles.titleBrand') && has('>ZOVEX<'), true);
t('הסמל עומד על במה', has('styles.podium'), true);
t('רקע האווירה האדומה', has("require('../../assets/update-bg.jpg')"), true);
t('קובץ הרקע קיים', fs.existsSync(path.join(root, 'assets/update-bg.jpg')), true);
t('אפשר לייצר את הרקע מחדש',
  fs.existsSync(path.join(root, 'scripts/make-update-bg.py')), true);
t('"מה חדש" על קו המסגרת', has('styles.notesTab'), true);
t('ה-✓ בעיגול ולא טקסט חשוף', has('styles.noteCheckWrap'), true);
t('כפתור ראשי בצורת גלולה', /primary: \{[^}]*borderRadius: 99/.test(raw), true);
t('סמן הורדה על הכפתור', has('styles.primaryIcon'), true);
t('"אחר כך" בין שני קווים', has('styles.hair'), true);
// הרקע נשאר רקע: אם הוא יתפוס נגיעות, הכפתור שמעליו מפסיק להגיב ואין
// שום דרך לנחש למה.
t('הרקע לא תופס נגיעות',
  /<Image source={BG_SRC}[^>]*pointerEvents="none"/.test(raw), true);

// ── 6. מתי מופיע "אחר כך" ────────────────────────────────────────────────
//
// דוד: "אני לא עומד לעשות כל פעם 'בסדר, לא לעדכן עכשיו'". ההחלטה אינה
// בקוד הזה אלא בשרת: ‎min‎ היא הגרסה שמתחתיה האפליקציה לא עובדת, ואז אין
// כפתור שני בכלל; ‎latest‎ היא המומלצת, ואז יש "אחר כך" עם שתיקה של 12
// שעות. הבדיקה כאן היא שהמסך מכבד את ‎forced‎ ולא מחליט בעצמו.
const dlg = fs.readFileSync(path.join(root, 'src/components/UpdateDialog.js'), 'utf8');
console.log('\n6. מי מחליט אם מותר לדחות');
t('"אחר כך" נעלם כשהעדכון מחויב', /forced \? null/.test(raw), true);
t('גם סגירה בכפתור חזור חסומה', has('if (!forced && !busy) onClose(true)'), true);
t('המחויבות נקבעת מול min של השרת',
  /cmpVersion\(APP_VERSION, v\.min\) < 0/.test(dlg), true);
t('ההמלצה נקבעת מול latest של השרת',
  /cmpVersion\(APP_VERSION, v\.latest\) < 0/.test(dlg), true);
t('שתיקה אחרי "אחר כך" רק כשזה לא מחויב',
  /if \(!forced && \(await isSnoozed\(v\.latest, laterHours\(v\)\)\)\) return;/.test(dlg), true);
// שני המתגים שדוד ביקש: לכפות עדכון בלי לגעת ב-min, ולקבוע כמה זמן
// "אחר כך" שותק. בלי שניהם הוא נשאר עם החלטה שמקובעת בקוד המותקן.
t('השרת יכול לכפות בלי min', /isOn\(v\.force\) \|\|/.test(dlg), true);
t('"true" כמחרוזת נחשב כן', /toLowerCase\(\) === 'true'/.test(dlg), true);
t('ברירת המחדל נשארת 12 שעות', /: 12;/.test(dlg), true);
t('0 מהשרת = לשאול שוב מיד', has('if (!(hours > 0)) return false;'), true);

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
