#!/usr/bin/env node
/**
 * test-live-group — [LIVE_GROUP_FIRST] הקטגוריה הידנית מהפאנל.
 *
 * בפאנל הניהול נוסף בורר "קטגוריה בשידורים חיים", וכל ערוץ חי יכול לשאת
 * ‎live_group‎. עד עכשיו האפליקציה ניחשה מהשם בלבד, ולכן שינוי בפאנל לא
 * השפיע עליה.
 *
 * מה נבדק כאן באמת (לא בדיקת טקסט במקור — הפונקציות רצות):
 *
 *   1. ‎live_group‎ גובר על הניחוש גם כשהשם אומר משהו אחר לגמרי.
 *   2. קטגוריה חדשה שהמנהל הקליד מקבלת שורה משלה — ולא נעלמת. זו היתה
 *      הסכנה האמיתית: ‎filter‎ רץ על ‎order‎ ולא על ‎buckets‎, ולכן דלי
 *      ששמו אינו ברשימה הקבועה לא היה מוחזר בכלל.
 *   3. ערוץ בלי ‎live_group‎ נשאר בדיוק בשורה שבה היה עד היום.
 *   4. הסדר: קבועות קודם, ידניות אחריהן לפי סדר ההופעה, "עוד ערוצים" אחרון.
 *   5. שדה ריק / רווחים / לא-מחרוזת חוזר לניחוש, ולא יוצר שורה בלי שם.
 *   6. ‎live_group‎ שורד את שכבת הנתונים — אין whitelist ששוכח אותו.
 *   7. אותה שורה מגיעה גם לטלוויזיה: אין מסך נפרד, HomeScreen משותף.
 *
 *     node scripts/test-live-group.js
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

const {genreOf, groupLiveByGenre, liveGroupOf} = loadEsm('src/utils/liveGenres.js');
const SPORT = '⚽ ספורט';
const NEWS = '📰 חדשות ואקטואליה';
const KIDS = '👶 ילדים';
const OTHER = '📡 עוד ערוצים';
const names = rows => rows.map(r => r.title);
const row = (rows, title) => rows.find(r => r.title === title);

// ─────────────────────────────────────────────────────────────────────────
console.log('\n1. live_group גובר על הניחוש מהשם');
// הדוגמה מהמשימה: ערוץ ששמו נראה כמו חדשות, והמנהל סימן אותו כספורט.
const newsLookingSport = {id: 1, title: 'חדשות 12', is_live: true,
                          live_group: SPORT};
t('בלי השדה, הניחוש היה שולח אותו לחדשות',
  genreOf(newsLookingSport.title) === NEWS,
  'genreOf החזיר ' + genreOf(newsLookingSport.title));
t('liveGroupOf מחזיר את מה שהמנהל בחר', liveGroupOf(newsLookingSport) === SPORT,
  'קיבלנו ' + liveGroupOf(newsLookingSport));
{
  const rows = groupLiveByGenre([newsLookingSport]);
  t('והערוץ באמת יושב בשורת ספורט',
    rows.length === 1 && rows[0].title === SPORT &&
    rows[0].items[0] === newsLookingSport, JSON.stringify(names(rows)));
  t('ולא נשארה שורת חדשות ריקה', !row(rows, NEWS));
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\n2. קטגוריה חדשה שהמנהל הקליד מקבלת שורה משלה');
const religion = {id: 2, title: 'ערוץ השידור הדתי', is_live: true,
                  live_group: 'ערוצי דת'};
{
  const rows = groupLiveByGenre([religion]);
  t('השורה קיימת ולא נבלעה', !!row(rows, 'ערוצי דת'), JSON.stringify(names(rows)));
  t('והערוץ בתוכה', row(rows, 'ערוצי דת') &&
    row(rows, 'ערוצי דת').items.length === 1);
  // אם ה-filter היה רץ על order בלבד, הערוץ היה נעלם — לא יורד למטה.
  t('שום ערוץ לא אבד בדרך',
    rows.reduce((n, r) => n + r.items.length, 0) === 1);
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\n3. ערוץ בלי live_group לא זז ממקומו');
const plain = [
  {id: 10, title: 'ערוץ הילדים'},
  {id: 11, title: 'ספורט 1'},
  {id: 12, title: 'חדשות 12'},
  {id: 13, title: 'ערוץ ללא שיוך ברור'},
];
{
  const before = groupLiveByGenre(plain);
  // אותה רשימה בדיוק, רק עם live_group ריק/חסר בצורות שונות:
  const after = groupLiveByGenre([
    {...plain[0]},
    {...plain[1], live_group: ''},
    {...plain[2], live_group: '   '},
    {...plain[3], live_group: null},
  ]);
  t('אותן שורות בדיוק', JSON.stringify(names(before)) === JSON.stringify(names(after)),
    JSON.stringify(names(before)) + ' vs ' + JSON.stringify(names(after)));
  t('וכל ערוץ באותה שורה',
    JSON.stringify(before.map(r => r.items.map(i => i.id))) ===
    JSON.stringify(after.map(r => r.items.map(i => i.id))));
  t('ושום שורה בלי כותרת נראית', after.every(r => r.title.trim() === r.title && r.title));
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\n4. סדר השורות: קבועות, ידניות, "עוד ערוצים" אחרון');
{
  // הידניות מוכנסות דווקא בתחילת הרשימה, כדי שהסדר לא יצא נכון במקרה.
  const rows = groupLiveByGenre([
    {id: 20, title: 'א', live_group: 'ערוצי דת'},
    {id: 21, title: 'ב', live_group: 'ערוצים בערבית'},
    {id: 22, title: 'ג', live_group: OTHER},
    {id: 23, title: 'ספורט 2'},
    {id: 24, title: 'ערוץ הילדים 2'},
    {id: 25, title: 'ד', live_group: 'ערוצי דת'},
  ]);
  t('הסדר בדיוק כנדרש',
    JSON.stringify(names(rows)) ===
    JSON.stringify([KIDS, SPORT, 'ערוצי דת', 'ערוצים בערבית', OTHER]),
    JSON.stringify(names(rows)));
  t('"עוד ערוצים" אחרון גם כשהוקלד ידנית',
    names(rows)[names(rows).length - 1] === OTHER);
  t('שתי ידניות לפי סדר ההופעה בקטלוג',
    names(rows).indexOf('ערוצי דת') < names(rows).indexOf('ערוצים בערבית'));
  t('שני ערוצים באותה קטגוריה ידנית מתאחדים',
    row(rows, 'ערוצי דת').items.length === 2);
  t('שם מהרשימה הקבועה נשאר במקומו הקבוע',
    names(rows).indexOf(KIDS) < names(rows).indexOf(SPORT));
  t('אף ערוץ לא אבד', rows.reduce((n, r) => n + r.items.length, 0) === 6);
}
{
  // שם קבוע שהוקלד ידנית אינו נחשב "חדש" ולכן אינו מופיע פעמיים.
  const rows = groupLiveByGenre([
    {id: 30, title: 'משהו', live_group: SPORT},
    {id: 31, title: 'ספורט 5'},
  ]);
  t('"⚽ ספורט" מופיע פעם אחת בלבד',
    names(rows).filter(n => n === SPORT).length === 1, JSON.stringify(names(rows)));
  t('ושני הערוצים בתוכו', row(rows, SPORT).items.length === 2);
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\n5. קלט מוזר לא מפיל ולא יוצר שורת רפאים');
t('null מחזיר את "עוד ערוצים"', liveGroupOf(null) === OTHER);
t('מספר בשדה חוזר לניחוש',
  liveGroupOf({title: 'ספורט 1', live_group: 7}) === SPORT);
t('מערך בשדה חוזר לניחוש',
  liveGroupOf({title: 'ספורט 1', live_group: ['x']}) === SPORT);
t('רשימה ריקה מחזירה []', JSON.stringify(groupLiveByGenre([])) === '[]');
t('undefined מחזיר []', JSON.stringify(groupLiveByGenre(undefined)) === '[]');
t('null בתוך הרשימה מדולג',
  groupLiveByGenre([null, {id: 1, title: 'ספורט'}]).length === 1);

// ─────────────────────────────────────────────────────────────────────────
console.log('\n6. השדה שורד את שכבת הנתונים');
const movies = fs.readFileSync(path.join(root, 'src/api/movies.js'), 'utf8');
// אין כאן בחירת שדות: _mapImages משנה במקום ומחזיר את אותו אובייקט.
t('_mapImages מחזיר את ה-raw עצמו ולא עותק מסונן',
  /function _mapImages\(raw\)[\s\S]*?\n  return raw;\n\}/.test(movies));
t('אין whitelist של שדות בקטלוג',
  !/(pick|allowed|WHITELIST|FIELDS)\s*[=:(]/i.test(movies));
t('הקטלוג אינו נשמר לדיסק (אין מה לחתוך במטמון)',
  !/setItem\([^)]*(movies|catalog|content)/i.test(
    fs.readFileSync(path.join(root, 'src/screens/HomeScreen.js'), 'utf8')) &&
  !/setItem\(/.test(movies));
{
  // המקום היחיד שבונה עותק של ערוץ חי — חיפוש בקטגוריית "הכל".
  const home = fs.readFileSync(path.join(root, 'src/screens/HomeScreen.js'), 'utf8');
  t('העותק של ערוץ בחיפוש הוא spread מלא ולא בחירת שדות',
    home.includes('{...ch, is_live: true}'));
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\n7. אותה חלוקה גם בטלוויזיה, ורענון מגיע למסך');
{
  const home = fs.readFileSync(path.join(root, 'src/screens/HomeScreen.js'), 'utf8');
  t('אין מסך בית נפרד לטלוויזיה',
    !fs.existsSync(path.join(root, 'src/screens/TvHomeScreen.js')));
  t('groupLiveByGenre נקרא פעם אחת בלבד בכל האפליקציה',
    (home.match(/groupLiveByGenre\(/g) || []).length === 1);
  // רענון: הסקר שואל את מונה הגרסה, ושינוי קטגוריה בפאנל מעלה אותו.
  t('יש סקר תקופתי שקורא ל-syncIfChanged', /setInterval\([\s\S]{0,400}?syncIfChanged\(\)/.test(home));
  t('syncIfChanged מנקה מטמון ומושך מחדש',
    /syncIfChanged = useCallback\([\s\S]{0,400}?clearCache\(\)[\s\S]{0,200}?fetchMovies\(\)/.test(home));
  t('ושורות הז\'אנר נגזרות מ-movies דרך getItemsForCategory',
    /liveGenreRows = useMemo\([\s\S]{0,400}?getItemsForCategory\('שידורים חיים'\)/.test(home));
  // שם ידני אינו מתורגם — genreName מחזיר אותו כמו שהוא.
  const i18n = fs.readFileSync(path.join(root, 'src/i18n/index.js'), 'utf8');
  t('genreName מחזיר שם לא מוכר כמו שהוא',
    /genreName\(g\)[\s\S]{0,120}?GENRES_EN\[g\] \|\| g/.test(i18n));
}

console.log(`\n${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail ? 1 : 0);
