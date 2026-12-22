// [ZV_PLAYER_CORE] 1.0.150 professional player rebuild.
// Routing decisions (pure) + native-core configuration pins + proof
// the old engines are gone.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const exists = p => fs.existsSync(path.join(root, p));
let pass = 0, fail = 0;
const t = (name, cond) => {
  if (cond) { pass++; } else { fail++; console.log('  ✗ ' + name); }
};

function loadPure(file, names) {
  const src = read(file).replace(/^export /gm, '');
  return new Function(src + '\nreturn {' + names.join(',') + '};')();
}
const {classifyPlayerError, routeForError} =
  loadPure('src/utils/playerRouting.js', ['classifyPlayerError', 'routeForError']);
const err = (errorCode, errorString = '', mimeType = '') =>
  ({error: {errorCode, errorString, mimeType}});

t('audio decoder error -> /vh',
  routeForError(err(4003, 'decoding failed', 'audio/ac3')) === 'vh');
t('video decoder error -> /vt',
  routeForError(err(4005, 'unsupported', 'video/hevc')) === 'vt');
t('container unsupported (3003) -> /vt',
  routeForError(err(3003, 'ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED')) === 'vt');
t('network error after native retries -> error screen, no conversion',
  routeForError(err(2001)) === 'error-screen');
t('healthy playback never routes (no diagnosis path)',
  classifyPlayerError(err(0)) === 'other');
t('/vh already tried + audio error -> /vt',
  routeForError(err(4003, '', 'audio/dts'), {triedVh: true}) === 'vt');
t('both conversions tried -> error screen',
  routeForError(err(4003, '', 'audio/dts'), {triedVh: true, triedVt: true})
    === 'error-screen');
t('live error -> next source only',
  routeForError(err(2001), {isLive: true}) === 'next-source');
t('behind live window classified',
  classifyPlayerError(err(1002)) === 'behind-live-window');

const kt = read('android/app/src/main/java/com/zovexapp/player/ZvPlayerView.kt');
t('live LoadControl 50/50/2.5/5 explicit',
  /setBufferDurationsMs\(50_000, 50_000, 2_500, 5_000\)/.test(kt));
t('VOD LoadControl 50/90 + back buffer',
  /setBufferDurationsMs\(50_000, 90_000, 2_500, 5_000\)/.test(kt)
  && /setBackBuffer\(60_000, true\)/.test(kt));
t('prioritize time over size', /setPrioritizeTimeOverSizeThresholds\(true\)/.test(kt));
t('extension renderer ON, never PREFER',
  /EXTENSION_RENDERER_MODE_ON/.test(kt) && !/EXTENSION_RENDERER_MODE_PREFER/.test(kt));
t('decoder fallback + float output off',
  /setEnableDecoderFallback\(true\)/.test(kt)
  && /setEnableAudioFloatOutput\(false\)/.test(kt));
t('TS flags unconditional + timestamp search bytes',
  /FLAG_ALLOW_NON_IDR_KEYFRAMES/.test(kt) && /FLAG_DETECT_ACCESS_UNITS/.test(kt)
  && /338_400/.test(kt) && /DefaultHlsExtractorFactory\(tsFlags/.test(kt));
t('HLS live configuration 15s, speed locked',
  /setTargetOffsetMs\(15_000\)/.test(kt) && /setMinPlaybackSpeed\(1\.0f\)/.test(kt));
t('stock load error policy, not flattened',
  /DefaultLoadErrorHandlingPolicy\(\)/.test(kt)
  && !/DefaultLoadErrorHandlingPolicy\(\d/.test(kt));
t('live recovery bounded 5x/3s same instance',
  /retryCount < 5/.test(kt) && /scheduleRetry\(3_000\)/.test(kt));
t('VOD retry 2/4/8 resume position',
  /longArrayOf\(2_000, 4_000, 8_000\)/.test(kt) && /resumeMs/.test(kt));
t('behind-live-window seek default + prepare',
  /ERROR_CODE_BEHIND_LIVE_WINDOW/.test(kt) && /seekToDefaultPosition\(\)/.test(kt));
t('rate on same instance, live locked 1x',
  /setPlaybackSpeed\(if \(isLive\) 1\.0f/.test(kt));
t('HTTP timeouts + cross-protocol redirects',
  /connectTimeout\(15/.test(kt) && /followSslRedirects\(true\)/.test(kt)
  && /setAllowCrossProtocolRedirects\(true\)/.test(kt));
t('app OkHttp client preserved (zv-auth interceptor)',
  /OkHttpClientProvider\.getOkHttpClient\(\)/.test(kt));
t('tracks from currentTracks with selected/support',
  /currentTracks\.groups/.test(kt) && /isTrackSelected/.test(kt)
  && /FORMAT_HANDLED/.test(kt));
t('error URLs scrubbed in native', /<url>/.test(kt));

const ps = read('src/screens/PlayerScreen.js');
t('no WebView video engine / hls / shaka in screen',
  !/hlsJsSource|shakaPlayerSource|buildPlayerHtml/.test(ps)
  && /buildIframeHtml/.test(ps));
t('no silent-set pre-routing', !/SILENT_KEY|loadSilentSet|rememberSilent/.test(ps));
t('no JS live watchdog', !/liveFailover|createLiveWatch|liveWatchRef/.test(ps));
t('native failure -> error screen', /nativeFailed/.test(ps));
t('Cast pauses native', /externalPaused=\{castPaused\}/.test(ps));

t('react-native-video gone from package.json',
  !/"react-native-video"/.test(read('package.json')));
t('no RNV import in src',
  !/from 'react-native-video'/.test(
    read('src/components/NativePlayer.js') + read('src/components/TvNativePlayer.js')));
t('dead engines deleted',
  !exists('src/components/VlcVideo.js') && !exists('src/components/LiveVlcPlayer.js')
  && !exists('src/api/liveEngine.js') && !exists('src/assets/hlsJsSource.js')
  && !exists('src/assets/shakaPlayerSource.js'));
t('explicit media3 1.3.1 deps',
  (read('android/app/build.gradle').match(/androidx\.media3:[a-z0-9-]+:1\.3\.1/g) || [])
    .length >= 5);
t('versions in gradle and JS agree',
  (function () {
    const g = read('android/app/build.gradle');
    const m = g.match(/versionName "([\d.]+)"/);
    return !!m && read('src/api/movies.js')
      .includes("APP_VERSION = '" + m[1] + "'");
  })(),
  'נעילת מספר מילולי שברה את הבדיקה בכל העלאת גרסה');
t('CI has no RNV patch steps',
  !/enable-ffmpeg-decoder|exoplayer-ts-flags|fix-vlc/.test(
    read('.github/workflows/build-apk.yml')));

console.log(fail ? `\n✗ player core: ${pass} passed, ${fail} failed`
                 : `\n✓ player core: ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
