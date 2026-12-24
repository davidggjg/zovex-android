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

  // ── 6. קטלוג חלקי מתתקן בעצמו  [FULL_CATALOG_RETRIES] ──────────
  //
  // דוד: "פעם אחת רק חלק מהקטלוג נטען ופעם אחת כולו".
  //
  // שלב 1 מצייר 800 פריטים ולא כותב למטמון; לכן כששלב 2 נכשל,
  // ‎fetchMovies‎ מחזירה ‎[]‎ — וזה בדיוק הרגע שבו הקטלוג נתקע חלקי.
  // שתי הבדיקות הראשונות מריצות את המצב הזה באמת.
  console.log('\n6. קטלוג חלקי מתתקן בעצמו');
  reset();
  global.fetch = async u => (String(u).includes('limit=800')
    ? {ok: true, status: 200, headers: {get: () => '7'},
       json: async () => [{id: 'a'}]}
    : {ok: false, status: 503});
  const fast6 = await api.fetchMoviesFast();
  t('שלב 1 הצליח', fast6.length, 1);
  t('ושלב 2 שנכשל מחזיר ריק — זה הקטלוג החלקי',
    (await api.fetchMovies()).length, 0);
  // וזו הסיבה שהסקר של כל דקה לא תיקן את זה לבד: אין גרסה שמורה.
  t('ואין גרסת תוכן שמורה, ולכן הסנכרון לא מרגיש בכלום',
    [api.getCachedVersion(), await api.isCatalogStale()], [null, false]);

  // הנסיון החוזר עצמו: אחרי כשל, משיכה נוספת אכן פונה לרשת
  // שוב (אין מטמון של כשל, ו-‎once‎ משחררת את המפתח ב-‎finally‎) —
  // ולכן הנסיון השני יכול להצליח.
  let hits6 = 0;
  global.fetch = async () => {
    hits6++;
    if (hits6 === 1) return {ok: false, status: 503};
    return {ok: true, status: 200, headers: {get: () => '9'},
            json: async () => [{id: 'a'}, {id: 'b'}, {id: 'c'}]};
  };
  reset();
  const try1 = await api.fetchMovies();
  const try2 = await api.fetchMovies();
  t('נסיון ראשון נכשל, השני השלים את הכל',
    [try1.length, try2.length], [0, 3]);
  t('והגרסה נשמרה, אז מכאן הסנכרון עובד', api.getCachedVersion(), 9);

  // ומה שמפעיל את הנסיון החוזר במסך עצמו.
  const home = fs.readFileSync(path.join(root, 'src/screens/HomeScreen.js'), 'utf8');
  t('שלב 2 עובר דרך הנסיון החוזר',
    /\/\/ שלב 2 .*\n\s*hydrateFull\(\);/.test(home)
    && /const FULL_TRIES = \d+;/.test(home), true);
  t('והסקר משלים קטלוג חלקי לפני שהוא בודק גרסה',
    /if \(!_hydratedRef\.current\) \{ hydrateFull\(\); return; \}\s*\n\s*syncIfChanged\(\);/
      .test(home), true);
  t('ולא שתי השלמות במקביל',
    /if \(hydratingRef\.current\) return;/.test(home), true);

  // ── 7. כל צורה של כתובת תמונה  [EVERY_RELATIVE_FORM] ────────────────
  //
  // דוד: "יש כמה שידורים שמראה שאין להם פוסטר אבל אם אני הולך
  // לאתר יש פוסטר". הדפדפן פותר כל כתובת יחסית מול המקור
  // שלו; אנחנו פתרנו רק כזו שמתחילה ב-/ והחזרנו את השאר כמו שהן.
  console.log('\n7. כל צורה של כתובת תמונה');
  reset();
  const SITE = 'https://zovex.duckdns.org';
  const imgs = [
    {thumbnail_url: '/zovex/live-logos/kan11.png'},   // מהשורש — עבד גם קודם
    {thumbnail_url: 'live-logos/kan11.png'},          // בלי לוכסן — לא עבד
    {thumbnail_url: './logo.png'},                    // יחסי מפורש — לא עבד
    {thumbnail_url: '//cdn.example.com/x.png'},       // לפי הדף — לא עבד
    {thumbnail_url: 'https://x/p.png'},               // מלאה — לא נוגעים
    {thumbnail_url: 'data:image/png;base64,AAA'},     // התמונה עצמה
    {thumbnail_url: 'file:///data/x.png'},            // קובץ שירד למכשיר
  ];
  global.fetch = async () => ({
    ok: true, status: 200, headers: {get: () => '1'}, json: async () => imgs,
  });
  const got7 = (await api.fetchMovies()).map(m => m.thumbnail_url);
  t('מהשורש', got7[0], SITE + '/zovex/live-logos/kan11.png');
  t('בלי לוכסן בהתחלה', got7[1], SITE + '/live-logos/kan11.png');
  t('יחסי מפורש', got7[2], SITE + '/logo.png');
  t('לפי הדף', got7[3], 'https://cdn.example.com/x.png');
  t('כתובת מלאה לא נגעה', got7[4], 'https://x/p.png');
  t('data: לא נגע', got7[5], 'data:image/png;base64,AAA');
  t('file: לא נגע', got7[6], 'file:///data/x.png');

  // הרקע של הבאנר מצוייר ישירות במסך הבית, ועד עכשיו איש לא פתר אותו.
  reset();
  global.fetch = async () => ({
    ok: true, status: 200, headers: {get: () => '1'},
    json: async () => [{backdrop_url: 'art/wide.jpg'}],
  });
  t('גם רקע הבאנר נפתר',
    (await api.fetchMovies())[0].backdrop_url, SITE + '/art/wide.jpg');

  console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
  process.exit(fail === 0 ? 0 : 1);
})();
