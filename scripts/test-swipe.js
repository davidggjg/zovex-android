#!/usr/bin/env node
/**
 * test-swipe — ההחלקה בין העמודים לא גוזלת את שורות התוכן.
 *
 * מסך הבית בנוי משורות שגוללות לרוחב. החלקה חופשית בכל מקום במסך הייתה
 * גוזלת להן את התנועה — המשתמש מגלגל סרטים בשורה ומוצא את עצמו בעמוד אחר.
 * לכן התנועה נתפסת רק כשהיא מתחילה בשוליים.
 *
 * הבדיקה כאן היא על ההחלטה עצמה, כי היא מה שקל לשבור בלי לשים לב: די
 * בלהרחיב את אזור השוליים או להוריד את יחס הרוחב/גובה, והגלילה האופקית
 * מפסיקה לעבוד בלי ששום דבר אחר ישתנה.
 *
 *     node scripts/test-swipe.js
 */
const babel = require('@babel/core');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const root = path.resolve(__dirname, '..');
const f = path.join(root, 'src/components/EdgeSwipe.js');
let src = fs.readFileSync(f, 'utf8');
src = src.slice(0, src.indexOf('export default function EdgeSwipe'));
src = src.replace(/^import .*?;\n/gm, '');
const out = babel.transformSync(src, {
  configFile: false, babelrc: false, filename: f,
  presets: [[require.resolve('@babel/preset-env'), {targets: {node: 'current'}, modules: 'commonjs'}]],
}).code;
const m = new Module(f, null);
m.filename = f; m.paths = Module._nodeModulePaths(path.dirname(f));
m._compile(out, f);
const {isPageSwipe, swipeDirection, EDGE, MIN_SWIPE} = m.exports;

let pass = 0, fail = 0;
const t = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log(`  ✗ ${name}\n      התקבל ${JSON.stringify(got)} ציפינו ${JSON.stringify(want)}`); }
};
const W = 390;
const sw = (x0, dx, dy = 0) => isPageSwipe({x0, dx, dy, width: W});

console.log('\n1. החלקה מהשוליים נתפסת');
t('מהשוליים השמאליים ימינה', sw(8, 90), true);
t('מהשוליים הימניים שמאלה', sw(W - 8, -90), true);
t('בדיוק על הקצה של האזור', sw(EDGE, 90), true);

console.log('\n2. מה שאסור לגזול');
// זה הלב: אצבע באמצע המסך שייכת לשורת הסרטים שמתחתיה.
t('גרירה באמצע המסך — שייכת לשורה', sw(W / 2, 200), false);
t('ממש מחוץ לאזור השוליים', sw(EDGE + 1, 200), false);
t('גלילה אנכית מהשוליים', sw(8, 10, 120), false);
t('אלכסון שהוא בעיקר אנכי', sw(8, 40, 40), false);
t('רעד קטן', sw(8, 9), false);

console.log('\n3. כיוון');
// דוד: "עשית את המעבר בין הפאנלים בצורה הפוכה". הסרגל מסודר מימין
// לשמאל, ולכן העמוד הבא יושב משמאל — ומושכים אותו פנימה בגרירה ימינה,
// כמו דף בספר בעברית.
t('גרירה ימינה → הבא', swipeDirection(MIN_SWIPE), 1);
t('גרירה שמאלה → הקודם', swipeDirection(-MIN_SWIPE), -1);
t('קצר מדי → כלום', swipeDirection(MIN_SWIPE - 1), 0);
t('קצר מדי לצד השני → כלום', swipeDirection(-MIN_SWIPE + 1), 0);

console.log('\n4. אזור השוליים נשאר צר');
// אזור רחב מדי הופך חלק מהשורה ללא-גליל. 40dp הוא הגבול הסביר.
t('אזור השוליים ≤ 40dp', EDGE <= 40, true);
t('ו-90% מרוחב המסך נשאר לשורות', (W - 2 * EDGE) / W > 0.8, true);

console.log('\n5. מי מקבל את האצבע קודם');
// דוד: "אם אני מחליק ימינה על המרובע של 'מה עלה עכשיו' זה מעיף אותי
// בכלל לצד השני — זה אמור להעביר אותי בין הפריטים של המרובע".
//
// הסיבה הייתה שלב ה-capture: ‎onMoveShouldSetPanResponderCapture‎ נשאל
// **לפני** הילדים, ולכן העטיפה גזלה כל גרירה אופקית — גם זו שהתחילה על
// הבאנר שיש לו PanResponder משלו, וגם זו שעל שורה אופקית. בשלב ה-bubble
// הילד נשאל ראשון, והעטיפה מקבלת רק מה שאף אחד לא רצה.
const edge = fs.readFileSync(path.join(root, 'src/components/EdgeSwipe.js'), 'utf8');
t('ברירת המחדל היא bubble',
  /capture = false/.test(edge)
  && /onMoveShouldSetPanResponderCapture: capture \? claim : \(\) => false/.test(edge)
  && /onMoveShouldSetPanResponder: claim/.test(edge), true);
// תנאי אחר ל-capture היה גוזל לשורות את ההחלקה בדיוק כמו קודם.
t('גם ב-capture נתפסת רק החלקה מהקצה',
  /const claim = \(_e, g\) =>[\s\S]{0,160}isPageSwipe\(/.test(edge), true);
t('נגיעה בלי תנועה לא נתבעת בכלל',
  /onStartShouldSetPanResponder: \(\) => false/.test(edge), true);

console.log('\n6. העמוד נגרר עם האצבע');
// דוד: "שממש יראה שעוברים בין פאנל לפאנל, ולא יזוז אחרי כמה מאיות
// השנייה אלא שממש יזוז עם האצבע".
const home6 = fs.readFileSync(path.join(root, 'src/screens/HomeScreen.js'), 'utf8');
t('המרחק מדווח בכל פריים, לא רק בסוף',
  /onPanResponderMove: \(_e, g\) => \{ if \(onMove\) onMove\(g\.dx\); \}/.test(edge)
  && /onMove=\{onDragMove\}/.test(home6), true);
t('מחווה שבוטלה מחזירה את העמוד',
  /onPanResponderTerminate: \(\) => \{ if \(onCancel\) onCancel\(\); \}/.test(edge)
  && /onCancel=\{\(\) => settleDrag\(false\)\}/.test(home6), true);
t('העמוד צמוד לאצבע',
  /dragX\.setValue\(d\.startX \+ x\)/.test(home6), true);
t('המצב מתחלף רק כשהתנועה הגיעה ליעד',
  /\}\)\.start\(\(\) => \{\s*\n\s*if \(commit\) goPage\(d\.dir\);/.test(home6),
  true);
t('מי שזז מצויר מעל, והסרגל נשאר מעל הכל',
  /zIndex: 200, transform: \[\{translateX: dragX\}\]/.test(home6)
  && /bottomNavWrap: \{[\s\S]{0,200}zIndex: 999/.test(home6), true);
t('שלוש השכבות נבנות גם כתצוגה מקדימה',
  /drag\.key === 'profile'/.test(home6)
  && /drag\.key === 'support'/.test(home6)
  && /drag\.key === 'search'/.test(home6), true);
t('המקלדת לא קופצת באמצע גרירה',
  /autoFocus=\{showSearchScreen\}/.test(home6)
  && /phoneSearchRef\.current\?\.focus\(\)/.test(home6), true);

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
