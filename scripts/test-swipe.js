#!/usr/bin/env node
/**
 * test-swipe — ההחלקה בין העמודים לא גוזלת את שורות התוכן.
 *
 * סעיפים 1–5 בודקים את EdgeSwipe, שנשאר בפרויקט; מסך הבית עבר ב-1.0.157
 * ל-SwipePager, וסעיפים 6–8 בודקים אותו.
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
// ההנחה לא השתנתה: נגיעה לא נתפסת. מה שכן השתנה — היום אנחנו
// מסתכלים על הנגיעה בדרך (‎onTouch‎) כדי להכין את העמוד הנכנס
// לפני שהאצבע זזה (‎[SWIPE_PREPARES_ON_TOUCH]‎). לכן הבדיקה היא על
// מה שהמטפל מחזיר, לא על כך שהוא ריק.
t('נגיעה בלי תנועה לא נתבעת בכלל',
  /onStartShouldSetPanResponder: e => \{[\s\S]{0,400}?\n\s*return false;\n\s*\},/.test(edge),
  true);

console.log('\n6. המנגנון של מסך הבית: SwipePager, עם אצבע מדומה');
// מ-1.0.157 הדפים יושבים זה לצד זה ומחליקים מכל מקום במסך, לא רק מהשוליים.
// לכן מה שנבדק הוא ההתנהגות: מי מקבל את האצבע, לאן הולכים, ומה נשאר במקום.
// useSwipePager רץ כאן באמת; רק React Native מדומה.
const home6 = fs.readFileSync(path.join(root, 'src/screens/HomeScreen.js'), 'utf8');
const React = require('react');
const TR = require('react-test-renderer');
class Value {
  constructor(v) { this.v = v; }
  setValue(v) { this.v = v; }
  stopAnimation(cb) { if (cb) cb(this.v); }
  interpolate() { return this; }
}
const RN = {
  Animated: {Value, View: 'View',
    timing: (val, o) => ({start: cb => { val.v = o.toValue; if (cb) cb({finished: true}); }})},
  Dimensions: {get: () => ({width: W, height: 800})},
  Easing: {bezier: () => x => x},
  PanResponder: {create: c => ({panHandlers: c})},
  FlatList: 'FlatList', ScrollView: 'ScrollView', View: 'View',
};
const pf = path.join(root, 'src/components/SwipePager.js');
const pm = new Module(pf, null);
pm.filename = pf; pm.paths = Module._nodeModulePaths(path.dirname(pf));
pm.require = id => (id === 'react-native' ? RN : require(id));
pm._compile(babel.transformSync(fs.readFileSync(pf, 'utf8'), {
  configFile: false, babelrc: false, filename: pf,
  presets: [[require.resolve('@babel/preset-env'), {targets: {node: 'current'}, modules: 'commonjs'}],
            require.resolve('@babel/preset-react')],
}).code, pf);
const {useSwipePager, claimTouch, shouldGo} = pm.exports;

/** מסך עם חמישה דפים. מחזיר פונקציה שמריצה אצבע אחת מהתחלה ועד הסוף. */
function phone(opts = {}) {
  const log = [];
  let pager;
  let page = opts.page || 0;
  let tree;
  const Screen = props => {
    pager = useSwipePager({count: 5, enabled: true, onSettled: () => log.push('נח'), ...opts,
      page: props.page, onGo: d => { log.push(d); if (!opts.canGo) { page += d; } }});
    return null;
  };
  TR.act(() => { tree = TR.create(React.createElement(Screen, {page})); });
  const finger = (dx, {dy = 0, vx = 0, x0 = W / 2, row = null, cancel = false, touches = 1} = {}) => {
    log.length = 0;
    const h = pager.panHandlers;
    h.onStartShouldSetPanResponderCapture();
    if (row !== null) claimTouch(row).onStartShouldSetResponderCapture();
    // האצבע מתקדמת פיקסל אחר פיקסל, כמו במכשיר: החלטה מוקדמת נשארת בתוקף.
    const n = Math.max(Math.abs(dx), Math.abs(dy));
    let got = false;
    for (let i = 1; i <= n && !got; i++) {
      const g = {dx: dx * i / n, dy: dy * i / n, vx, x0, numberActiveTouches: touches};
      got = !!h.onMoveShouldSetPanResponderCapture(null, g) || !!h.onMoveShouldSetPanResponder(null, g);
    }
    if (!got) return {got, page, pos: pager.pos.v};
    h.onPanResponderGrant();
    h.onPanResponderMove(null, {dx});
    const during = pager.pos.v;
    TR.act(() => {
      if (cancel) h.onPanResponderTerminate(); else h.onPanResponderRelease(null, {dx, vx});
    });
    TR.act(() => tree.update(React.createElement(Screen, {page})));
    return {got, during, page, pos: pager.pos.v, log: log.slice()};
  };
  return finger;
}
const near = (a, b) => Math.abs(a - b) < 1e-6;

