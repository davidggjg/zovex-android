// [LIVE_EDGE_NOT_DVR_START] Live-window decisions (1.0.152).
//
// Field report: a live HLS link "gave three hours" in the app while
// Chrome started in a second. A live playlist can carry a long
// DVR/catchup window (hours of segments) and may start playback at
// the window start (EXT-X-START) instead of the live edge. The
// native core now seeks once to the live edge when the offset is
// far beyond target; these pure helpers mirror that decision for
// tests and drive the JS live UI from what the player actually
// reports, not only from the catalog flag.

// Normal live offset is the 15s target plus segment granularity —
// well under a minute. Beyond this, playback started at the DVR
// window start, not at the edge.
export const LIVE_EDGE_MAX_OFFSET_S = 60;

export function shouldSeekLiveEdge({isLive, nativeLive, liveOffsetS} = {}) {
  if (!isLive || !nativeLive) return false;
  if (!(liveOffsetS > LIVE_EDGE_MAX_OFFSET_S)) return false;
  return true;
}

// Server conversion routes produce a growing HLS playlist that the
// player also reports as "live" — but it is a movie, and its UI
// (seekbar, rate, resume) must stay VOD.
export function isConversionSrc(src) {
  return /\/(?:vt|vh)\//.test(String(src || ''));
}

// UI live-ness: catalog flag wins; otherwise trust the player's own
// report (a channel misflagged as VOD still gets a LIVE badge and
// no misleading multi-hour VOD timeline), except conversion routes.
export function effectiveLiveUi({isLive, nativeLive, src} = {}) {
  if (isLive) return true;
  if (!nativeLive) return false;
  return !isConversionSrc(src);
}
