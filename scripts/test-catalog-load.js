#!/usr/bin/env node
/**
 * test-catalog-load — הקטלוג נמשך פעם אחת, גם כששתי קריאות יוצאות יחד.
 *
 * דווח: מחובר עם גוגל אין תכנים, מנותק יש. השרת נבדק ישירות והחזיר 200
 * זהה עם x-user-id ובלעדיו — כלומר הכשל היה אצלנו.
 *
 * הסיבה: הקטלוג שוקל כ-18MB, והמטמון מונע משיכה חוזרת אבל לא שתי משיכות
 * **במקביל**. מסך הבית טוען בעקבות ‎user‎, והמשתמש השמור נקרא מהאחסון רק
 * אחרי הרינדור הראשון — ולכן למשתמש מחובר הטעינה יצאה פעמיים בהפרש
 * מילישניות. מנותק אין משתמש שמור, ולכן יש טעינה אחת, ולכן זה "עבד".
 *
 * הבדיקה כאן מריצה בדיוק את הרצף הזה ומוודאת ששתי הקריאות מצטרפות לבקשה
 * אחת. בלי זה אין דרך לדעת שהבאג לא חזר — על מכשיר חזק הוא לא מורגש בכלל.
 *
 *     node scripts/test-catalog-load.js
 */
const babel = require('@babel/core');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const root = path.resolve(__dirname, '..');
const f = path.join(root, 'src/api/movies.js');
let src = fs.readFileSync(f, 'utf8').replace(/^import .*?;\n/gm, '');
const out = babel.transformSync(src, {
  configFile: false, babelrc: false, filename: f,
  presets: [[require.resolve('@babel/preset-env'), {targets: {node: 'current'}, modules: 'commonjs'}]],
}).code;
const m = new Module(f, null);
m.filename = f; m.paths = Module._nodeModulePaths(path.dirname(f));
global.getLanguage = () => 'he';
m._compile(out, f);
const api = m.exports;

let pass = 0, fail = 0;
const t = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log(`  ✗ ${name}\n      התקבל  ${a}\n      ציפינו ${b}`); }
};

// רשת מדומה: סופרת פניות, ועונה רק כשאומרים לה — כדי שאפשר יהיה להחזיק
// שתי קריאות "באוויר" בו-זמנית, בדיוק כמו במכשיר.
let hits = [], release = [];
const body = [{id: 'a', title: 'A', thumbnail_url: '/x.png'}];
global.fetch = url => {
  hits.push(String(url));
  return new Promise(res => release.push(() => res({
    ok: true, status: 200,
    headers: {get: k => (k === 'x-content-version' ? '7' : null)},
    json: async () => body,
  })));
};
const flush = async () => { release.splice(0).forEach(f => f()); await new Promise(r => setImmediate(r)); };
const reset = () => { hits = []; release = []; api.clearCache(); };

(async () => {
  console.log('\n1. הרצף שגרם לבאג: טעינה כאורח ואז כמחובר');
  reset();
  // מסך הבית: רינדור ראשון (user=null), ומיד אחריו המשתמש מהאחסון.
  const guest = api.fetchMovies();
  const member = api.fetchMovies();
  t('יצאה בקשת רשת אחת, לא שתיים', hits.length, 1);
  await flush();
  const [a, b] = [await guest, await member];
  t('שני הקוראים קיבלו תוכן', [a.length, b.length], [1, 1]);
  t('ואותו אובייקט בדיוק', a === b, true);

  console.log('\n2. אותו דבר למשיכה המהירה');
  reset();
  const f1 = api.fetchMoviesFast(), f2 = api.fetchMoviesFast();
  t('בקשה אחת', hits.length, 1);
  await flush(); await f1; await f2;

  console.log('\n3. אחרי שהבקשה חזרה אפשר למשוך שוב');
  reset();
  const p = api.fetchMovies(); await flush(); await p;
  t('המטמון עונה בלי רשת', (api.fetchMovies(), hits.length), 1);
  api.clearCache();
  const p2 = api.fetchMovies();
  t('ריענון יזום כן פונה לרשת', hits.length, 2);
  await flush(); await p2;

  console.log('\n4. המיפוי לא יוצר עותק של הקטלוג');
  // 27,000 פריטים. עותק שני שחי במקביל לראשון הוא שיא זיכרון מיותר,
  // וזה בדיוק מה שמפיל קופסת טלוויזיה ישנה.
  reset();
  const src = [{id: 'a', thumbnail_url: '/p.png'}, {id: 'b', thumbnail_url: 'https://x/p.png'}];
  global.fetch = async () => ({
    ok: true, status: 200, headers: {get: () => '7'}, json: async () => src,
  });
  const got = await api.fetchMovies();
  t('אותו מערך, לא חדש', got === src, true);
  t('אותם אובייקטים', got[0] === src[0], true);
  t('ונתיב יחסי הפך לכתובת מלאה',
    got[0].thumbnail_url, 'https://zovex.duckdns.org/p.png');
  t('וכתובת מלאה לא נגעו בה', got[1].thumbnail_url, 'https://x/p.png');

  console.log('\n5. כשל נשמר ונגיש למסך הריק');
  reset();
  global.fetch = async () => ({ok: false, status: 503});
  const empty = await api.fetchMovies();
  t('מחזיר רשימה ריקה ולא זורק', empty, []);
  t('והסיבה נשמרה', api.lastLoadError(), 'HTTP 503');

  console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
  process.exit(fail === 0 ? 0 : 1);
})();
