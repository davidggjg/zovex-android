#!/usr/bin/env node
/**
 * test-seek-bar — [SEEK_WITHOUT_DURATION] סרגל ההתקדמות בנגן הנייטיבי.
 *
 * דוד: "סרט רגיל mp4 במקור פתאום עושה לי בעיות, אני מעביר קצת וחוזר לי
 * לאפס".
 *
 * החישוב היה f * (dur || 0), וכשהאורך אינו ידוע dur הוא 0 — ולכן כל
 * מיקום אצבע נתן 0. כאן מריצים את החישוב עצמו על הערכים שמגיעים מהשטח.
 *
 *     node scripts/test-seek-bar.js
 */
const fs = require('fs');
const path = require('path');
const babel = require('@babel/core');
const Module = require('module');

const root = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '\n      ' + extra : '')); }
};
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
// בלי הערות: שתי הבדיקות למטה שואלות "האם קוד **חי** עדיין עושה את זה",
// וההסבר שמעל התיקון מצטט בכוונה את השורה הישנה — ציטוט אינו שימוש.
const code = f => read(f)
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

function loadEsm(rel) {
  const f = path.join(root, rel);
  const out = babel.transformSync(fs.readFileSync(f, 'utf8'), {
    configFile: false, babelrc: false, filename: f,
    presets: [[require.resolve('@babel/preset-env'),
               {targets: {node: 'current'}, modules: 'commonjs'}]],
  }).code;
  const m = new Module(f, null);
  m.filename = f; m.paths = Module._nodeModulePaths(path.dirname(f));
  m._compile(out, f);
  return m.exports;
}

const {seekTargetFor} = loadEsm('src/utils/seekBar.js');

console.log('\n1. בלי אורך — אין דילוג, ובפירוש לא דילוג לאפס');
// זה הבאג עצמו: ארבע נגיעות שונות על הפס, כולן החזירו 0.
for (const x of [0, 1, 150, 299, 300]) {
  t(`אצבע ב-${x}px על פס 300px, אורך 0 → null`,
    seekTargetFor(x, 300, 0) === null,
    'קיבלנו ' + JSON.stringify(seekTargetFor(x, 300, 0)));
}
t('אורך undefined → null', seekTargetFor(150, 300, undefined) === null);
t('אורך null → null', seekTargetFor(150, 300, null) === null);
t('אורך NaN → null', seekTargetFor(150, 300, NaN) === null);
t('אורך שלילי → null', seekTargetFor(150, 300, -1) === null);
t('אורך Infinity אינו נחשב ידוע לצורך חישוב יחסי',
  Number.isFinite(seekTargetFor(150, 300, Infinity)) === false);
// ההבחנה שעליה הכול עומד: null אינו 0.
t('null אינו 0 — "אל תדלג" ולא "דלג להתחלה"',
  seekTargetFor(150, 300, 0) !== 0);

console.log('\n2. עם אורך — החישוב עצמו נכון');
t('אמצע הפס = חצי הסרט', seekTargetFor(150, 300, 3600) === 1800);
t('תחילת הפס = 0', seekTargetFor(0, 300, 3600) === 0);
t('סוף הפס = שתי שניות לפני הסוף [SEEK_NEVER_TO_THE_END]', seekTargetFor(300, 300, 3600) === 3598);
t('רבע', seekTargetFor(75, 300, 3600) === 900);
t('מעבר לקצה הימני נחתך לפני הסוף', seekTargetFor(400, 300, 3600) === 3598);
t('מיקום שלילי נחתך ל-0', seekTargetFor(-20, 300, 3600) === 0);
t('רוחב פס 0 לא מחלק באפס', Number.isFinite(seekTargetFor(10, 0, 3600)));
t('locationX לא מספרי הוא null, לא קפיצה להתחלה [SEEK_FINITE_ONLY]',
  seekTargetFor(undefined, 300, 3600) === null);
t('אורך אינסופי הוא null', seekTargetFor(150, 300, Infinity) === null);

console.log('\n3. הנגן באמת משתמש בזה, ולא בחישוב הישן');
const np = read('src/components/NativePlayer.js');
t('מייבא את החישוב', /import \{seekTargetFor\} from '\.\.\/utils\/seekBar'/.test(np));
t('החישוב הישן נמחק מכל שלושת המטפלים',
  !/f \* \(durRef\.current \|\| 0\)/.test(code('src/components/NativePlayer.js')),
  'נשאר שימוש חי ב-f * (durRef.current || 0)');
t('שלושת המטפלים קוראים לחישוב',
  (np.match(/const at = dragTarget\(e\);/g) || []).length === 3);
