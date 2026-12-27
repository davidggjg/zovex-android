#!/usr/bin/env node
/**
 * test-round-160 — הבאגים שנמצאו במעבר על האפליקציה באמולטורים וקריאת הקוד.
 *
 * הקבצים האמיתיים רצים כאן מול שעון, רשת ומודולים נייטיביים מדומים.
 *
 *     node scripts/test-round-160.js
 */
const fs = require('fs');
const path = require('path');
const babel = require('@babel/core');
const React = require('react');
const TR = require('react-test-renderer');
const {act} = TR;

const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (name, cond) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name); }
};

let now = 1e12, timers = [], seq = 0;
const clock = {
  setTimeout: (f, ms) => { const o = {f, at: now + (ms || 0), id: ++seq}; timers.push(o); return o; },
  clearTimeout: o => { timers = timers.filter(x => x !== o); },
  setInterval: (f, ms) => { const o = {f, at: now + ms, every: ms, id: ++seq}; timers.push(o); return o; },
  clearInterval: o => { timers = timers.filter(x => x !== o); },
  Date: class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } },
};
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const go = async ms => {
  const end = now + ms;
  await flush();
  for (;;) {
    const next = timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
    if (!next) break;
    now = next.at;
    if (next.every) next.at += next.every; else timers = timers.filter(x => x !== next);
    next.f();
    await flush();
  }
  now = end;
};

const el = n => { const C = React.forwardRef((p, r) => React.createElement(n, {...p, ref: r}, p.children)); C.displayName = n; return C; };
const alerts = [];
const RN = {
  View: el('View'), Text: el('Text'), Image: el('Image'), ActivityIndicator: el('Spin'),
  ScrollView: el('ScrollView'), Modal: el('Modal'), TouchableOpacity: el('Touch'),
  TextInput: el('TextInput'), KeyboardAvoidingView: el('KAV'),
  StyleSheet: {create: x => x, absoluteFill: {}, absoluteFillObject: {}},
  Platform: {OS: 'android'}, Linking: {openURL: async () => {}},
  Alert: {alert: (...a) => alerts.push(a)},
  NativeModules: {}, NativeEventEmitter: class {},
  DeviceEventEmitter: {
    on: new Set(),
    addListener(n, f) { const o = {n, f}; this.on.add(o); return {remove: () => this.on.delete(o)}; },
    emit(n, e) { for (const o of [...this.on]) if (o.n === n) o.f(e); },
  },
};
function load(file, mocks, globals = {}) {
  const src = fs.readFileSync(path.join(root, file), 'utf8');
  const {code} = babel.transformSync(src, {
    filename: path.join(root, file), babelrc: false, configFile: false,
    presets: [['module:@react-native/babel-preset', {}]],
  });
  const m = {exports: {}};
  const req = id => {
    if (id in mocks) return mocks[id];
    if (id === 'react') return React;
    if (id === 'react-native') return RN;
    if (id.startsWith('.')) {
      const abs = path.relative(root, path.resolve(root, path.dirname(file), id)) + '.js';
      if (fs.existsSync(path.join(root, abs))) return load(abs, mocks, globals);
    }
    return require(id);
  };
  const g = {...clock, AbortController, ...globals};
  new Function('module', 'exports', 'require', ...Object.keys(g), code)(
    m, m.exports, req, ...Object.values(g));
  return m.exports;
}
const def = x => ({__esModule: true, default: x});

