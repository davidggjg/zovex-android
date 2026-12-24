// [AVI_DETERMINISTIC_ROUTE] Pure AVI-class routing decisions.
//
// Why this exists (field report 2026-12-22, v1.0.150): everything in
// the new native core works excellently EXCEPT AVI-source files,
// which sometimes play, sometimes don't, and sometimes show only
// part of the duration. Root cause chain, from code + Media3 docs:
//  - Media3's AviExtractor does not handle OpenDML (AVI >1GB): it
//    stops at the end of the first RIFF segment and reports a
//    truncated duration, with NO error event. Direct playback of a
//    large AVI therefore silently ends early.
//  - The only pre-playback signal is /vodinfo's `container`, but the
//    screen asked for it 5s AFTER playback started, and if the
//    answer arrived after >1s of playback it only armed an
//    "early end" rescue that required a real duration — which the
//    server does not return for AVI. So routing was a race:
//    fast /vodinfo -> /vt conversion (works), slow/failed -> direct
//    truncated playback (broken). Same file, different outcome.
// Fix, isolated to AVI-class items only: decide deterministically
// and immediately (local cache from a previous open, /vodinfo asked
// at once, and a 12-byte RIFF header sniff as a fallback signal),
// then route to the server conversion /vt at once. Healthy
// containers never touch this path; the native core is unchanged.

export const DEVICE_CANT_OPEN = ['avi', 'asf', 'mpeg-ps'];

export function isAviClassContainer(container) {
  return !!container &&
    DEVICE_CANT_OPEN.includes(String(container).toLowerCase());
}

// /vodinfo answer -> conversion URL, or null. Only an explicit
// AVI-class container with an HLS conversion URL routes; unknown /
// matroska / mp4 / missing answers never do.
export function vtUrlFromVodInfo(d) {
  if (!d || !d.url || d.kind !== 'hls') return null;
  return isAviClassContainer(d.container) ? d.url : null;
}

// RIFF header sniff: bytes 0-3 "RIFF", bytes 8-11 "AVI ".
// Accepts Uint8Array / ArrayBuffer / number[]. Anything else: false.
export function isAviHeader(bytes) {
  let b = bytes;
  if (!b) return false;
  if (b instanceof ArrayBuffer) b = new Uint8Array(b);
  if (typeof b.length !== 'number' || b.length < 12) return false;
  const tag = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  return tag(0) === 'RIFF' && tag(8) === 'AVI ';
}

export const CONTAINER_CACHE_PREFIX = 'zovex_container_v1_';

export function containerCacheKey(movieId) {
  return movieId == null ? null : CONTAINER_CACHE_PREFIX + String(movieId);
}

// Cached entry -> {container, duration} or null. Corrupt/foreign
// values are ignored, never guessed from.
export function parseContainerCache(raw) {
  if (!raw) return null;
  try {
    const d = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!d || typeof d.container !== 'string') return null;
    return {
      container: d.container,
      duration: Number(d.duration) > 0 ? Number(d.duration) : 0,
    };
  } catch (_) {
    return null;
  }
}
