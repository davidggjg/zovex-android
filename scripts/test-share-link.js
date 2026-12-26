#!/usr/bin/env node
/**
 * test-share-link — הקישור שמשתפים מהאפליקציה נפתח באתר.
 *
 * דווח שרוב הקישורים יוצאים כ-‎/watch?id=<uuid>‎ בעוד שמהאתר יוצא קישור
 * קריא. הסיבה: האתר גוזר slug מהכותרת כשאין custom_slug, והאפליקציה
 * דילגה על הצעד הזה.
 *
 * הבדיקה כאן היא **הלוך-ושוב**: היא מממשת את הפרסר של האתר
 * (zovex/src/components/home/useSlugRouting.js) ומוודאת שכל כתובת
 * שהאפליקציה בונה באמת נפתרת בחזרה לפריט הנכון. קישור שנראה יפה ולא
 * נפתח גרוע מקישור מכוער.
 *
 *     node scripts/test-share-link.js
 */
const babel = require('@babel/core');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const root = path.resolve(__dirname, '..');
const f = path.join(root, 'src/utils/shareLink.js');
const out = babel.transformSync(fs.readFileSync(f, 'utf8'), {
  configFile: false, babelrc: false, filename: f,
  presets: [[require.resolve('@babel/preset-env'),
             {targets: {node: 'current'}, modules: 'commonjs'}]],
}).code;
const m = new Module(f, null);
m.filename = f; m.paths = Module._nodeModulePaths(path.dirname(f));
m._compile(out, f);
const {shareUrlFor} = m.exports;

let pass = 0, fail = 0;
const t = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log(`  ✗ ${name}\n      התקבל  ${a}\n      ציפינו ${b}`); }
};

// ── הפרסר של האתר, משוכפל מ-useSlugRouting.js ────────────────────────
function resolve(movies, url) {
  const p = url.replace('https://zovex.duckdns.org/', '').split('/');
  const slug = p[0] || '';
  const episode = p[1] && p[1] !== 'watch' ? p[1] : null;
  if (!slug || slug === 'live') return null;

  const bySlugSeries = movies.find(x => x.series_name && x.custom_slug === slug);
  if (bySlugSeries) {
    if (!episode) return bySlugSeries;
    const s = (episode.match(/season[^0-9]*(\d+)/i) || [])[1];
    const e = (episode.match(/episode[^0-9]*(\d+)/i) || episode.match(/(\d+)$/) || [])[1];
    return movies.find(x => x.series_name === bySlugSeries.series_name &&
      (x.season_number || 1) === (s ? +s : 1) && String(x.episode_number) === String(e || 1)) || null;
  }
  const bySlugMovie = movies.find(x => !x.series_name && x.custom_slug === slug);
  if (bySlugMovie) return bySlugMovie;

  const decoded = decodeURIComponent(slug).replace(/-/g, ' ');
  if (movies.some(x => x.series_name === decoded)) {
    if (!episode) return movies.find(x => x.series_name === decoded);
    const ed = decodeURIComponent(episode).replace(/-/g, ' ');
    const s = (ed.match(/עונה[^0-9]*(\d+)/) || [])[1];
    const e = (ed.match(/פרק[^0-9]*(\d+)/) || ed.match(/(\d+)$/) || [])[1];
    return movies.find(x => x.series_name === decoded &&
      (x.season_number || 1) === (s ? +s : 1) && String(x.episode_number) === String(e || 1)) || null;
  }
  const parts = slug.split('-');
  const shortId = parts[parts.length - 1];
  return shortId.length >= 6 ? (movies.find(x => x.id.startsWith(shortId)) || null) : null;
}

// ── קטלוג לדוגמה, כולל המקרה שדווח ───────────────────────────────────
const movies = [
  {id: 'ff4badba-b0e3-4a99-86b8-4350fcd68228', title: 'Dasher'},
  {id: 'aa11bb22-cccc-dddd-eeee-ffff00001111', title: 'נעלמת ללא עקבות'},
  {id: 'cc33dd44-0000-1111-2222-333344445555', title: 'Fauda', custom_slug: 'fauda'},
  {id: 'ee55ff66-7777-8888-9999-aaaabbbbcccc', series_name: 'פאודה',
   season_number: 2, episode_number: 5, title: 'פרק 5'},
  {id: 'dd77ee88-1111-2222-3333-444455556666', series_name: 'Power Couple',
   custom_slug: 'power-couple', season_number: 1, episode_number: 3, title: 'פרק 3'},
];

