#!/usr/bin/env node
/**
 * test-dubs — בורר "מתורגם / מדובב".
 *
 *  1. הבדיקות של האתר, על העותק שבאפליקציה (‎utils/dubs.js‎).
 *  2. מה שהאפליקציה מוסיפה: מועדפים, שידורים חיים, עונות, פרק שנפתח.
 *  3. דף הפרטים האמיתי, בטלפון ובטלוויזיה, עם לחיצות.
 *
 *     node scripts/test-dubs.js
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');
const babel = require('@babel/core');
const React = require('react');
const TR = require('react-test-renderer');

const root = path.resolve(__dirname, '..');
let failed = 0, passed = 0;
const check = (n, c, e = '') => {
  if (c) passed++; else failed++;
  console.log(`  ${c ? '✓' : '✗'} ${n}${!c && e !== '' ? '\n      ' + JSON.stringify(e) : ''}`);
};

// ── טעינת קוד האפליקציה מול React Native מדומה ──────────────────────────────
function loader(isTv) {
  const hosts = new Map();
  const host = n => {
    if (!hosts.has(n)) {
      const C = React.forwardRef((p, r) => React.createElement(n, p, p.children));
      C.displayName = n;
      hosts.set(n, C);
    }
    return hosts.get(n);
  };
  const RN = new Proxy({
    StyleSheet: {create: o => o, absoluteFill: {}, absoluteFillObject: {}, hairlineWidth: 1, flatten: o => o},
    Platform: {OS: 'android', Version: 34, isTV: isTv, select: o => o.android},
    Dimensions: {get: () => (isTv ? {width: 960, height: 540} : {width: 390, height: 844}),
                 addEventListener: () => ({remove() {}})},
    PixelRatio: {get: () => 2, getFontScale: () => 1, roundToNearestPixel: x => x},
    AppState: {addEventListener: () => ({remove() {}}), currentState: 'active'},
    BackHandler: {addEventListener: () => ({remove() {}})},
    DeviceEventEmitter: {addListener: () => ({remove() {}})},
    NativeEventEmitter: class { addListener() { return {remove() {}}; } },
    I18nManager: {isRTL: false, allowRTL() {}, forceRTL() {}, swapLeftAndRightInRTL() {}},
    Share: {share: o => { shared.push(o.message); return Promise.resolve(); }},
    Animated: {View: host('View'), Value: class { setValue() {} interpolate() { return 0; } },
               createAnimatedComponent: c => c,
               timing: () => ({start() {}}), spring: () => ({start() {}})},
    Easing: new Proxy({}, {get: () => () => x => x}),
    NativeModules: {}, requireNativeComponent: host,
  }, {get: (o, k) => (k in o ? o[k] : typeof k === 'string' && k !== '__esModule' ? host(k) : undefined)});
  const shared = [];
  const detail = [];
  const cache = new Map();
  const load = abs => {
    if (/\.(png|webp|jpe?g)$/.test(abs)) return 1;
    const f = [abs, abs + '.js', path.join(abs, 'index.js')].find(x => fs.existsSync(x) && fs.statSync(x).isFile());
    if (cache.has(f)) return cache.get(f).exports;
    let code = fs.readFileSync(f, 'utf8');
    // הדף והבורר אינם מיוצאים מהמסך; כאן, ורק כאן, חושפים אותם לבדיקה.
    if (/HomeScreen\.js$/.test(f)) code += '\nexport {MovieDetailModal, buildSeriesMap};\n';
    const m = new Module(f, null);
    m.filename = f; m.paths = Module._nodeModulePaths(path.dirname(f));
    cache.set(f, m);
    m.require = id => {
      if (id === 'react') return React;
      if (id === 'react-native') return RN;
      if (/\/isTv$/.test(id)) return {__esModule: true, IS_TV: isTv, IS_TV_EMULATED: false};
      if (/\/TvFocusable$/.test(id)) return {__esModule: true, default: host('TvFocusable'), IS_TV: isTv};
      if (/\/api\/movies$/.test(id)) return new Proxy({__esModule: true,
        fetchTrailerKey: async i => { detail.push('trailer:' + i); return null; },
        fetchItemDetail: async i => { detail.push('detail:' + i); return null; }},
        {get: (o, k) => (k in o ? o[k] : () => Promise.resolve(null))});
      if (/\/api\/downloads$/.test(id)) return new Proxy({__esModule: true, isItemDownloadable: () => true},
        {get: (o, k) => (k in o ? o[k] : () => Promise.resolve([]))});
      if (id.startsWith('.')) return load(path.resolve(path.dirname(f), id));
      if (/^@babel\/runtime/.test(id)) return require(id);
      return new Proxy({__esModule: true}, {get: (o, k) => (k === '__esModule' ? true
        : k === 'default' || /^[A-Z]/.test(String(k)) ? Object.assign(host(String(k)), {
          configure() {}, getItem: async () => null, setItem: async () => {}}) : () => {})});
    };
    m._compile(babel.transformSync(code, {
      configFile: false, babelrc: false, filename: f,
      presets: [[require.resolve('@babel/preset-env'), {targets: {node: 'current'}, modules: 'commonjs'}],
                require.resolve('@babel/preset-react')],
    }).code, f);
    return m.exports;
  };
  return {load: rel => load(path.join(root, rel)), shared, detail};
}

const phone = loader(false);
const {buildDubs, isDubName, dubKey} = phone.load('src/utils/dubs.js');
const P = phone.load('src/utils/dubPick.js');

let n = 0;
const mv = (title, o = {}) => ({id: 'm' + ++n, title, ...o});
const ep = (series_name, s, e, o = {}) => ({id: 'e' + ++n, title: series_name, series_name, season_number: s, episode_number: e, episode_title: `שם פרק ${s}-${e}`, ...o});

console.log('\n1. הכלל של האתר');
for (const x of ['הארי פוטר מדובב לעברית', 'שרק (מדובב)', 'שרק - מדובב', 'זוטרופוליס 2 מדובב לעברית🇮🇱🇮🇱', 'שרק דיבוב עברי', 'סדרה מדובבת', 'שרק בדיבוב עברי'])
  check(`מזוהה כדיבוב: ${x}`, isDubName(x));
for (const x of ['הארי פוטר', 'שוסטר ושוסטר', 'ספריה, דיבוב ומהדורת חדשות', 'שרק (לא מדובב)', 'המדובבים', '', null])
  check(`לא דיבוב: ${x}`, !isDubName(x));
check('שם בסיס זהה לכל הצורות', new Set(['שרק', 'שרק (מדובב)', 'שרק - מדובב לעברית 🇮🇱', 'שרק מתורגם', 'שרק 1', 'שרק דיבוב עברי'].map(dubKey)).size === 1);
check('סרט המשך אינו הסרט הראשון', dubKey('שרק 2 מדובב') !== dubKey('שרק'));
{
  const a = mv('מלך האריות', {year: 1994}), b = mv('מלך האריות', {year: '2019'}),
        d = mv('מלך האריות מדובב לעברית', {year: '2019'}), x = mv('אחר');
  const r = buildDubs([x, d, a, b]);
  check('רימייק: הדיבוב הולך לשנה הנכונה', r.pairOf.get('m:' + b.id)?.dub === d && !r.pairOf.has('m:' + a.id));
  check('כרטיס אחד לזוג, במקום הגבוה מבין השניים', r.movies.map(m => m.id).join() === [x.id, b.id, a.id].join());
  check('שם הדיבוב נשמר לחיפוש', r.movies[1]._dub === d.title && r.movies[1]._dubId === d.id);
  check('הפריט המקורי לא השתנה', !('_dub' in b));
}
{ const s = mv('קונג פו פנדה', {tmdb_id: 9502, year: 2008}), d = mv('קונג פו פנדה 1 מדובב לעברית', {year: '2008'});
  check('"1" בשם המדובב', buildDubs([s, d]).pairOf.size === 2); }
{ const s = mv('Shrek', {tmdb_id: 808}), d = mv('שרק מדובב', {tmdb_id: '808'});
  check('שם שונה, אותו TMDB', buildDubs([s, d]).pairOf.size === 2); }
{ const s = mv('שרק', {tmdb_id: 1}), d = mv('שרק מדובב', {tmdb_id: 2}), r = buildDubs([s, d]);
  check('TMDB שונה — לא מחברים, ושום דבר לא נעלם', r.pairOf.size === 0 && r.movies.length === 2); }
{ const r = buildDubs([mv('🎬'), mv('מדובב')]);
  check('שם ריק אחרי ניקוי לא מתחבר לכלום', r.pairOf.size === 0 && r.movies.length === 2); }
check('אין דיבובים: אותה רשימה בדיוק', (l => buildDubs(l).movies === l)([mv('א'), ep('ב', 1, 1)]));
check('אין \\p{…} בקוד: Hermes לא מהדר אותו',
  !/\\p\{/.test(fs.readFileSync(path.join(root, 'src/utils/dubs.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '')));

// ── הקטלוג לדוגמה: ארבעת המקרים שדוד ביקש ───────────────────────────────────
const HP = 'הארי פוטר', HPD = 'הארי פוטר מדובב לעברית';
const hp = [[1, 1], [1, 2], [2, 1], [3, 1]].map(([s, e]) => ep(HP, s, e, {thumbnail_url: 'hp', custom_slug: 'hp'}));
const hpd = [[1, 1], [1, 2], [2, 1]].map(([s, e]) => ep(HPD, s, e, {thumbnail_url: 'hpd'}));
const kfp = mv('קונג פו פנדה', {year: 2008, thumbnail_url: 'orig', description: 'תיאור', category: 'סרטים'});
const kfpd = mv('קונג פו פנדה מדובב לעברית', {year: 2008, thumbnail_url: 'dubposter', custom_slug: 'panda-dub', category: 'ילדים'});
const kfp2 = mv('קונג פו פנדה 2', {year: 2011});
const zoo = mv('זוטרופוליס מדובב לעברית', {year: 2016});
const live = {id: 'l1', title: 'זוטרופוליס', is_live: true};
const ALL = [...hpd, kfpd, ...hp, kfp, kfp2, zoo, live];
const {movies: shown, pairOf} = P.buildCatalog(ALL);
const card = id => shown.find(m => m.id === id);

console.log('\n2. מה שהאפליקציה מוסיפה');
check('הארי פוטר: סדרה אחת ברשימה', !shown.some(m => m.series_name === HPD) && shown.filter(m => m.series_name === HP).length === 4);
check('קונג פו פנדה: כרטיס אחד, של המקור', !!card(kfp.id) && !card(kfpd.id));
check('קונג פו פנדה 2: בלי בורר', !P.pairFor(kfp2, pairOf) && !!card(kfp2.id));
check('זוטרופוליס מדובב: נשאר, בלי בורר', !P.pairFor(zoo, pairOf) && !!card(zoo.id));
check('ערוץ חי באותו שם לא נחשב מקור, ולא נעלם', !!card('l1'));
check('קטלוג בלי זוגות חוזר כמו שהוא', (l => P.buildCatalog(l).movies === l)([kfp2, live]));
check('קטלוג ריק', P.buildCatalog(null).movies.length === 0);
{
  const fav = ids => P.favouriteItems(ALL, shown, pairOf, new Set(ids)).map(m => m.id);
  check('מועדף ישן של המדובב מציג את הכרטיס המאוחד', fav([kfpd.id]).join() === kfp.id, fav([kfpd.id]));
  check('שתי הגרסאות במועדפים = כרטיס אחד', fav([kfpd.id, kfp.id]).length === 1);
  check('פרק מדובב שנשמר לא נעלם', fav([hpd[1].id]).join() === hpd[1].id);
}
check('עונה שקיימת נשארת', P.seasonFor(2, [1, 2]) === 2);
check('עונה שלא קיימת → הראשונה שיש', P.seasonFor(3, [2, 4]) === 2);

// ── דף הפרטים עצמו ──────────────────────────────────────────────────────────
const textOf = x => x.findAll(c => c.type === 'Text').map(c => [].concat(c.props.children).join('')).join(' ');
async function open(env, item, opts = {}) {
  const {MovieDetailModal, buildSeriesMap} = env.load('src/screens/HomeScreen.js');
  const log = {played: [], down: [], fav: [], removed: []};
  const dubChoice = opts.dubChoice || {current: null};
  const props = {
    item, allMovies: ALL, pairOf, seriesMap: buildSeriesMap(ALL), dubChoice, onClose() {},
    onPlayDirect: m => log.played.push(m), downloadedIds: new Set(), downloadingId: null,
    onDownload: m => log.down.push(m), favIds: new Set(opts.fav || []),
    onToggleFavorite: (...a) => log.fav.push(a), historyIds: new Set(opts.history || []),
    onRemoveFromHistory: m => log.removed.push(m),
  };
  let tree;
  await TR.act(async () => { tree = TR.create(React.createElement(MovieDetailModal, props)); });
  const btns = () => tree.root.findAll(x => x.type === 'TvFocusable');
  const btn = txt => btns().find(b => textOf(b) === txt);
  return {
    log, tree, btn, btns, dubChoice,
    press: async txt => { await TR.act(async () => { btn(txt).props.onPress(); }); },
    has: txt => !!btn(txt),
    all: () => textOf(tree.root),
    on: () => ['מתורגם', 'מדובב'].filter(x => btn(x)?.props.accessibilityState.selected).join(),
    close: () => TR.act(() => tree.unmount()),
  };
}

(async () => {
  const tv = loader(true);
  for (const [name, env] of [['טלפון', phone], ['טלוויזיה', tv]]) {
    console.log(`\n3. דף הפרטים — ${name}`);
    const {buildSeriesMap} = env.load('src/screens/HomeScreen.js');
    const sm = buildSeriesMap(ALL);

    // סרט
    let d = await open(env, card(kfp.id));
    check('סרט עם שתי גרסאות: יש בורר, על "מתורגם"', d.on() === 'מתורגם');
    const order = d.btns().map(textOf);
    check('"מדובב" משמאל, "מתורגם" מימין, ושניהם מעל "הפעל"',
      order.indexOf('מדובב') >= 0 && order.indexOf('מדובב') + 1 === order.indexOf('מתורגם')
      && order.indexOf('מתורגם') < order.indexOf('הפעל'), order);
    await d.press('הפעל');
    env.detail.length = 0;
    await d.press('מדובב');
    check('אחרי מעבר הבחירה על "מדובב"', d.on() === 'מדובב');
    await d.press('הפעל');
    check('מה שמתנגן מתחלף', d.log.played.map(m => m.id).join() === [kfp.id, kfpd.id].join());
    check('השם והפוסטר נשארו של המקור', !d.all().includes(kfpd.title)
      && d.tree.root.findAll(x => x.type === 'Image' && x.props.source?.uri === 'orig').length === 1);
    check('והטריילר והתיאור לא נמשכים שוב', env.detail.length === 0, env.detail);
    await d.press('הורדה');
    check('ההורדה היא של הגרסה שנבחרה', d.log.down[0].id === kfpd.id);
    if (env === phone) {
      await d.press('שתף');
      check('הקישור לשיתוף הוא של המדובב', /panda-dub/.test(env.shared[env.shared.length - 1]));
    }
    d.close();

    d = await open(env, {...kfpd, position: 50}, {history: [kfpd.id], fav: [kfpd.id]});
    check('מהמשך צפייה: "מדובב" כבר נבחר, והדף של המקור', d.on() === 'מדובב' && !d.all().includes(kfpd.title));
    check('הלב דולק למי ששמר פעם את המדובב', d.has('❤'));
    await d.press('הסר מהרשימה');
    check('"הסר מהרשימה" מסיר את הגרסה שנצפתה', d.log.removed[0].id === kfpd.id);
    const choice = d.dubChoice;
    await d.press('מתורגם');
    d.close();
    d = await open(env, {...kfpd, position: 50}, {dubChoice: choice});
    check('הבחירה נשמרת בחזרה מהנגן', d.on() === 'מתורגם');
    d.close();

    for (const [m, why] of [[kfp2, 'קונג פו פנדה 2'], [zoo, 'זוטרופוליס מדובב']]) {
      d = await open(env, card(m.id));
      check(`${why}: אין בורר`, !d.has('מדובב') && !d.has('מתורגם') && d.has('הפעל'));
      d.close();
    }

    // סדרה
    d = await open(env, sm[HP]);
    check('סדרה: יש בורר, על "מתורגם"', d.on() === 'מתורגם');
    const txt = d.all();
    check('הסדר: פרקים, בורר, עונה', txt.indexOf('פרקים (') < txt.indexOf('מדובב')
      && txt.indexOf('מתורגם') < txt.indexOf('עונה 1 ▾') && txt.split('פרקים (').length === 2, txt);
    await d.press('עונה 1 ▾');
    await d.press('עונה 3');
    check('עונה 3 קיימת במקור', d.has('עונה 3 ▾'));
    await d.press('מדובב');
    check('במדובב אין עונה 3 → עונה 1', d.has('עונה 1 ▾') && !d.has('עונה 3 ▾'));
    check('הכותרת נשארה של המקור', !d.all().includes(HPD));
    await d.press('הפעל');
    check('הניגון של פרק מדובב', d.log.played[0].id === hpd[0].id, d.log.played[0]);
    if (name === 'טלוויזיה') {
      const s = d.btn('עונה 1 ▾').props.style;
      check('כפתור העונה ברוחב מלא, כדי שהחצים לא ידלגו עליו', JSON.stringify(s).includes('"flex":1'));
      const before = d.tree.root.findAll(x => x.type === 'TvFocusable' && textOf(x) === 'מתורגם')[0].instance
        ?? d.btn('מתורגם');
      await d.press('מתורגם');
      check('הכפתורים לא נבנים מחדש, והסמן נשאר עליהם',
        (d.btn('מתורגם').instance ?? d.btn('מתורגם')) === before && d.on() === 'מתורגם');
      check('הסמן ההתחלתי עדיין על "הפעל"', d.btn('הפעל').props.hasFocus === true
        && !d.btn('מדובב').props.hasFocus && !d.btn('מתורגם').props.hasFocus);
    }
    d.close();

    d = await open(env, hpd[2]);
    check('פרק מדובב מהמשך צפייה: "מדובב" נבחר ועונה 2', d.on() === 'מדובב' && d.has('עונה 2 ▾'));
    await d.press('מתורגם');
    await d.press('פרק 1');
    check('מעבר גרסה נשאר על אותו פרק', d.log.played[0].id === hp[2].id);
    d.close();

    d = await open(env, sm[HPD]);
    check('קישור לסדרה המדובבת נפתח על "מדובב"', d.on() === 'מדובב' && !d.all().includes(HPD));
    d.close();
  }

  console.log('\n4. החיבור במסך הבית');
  const hs = fs.readFileSync(path.join(root, 'src/screens/HomeScreen.js'), 'utf8');
  check('הבאנר והרשימות על הרשימה המאוחדת',
    (hs.match(/<HeroBanner movies=\{shown\}/g) || []).length === 2 && /shown\.forEach\(m => \{\s*\n\s*if \(!m \|\| m\.is_live\) return;/.test(hs));
  check('החיפוש כולל את שם הגרסה המדובבת', (hs.match(/m\.original_title, m\._dub\]/g) || []).length === 2);
  check('היסטוריה, קישורים ו"הפרק הבא" על הרשימה המלאה',
    /const m = movies\.find\(x => x\.id === h\.media_id\)/.test(hs) && /const epMatch = movies\.find\(/.test(hs)
    && /\? movies\s*\n\s*\.filter\(m => m && !m\.is_live && m\.series_name === item\.series_name\)/.test(hs));

  console.log(failed ? `\n✗ dubs: ${passed} עברו, ${failed} נכשלו` : `\n✓ dubs: ${passed} עברו, 0 נכשלו`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
