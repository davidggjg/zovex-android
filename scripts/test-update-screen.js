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
// שתי הפונקציות יושבות לפני הרכיב; כל מה שמהרכיב והלאה הוא JSX.
src = src.slice(0, src.indexOf('export default function UpdateScreen'));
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

console.log('\n5. העיצוב — הפיקסלים של התמונה של דוד, בשכבות');
// דוד: "בדיוק כמו בתמונה, בלי לשנות שום תזוזה של כפתור או עיצוב של
// משהו". לכן כל מה שרואים במסך הוא התמונה עצמה, חתוכה לשכבות — ושום
// שכבה לא מצוירת מחדש בקוד. הבדיקות שומרות שהשכבות קיימות ובשימוש,
// ושמה שנמחק מהתמונה באמת נכתב מחדש מנתוני השרת.
const LAYERS = ['update-bg-top.webp', 'update-bg-mid.webp', 'update-bg-bot.webp',
  'update-content.webp', 'update-btn.webp', 'update-btn-label.webp',
  'update-later.webp', 'update-check.webp'];
for (const L of LAYERS) {
  t(`השכבה ${L} בשימוש`, has(`require('../../assets/${L}')`), true);
  t(`השכבה ${L} קיימת`, fs.existsSync(path.join(root, 'assets', L)), true);
}
t('המקור נשמר בריפו', fs.existsSync(path.join(root, 'design/update-design.jpg')), true);
t('אפשר לייצר את השכבות מחדש',
  fs.existsSync(path.join(root, 'scripts/make-update-screen.py')), true);
// הלוח והרקע של הגרסה הקודמת הוחלפו — אסור שיישארו מאחור כמשקל מת.
for (const old of ['assets/update-panel.webp', 'assets/update-bg.jpg']) {
  t(`${old} הישן הוסר`, fs.existsSync(path.join(root, old)), false);
}
t('הרקע לא תופס נגיעות', /source={BG_TOP}[^>]*pointerEvents="none"/.test(raw), true);
t('התוכן לא תופס נגיעות', /source={CONTENT_SRC}[^>]*pointerEvents="none"/.test(raw), true);

// הקואורדינטות נמדדו על התמונה. הסקריפט חותך לפיהן, והמסך מציב לפיהן —
// אם אחד ישתנה בלי השני, שכבה תנחת במקום אחר מהחור שלה.
const gen = fs.readFileSync(path.join(root, 'scripts/make-update-screen.py'), 'utf8');
t('מידות התמונה זהות', /DESIGN_W = 1086;/.test(raw) && /DESIGN_H = 1448;/.test(raw) &&
  /DESIGN_W, DESIGN_H = 1086, 1448/.test(gen), true);
t('חיתוך הרקע זהה', /BG_CUT_TOP = 520;/.test(raw) && /BG_CUT_BOT = 1150;/.test(raw) &&
  /BG_CUT_TOP, BG_CUT_BOT = 520, 1150/.test(gen), true);
t('גובה שכבת התוכן זהה', /CONTENT = \{x: 0, y: 0, w: 1086, h: 1250\}/.test(raw) &&
  /CONTENT_BOT = 1250/.test(gen), true);
t('מיקום הכפתור זהה', /BTN = \{x: 136, y: 1186, w: 815, h: 156\}/.test(raw) &&
  /\[1186:1342, 136:951\]/.test(gen), true);
t('מיקום הכיתוב זהה', /BTN_LABEL = \{x: 392, y: 1232, w: 388, h: 70\}/.test(raw) &&
  /\[1232:1302, 392:780\]/.test(gen), true);
t('מיקום "אחר כך" זהה', /LATER = \{x: 250, y: 1340, w: 574, h: 66\}/.test(raw) &&
  /\[1340:1406, 250:824\]/.test(gen), true);

