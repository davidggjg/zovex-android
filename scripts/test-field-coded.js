#!/usr/bin/env node
/**
 * test-field-coded — שלושה תיקונים מ-1.0.156.
 *
 *  1. [FIELD_CODED_LIVE]      ערוץ 1080i שכל תמונה בו נשלחת כשני חצאים.
 *  2. [TV_RESUME_AFTER_LOAD]  "המשך מכאן" בטלוויזיה אחרי שהסרט כבר נטען.
 *  3. [RESUME_POINT_IS_SAFE]  המקום השמור לא נדרס בזמן שהשאלה על המסך.
 *
 * 2 ו-3 מריצים את הרכיבים האמיתיים מול נגן מדומה, ולא קוראים אותם כטקסט.
 *
 *     node scripts/test-field-coded.js
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');
const babel = require('@babel/core');
const React = require('react');
const TR = require('react-test-renderer');

const root = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '\n      ' + extra : '')); }
};
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

// ── 1. החיבור הנייטיבי ────────────────────────────────────────────────
console.log('\n1. שידור שזור');
const kt = read('android/app/src/main/java/com/zovexapp/player/ZvPlayerView.kt');
const jv = read('android/app/src/main/java/com/zovexapp/player/FieldAwareHlsExtractorFactory.java');
t('רק שידור חי עובר דרך העטיפה', /if \(!isLive\) return stock/.test(kt));
t('העטיפה יושבת על המפעל הרגיל עם אותם דגלים',
  /val stock = DefaultHlsExtractorFactory\(tsFlags, true\)/.test(kt)
  && /setExtractorFactory\(hlsExtractorFactory\(tsFlags\)\)/.test(kt));
t('[WHOLE_PICTURES] חתיכה בלי תמונה מחכה לתמונה שאחריה, בכל ערוץ',
  /if \(!takeSlicesBefore\(end\)\) \{[\s\S]{0,260}pendingFlags \|= flags;\s*return;/.test(jv)
  && !/!fieldCoded \|\| cryptoData/.test(jv));
t('[WHOLE_PICTURES] גם ערוץ שהוא קובץ TS אחד מתמשך, ורק בשידור חי',
  /if \(!isLive\) extractors\s*else FieldAwareHlsExtractorFactory\.wrap\(/.test(kt)
  && /ProgressiveMediaSource\.Factory\(dataSourceFactory\(\), repaired\)/.test(kt));
t('[DEAD_PICTURE_IS_AN_ERROR] תמונה שמתה סופית היא שגיאה, ורדיו ממשיך לנגן',
  /pictureGaveUp = true\s*reopenLive\(\)\s*\} else if \(realVideo\) \{[\s\S]{0,160}p\.stop\(\)\s*emitLiveEnded\(\)/.test(kt)
  && /if \(fieldCoded \|\| frames >= REAL_VIDEO_FRAMES\) realVideo = true/.test(kt));
t('וידאו שאינו H.264 מועבר כמו שהוא',
  /if \(!inspecting \|\| cryptoData != null\)[\s\S]{0,220}delegate\.sampleMetadata\(timeUs, flags, size, offset, cryptoData\)/.test(jv));
t('הגדרות הכתוביות מועברות הלאה',
  /delegate\.setSubtitleParserFactory/.test(jv) && /delegate\.getOutputTextFormat/.test(jv));
t('מפענח תוכנה רק בערוץ כזה, ורק פעם אחת',
  /if \(isLive && fieldCoded && !softwareAvc && e\.errorCode in 4000\.\.4999\)/.test(kt)
  && /!fieldCoded \|\| softwareAvc \|\| firstFrameEmitted\) return/.test(kt));
t('ערוץ חדש מתחיל נקי', /fieldCoded = false\s*\n\s*softwareAvc = false/.test(kt));

// ── טעינת רכיבים אמיתיים מול סביבה מדומה ──────────────────────────────
// אותו רכיב בכל גישה: רכיב חדש בכל ציור היה מרכיב את הנגן מחדש ומסתיר את הבאג.
const hosts = new Map();
const host = n => {
  if (!hosts.has(n)) {
    const C = React.forwardRef((p, r) => React.createElement(n, p, p.children));
    C.displayName = n;
    hosts.set(n, C);
  }
  return hosts.get(n);
};
const seeks = [];
let video = null;
const Video = React.forwardRef((p, ref) => {
  video = p;
  React.useImperativeHandle(ref, () => ({seek: s => seeks.push(s), pause() {}, resume() {}}));
  return null;
});
const saved = [];
let answerProgress = null;
const RN = new Proxy({
  StyleSheet: {create: o => o, absoluteFill: {}, flatten: o => o},
  Platform: {OS: 'android', Version: 34, isTV: true, select: o => o.android},
  Dimensions: {get: () => ({width: 960, height: 540}), addEventListener: () => ({remove() {}})},
  PixelRatio: {get: () => 2, getFontScale: () => 1, roundToNearestPixel: x => x},
  AppState: {addEventListener: () => ({remove() {}}), currentState: 'active'},
  StatusBar: Object.assign(host('StatusBar'), {setHidden() {}}),
  DeviceEventEmitter: {addListener: () => ({remove() {}})},
  NativeModules: {}, requireNativeComponent: host,
}, {get: (o, k) => (k in o ? o[k] : typeof k === 'string' && k !== '__esModule' ? host(k) : undefined)});
const mocks = [
  [/^react$/, React],
  [/^react-native$/, RN],
  [/\/ZvVideo$/, {__esModule: true, default: Video}],
  [/\/isTv$/, {__esModule: true, IS_TV: true}],
  [/\/TvFocusable$/, {__esModule: true, default: host('TvFocusable'), IS_TV: true}],
  [/\/NativePlayer$/, {__esModule: true, default: host('NativePlayer')}],
  [/async-storage/, {__esModule: true, default: {getItem: async () => null, setItem: async () => {}}}],
  [/react-native-webview/, {__esModule: true, WebView: host('WebView')}],
  [/google-signin/, {__esModule: true, GoogleSignin: {hasPlayServices: async () => false}}],
  [/\/api\/movies$/, {__esModule: true,
    loadProgress: () => new Promise(r => { answerProgress = r; }),
    saveProgress: async (id, pos) => { saved.push(pos); },
    saveHistory: async () => {}}],
  [/\/playerDiag$/, {__esModule: true, getPlayerDiag: async () => false}],
  [/\/tvPicture$/, {__esModule: true, getPictureSize: async () => 1, PICTURE_DEFAULT: 1}],
];
const cache = new Map();
const isImage = f => /\.(png|webp|jpe?g)$/.test(f);
function load(abs) {
  if (isImage(abs)) {
    if (!fs.existsSync(abs)) throw new Error('חסרה תמונה ' + abs);
    return 1;
  }
  const f = [abs, abs + '.js', path.join(abs, 'index.js')].find(x => fs.existsSync(x) && fs.statSync(x).isFile());
  if (!f) throw new Error('חסר ' + abs);
  if (cache.has(f)) return cache.get(f).exports;
  const out = babel.transformSync(fs.readFileSync(f, 'utf8'), {
    configFile: false, babelrc: false, filename: f,
    presets: [[require.resolve('@babel/preset-env'), {targets: {node: 'current'}, modules: 'commonjs'}],
              require.resolve('@babel/preset-react')],
  }).code;
  const m = new Module(f, null);
  m.filename = f; m.paths = Module._nodeModulePaths(path.dirname(f));
  cache.set(f, m);
  m.require = id => {
    const hit = mocks.find(([re]) => re.test(id));
    if (hit) return hit[1];
    return id.startsWith('.') ? load(path.resolve(path.dirname(f), id)) : require(id);
  };
  m._compile(out, f);
  return m.exports;
}

global.fetch = async () => ({ok: false, status: 404});
const act = fn => TR.act(fn);
const byText = (tree, txt) => tree.root.findAll(n => n.type === 'TvFocusable'
  && n.findAll(x => x.type === 'Text' && x.props.children === txt).length > 0)[0];

(async () => {
  // ── 2. נגן הטלוויזיה לבדו ─────────────────────────────────────────────
  console.log('\n2. "המשך מכאן" בטלוויזיה');
  const Tv = load(path.join(root, 'src/components/TvNativePlayer')).default;
  const el = p => React.createElement(Tv, {src: 'https://x/stream/1/2', isLive: false, startTime: 0, ...p});
  let tree;
  await act(async () => { tree = TR.create(el({hold: true})); });
  t('הסרט לא מתנגן מאחורי השאלה', video.paused === true);
  await act(async () => { video.onLoad({duration: 7200}); video.onProgress({currentTime: 1, seekableDuration: 7200}); });
  await act(async () => { tree.update(el({hold: false, startTime: 1800})); });
  t('נבחר "המשך" אחרי הטעינה → קפיצה ל-30:00', seeks.join() === '1800', 'קיבלנו ' + seeks.join());
  t('ואז הניגון מתחיל', video.paused === false);

  seeks.length = 0;
  await act(async () => { tree.unmount(); tree = TR.create(el({hold: true})); });
  await act(async () => { tree.update(el({hold: false, startTime: 1800})); });
  t('נבחר לפני הטעינה → עוד לא מדלגים', seeks.length === 0);
  await act(async () => { video.onLoad({duration: 7200}); });
  t('...ומדלגים פעם אחת כשהסרט נטען', seeks.join() === '1800', 'קיבלנו ' + seeks.join());

  seeks.length = 0;
  await act(async () => { video.onProgress({currentTime: 7195, seekableDuration: 7200}); });
  const fwd = tree.root.findAll(n => n.type === 'TvFocusable')[2];
  await act(async () => { fwd.props.onPress(); });
  t('+10 ליד הסוף לא עובר את סוף הסרט', seeks.join() === '7198', 'קיבלנו ' + seeks.join());
  await act(async () => { tree.unmount(); });

  // ── 3. המסך המלא ──────────────────────────────────────────────────────
  console.log('\n3. המקום השמור');
  seeks.length = 0;
  const Screen = load(path.join(root, 'src/screens/PlayerScreen')).default;
  const nav = {goBack() {}, replace() {}, navigate() {}};
  const screen = () => React.createElement(Screen, {navigation: nav, route: {params: {
    movie: {id: 'm1', title: 'סרט', type: 'direct', video_url: 'https://x/a.mp4'}, userId: 'u', startTime: 0}}});
  await act(async () => { tree = TR.create(screen()); });
  await act(async () => { video.onLoad({duration: 7200}); video.onProgress({currentTime: 7, seekableDuration: 7200}); });
  await act(async () => { answerProgress(1800); });
  t('השאלה על המסך והסרט מוחזק', !!byText(tree, 'המשך מכאן') && video.paused === true);
  await act(async () => { video.onProgress({currentTime: 9, seekableDuration: 7200}); });
  await act(async () => { tree.unmount(); });
  t('יצאנו בלי לענות → כלום לא נשמר מעל 30:00', saved.length === 0, 'נשמר ' + saved.join());

  seeks.length = 0; saved.length = 0;
  await act(async () => { tree = TR.create(screen()); });
  await act(async () => { video.onLoad({duration: 7200}); });
  await act(async () => { answerProgress(1800); });
  await act(async () => { byText(tree, 'המשך מכאן').props.onPress(); });
  t('"המשך מכאן" במסך האמיתי → קפיצה ל-30:00 וניגון',
    seeks.join() === '1800' && video.paused === false, seeks.join());
  await act(async () => { video.onProgress({currentTime: 1805, seekableDuration: 7200}); });
  t('ומכאן השמירה עובדת כרגיל', saved.join() === '1805', 'נשמר ' + saved.join());
  await act(async () => { tree.unmount(); });

  // ── 4. טלפון ──────────────────────────────────────────────────────────
  console.log('\n4. נגן הטלפון');
  const np = read('src/components/NativePlayer.js');
  t('‎inPip‎ מוצהר לפני שמשתמשים בו',
    np.indexOf('const [inPip, setInPip]') < np.indexOf('[shown, inPip, onControlsChange]'));
  t('דילוג חדש מבטל את אימות הדילוג הקודם',
    /const seekTo = t => \{[\s\S]{0,320}verifySeekRef\.current = null;/.test(np));

  console.log(fail ? `\n✗ field-coded: ${pass} passed, ${fail} failed`
                   : `\n✓ field-coded: ${pass} passed, 0 failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
