// [ZV_PLAYER_CORE] Routing decisions after the native core has done
// its bounded same-instance recovery. Pure logic, unit-tested in
// scripts/test-player-core.js.
//
// The old stack routed healthy movies to the throughput-limited /vh
// relay on track *diagnosis* (a broken `selected` flag), which froze
// at 2x. Now conversion routes are taken only on an actual error:
//   /vh  — audio decoder error only
//   /vt  — container/parse error, video decoder error, or a known
//          AVI-class container from /vodinfo (handled in PlayerScreen)
// Everything else (network after native retries, HTTP 4xx, live
// source exhausted) goes to the error screen / next live source.
export function classifyPlayerError(e) {
  const x = (e && (e.error || e)) || {};
  const code = Number(x.errorCode) || 0;
  const text = String(x.errorString || x.errorException || '');
  const mime = String(x.mimeType || '');
  if (code >= 4000 && code < 5000) {
    if (/^audio\//i.test(mime) || /\baudio\b/i.test(text)) return 'audio-decoder';
    return 'video-decoder';
  }
  if (code >= 3000 && code < 4000) return 'container';
  if (code === 1002) return 'behind-live-window';
  if (code === 1003 || (code >= 2000 && code < 3000)) return 'io';
  return 'other';
}

export function routeForError(e, {isLive = false, triedVh = false, triedVt = false} = {}) {
  if (isLive) return 'next-source';
  const kind = classifyPlayerError(e);
  if (kind === 'audio-decoder' && !triedVh) return 'vh';
  if ((kind === 'container' || kind === 'video-decoder') && !triedVt) return 'vt';
  if (kind === 'audio-decoder' && !triedVt) return 'vt';
  return 'error-screen';
}
