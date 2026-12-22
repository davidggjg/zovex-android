// [ZV_PLAYER_CORE] "Sound but no picture": the old layers were a CI
// patch filtering RNV video tracks, JS track diagnosis in both
// players, and a WebView probe. All three are gone. The native core
// reports correct track support (currentTracks + getTrackSupport),
// enables decoder fallback, and a real video-decoder/container error
// routes once to /vt. No diagnosis-driven routing.
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
let pass = 0, fail = 0;
const t = (name, got) => {
  if (got === true) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name); }
};
const kt = read('android/app/src/main/java/com/zovexapp/player/ZvPlayerView.kt');
const np = read('src/components/NativePlayer.js');
const tv = read('src/components/TvNativePlayer.js');
const ps = read('src/screens/PlayerScreen.js');

t('decoder fallback on', /setEnableDecoderFallback\(true\)/.test(kt));
t('extension renderer ON (FFmpeg fallback, not first)',
  /EXTENSION_RENDERER_MODE_ON/.test(kt));
t('track support from ExoPlayer itself',
  /getTrackSupport\(i\) == C\.FORMAT_HANDLED/.test(kt));
t('selected flag correct (isTrackSelected)', /isTrackSelected\(i\)/.test(kt));
t('no onNoVideo/onNoAudio diagnosis props',
  !/onNoVideo|onNoAudio/.test(np) && !/onNoVideo|onNoAudio/.test(ps));
t('no WebView probe', !/probeVideo|webkitVideoDecodedByteCount/.test(ps));
t('video decoder/container error routes to /vt',
  /routeForError/.test(ps) && /vtFallbackSrc\(buildSrc\(movie, 0\)\)/.test(ps));
t('/vt starts at zero', /setVtFix\(\{src: alt, at: VT_AT\}\)/.test(ps));
t('TV forwards error to screen routing', /onError && onError\(e\) === true/.test(tv));
t('no CI track patch in workflow',
  !/exoplayer-video-track-support/.test(read('.github/workflows/build-apk.yml')));

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
