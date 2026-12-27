#!/usr/bin/env node
/**
 * test-reconnect — שלוש תקלות שדווחו על 1.0.158.
 *
 *  1. [RECONNECT_IS_NOT_A_PAUSE]  ניתוק של רגע השאיר ערוץ או סרט מושהים.
 *  2. [SCREEN_STAYS_ON]           המסך החשיך באמצע צפייה.
 *  3. [REMOVE_DELETES_THE_FILE]   קובץ העדכון נמחק לפני ההתקנה.
 *
 * 1 מריץ את נגן הטלפון האמיתי מול סדר האירועים שהנגן הנייטיבי שולח.
 *
 *     node scripts/test-reconnect.js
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
  Platform: {OS: 'android', Version: 34, isTV: false, select: o => o.android},
  Dimensions: {get: () => ({width: 960, height: 540}), addEventListener: () => ({remove() {}})},
  PixelRatio: {get: () => 2, getFontScale: () => 1, roundToNearestPixel: x => x},
  AppState: {addEventListener: () => ({remove() {}}), currentState: 'active'},
  StatusBar: Object.assign(host('StatusBar'), {setHidden() {}}),
  DeviceEventEmitter: {addListener: () => ({remove() {}})},
  NativeModules: {}, BackHandler:{addEventListener:()=>({remove(){}})},NativeEventEmitter:class{addListener(){return{remove(){}}}},PanResponder:{create:()=>({panHandlers:{}})},I18nManager:{isRTL:false},
  Easing:new Proxy({},{get:()=>()=>x=>x}),Animated:{View:host('View'),Value:class{setValue(){}stopAnimation(){}interpolate(){return 0}},timing:()=>({start(){},stop(){}}),sequence:()=>({start(){}}),parallel:()=>({start(){}})}, requireNativeComponent: host,
}, {get: (o, k) => (k in o ? o[k] : typeof k === 'string' && k !== '__esModule' ? host(k) : undefined)});
const mocks = [
  [/^react$/, React],
  [/^react-native$/, RN],
  [/\/ZvVideo$/, {__esModule: true, default: Video}],
  [/\/isTv$/, {__esModule: true, IS_TV: false}],
  [/\/TvFocusable$/, {__esModule: true, default: host('TvFocusable'), IS_TV: true}],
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


const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  console.log('\n1. ניתוק וחיבור מחדש');
  const NP = load(path.join(root, 'src/components/NativePlayer')).default;
  // מה שהמסך ביקש מהנגן אחרי ‎PLAY_SYNC_MS‎, כלומר לפני החיבור מחדש.
  const pausedAfter = async (isLive, events) => {
    let tree;
    const told = [];
    await act(async () => {
      tree = TR.create(React.createElement(NP, {
        src: isLive ? 'http://h/live/a/b/1.ts' : 'https://x/stream/1/2', isLive, title: 'x',
        onPlayingChange: v => told.push(v), onError() {}}));
    });
    await act(async () => {
      video.onBuffer({isBuffering: true});
      video.onLoad({duration: isLive ? 0 : 7200, isLive});
      video.onBuffer({isBuffering: false});
      video.onPlaybackStateChanged({isPlaying: true, isSeeking: false, wantsPlay: true});
    });
    await act(async () => {
      for (const [k, v] of events) video[k](v);
      await sleep(800);
    });
    const res = {paused: video.paused, told: told.join()};
    await act(async () => { tree.unmount(); });
    return res;
  };
  const waiting = {isPlaying: false, isSeeking: false, wantsPlay: true};
  const stopped = {isPlaying: false, isSeeking: false, wantsPlay: false};
  const dropped = [['onBuffer', {isBuffering: true}], ['onPlaybackStateChanged', waiting],
    ['onBuffer', {isBuffering: false}], ['onPlaybackStateChanged', waiting]];
  let r = await pausedAfter(true, [['onPlaybackStateChanged', waiting]]);
  t('הספק סגר את החיבור: הערוץ לא נרשם כמושהה', !r.paused && r.told === 'true', JSON.stringify(r));
  r = await pausedAfter(true, dropped);
  t('שגיאת רשת בערוץ: לא נרשם כמושהה', !r.paused && r.told === 'true', JSON.stringify(r));
  r = await pausedAfter(false, dropped);
  t('שגיאת רשת בסרט: לא נרשם כמושהה', !r.paused && r.told === 'true', JSON.stringify(r));
  r = await pausedAfter(false, [['onPlaybackStateChanged', stopped]]);
  t('המערכת עצרה (שיחה, אוזניות): המסך כן מראה "מושהה"', r.paused && r.told === 'true,false', JSON.stringify(r));
  r = await pausedAfter(false, [['onPlaybackStateChanged', waiting], ['onPlaybackStateChanged', stopped]]);
  t('עצירה אמיתית באמצע המתנה נקלטת', r.paused, JSON.stringify(r));

  const kt = read('android/app/src/main/java/com/zovexapp/player/ZvPlayerView.kt');
  t('הנגן מדווח מה רצו, וסוף של סרט אינו המתנה',
    /putBoolean\("wantsPlay", wantsPlay\(\)\)/.test(kt)
    && /p\.playWhenReady && \(isLive \|\| p\.playbackState != Player\.STATE_ENDED\)/.test(kt));

  console.log('\n2. המסך נשאר דלוק');
  t('דלוק כל עוד רוצים ניגון', /keepScreenOn = !released && wantsPlay\(\)/.test(kt));
  t('מתעדכן בהפעלה, בהשהיה ובכל שינוי מצב',
    /onPlayWhenReadyChanged\([^)]*\) \{\s*updateKeepScreenOn\(\)/.test(kt)
    && /onPlaybackStateChanged\(state: Int\) \{\s*updateKeepScreenOn\(\)/.test(kt));
  t('ומשתחרר כשיוצאים מהנגן', /released = true\s*\n\s*keepScreenOn = false/.test(kt));

  console.log('\n3. קובץ העדכון');
  const dl = read('android/app/src/main/java/com/zovexapp/ApkDownloadModule.kt');
  const clear = dl.slice(dl.indexOf('fun clear(promise'));
  t('‎clear‎ לא מוחק את ההורדה, ולכן הקובץ נשאר למתקין',
    clear.length > 50 && !/\.remove\(id\)|target\(\)\.delete/.test(clear) && /clearId\(\)/.test(clear));
  const start = dl.slice(dl.indexOf('fun start('), dl.indexOf('fun status('));
  t('ההורדה הקודמת מנוקה לפני שמתחילה חדשה',
    start.indexOf('manager.remove(done)') > 0
    && start.indexOf('manager.remove(done)') < start.indexOf('target().delete()'));

  console.log(fail ? `\n✗ ${pass} עברו, ${fail} נכשלו` : `\n✓ ${pass} עברו, 0 נכשלו`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
