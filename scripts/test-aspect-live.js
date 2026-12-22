// [ASPECT_FROM_FIRST_FRAME] + [LIVE_EDGE_NOT_DVR_START] (1.0.152)
// Field reports 2026-12-22: portrait movie stretched until a
// fullscreen toggle forced resize; live HLS "gave three hours"
// (DVR window) while Chrome started in a second.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
let pass = 0, fail = 0;
const t = (name, cond) => {
  if (cond) { pass++; } else { fail++; console.log('  ✗ ' + name); }
};

function loadPure(file, names) {
  const src = read(file).replace(/^export /gm, '');
  return new Function(src + '\nreturn {' + names.join(',') + '};')();
}
const {shouldSeekLiveEdge, isConversionSrc, effectiveLiveUi,
       LIVE_EDGE_MAX_OFFSET_S} =
  loadPure('src/utils/liveWindow.js',
    ['shouldSeekLiveEdge', 'isConversionSrc', 'effectiveLiveUi',
     'LIVE_EDGE_MAX_OFFSET_S']);

// Live-edge decision
t('DVR start (3h offset) seeks to live edge',
  shouldSeekLiveEdge({isLive: true, nativeLive: true, liveOffsetS: 3 * 3600}));
t('normal live offset (15s target) untouched',
  !shouldSeekLiveEdge({isLive: true, nativeLive: true, liveOffsetS: 15}));
t('segment-granularity offset (45s) untouched',
  !shouldSeekLiveEdge({isLive: true, nativeLive: true, liveOffsetS: 45}));
t('threshold boundary not exceeded at exactly 60s',
  !shouldSeekLiveEdge({isLive: true, nativeLive: true,
                       liveOffsetS: LIVE_EDGE_MAX_OFFSET_S}));
t('VOD never seeks to live edge (growing /vt playlist)',
  !shouldSeekLiveEdge({isLive: false, nativeLive: true, liveOffsetS: 7200}));
t('unknown offset (-1) never seeks',
  !shouldSeekLiveEdge({isLive: true, nativeLive: true, liveOffsetS: -1}));
t('not actually live per player -> no seek',
  !shouldSeekLiveEdge({isLive: true, nativeLive: false, liveOffsetS: 7200}));

// Live UI decision
t('catalog live flag -> live UI',
  effectiveLiveUi({isLive: true, nativeLive: false, src: 'x/index.m3u8'}));
t('misflagged channel, player reports live -> live UI, no 3h timeline',
  effectiveLiveUi({isLive: false, nativeLive: true, src: 'x/index.m3u8'}));
t('/vt conversion (growing playlist) stays VOD UI',
  !effectiveLiveUi({isLive: false, nativeLive: true, src: 'h/vt/1/2/index.m3u8'}));
t('/vh conversion stays VOD UI',
  !effectiveLiveUi({isLive: false, nativeLive: true, src: 'h/vh/1/2/index.m3u8'}));
t('plain movie stays VOD UI',
  !effectiveLiveUi({isLive: false, nativeLive: false, src: 'h/stream/1/2'}));
t('conversion detection', isConversionSrc('h/vt/1/2/index.m3u8')
  && !isConversionSrc('h/stream/1/2'));

// Native pins: aspect
const kt = read('android/app/src/main/java/com/zovexapp/player/ZvPlayerView.kt');
t('aspect laid out directly on video size (not requestLayout only)',
  /onVideoSizeChanged[\s\S]{0,1000}layoutSurface\(\)/.test(kt));
t('no requestLayout-only aspect path left',
  !/videoAspect = [^\n]*\n\s*requestLayout\(\)/.test(kt));
t('rotation 90/270 inverts aspect',
  /unappliedRotationDegrees/.test(kt) && /rot == 90 \|\| rot == 270/.test(kt));
t('anamorphic pixel ratio applied',
  /pixelWidthHeightRatio/.test(kt));
t('resize/rotation/PiP re-fit via onSizeChanged',
  /override fun onSizeChanged[\s\S]{0,200}layoutSurface\(w, h\)/.test(kt));
t('resizeMode change re-fits directly',
  /fun setResizeMode[\s\S]{0,120}layoutSurface\(\)/.test(kt));
t('contain + cover modes preserved',
  /resizeMode == "cover"/.test(kt) && /resizeMode == "stretch"/.test(kt));

// Native pins: live edge + fast start, proven core untouched
t('live edge checked once per load',
  /liveEdgeChecked/.test(kt) && /checkLiveEdge\(\)/.test(kt)
  && /offset > 60_000L/.test(kt) && /seekToDefaultPosition\(\)/.test(kt));
t('live edge only for live prop (VOD/conversion excluded)',
  /if \(!isLive \|\| liveEdgeChecked\) return/.test(kt));
t('live offset + native live reported to JS',
  /isCurrentMediaItemLive/.test(kt) && /currentLiveOffset/.test(kt)
  && /putBoolean\("isLive"/.test(kt));
t('live fast start initial bitrate estimate',
  /setInitialBitrateEstimate\(1_500_000L\)/.test(kt));
t('pre-READY live failover bounded at 2, post-READY proven 5',
  /val liveRetryLimit = if \(loadEmitted\) 5 else 2/.test(kt));
t('proven live buffers unchanged 50/50/2.5/5',
  /setBufferDurationsMs\(50_000, 50_000, 2_500, 5_000\)/.test(kt));
t('proven VOD buffers unchanged 50/90 + back buffer',
  /setBufferDurationsMs\(50_000, 90_000, 2_500, 5_000\)/.test(kt)
  && /setBackBuffer\(60_000, true\)/.test(kt));
t('live target offset still 15s, speed locked',
  /setTargetOffsetMs\(15_000\)/.test(kt));

// JS wiring
const np = read('src/components/NativePlayer.js');
const tv = read('src/components/TvNativePlayer.js');
t('phone UI uses effective live (no VOD timeline on live window)',
  /effectiveLiveUi/.test(np) && /uiLive/.test(np));
t('TV UI uses effective live', /effectiveLiveUi/.test(tv) && /uiLive/.test(tv));

// Versions
t('versions in gradle and JS agree',
  (function () {
    const g = read('android/app/build.gradle');
    const m = g.match(/versionName "([\d.]+)"/);
    return !!m && read('src/api/movies.js')
      .includes("APP_VERSION = '" + m[1] + "'");
  })(),
  'נעילת מספר מילולי שברה את הבדיקה בכל העלאת גרסה');

console.log(fail ? `\n✗ aspect/live: ${pass} passed, ${fail} failed`
                 : `\n✓ aspect/live: ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