(async () => {
  console.log('\n1. נגן הטלוויזיה אחרי שהפקדים נעלמים');
  {
    const sent = [];
    const Video = React.forwardRef((p, r) => {
      React.useImperativeHandle(r, () => ({seek: x => sent.push(x)}));
      return React.createElement('Video', p);
    });
    const Foc = p => React.createElement('Foc', p, p.children);
    const P = load('src/components/TvNativePlayer.js', {
      '../theme/tvScale': {ts: x => x, tvStyles: x => x},
      './playerIcons': {BACK10: 1, FWD10: 2},
      './ZvVideo': def(Video), './TvFocusable': def(Foc),
      '../utils/tvPicture': {getPictureSize: async () => 1, PICTURE_DEFAULT: 1},
    }).default;
    let r;
    await act(async () => { r = TR.create(React.createElement(P, {src: 'https://x/a.mp4'})); });
    const foc = () => r.root.findAllByType('Foc');
    const video = () => r.root.findByType('Video');
    const hidden = () => JSON.stringify(foc()[0].parent.parent.parent.props.style || '').includes('"opacity":0')
      || r.root.findAllByType('View').some(v => JSON.stringify(v.props.style || '').includes('"opacity":0'));
    await act(async () => { video().props.onLoad({duration: 4000}); await go(100); });
    ok('בפתיחה הפקדים מוצגים, והסמן על עצור/נגן', foc().length === 4 && !hidden() && foc()[1].props.focusNow);
    await act(async () => { await go(4500); });
    ok('אחרי 4 שניות הם מוסתרים', hidden());
    ok('אבל עדיין מקבלים את השלט', foc().length === 4);
    await act(async () => { foc()[1].props.onPress(); });
    ok('אישור ראשון מציג אותם ולא עוצר את הסרט', !hidden() && video().props.paused === false);
    await act(async () => { foc()[1].props.onPress(); });
    ok('אישור שני עוצר', video().props.paused === true);
    await act(async () => { foc()[1].props.onPress(); await go(4500); });
    await act(async () => { foc()[2].props.onFocusChange(true); });
    ok('חץ מחזיר את הפקדים', !hidden());
    await act(async () => { foc()[2].props.onPress(); });
    ok('קדימה 10 שניות', sent.pop() === 10);
    // [TV_SPEED]
    const seeks = sent.length;
    const label = () => foc()[3].findByType('Text').props.children;
    const seen = [[label(), video().props.rate]];
    for (let i = 0; i < 3; i++) {
      await act(async () => { foc()[3].props.onPress(); });
      seen.push([label(), video().props.rate]);
    }
    ok('כפתור המהירות: 1x, 1.5x, 2x, וחזרה', JSON.stringify(seen) ===
      JSON.stringify([['1x', 1], ['1.5x', 1.5], ['2x', 2], ['1x', 1]]));
    ok('החלפת מהירות לא קופצת ולא עוצרת', sent.length === seeks && video().props.paused === false);
    await act(async () => { await go(4500); });
    await act(async () => { foc()[3].props.onPress(); });
    ok('כשהכפתורים מוסתרים, אישור רק מציג אותם', !hidden() && video().props.rate === 1);
    await act(async () => { foc()[3].props.onPress(); });
    let kept = 0;
    await act(async () => { r.update(React.createElement(P, {
      src: 'https://x/a.mp4', onRateChange: x => { kept = x; }})); });
    await act(async () => { foc()[3].props.onPress(); });
    ok('הבחירה נמסרת למסך, בשביל הפרק הבא', kept === 2 && video().props.rate === 2);
    let r2;
    await act(async () => { r2 = TR.create(React.createElement(P, {src: 'https://x/n.mp4', initialRate: kept})); });
    ok('והפרק הבא נפתח באותה מהירות', r2.root.findByType('Video').props.rate === 2);
    await act(async () => { r2.unmount(); });
    await act(async () => { video().props.onBuffer({isBuffering: true}); await go(300); });
    const spins = () => r.root.findAllByType('Spin').length;
    const early = spins();
    await act(async () => { await go(600); });
    ok('טעינה באמצע הסרט מציגה גלגל, אבל לא על היסוס קצר', early === 0 && spins() === 1);
    const text = JSON.stringify(r.toJSON());
    ok('זמן של יותר משעה מוצג כשעות', text.includes('1:06:40'));
    await act(async () => { r.update(React.createElement(P, {src: 'https://x/a.mp4', hold: true})); });
    ok('כששואלים "להמשיך מאיפה שעצרת" הנגן לא חוטף את הסמן', foc()[1].props.focusNow === false);
    let sent2 = 0;
    await act(async () => { r.update(React.createElement(P, {
      src: 'https://x/b.mp4', knownDuration: 6000, onProgress: (_, d) => { sent2 = d; }})); });
    await act(async () => { video().props.onProgress({currentTime: 74, seekableDuration: 371}); });
    ok('סרט שעוד מומר מוצג ונשמר עם האורך האמיתי',
      JSON.stringify(r.toJSON()).includes('1:14 / 1:40:00') && sent2 === 6000);
    await act(async () => { r.update(React.createElement(P, {src: 'https://x/live.m3u8', isLive: true})); });
    await act(async () => { video().props.onLoad({duration: 0, isLive: true}); await go(4500); });
    const gone = hidden();
    await act(async () => { RN.DeviceEventEmitter.emit('onHWKeyEvent', {eventType: 'right'}); });
    ok('בערוץ חי, שיש בו כפתור אחד, כל חץ מחזיר אותו', foc().length === 1 && gone && !hidden());
    ok('ובשידור חי אין כפתור מהירות, והמהירות רגילה', video().props.rate === 1);
    await act(async () => { await go(4500); });
    await act(async () => { RN.DeviceEventEmitter.emit('onHWKeyEvent', {eventType: 'select'}); });
    await act(async () => { foc()[0].props.onPress(); });
    ok('ואישור ראשון עדיין רק מציג, בלי לעצור', !hidden() && video().props.paused === false);
    await act(async () => { r.unmount(); });
    ok('ביציאה מהנגן ההאזנה לשלט נסגרת', RN.DeviceEventEmitter.on.size === 0);
  }

  console.log('\n2. רשת שנתקעה');
  {
    let mode = 'hang', calls = 0;
    const fetch = (u, o) => {
      calls++;
      if (mode === 'ok') return Promise.resolve({ok: true, headers: {get: () => '7'}, json: async () => ({latest: '1.0.160'})});
      return new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('aborted'))));
    };
    const api = load('src/api/movies.js', {'../i18n': {getLanguage: () => 'he'}}, {fetch});
    let got = 'pending';
    api.fetchAppVersion().then(v => { got = v; });
    await go(19000);
    const before = got;
    await go(2000);
    ok('בדיקת העדכון מוותרת אחרי 20 שניות במקום לחכות לנצח', before === 'pending' && got === null);
    mode = 'ok';
    ok('והניסיון הבא מצליח', (await api.fetchAppVersion()).latest === '1.0.160');
    mode = 'hang';
    let list = 'pending';
    api.fetchMovies().then(v => { list = v; });
    await go(121000);
    ok('גם הקטלוג לא נתקע לתמיד', Array.isArray(list));
    mode = 'ok'; calls = 0;
    await api.fetchMovies();
    ok('רענון אחריו פונה שוב לשרת', calls === 1);
  }

  console.log('\n3. הודעה לתמיכה שלא נשלחה');
  {
    let online = false;
    alerts.length = 0;
    const api = {
      sendFeedback: async () => online,
      fetchMyFeedback: async () => (online ? {messages: [{from: 'admin', text: 'שלום'}]} : null),
    };
    const M = load('src/components/SupportModal.js', {
      '../i18n': {t: k => k}, '../api/movies': api,
      '../components/TvFocusable': def(p => React.createElement('Foc', p, p.children)),
      '../theme/tvScale': {tvStyles: x => x}, '../theme/metal': {MetalFill: () => null, Ico: () => null},
      '../theme/tokens': {BTN_R: 1}, '../config/links': {},
    }).default;
    const props = {visible: true, user: {email: 'a@b'}, onClose() {}};
    let r;
    online = true;
    await act(async () => { r = TR.create(React.createElement(M, props)); await go(200); });
    online = false;
    await act(async () => { await go(16000); });
    ok('רגע בלי רשת לא מוחק את השיחה', JSON.stringify(r.toJSON()).includes('שלום'));
    const input = () => r.root.findByType('TextInput');
    await act(async () => { input().props.onChangeText('הסרט נתקע'); });
    await act(async () => {
      r.root.findAllByType('Foc').find(x => 'disabled' in x.props).props.onPress(); await go(50);
    });
    ok('הטקסט חוזר לתיבה', input().props.value === 'הסרט נתקע');
    ok('ואומרים שלא נשלח', alerts.length === 1 && /לא נשלחה/.test(alerts[0][0]));
    r.unmount();
  }

  console.log('\n4. הורדה שהשירות שלה עוד לא עלה');
  {
    let phase = 'idle', cb = null;
    const files = {};
    const store = {};
    const fsx = {
      DocumentDirectoryPath: '/d', exists: async p => p in files || p === '/d/zvxdl',
      mkdir: async () => {}, unlink: async p => { delete files[p]; },
      readDir: async () => Object.keys(files).map(p => ({name: p.split('/').pop(), path: p})),
      readFile: async p => files[p], writeFile: async (p, v) => { files[p] = v; },
    };
    const MovieDownloader = {start: async () => true, status: async () => ({phase})};
    const dl = load('src/api/downloads.js', {
      'react-native-fs': def(fsx),
      '@react-native-async-storage/async-storage': def({
        getItem: async k => store[k] ?? null, setItem: async (k, v) => { store[k] = v; }}),
      'react-native': {...RN, NativeModules: {SecureDownload: {}, MovieDownloader},
        NativeEventEmitter: class { addListener(_, f) { cb = f; return {remove() { cb = null; }}; }}},
      '../utils/videoSource': {downloadableUrl: () => 'https://x/a.mp4'},
    });
    let state = 'running';
    const run = dl.downloadItem({id: 5, title: 'סרט'}).then(v => { state = v; }, e => { state = e; });
    await go(500);
    ok('"עוד לא התחיל" אינו "בוטל"', state === 'running');
    phase = 'downloading';
    await go(5000);
    ok('וההורדה נשארת פתוחה כל עוד היא רצה', state === 'running' && !!cb);
    files['/d/zvxdl/5.zvx'] = 'x';
    files['/d/zvxdl/5.done.json'] = JSON.stringify({securePath: '/d/zvxdl/5.zvx', sizeBytes: 9});
    phase = 'idle';
    cb({phase: 'idle'});
    await run;
    ok('בסיום נשמרת עם השם שלה', state.title === 'סרט');
    state = 'running';
    dl.downloadItem({id: 6, title: 'ב'}).then(v => { state = v; }, e => { state = e; });
    await go(6000);
    ok('שירות שלא עלה בכלל לא משאיר הורדה תלויה', state instanceof Error);
  }

  console.log('\n5. לוח שידורים, כניסה עם Google וכיוון הטקסט');
  {
    let up = false;
    const epg = load('src/api/epg.js', {}, {fetch: async () => {
      if (!up) throw new Error('offline');
      return {ok: true, json: async () => ({programs: [{start: 1, end: 2, title: 'א'}]})};
    }});
    const a = await epg.fetchChannelSchedule({custom_slug: 'x'});
    up = true;
    const b = await epg.fetchChannelSchedule({custom_slug: 'x'});
    ok('כישלון רשת לא נשמר כ"אין לוח"', a.length === 0 && b.length === 1);

    const {signInMessage} = load('src/utils/signInError.js', {});
    ok('כישלון כניסה מוסבר, ביטול לא', /./.test(signInMessage({code: '10'}) || '') &&
      !signInMessage({code: '12501'}));

    const {rtl} = load('src/utils/rtl.js', {});
    ok('שורה עברית שמתחילה ב-ZOVEX מסודרת מימין', rtl('ZOVEX חינמי\nabc') === '\u200FZOVEX חינמי\nabc');
  }

  console.log('\n6. הצד הנייטיב של הטלוויזיה');
  {
    const kt = fs.readFileSync(path.join(root,
      'android/app/src/main/java/com/zovexapp/TvFocusableViewManager.kt'), 'utf8');
    ok('פינות עגולות וקו מתאר מגיעים לרכיב', /class TvFocusableViewManager : ReactViewManager\(\)/.test(kt));
    ok('גלילה שמשאירה את המסגרת שלמה', /if \(gainFocus\) post \{ revealWithMargin\(\) \}/.test(kt));
    const prof = fs.readFileSync(path.join(root, 'src/components/ProfilePanel.js'), 'utf8');
    ok('פרופיל: מסגרת הסימון לא נחתכת בטלוויזיה',
      /overflow: IS_TV \? 'visible' : 'hidden'/.test(prof));
    const set = fs.readFileSync(path.join(root, 'src/screens/SettingsScreen.js'), 'utf8');
    ok('הגדרות: בעברית השם מימין, ומסגרת הסימון לא נחתכת בטלוויזיה',
      /const row = \[s\.row, he && s\.rowHe\]/.test(set) && !/style=\{s\.row\}/.test(set) &&
      /overflow: IS_TV \? 'visible' : 'hidden'/.test(set));
    const cards = fs.readFileSync(path.join(root, 'src/screens/HomeScreen.js'), 'utf8');
    ok('בטלוויזיה המסגרת לא חותכת את השנה בכרטיס',
      /card: IS_TV \? \{borderRadius: radius\.card, overflow: 'hidden', paddingBottom: 6\}/.test(cards));
    const zv = fs.readFileSync(path.join(root,
      'android/app/src/main/java/com/zovexapp/player/ZvPlayerView.kt'), 'utf8');
    ok('ערוץ חי שהתמונה בו נעצרה והקול ממשיך — נפתח מחדש, ואז עובר למפענח תוכנה',
      /renderedOutputBufferCount/.test(zv) && /val shouldMove = p\.isPlaying && p\.videoFormat != null/.test(zv) &&
      /if \(!pictureReopened && !softwareHelped\) \{\s*pictureReopened = true/.test(zv) &&
      /softwareHelped = true\s*switchToSoftwareAvc\(\)/.test(zv));
    ok('רשת איטית שמתקדמת וערוץ רדיו עם תמונה קבועה לא נפתחים מחדש שוב ושוב',
      /if \(!hasData && buffered > loadingHad \+ 300\)/.test(zv) &&
      /else if \(!pictureGaveUp\) \{[\s\S]{0,160}pictureGaveUp = true\s*reopenLive\(\)/.test(zv));
    ok('ערוץ חי שנתקע בטעינה נפתח מחדש עד 3 פעמים, ואז מוצגת שגיאה ולא גלגל אינסופי',
      /val stuck = loadEmitted && p\.playWhenReady && pendingRetry == null/.test(zv) &&
      /if \(liveReopens >= MAX_LIVE_REOPENS\) \{\s*liveReopens = 0\s*p\.stop\(\)\s*emitLiveEnded\(\)/.test(zv) &&
      /MAX_LIVE_REOPENS = 3/.test(zv));
    ok('הבדיקה הזו לא נוגעת בסרטים, ונעצרת כשהנגן נסגר',
      /if \(released \|\| !isLive\) return\s*checkLoading\(\)\s*checkPicture\(\)/.test(zv) &&
      (zv.match(/removeCallbacks\(pictureWatch\)/g) || []).length === 2);
    ok('אחרי שהנגן יורד, מסך השגיאה נראה כולו גם במכשיר איטי',
      /onDetachedFromWindow\(\) \{\s*clearVideoHole\(\)/.test(zv) &&
      /longArrayOf\(300, 800, 1_500, 3_000, 5_000\)\) root\.postDelayed\(ask, wait\)/.test(zv));
    const hs = fs.readFileSync(path.join(root, 'src/screens/HomeScreen.js'), 'utf8');
    ok('מועדפים ריקים וקטגוריה ריקה לא מציעים לבדוק את האיות',
      /cat === 'מועדפים' && !qTokens\.length \? \([\s\S]{0,260}home\.favoritesEmpty/.test(hs) &&
      !/>נסו מילה אחרת או בדקו את האיות</.test(hs));
    const pip = fs.readFileSync(path.join(root,
      'android/app/src/main/java/com/zovexapp/PipModule.kt'), 'utf8');
    ok('באנדרואיד 11 המסך לא עולה אל מתחת לשורת השעון',
      /var f = View\.SYSTEM_UI_FLAG_HIDE_NAVIGATION or\s*View\.SYSTEM_UI_FLAG_IMMERSIVE_STICKY\s*if \(full\)/.test(pip));
    const up = fs.readFileSync(path.join(root, 'src/components/UpdateScreen.js'), 'utf8');
    ok('מכשיר בלי מסך הרשאת התקנה ממשיך בעדכון',
      /openInstallSettings\(\)\.catch\(\(\) => \{\s*resumeStart\.current = false;\s*start\(true\);/.test(up));
  }

  console.log(`\n${fail ? '✗' : '✓'} ${pass} עברו, ${fail} נכשלו`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