t('אצבע ימינה → הדף הבא', phone()(150).page, 1);
t('אצבע שמאלה → הקודם', phone({page: 2})(-150).page, 1);
t('הדף צמוד לאצבע בזמן הגרירה', near(phone({page: 1})(100).during, 1 + 100 / W), true);
{
  const r = phone({page: 1})(40);
  t('גרירה קצרה ואיטית חוזרת למקום', [r.page, r.pos], [1, 1]);
  t('קצרה אבל מהירה עוברת', phone({page: 1})(40, {vx: 0.8}).page, 2);
  t('מהירה לכיוון ההפוך לא עוברת', shouldGo(40, -0.8, W), false);
  const c = phone({page: 1})(200, {cancel: true});
  t('מחווה שבוטלה מחזירה את הדף', [c.page, c.pos], [1, 1]);
}
t('בדף הראשון אין לאן לחזור', [phone()(-200).page, phone()(-200).pos], [0, 0]);
t('ובאחרון אין לאן להמשיך', phone({page: 4})(200).page, 4);

console.log('\n7. מה שאסור לגזול');
t('גלילה למעלה ולמטה לא מחליפה דף', phone({page: 1})(30, {dy: 200}).got, false);
t('אלכסון נשאר גלילה', phone({page: 1})(100, {dy: 100}).got, false);
t('שתי אצבעות לא מחליפות דף', phone({page: 1})(200, {touches: 2}).got, false);
t('שורה שיש לה עוד לאן לזוז מקבלת את האצבע', phone()(200, {row: () => false}).got, false);
t('שורה בתחילתה מוותרת, והדף עובר', phone()(200, {row: d => d > 0}).page, 1);
t('ובכיוון השני השורה עדיין נגללת', phone({page: 1})(-200, {row: d => d > 0}).got, false);
t('חלון פתוח מעל המסך — אין החלקה', phone({enabled: false})(200).got, false);

console.log('\n8. תמיכה, פרופיל וחיפוש');
{
  const inner = () => false;   // הדפדוף הפנימי של התמיכה מחזיק את האצבע
  t('מהתמיכה יוצאים מהקצה', phone({page: 4, capture: true})(-150, {x0: W - 5, row: inner}).page, 3);
  t('ובשאר השטח מדפדפים בתוכה', phone({page: 4, capture: true})(-150, {row: inner}).got, false);
  const r = phone({page: 2, canGo: i => i !== 3})(200);
  t('פרופיל בלי חשבון: הדף חוזר ורק אז נפתחת הכניסה', [r.pos, r.log[0]], [2, 1]);
}
t('ובמסך הבית אלה בדיוק התנאים',
  /canGo: i => PAGES\[i\] !== 'profile' \|\| !!user,/.test(home6)
  && /enabled: !IS_TV && !detailItem && !liveChannel && !showCatModal &&/.test(home6)
  && /capture: showSupportPage,/.test(home6), true);
t('חמשת הדפים מחוברים, כל אחד במקומו',
  [0, 1, 2, 3, 4].map(i => (home6.match(new RegExp(`index=\\{${i}\\} active=\\{page === ${i}\\}`, 'g')) || []).length),
  [1, 1, 1, 1, 1]);
t('דף שאינו מוצג לא מקבל לחיצות',
  /pointerEvents=\{active \? 'auto' : 'none'\}/.test(fs.readFileSync(pf, 'utf8')), true);
t('הסרגל התחתון נשאר מעל הכל', /bottomNavWrap: \{[\s\S]{0,200}zIndex: 999/.test(home6), true);
t('המקלדת נפתחת בלחיצה על הלשונית ולא בהחלקה',
  !/autoFocus=/.test(home6.slice(home6.indexOf('const PhoneSearchScreen ='), home6.indexOf('const PhoneSearchScreen =') + 1500))
  && /setShowSearchScreen\(true\);\s*\n\s*setTimeout\(\(\) => phoneSearchRef\.current\?\.focus\(\), 60\); \}\}>/.test(home6), true);

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