// מה שנמחק מהתמונה חייב להיכתב מחדש — ומנתוני השרת, לא מהקוד.
t('מספר הגרסה מהשרת', has('info.latest ? ltr(info.latest)'), true);
t('הגודל מהשרת', has("ltr(mb(bytes.total) + ' MB')"), true);
t('בלי גודל מהשרת — נמדד מהקובץ עצמו', has("method: 'HEAD'"), true);
t('שורות "מה חדש" מהשרת', has('splitNotes(info.notes)') && has('notes.length ? notes :'), true);
t('פסקת ההסבר אפשר להחליף מהשרת', has('info.sub'), true);
t('פסקת ההסבר כתובה נכון', has('העדכון מתקין מעל הגרסה'), true);
// השרת לא תמיד מחזיר תיאור. מסגרת "מה חדש" מצוירת בתמונה וקיימת תמיד,
// ולכן בלי שורת ברירת מחדל נשארת קופסה ריקה שנראית כמו תקלה.
t('גם בלי תיאור מהשרת יש שורה', has('גרסה חדשה זמינה להתקנה.'), true);
t('UpdateDialog מעביר את הפסקה מהשרת', /sub: v\.sub \|\| v\.subtitle \|\| ''/.test(
  fs.readFileSync(path.join(root, 'src/components/UpdateDialog.js'), 'utf8')), true);

// הגופן ארוז עם האפליקציה, כדי שהטקסט ייראה זהה בכל מכשיר.
for (const f of ['Regular', 'Medium', 'Bold']) {
  t(`הגופן ${f} ארוז`, fs.existsSync(path.join(root,
    `android/app/src/main/assets/fonts/ZovexUpd-${f}.ttf`)), true);
}
t('רישיון הגופן ארוז איתו', fs.existsSync(path.join(root,
  'android/app/src/main/assets/fonts/OFL-OpenSans.txt')), true);
t('הטקסט לא גדל עם הגדרת הגופן של המערכת', !/<Text(?![^>]*allowFontScaling=\{false\})/.test(raw), true);

// הכפתורים הם רכיבים אמיתיים שאפשר ללחוץ עליהם — הציור שלהם מהתמונה.
t('הכפתור הוא TvFocusable', /<TvFocusable[\s\S]{0,400}?onPress={onPrimary}/.test(raw), true);
t('הכיתוב המקורי במצב הרגיל', has("const showLabelArt = mode === 'start';"), true);
t('בזמן הורדה ההתקדמות נכנסת לתוך המסגרת', has('busy ? ('), true);

console.log('\n5ב. הגוש לא נשבר בשום מסך');
// layoutFor טהורה. מריצים אותה על מסכים אמיתיים ובודקים שהעיצוב נשאר
// גוש שלם: ברוחב התמונה, לא חותך את המסך, ולא נכנס מתחת לשורת הסטטוס.
{
  const lsrc = raw.slice(raw.indexOf('export const DESIGN_W'), raw.indexOf('const mb = n =>'))
    .replace(/^const \w+ = require\([^)]*\);$/gm, '');
  const lout = babel.transformSync(lsrc, {
    configFile: false, babelrc: false, filename: f,
    presets: [[require.resolve('@babel/preset-env'), {targets: {node: 'current'}, modules: 'commonjs'}]],
  }).code;
  const lm = new Module(f + '#layout', null);
  lm._compile(lout, f + '#layout');
  const {layoutFor} = lm.exports;
  for (const [name, w, h, inset] of [
    ['טלפון 20:9', 411.4, 914.3, 24], ['טלפון 16:9', 411.4, 731.4, 24],
    ['טלפון קטן', 360, 640, 24], ['טאבלט', 800, 1280, 24], ['טלוויזיה', 960, 540, 27],
  ]) {
    const L = layoutFor(w, h, inset);
    const top = L.oy + 16 * L.k, bot = L.oy + 1398 * L.k;
    t(`${name}: לא מתחת לשורת הסטטוס`, top >= inset, true);
    t(`${name}: לא יוצא מהמסך למטה`, bot <= h, true);
    t(`${name}: לא רחב מהמסך`, 1086 * L.k <= w + 0.01, true);
  }
  const P = layoutFor(411.4, 914.3, 24);
  t('בטלפון: ברוחב מלא, בדיוק כמו התמונה', Math.abs(P.k - 411.4 / 1086) < 1e-9, true);
  t('בטלפון: הרקע נמתח, לא נחתך', P.cover === false && P.midH > 0, true);
}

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
