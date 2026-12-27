#!/usr/bin/env node
/**
 * test-update-check — מתי האפליקציה שואלת אם יש גרסה חדשה.
 *
 * דווח: "פתאום לא מעודכן". הבדיקה רצה פעם אחת בלבד, בפתיחת מסך הבית.
 * כאן רץ הרכיב האמיתי מול שעון ורשת מדומים.
 *
 *     node scripts/test-update-check.js
 */
const path = require('path');
const babel = require('@babel/core');
const React = require('react');
const TR = require('react-test-renderer');

let pass = 0, fail = 0;
const t = (name, cond) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name); }
};

let now = 1e12, timers = [], appCbs = [], reply = null, asked = 0, snoozed = false, hold = null;
const clock = {
  Date: {now: () => now},
  setInterval: (f, ms) => { const o = {f, ms, at: now + ms}; timers.push(o); return o; },
  clearInterval: o => { timers = timers.filter(x => x !== o); },
};
const num = v => String(v).split('.').map(Number);
const mocks = {
  react: React,
  'react-native': {AppState: {addEventListener: (_, f) => {
    appCbs.push(f); return {remove: () => { appCbs = appCbs.filter(x => x !== f); }};
  }}},
  '../api/movies': {
    APP_VERSION: '1.0.160',
    cmpVersion: (a, b) => { const x = num(a), y = num(b);
      for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; },
    fetchAppVersion: async () => { asked++; if (hold) await hold; return reply; },
  },
  './UpdateScreen': {__esModule: true, default: () => null,
    isSnoozed: async () => snoozed, snooze: () => { snoozed = true; }},
};
const {code} = babel.transformFileSync(path.join(__dirname, '../src/components/UpdateDialog.js'), {
  configFile: false, babelrc: false,
  presets: [require.resolve('@babel/preset-react')],
  plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
});
const mod = {exports: {}};
new Function('require', 'module', 'exports', 'Date', 'setInterval', 'clearInterval', code)(
  n => mocks[n], mod, mod.exports, clock.Date, clock.setInterval, clock.clearInterval);
const Dialog = mod.exports.default;

const act = TR.act;
const flush = () => act(async () => { for (let i = 0; i < 8; i++) await null; });
const pass_time = async ms => {
  const end = now + ms;
  for (;;) {
    const n = timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0];
    if (!n) break;
    now = n.at; n.at += n.ms;
    await act(async () => { n.f(); });
    await flush();
  }
  now = end;
};
const open = async (r, props = {}) => {
  timers = []; appCbs = []; reply = r; asked = 0; snoozed = false; hold = null;
  let tree;
  await act(async () => { tree = TR.create(React.createElement(Dialog, props)); });
  await flush();
  return tree;
};
const screen = tree => tree.root.findAll(n => n.props && n.props.info)[0];
const NEW = {latest: '1.0.161', min: '1.0.161'}, SOFT = {latest: '1.0.161', min: '1.0.1'},
      SAME = {latest: '1.0.160', min: '1.0.160'};
const MIN = 60 * 1000;

(async () => {
  let tree = await open(NEW);
  t('עדכון מחויב מוצג מיד', !!screen(tree) && screen(tree).props.forced);

  tree = await open(null);
  t('אין רשת בפתיחה: אין מסך', !screen(tree));
  reply = NEW; await pass_time(1.5 * MIN);
  t('הרשת חזרה: המסך מופיע לבד בתוך דקה', !!screen(tree));

  tree = await open(SAME);
  await pass_time(20 * MIN);
  t('מעודכן: לא מציפים את השרת בשאלות', asked === 1);
  reply = NEW; await pass_time(15 * MIN);
  t('יצאה גרסה בזמן שהאפליקציה פתוחה: מוצגת', !!screen(tree));

  tree = await open(SAME);
  now += 3 * 24 * 60 * MIN; reply = NEW;             // ברקע השעונים עומדים
  await act(async () => { appCbs.forEach(f => f('active')); }); await flush();
  t('חזרה לאפליקציה אחרי ימים: מוצגת מיד', !!screen(tree));

  tree = await open(NEW, {active: false});
  await pass_time(60 * MIN);
  t('בזמן צפייה: לא שואלים ולא קופצים', asked === 0 && !screen(tree));
  await act(async () => { tree.update(React.createElement(Dialog, {active: true})); }); await flush();
  t('סיימו לצפות: מוצגת', !!screen(tree));

  tree = await open(SAME);
  let go; hold = new Promise(r => { go = r; }); reply = NEW; now += 40 * MIN;
  await act(async () => { appCbs.forEach(f => f('active')); });
  await act(async () => { tree.update(React.createElement(Dialog, {active: false})); });
  go(); hold = null; await flush();
  t('התשובה הגיעה אחרי שהתחילו לצפות: לא קופץ', !screen(tree));
  await act(async () => { tree.update(React.createElement(Dialog, {active: true})); }); await flush();
  t('  וכשחוזרים לבית: מוצגת', !!screen(tree));

  tree = await open(SOFT);
  await act(async () => { screen(tree).props.onClose(false); });
  await pass_time(120 * MIN);
  t('עדכון רשות שנסגר לא חוזר באותה הפעלה', !screen(tree) && asked > 1);

  console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
  process.exit(fail === 0 ? 0 : 1);
})();