t('ילדי הפס לא תופסים מגע', /<View pointerEvents="none"\s*\n\s*style=\{\[styles\.track,/.test(np));

// [DRAG_MEASURED_FROM_THE_BAR] מריצים את המטפלים האמיתיים מול מה
// שאנדרואיד באמת שולח: locationX נמדד מהרכיב שמתחת לאצבע באותו רגע.
{
  const a = np.indexOf('const barLeftRef = useRef(0);');
  const b = np.indexOf(').current;', np.indexOf('PanResponder.create({', a));
  const drag = path => {
    const st = {seek: null, pos: []};
    const ref = v => ({current: v});
    const h = new Function('useRef', 'PanResponder', 'seekTargetFor', 'barWRef', 'durRef',
      'dragging', 'setScrub', 'previewRef', 'setPos', 'seekTo', 'poke', 'posRef',
      np.slice(a, b) + ').current; return pan;')(
      ref, {create: x => x}, seekTargetFor, ref(300), ref(3600), ref(false),
      () => {}, ref(null), v => st.pos.push(v), v => { st.seek = v; }, () => {}, ref(0));
    // הפס מתחיל ב-18. [x במסך, הקצה השמאלי של הרכיב שמתחת לאצבע]
    const ev = ([x, left]) => ({nativeEvent: {pageX: x, locationX: x - left}});
    h.onPanResponderGrant(ev(path[0]));
    path.slice(1).forEach(q => h.onPanResponderMove(ev(q)));
    h.onPanResponderRelease(ev(path[path.length - 1]));
    return st;
  };
  t('גרירה קדימה כשהנקודה מתחת לאצבע נוחתת איפה ששחררו',
    drag([[48, 18], [120, 112], [168, 158]]).seek === 1800);
  t('אצבע שגלשה אל הטקסט שמתחת לפס לא משנה את היעד',
    drag([[48, 18], [168, 140]]).seek === 1800);
  t('גרירה קדימה לעולם לא מראה מיקום אחורה בדרך',
    drag([[48, 18], [90, 82], [120, 112], [168, 158]]).pos.every((v, i, l) => !i || v >= l[i - 1]));
  t('הקשה בודדת על הפס עדיין מדלגת לשם', drag([[93, 18]]).seek === 900);
}
t('וכולם יוצאים על null', (np.match(/if \(at == null\) return;/g) || []).length === 3);
t('המחווה לא נתפסת בלי אורך — גם הקשה בודדת אינה דילוג',
  /onStartShouldSetPanResponder: \(\) => durRef\.current > 0/.test(np) &&
  /onMoveShouldSetPanResponder: \(\) => durRef\.current > 0/.test(np));
t('הפס עומם כשאין לאן לגרור',
  /!\(dur > 0\) && styles\.progwrapOff/.test(np) && /progwrapOff: \{opacity/.test(np));

console.log('\n4. [ZV_PLAYER_CORE] אין מנוע WebView');
const ps = read('src/screens/PlayerScreen.js');
t('אין doSeek/usableDur ב-HTML', !/usableDur|doSeek/.test(ps));

console.log('\n5. [PLAYER_DIAG] החלונית נדלקת בטלפון, ולא כתובה קשיח');
t('debug כבר אינו false קשיח',
  !/debug=\{false\}/.test(code('src/screens/PlayerScreen.js')));
t('הנגן בטלפון מקבל את ההגדרה', /debug=\{diagOn\}/.test(ps));
t('וגם בטלוויזיה', (ps.match(/debug=\{diagOn\}/g) || []).length >= 2);
t('ההגדרה נקראת מהאחסון', /getPlayerDiag\(\)\.then\(setDiagOn\)/.test(ps));
const st = read('src/screens/SettingsScreen.js');
t('ויש מתג בהגדרות', /setPlayerDiag\(v\)/.test(st) && /אבחון הנגן/.test(st));
t('כבוי כברירת מחדל',
  /getPlayerDiag[\s\S]{0,400}?getItem\(KEY\)\) === '1'/.test(read('src/utils/playerDiag.js')));
t('כל שורת אבחון נושאת חותמת זמן',
  /\+\$\{dt\}ש \$\{line\}/.test(np), 'בלי זמן אי אפשר לדעת איפה נבלעו השניות');
t('ורגע הפתיחה נרשם', /note\(`נפתח · אורך/.test(np));

console.log('\n6. [ZV_PLAYER_CORE] אין שעוני JS');
t('אין VOD_WAIT_MS/LIVE_WAIT_MS', !/VOD_WAIT_MS|LIVE_WAIT_MS/.test(np));
t('התאוששות בנייטיב בלבד', /No JS watchdog/.test(np));

console.log(`\n${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail ? 1 : 0);