console.log('\n1. הפריט שדווח — כבר לא ?id=');
const dasher = movies[0];
const u = shareUrlFor(dasher);
t('אין ?id= בכתובת', u.includes('?id='), false);
t('הכותרת מופיעה בכתובת', u.includes('Dasher'), true);
t('נפתר חזרה לפריט הנכון', resolve(movies, u)?.id, dasher.id);
console.log('      ' + u);

console.log('\n2. כל סוג פריט — נבנה ונפתר חזרה');
for (const it of movies) {
  const url = shareUrlFor(it);
  t(`${(it.title || it.series_name).slice(0, 18)}`, resolve(movies, url)?.id, it.id);
}

console.log('\n3. הפורמט זהה לזה שהאתר מייצר');
t('סרט עם slug', shareUrlFor(movies[2]), 'https://zovex.duckdns.org/fauda/watch');
t('פרק עם slug', shareUrlFor(movies[4]),
  'https://zovex.duckdns.org/power-couple/season-1-episode-3');
t('סרט בלי slug — כותרת + 6 תווים',
  shareUrlFor(dasher), 'https://zovex.duckdns.org/Dasher-ff4bad/watch');
t('הכותרת בעברית מקודדת',
  shareUrlFor(movies[1]).startsWith('https://zovex.duckdns.org/%D7%A0'), true);

console.log('\n4. shortId הוא בדיוק שישה תווים');
// האתר אוכף אורך ≥6; קצר מזה לא נפתר, ארוך מזה היה תופס פריט אחר.
for (const it of [dasher, movies[1]]) {
  const seg = shareUrlFor(it).split('/').slice(-2)[0].split('-');
  t(`${(it.title).slice(0, 14)} → ${seg[seg.length - 1]}`, seg[seg.length - 1].length, 6);
}

console.log('\n5. מקרי קצה לא מפילים');
t('בלי פריט', shareUrlFor(null), 'https://zovex.duckdns.org');
t('בלי id ובלי slug', shareUrlFor({title: 'x'}), 'https://zovex.duckdns.org');


// ── 6. סדרה שומרת על ה-slug שלה  [SERIES_KEEPS_ITS_SLUG] ──────────────
//
// דוד השווה שני קישורים לאותה סדרה:
//
//     באתר        /TheFlowerGirl
//     באפליקציה  /%D7%A0%D7%A2%D7%A8%D7%AA-%D7%94%D7%A4%D7%A8%D7%97%D7%99%D7%9D
//
// ‎shareUrlFor‎ עצמה מעולם לא היתה הבעיה — שתי הבדיקות הראשונות
// מריצות אותה על שני המקרים ומראות שהיא נותנת בדיוק את שתי
// הכתובות האלה. כלומר ההבדל הוא במה שהגיע אליה, וזה פריט
// הסדרה שנבנה ב-‎buildSeriesMap‎ — שלא העתיק את ‎custom_slug‎.
console.log('\n6. סדרה שומרת על ה-slug שלה');
t('עם slug — בדיוק הכתובת של האתר',
  shareUrlFor({series_name: 'נערת הפרחים', custom_slug: 'TheFlowerGirl'}),
  'https://zovex.duckdns.org/TheFlowerGirl');
t('בלעדיו — בדיוק הכתובת שדוד ראה באפליקציה',
  shareUrlFor({series_name: 'נערת הפרחים'}),
  'https://zovex.duckdns.org/' +
    '%D7%A0%D7%A2%D7%A8%D7%AA-%D7%94%D7%A4%D7%A8%D7%97%D7%99%D7%9D');

const home = fs.readFileSync(path.join(root, 'src/screens/HomeScreen.js'), 'utf8');
const seriesMap = home.slice(home.indexOf('function buildSeriesMap'),
                             home.indexOf('// ── MovieCard'));
t('פריט הסדרה מעתיק את ה-slug',
  /custom_slug: m\.custom_slug,/.test(seriesMap), true);
// ורשת הביטחון: גם אם הקטלוג הקל יפסיק לשלוח את השדה, הרשומה
// המלאה מביאה אותו, והשיתוף מעדיף אותו על הנפילה-אחורה.
t('והרשומה המלאה משמשת רשת ביטחון',
  /if \(full\.custom_slug\) setFetchedSlug\(full\.custom_slug\);/.test(home)
  && /!active\.custom_slug && fetchedSlug && active === item\s*\n\s*\? \{\.\.\.active, custom_slug: fetchedSlug\} : active/
       .test(home), true);
t('ולסדרה בלי slug המשיכה הזו אכן יוצאת',
  /\(item\.custom_slug \|\| !item\.series_name\)\) return;/.test(home), true);

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
