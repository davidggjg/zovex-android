// ── תיקוני הנגנים 1.0.150 ─────────────────────────────────────────────
// לייב: נייטיבי ראשון בטלפון, באפר מוכח, ממסר רק ל-HLS, rtsp לא נזרק.
// סרטים: בוררות seek, מיקום מדויק בלי מקסימום, seek לא נוחת על הסוף.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
let pass = 0, fail = 0;
const t = (name, cond) => {
  if (cond) { pass++; } else { fail++; console.log('  ✗ ' + name); }
};

// טוענים מודולי ESM כטקסט ומעריכים את הפונקציות הטהורות בלבד.
function loadPure(file, names) {
  let src = read(file)
    .replace(/^import[\s\S]*?;$/gm, '')
    .replace(/export const SITE_ORIGIN[^;]*;/, '')
    .replace(/^export /gm, '');
  src = src.replace(/const RELAY_PREFIX = `\$\{SITE_ORIGIN\}[^`]*`;/,
    "const RELAY_PREFIX = 'https://zovex.duckdns.org/hls-relay/';");
  src = src.replace(/const RELAY_HOST = [^;]+;/,
    "const RELAY_HOST = 'zovex.duckdns.org';");
  src = 'const cleanVideoRef = u => String(u || "").trim();\n' + src;
  const fn = new Function(src + '\nreturn {' + names.join(',') + '};');
  return fn();
}

const {seekTargetFor} = loadPure('src/utils/seekBar.js', ['seekTargetFor']);
t('seek לסוף עוצר 2ש לפני', seekTargetFor(300, 300, 3600) === 3598);
t('seek אורך אינסופי = null', seekTargetFor(10, 300, Infinity) === null);
t('seek מיקום לא מספרי = null', seekTargetFor(undefined, 300, 3600) === null);
t('seek אמצע תקין', seekTargetFor(150, 300, 3600) === 1800);

const ls = loadPure('src/utils/liveSource.js',
  ['streamVariants', 'channelSources', 'isXtreamStyle']);
t('VOD mkv: דרך אחת בלבד, בלי HLS על קובץ',
  ls.streamVariants('https://h/movie.mkv', {isLive: false}).length === 1);
t('לייב ts: progressive ואז HLS',
  ls.streamVariants('https://h/live/u/p/1.ts', {isLive: true}).length === 2);
t('rtsp לא נזרק מרשימת המקורות',
  ls.channelSources({video_url: 'rtsp://h.example/stream1'})
    .some(u => u.startsWith('rtsp://')));
t('ממסר לא נוסף ל-TS גולמי',
  !ls.channelSources({video_url: 'http://h.example/live/u/p/1.ts'})
    .some(u => u.includes('/hls-relay/')));
t('ממסר כן נוסף ל-HLS',
  ls.channelSources({video_url: 'https://h.example/p/index.m3u8'})
    .some(u => u.includes('/hls-relay/')));
t('ממסר לא נוסף ל-Xtream בלי סיומת',
  !ls.channelSources({video_url: 'http://h.example/u/p/123'})
    .some(u => u.includes('/hls-relay/')));

const ps = read('src/screens/PlayerScreen.js');
const np = read('src/components/NativePlayer.js');
const tv = read('src/components/TvNativePlayer.js');
const mf = read('android/app/src/main/AndroidManifest.xml');

t('לייב נייטיבי בלבד [ZV_PLAYER_CORE]',
  !/browserFirstLive|buildPlayerHtml/.test(ps) && /NativePlayer/.test(ps));
t('באפר לייב מוכח 50/50/2.5/5',
  /minBufferMs: 50000,\s*\n\s*maxBufferMs: 50000,\s*\n\s*bufferForPlaybackMs: 2500,\s*\n\s*bufferForPlaybackAfterRebufferMs: 5000/.test(np));
t('באפר VOD מפורש', /const VOD_BUFFER = \{/.test(np)
  && /bufferConfig=\{isLive \? LIVE_BUFFER : VOD_BUFFER\}/.test(np));
t('בוררות seek קיימת [PENDING_SEEK_ARBITRATION]',
  /pendingSeekRef/.test(np) && /stale/.test(np));
t('אין מקסימום במיקום חזרה [EXACT_RESUME_POINT]',
  !/Math\.max\(progressRef\.current\.position \|\| 0, resumeAt \|\| 0\)/.test(ps)
  && !/Math\.max\(resumeFromRef\.current \|\| 0, startTime \|\| 0\)/.test(np));
t('לייב לא שומר מיקום [LIVE_HAS_NO_RESUME]',
  /movie\.is_live\) return;/.test(ps));
t('תקציב replay בנייטיב, מתאפס ב-READY',
  /retryCount = 0/.test(read('android/app/src/main/java/com/zovexapp/player/ZvPlayerView.kt')));
t('אין מנוע וידאו ב-WebView [ZV_PLAYER_CORE]',
  !/previewSeek|hlsJsSource|shakaPlayerSource/.test(ps));
t('אין רענון WebView בכלל', !/_startRefresh/.test(ps));
t('טלוויזיה: באפרינג אינו עצירה',
  /bufferingRef/.test(tv) && /Buffering is not a viewer pause/.test(tv));
t('תיוג מצביעים כבוי [S25]',
  /allowNativeHeapPointerTagging="false"/.test(mf));
t('versions in gradle and JS agree',
  (function () {
    const g = read('android/app/build.gradle');
    const m = g.match(/versionName "([\d.]+)"/);
    return !!m && read('src/api/movies.js')
      .includes("APP_VERSION = '" + m[1] + "'");
  })(),
  'נעילת מספר מילולי שברה את הבדיקה בכל העלאת גרסה');

t('זהות source יציבה [STABLE_SOURCE_IDENTITY]',
  /const vidSource = useMemo/.test(np) && /const vidSource = useMemo/.test(tv));
t('מהירות שומרת מקום [RATE_KEEPS_THE_PLACE]', /RATE_KEEPS_THE_PLACE/.test(np));
t('לייב replay בלי remount — בנייטיב',
  /same instance/.test(read('android/app/src/main/java/com/zovexapp/player/ZvPlayerView.kt')));
t('seek מאומת [SEEK_LANDING_VERIFIED]', /SEEK_LANDING_VERIFIED/.test(np));

console.log(fail ? `\n✗ תיקוני נגנים: ${pass} עברו, ${fail} נכשלו`
                 : `\n✓ תיקוני נגנים: ${pass} עברו, 0 נכשלו`);
process.exit(fail ? 1 : 0);
