// [ZV_PLAYER_CORE] Player screen, 1.0.150 professional rebuild.
//
// One native player core (ZvPlayerView.kt via ZvVideo) plays live and
// VOD on phone and TV. What was removed, and why:
//  - The ~1040-line WebView video player (hls.js/Shaka, ~1.2MB of
//    bundled JS): MSE/CORS/back-buffer problems, and it was the first
//    engine live channels hit. WebView remains ONLY as a minimal
//    iframe page for embeds (YouTube/Drive/Vimeo/...).
//  - Silent-set pre-routing and track-diagnosis /vh routing: a broken
//    `selected` flag sent healthy AAC movies to the throughput-limited
//    /vh relay, which froze at 2x. /vh now happens only on an actual
//    audio-decoder error; /vt only on container/decoder error or a
//    known AVI-class container from /vodinfo.
//  - Duplicate JS watchdogs / live-watch failover timers: recovery is
//    the native core's (bounded, same instance). This screen only
//    advances to the next live source after native recovery is
//    exhausted, and shows an error screen instead of falling back to
//    a WebView video engine.
// Kept: Hebrew UI, TV focus, Cast (now actually pausing native
// playback), PiP, resume prompt, progress saving, next episode,
// diagnostic overlay, srcTag-scrubbed errors.
import React, {useCallback, useEffect, useRef, useMemo, useState} from 'react';
import {View, Text, StyleSheet, StatusBar, NativeModules, AppState} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import {colors, BTN_R} from '../theme/tokens';
import {MetalFill} from '../theme/metal';
import {WebView} from 'react-native-webview';
import TvNativePlayer from '../components/TvNativePlayer';
import NativePlayer, {vtFallbackSrc} from '../components/NativePlayer';
import TvFocusable from '../components/TvFocusable';
import {GoogleSignin} from '@react-native-google-signin/google-signin';
import {saveProgress, saveHistory, loadProgress} from '../api/movies';
// CastLayer is required lazily, only after GMS is confirmed — loading
// Cast on a device without Play Services crashes the player entry.
import {getPlayerDiag} from '../utils/playerDiag';
import {onPipMode} from '../api/pip';
import {TG_PROXY, TG_CHANNELS, cleanVideoRef} from '../utils/videoSource';
import {IS_TV} from '../theme/isTv';
import {channelSources} from '../utils/liveSource';
import {scrubUrls, srcTag} from '../utils/srcTag';
import {routeForError} from '../utils/playerRouting';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEVICE_CANT_OPEN, isAviClassContainer, vtUrlFromVodInfo, isAviHeader,
  containerCacheKey, parseContainerCache,
} from '../utils/aviRoute';

const {PipModule} = NativeModules;

// ממיר קישור /stream לקישור /vh — HLS עם הווידאו כמו שהוא (-c:v copy, אפס
// עומס) והאודיו מומר ל-AAC בשרת. אותה גישה של Jellyfin ו-Plex, ואותה שהופעלה
// באתר. החתימה זהה (_stream_sig על אותם chat/msg/exp), ולכן ה-?exp=&sig=
// שכבר בקישור עובר כמו שהוא.
//
// נבחר על פני תוסף FFmpeg ל-Media3: זה עובד על כל מכשיר, כולל הטלוויזיה
// החלשה, לא מגדיל את ה-APK, לא דורש בניית NDK, ומשתמש בנתיב שכבר הוכח
// בייצור. אם בעתיד נרצה לפענח על המכשיר כדי להוריד עומס מהשרת — הדרך
// ההיא עדיין פתוחה.
function audioFixSrc(src) {
  if (!src) return null;
  const m = String(src).match(/^(.*)\/stream\/(-?\d+)\/(\d+)(\?.*)?$/);
  if (!m) return null;
  return `${m[1]}/vh/${m[2]}/${m[3]}/index.m3u8${m[4] || ''}`;
}

// ── לאן ללכת כשאין קול, לפי השרת ─────────────────────────────────────────
//
// ‎/vh לבדו הוא מסלול ללא מוצא על חלק מהקטלוג. נמדד על הקובץ שדוד שלח:
//
//     GET /vh/-1003936100530/7170/index.m3u8  →  415
//     {"detail":"אין ftyp — לא קובץ MP4"}
//
// ‎/vh בונה את נקודות החיתוך מה-moov של MP4, ולכן הוא מסרב ל-MKV —
// כלומר דווקא לקבצים שהכי צריכים אותו. זה מה שהשאיר סרט שלם בלי קול גם
// כשהזיהוי עבד מצוין: היעד היה שבור, לא הזיהוי.
//
// ‎/vodinfo יודע לענות: ‎/vh לקובץ MP4 (בדיוק כמו קודם) ו-‎/vt לכל השאר.
// אין תשובה — נשארים על ‎/vh, שזו ההתנהגות הישנה.
function vodInfoSrc(src) {
  if (!src) return null;
  const m = String(src).match(/^(.*)\/stream\/(-?\d+)\/(\d+)(\?.*)?$/);
  if (!m) return null;
  return `${m[1]}/vodinfo/${m[2]}/${m[3]}${m[4] || ''}`;
}

// ── למה זה מנסה יותר מפעם אחת ────────────────────────────────────────────
//
// נמדד מול השרת החי, מדגם אקראי מהקטלוג: חלק לא קטן מהקריאות ל-/vodinfo
// נופל ב-"Connection reset by peer" אחרי 11.1 שניות — באופן עקבי, אותו
// זמן בדיוק. אותם פריטים עונים תוך 2-4 שניות בניסיון חוזר. בקרה של ארבע
// משיכות מקטע גדולות במקביל עברה במלואה, כלומר זו לא הרשת ולא העומס.
//
// מה שזה עשה באפליקציה: כל כישלון כזה נפל אחורה ל-/vh **בניחוש**. ל-AVI
// ול-MKV בלי Cues זה נתיב שאינו יכול לנגן, והתוצאה היא בדיוק
// "לא הצלחתי לנגן את הפריט הזה" על פריט תקין לגמרי.
//
// לכן: מנסים שלוש פעמים לפני שמוותרים, ורק אחר כך נופלים אחורה. השרת
// עדיין צריך תיקון — זה מטפל בתסמין, ובצדק, כי צופה לא אמור לשלם על
// תקלת רשת חולפת.
const VODINFO_TRIES = 3;

async function fetchVodInfo(url) {
  for (let i = 0; i < VODINFO_TRIES; i++) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 20000);
      const r = await fetch(url, {signal: ctl.signal});
      clearTimeout(t);
      if (r.ok) return await r.json();
      // 4xx הוא תשובה, לא תקלה — אין טעם לשאול שוב את אותה שאלה
      if (r.status >= 400 && r.status < 500) return null;
    } catch (_) { /* ניתוק או timeout — מנסים שוב */ }
    if (i < VODINFO_TRIES - 1) {
      await new Promise(res => setTimeout(res, 700 * (i + 1)));
    }
  }
  return null;
}

// ── [AVI_DETERMINISTIC_ROUTE] 12-byte RIFF header sniff ──────────
// Fallback signal when /vodinfo is slow or fails: one Range request
// for the first 12 bytes, aborted as soon as they arrive. Runs in
// parallel with playback and never blocks a healthy file; only a
// positive RIFF/AVI header routes to conversion.
async function sniffAvi(src) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(src, {
      headers: {Range: 'bytes=0-11'},
      signal: ctl.signal,
    });
    if (!r.ok && r.status !== 206) return false;
    if (r.body && r.body.getReader) {
      const reader = r.body.getReader();
      const {value} = await reader.read();
      try { await reader.cancel(); } catch (_) {}
      return isAviHeader(value);
    }
    const buf = await r.arrayBuffer();
    return isAviHeader(new Uint8Array(buf).slice(0, 12));
  } catch (_) {
    return false;
  } finally {
    clearTimeout(t);
  }
}

// ── [FS_IS_ROUTED_NOW] ‎/fs‎ תוקן בשרת, ו-‎d.url‎ עדיין אינו תיקון קול ──
//
// רקע: ‎/vodinfo‎ מחזיר שדה ‎url‎ שמצביע ל-‎/fs‎. עד 2026-12-21 ‎/fs‎ לא
// היה מנותב ב-nginx ונפל ל-SPA fallback, כלומר החזיר את **דף הבית של
// האתר** עם ‎200 text/html‎. ExoPlayer קיבל HTML והחזיר, בצדק,
// ‎ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED‎ (3003) — זו הייתה ההודעה
// ‎"הנגן הראשי ויתר ([fs] 3003 …)"‎ שהצופה צילם.
//
// הניתוב תוקן בשרת (‎vodfix_faststart‎ + ‎fix_nginx_fs.sh‎), ואומת כאן
// מול השרת החי:
//
//     GET /fs/…            בלי חתימה  → 403 application/json
//     GET /fs/…            עם חתימה   → 206 video/mp4
//     Range: bytes=0-4095             → 206, accept-ranges: bytes,
//                                       content-range: …/2550026554
//     ושני האטומים הראשונים: ftyp(32) ואז moov(5,212,646) ← faststart אמיתי
//
// **אבל ‎d.url‎ עדיין אינו היעד הנכון כאן.** ‎resolveFixSrc‎ נקראת כשחסר
// **קול**, ו-‎/fs‎ הוא אותו קובץ בדיוק עם אותם קודקים — רק עם ה-‎moov‎
// מקדימה. הוא לא יתקן קול שהמכשיר לא מפענח, והמעבר אליו היה עולה
// בניה מחדש של הנגן בלי שום תועלת.
//
// היעד לתיקון קול הוא ‎/vh‎, שממיר את הקול בשרת. מהסשן של השרת:
// "native_ok קיים רק עבור MKV/WebM. עבור MP4 הקובע הוא audio_ok" —
// ו-‎/vh‎ בנוי מה-‎moov‎ של MP4 ולכן מסרב ל-MKV ("אין ftyp"). מכאן
// החלוקה: MP4 → ‎/vh‎, וכל השאר → ‎d.url‎, שהוא היעד היחיד שם.
//
async function resolveFixSrc(src) {
  const info = vodInfoSrc(src);
  const fallback = audioFixSrc(src);   // /vh — המרת קול בשרת
  if (!info) return fallback;
  try {
    const d = await fetchVodInfo(info);
    if (!d) return fallback;
    // [FS_IS_ROUTED_NOW] ב-MP4 ‎d.url‎ היא ‎/fs‎ — אותם קודקים, ולכן
    // היא לא מתקנת קול. ‎/vh‎ כן.
    if (d.kind === 'mp4' && fallback) return fallback;
    return d.url || fallback;
  } catch (_) {
    return fallback;
  }
}


function fmtClock(sec) {
  const t = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60;
  const pad = n => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
}


// DEVICE_CANT_OPEN lives in utils/aviRoute.js [AVI_DETERMINISTIC_ROUTE].

// ── [AVI_WAIT_FOR_THE_CUT] שני הספים של ההמתנה ──────────────────────────
//
// EARLY_END_MOVED_S: מעבר לשנייה אחת של ניגון בפועל נחשב "הסרט רץ",
// ומכאן והלאה אסור לקטוע אותו. פחות מזה זה עדיין פתיחה, ואז המעבר
// להמרה מיידי כמו קודם — בלי להמתין לכלום.
const EARLY_END_MOVED_S = 1;
// EARLY_END_GAP_S: כמה חסר בסוף כדי שזה ייחשב "נקטע" ולא "נגמר".
// AviExtractor של Media3 עוצר בסוף המקטע הראשון של קובץ OpenDML, וזה
// תמיד הפרש של דקות ארוכות — לא של שניות. שתי דקות הן מרווח בטוח:
// סרט שנגמר באמת מגיע לשניות הבודדות האחרונות, וקרדיטים חתוכים לא
// יגררו המרה מיותרת.
const EARLY_END_GAP_S = 120;

function buildSrc(movie, startTime = 0) {
  const vid = cleanVideoRef(movie.video_id || movie.video_url || '');
  const type = movie.type || 'direct';
  const t = Math.max(0, Math.floor(startTime || 0));
  if (!vid) return null;
  // Decrypted offline downloads are served from a local file:// path - play
  // it directly as a native video, skip every remote-service pattern below.
  if (vid.startsWith('file://')) return vid;
  if (vid.includes('kaltura.com')) return vid;
  const kalturaMatch = vid.match(/^(\d+)\/(\d+)\/([a-zA-Z0-9_]+)$/);
  if (type === 'kaltura' || kalturaMatch) {
    const parts = vid.split('/');
    if (parts.length >= 3)
      return `https://cdnapisec.kaltura.com/p/${parts[0]}/embedPlaykitJs/uiconf_id/${parts[1]}?iframeembed=true&entry_id=${parts[2]}`;
    return null;
  }
  if (type === 'youtube' || vid.includes('youtube.com') || vid.includes('youtu.be')) {
    const m = vid.match(/(?:v=|youtu\.be\/)([^&/?]+)/);
    const base = `https://www.youtube.com/embed/${m ? m[1] : vid}?autoplay=1`;
    return t > 0 ? `${base}&start=${t}` : base;
  }
  if (type === 'drive' || vid.includes('drive.google.com')) {
    const m = vid.match(/\/d\/([^/?]+)/);
    return `https://drive.google.com/file/d/${m ? m[1] : vid}/preview`;
  }
  if (type === 'vimeo' || vid.includes('vimeo.com')) {
    const m = vid.match(/vimeo\.com\/(\d+)/);
    const base = `https://player.vimeo.com/video/${m ? m[1] : vid}?autoplay=1`;
    return t > 0 ? `${base}#t=${t}s` : base;
  }
  if (type === 'dailymotion' || vid.includes('dailymotion.com')) {
    const m = vid.match(/(?:video\/|dai\.ly\/)([a-zA-Z0-9]+)/);
    return `https://www.dailymotion.com/embed/video/${m ? m[1] : vid}?autoplay=1`;
  }
  if (type === 'streamable' || vid.includes('streamable.com')) {
    const m = vid.match(/streamable\.com\/([a-zA-Z0-9]+)/);
    return `https://streamable.com/e/${m ? m[1] : vid}?autoplay=1`;
  }
  if (type === 'rumble' || vid.includes('rumble.com')) {
    const m = vid.match(/(?:embed\/|video\/)([a-zA-Z0-9]+)/);
    return `https://rumble.com/embed/${m ? m[1] : vid}/`;
  }
  if (type === 'archive' || vid.includes('archive.org')) {
    const m = vid.match(/archive\.org\/(?:embed|details)\/([^/?]+)/);
    return `https://archive.org/embed/${m ? m[1] : vid}`;
  }
  if (type === 'kan' || vid.includes('kan.org.il'))
    return `https://www.kan.org.il/General/Embed.aspx?id=${vid}`;
  if (type === 'okru' || vid.includes('ok.ru')) {
    const m = vid.match(/ok\.ru\/video\/(\d+)/);
    return `https://ok.ru/videoembed/${m ? m[1] : vid}`;
  }
  if (type === 'telegram' || vid.includes('t.me')) {
    if (vid.startsWith('http') && !vid.includes('t.me')) return vid;
    const tgId = vid.replace(/^https?:\/\/t\.me\//, '');
    const parts = tgId.split('/').filter(Boolean);
    const chanRaw = parts[0] || '';
    const msgId = parts[parts.length - 1];
    if (/^\d+$/.test(chanRaw) && msgId) return `${TG_PROXY}/stream/${chanRaw}/${msgId}`;
    const numericId = TG_CHANNELS[chanRaw] || TG_CHANNELS[chanRaw.toLowerCase()];
    if (numericId && msgId) return `${TG_PROXY}/stream/${numericId}/${msgId}`;
    return `https://t.me/${tgId}?embed=1&mode=tme`;
  }
  if (type === 'jellyfin') {
    const server = (movie.jellyfin_server || '').replace(/\/$/, '');
    const apiKey = movie.jellyfin_api_key || '';
    return server && vid ? `${server}/web/index.html#!/video?id=${vid}&api_key=${apiKey}` : null;
  }
  return vid.startsWith('http') ? vid : null;
}

function errBrief(e) {
  if (!e) return '';
  const x = e.error || e;
  const where = [e.zvRoute, e.zvVariant].filter(Boolean).join(' ');
  // Native core reports real Media3 codes (no RNV "2" prefix).
  return scrubUrls([where && `[${where}]`, x.errorCode,
          x.errorString || x.errorException || x.message]
    .filter(Boolean).join(' ')).slice(0, 160);
}

function isHlsUrl(src) {
  return src?.includes('.m3u8') || src?.includes('Manifest.ism');
}

function isIframeUrl(src, type) {
  if (!src) return false;
  const iframeTypes = ['youtube', 'drive', 'vimeo', 'dailymotion', 'streamable', 'rumble', 'archive', 'kan', 'okru', 'kaltura', 'jellyfin'];
  if (iframeTypes.includes(type)) return true;
  return ['youtube.com', 'youtu.be', 'drive.google.com', 'vimeo.com', 'dailymotion.com',
    'streamable.com', 'rumble.com', 'archive.org', 'kan.org.il', 'ok.ru', 't.me', 'kaltura.com']
    .some(d => src.includes(d));
}

const escHtml = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = s => escHtml(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// Minimal iframe embed page — the only WebView left. No video engine,
// no hls.js/Shaka: embeds bring their own player.
function buildIframeHtml(movie, src) {
  const episodeLabel = movie.episode_title
    ? `פרק ${escHtml(movie.episode_number)} - ${escHtml(movie.episode_title)}`
    : movie.episode_number ? `פרק ${escHtml(movie.episode_number)}` : '';
  return `<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;padding:0;background:#000;height:100%;overflow:hidden}
#wrap{display:flex;flex-direction:column;height:100%}
#top{color:#fff;font-family:sans-serif;padding:10px 14px;display:flex;gap:10px;align-items:center}
#top .t{font-weight:700;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#top .ep{color:#bbb;font-size:13px;white-space:nowrap}
#close{background:rgba(255,255,255,.12);color:#fff;border:none;border-radius:50%;
width:44px;height:44px;font-size:16px;flex:none}
iframe{flex:1;border:none;width:100%;min-height:0}</style></head>
<body><div id="wrap">
<div id="top"><button id="close" onclick="postMsg({type:'close'})">✕</button>
<div class="t">${escHtml(movie.title || '')}</div>
${episodeLabel ? `<div class="ep">${episodeLabel}</div>` : ''}</div>
<iframe src="${escAttr(src)}" allowfullscreen allow="autoplay;encrypted-media;picture-in-picture;fullscreen"></iframe>
</div><script>
function postMsg(m){try{window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(m));}catch(e){}}
</script></body></html>`;
}

const NEAR_END_S = 60;
const NEAR_RATIO = 0.95;
const SAVE_EVERY_MS = 10000;
const LIVE_AUTO_RETRIES = 4;
const LIVE_AUTO_RETRY_MS = 8000;

function progressToSave(pos, dur) {
  if (!(dur > 0)) return pos;
  return (dur - pos <= NEAR_END_S || pos / dur >= NEAR_RATIO) ? 0 : pos;
}

export default function PlayerScreen({route, navigation}) {
  const {movie, startTime = 0, userId = null, seriesEpisodes = null, onLeaveCleanup = null} = route.params;
  const progressRef = useRef({position: startTime, duration: 0});
  const isLive = !!movie.is_live;
  const isTv = IS_TV;
  const isDownload = !!movie.__isDownload;

  const resumePoint = () => {
    const pos = progressRef.current.position || 0;
    return pos > 1 ? pos : (resumeAt || 0);
  };

  const lastSaveRef = useRef({at: 0, finished: false});
  const persistSeenRef = useRef({last: 0, seekedBack: false});
  const persistProgress = useCallback((pos, dur) => {
    if (!userId || !(dur > 0) || movie.is_live) return;
    if (pos < persistSeenRef.current.last - 10) {
      persistSeenRef.current.seekedBack = true;
    }
    persistSeenRef.current.last = pos;
    const save = progressToSave(pos, dur);
    const finished = save === 0;
    if (!finished && pos <= 5) return;
    if (!finished && !persistSeenRef.current.seekedBack &&
        startTime > 1 && pos < startTime - 10) return;
    const now = Date.now();
    const justFinished = finished && !lastSaveRef.current.finished;
    if (!justFinished && now - lastSaveRef.current.at < SAVE_EVERY_MS) return;
    lastSaveRef.current = {at: now, finished};
    saveProgress(movie.id, Math.floor(save), Math.floor(dur), userId);
  }, [movie.id, movie.is_live, userId, startTime]);

  const nextEpIdx = seriesEpisodes ? seriesEpisodes.findIndex(e => e.id === movie.id) : -1;
  const hasNext = nextEpIdx >= 0 && nextEpIdx < (seriesEpisodes?.length ?? 0) - 1;
  const nextEpTitle = hasNext
    ? (seriesEpisodes[nextEpIdx + 1]?.episode_title
       || (seriesEpisodes[nextEpIdx + 1]?.episode_number
           ? `פרק ${seriesEpisodes[nextEpIdx + 1].episode_number}` : ''))
    : '';
  const episodeLabel = movie.episode_title
    ? `פרק ${movie.episode_number} - ${movie.episode_title}`
    : movie.episode_number ? `פרק ${movie.episode_number}` : '';

  // Conversion routes, taken only on actual errors (see header).
  const [audioFix, setAudioFix] = useState(null); // {src, at} /vh
  const audioFixFailedRef = useRef(false);
  const [vtFix, setVtFix] = useState(null);       // {src, at} /vt
  const vtFixFailedRef = useRef(false);
  const [knownDuration, setKnownDuration] = useState(0);
  const pendingVtRef = useRef(null);
  const [nativeFailed, setNativeFailed] = useState(false);
  const [nativeErr, setNativeErr] = useState('');
  // [FAILURE_IS_NOT_THE_END] ראה retryPlayback.
  const [attempt, setAttempt] = useState(0);
  const autoRetries = useRef(0);
  const lastLivePos = useRef(null);

  const [diagOn, setDiagOn] = useState(false);
  useEffect(() => { getPlayerDiag().then(setDiagOn).catch(() => {}); }, []);
  const sessionRateRef = useRef(1);
  const sessionPausedRef = useRef(false);
  const [castPaused, setCastPaused] = useState(false);
  const [ctrlsVisible, setCtrlsVisible] = useState(true);
  const [inPip, setInPip] = useState(false);
  useEffect(() => onPipMode(setInPip), []);
  useEffect(() => { PipModule?.setLiveMode(!!isLive); }, [isLive]);

  // ── resume prompt ────────────────────────────────────────────────
  const resumeSettled = startTime > 0 || isLive || !userId;
  const [resumeAt, setResumeAt] = useState(resumeSettled ? (startTime || 0) : null);
  const [resumeAsk, setResumeAsk] = useState(null);
  useEffect(() => {
    if (resumeSettled) return undefined;
    let alive = true;
    loadProgress(movie.id, userId)
      .then(pos => {
        if (!alive) return;
        if (pos > 60) setResumeAsk(pos);
        else setResumeAt(0);
      })
      .catch(() => { if (alive) setResumeAt(0); });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const answerResume = pos => {
    setResumeAt(pos);
    setResumeAsk(null);
  };

  // ── /vodinfo: known duration + known AVI-class container only ───
  // No native_ok/audio pre-routing anymore: healthy files play
  // directly; conversion is an error-driven decision.
  const VT_AT = 0; // /vt starts at zero (server has no -ss; see PLAYER-FIXES)
  // [AVI_DETERMINISTIC_ROUTE] Decide AVI routing immediately and
  // deterministically, instead of the old 5s-delayed race (see
  // utils/aviRoute.js). Three signals, first positive wins:
  //  1. local cache from a previous open of this item,
  //  2. /vodinfo asked at once (not after 5s of direct playback),
  //  3. a 12-byte RIFF header sniff if /vodinfo fails.
  // Only AVI-class items switch, and they switch at once: direct
  // playback of a large AVI silently truncates (OpenDML), so
  // "wait for the cut" only guaranteed a broken ending. Healthy
  // containers are untouched — playback is never gated on this.
  useEffect(() => {
    if (isLive || resumeAt === null || audioFix || vtFix) return undefined;
    const base = buildSrc(movie, 0);
    const info = vodInfoSrc(base);
    if (!info) return undefined;
    pendingVtRef.current = null;
    let alive = true;
    let routed = false;
    const cacheKey = containerCacheKey(movie.id);
    const routeVt = url => {
      if (!alive || routed || !url) return;
      routed = true;
      pendingVtRef.current = url;
      setVtFix({src: url, at: VT_AT});
    };
    const remember = (container, duration) => {
      if (!cacheKey || !container) return;
      AsyncStorage.setItem(cacheKey,
        JSON.stringify({container, duration: duration || 0})).catch(() => {});
    };
    (async () => {
      if (cacheKey) {
        try {
          const cached = parseContainerCache(
            await AsyncStorage.getItem(cacheKey));
          if (!alive) return;
          if (cached && cached.duration) setKnownDuration(cached.duration);
          if (cached && isAviClassContainer(cached.container)) {
            routeVt(vtFallbackSrc(base));
          }
        } catch (_) {}
      }
      const d = await fetchVodInfo(info).catch(() => null);
      if (!alive) return;
      if (d) {
        if (d.duration) setKnownDuration(d.duration);
        if (d.container) remember(d.container, d.duration);
        const vt = vtUrlFromVodInfo(d);
        if (vt) { routeVt(vt); return; }
        if (d.container) return; // known healthy container: done
      }
      // No usable /vodinfo answer: sniff the header ourselves.
      if (!routed && await sniffAvi(base)) {
        if (!alive) return;
        remember('avi', 0);
        routeVt(vtFallbackSrc(base));
      }
    })();
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeAt]);

  // ── live sources: advance only after native recovery exhausted ──
  const liveSources = useMemo(
    () => (isLive ? channelSources(movie) : []), [isLive, movie]);
  const [liveIdx, setLiveIdx] = useState(0);
  const [liveToast, setLiveToast] = useState('');
  const liveToastTimer = useRef(null);
  useEffect(() => () => {
    if (liveToastTimer.current) clearTimeout(liveToastTimer.current);
  }, []);
  const advanceLiveSource = useCallback(() => {
    if (!isLive || liveIdx + 1 >= liveSources.length) return false;
    const next = liveIdx + 1;
    setLiveIdx(next);
    setLiveToast(`עובר למקור גיבוי ${next + 1}/${liveSources.length}…`);
    if (liveToastTimer.current) clearTimeout(liveToastTimer.current);
    liveToastTimer.current = setTimeout(() => setLiveToast(''), 4000);
    return true;
  }, [isLive, liveIdx, liveSources.length]);

  const {src, html, isIframe} = useMemo(() => {
    const s = vtFix ? vtFix.src
            : audioFix ? audioFix.src
            : (isLive && liveSources.length) ? liveSources[liveIdx]
            : buildSrc(movie, isLive ? 0 : startTime);
    if (!s) return {src: null, html: null, isIframe: false};
    const iframe = !vtFix && !audioFix && isIframeUrl(s, movie.type || 'direct');
    return {
      src: s,
      html: iframe ? buildIframeHtml(movie, s) : null,
      isIframe: iframe,
    };
  }, [movie, startTime, isLive, audioFix, vtFix, liveIdx, liveSources]);

  // ── Cast ─────────────────────────────────────────────────────────
  const castable = !!src && !isIframe && !isLive;
  const [castOk, setCastOk] = useState(false);
  useEffect(() => {
    let alive = true;
    if (isTv) { setCastOk(false); return () => { alive = false; }; }
    GoogleSignin.hasPlayServices({showPlayServicesUpdateDialog: false})
      .then(ok => { if (alive) setCastOk(ok === true); })
      .catch(() => { if (alive) setCastOk(false); });
    return () => { alive = false; };
  }, [isTv]);
  const CastLayer = useMemo(() => {
    if (!castOk) return null;
    try {
      return require('../components/CastLayer').default;
    } catch (e) {
      return null;
    }
  }, [castOk]);
  const castUrl = src && !isHlsUrl(src) && src.includes('/stream/')
    ? src.replace('/stream/', '/cast/')
    : src;
  // [CAST_PAUSES_NATIVE] Actually pause the native player when Cast
  // starts (the old code injected pause JS into a WebView).
  const pauseLocalForCast = () => setCastPaused(true);

  // ── lifecycle: history, progress on exit/background ─────────────
  useEffect(() => {
    if (userId) saveHistory(movie.id, movie.title, movie.thumbnail_url, userId);
    return () => {
      StatusBar.setHidden(false, 'fade');
      if (!isTv) {
        PipModule?.setFullscreen(false);
        PipModule?.setLandscape(false);
      }
      PipModule?.setVideoPlaying(false);
      PipModule?.hideMediaNotif();
      if (!userId || movie.is_live) return;
      const {position, duration} = progressRef.current;
      const preResume = startTime > 1 && position < startTime - 10
        && !persistSeenRef.current.seekedBack;
      if (position > 5 && duration > 0 && !preResume) {
        saveProgress(movie.id, Math.floor(progressToSave(position, duration)),
                     Math.floor(duration), userId);
      }
    };
  }, [movie.id, movie.title, movie.thumbnail_url, userId, isTv, movie.is_live, startTime]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', st => {
      if (st === 'active' || !userId || movie.is_live) return;
      const {position, duration} = progressRef.current;
      const preResume = startTime > 1 && position < startTime - 10
        && !persistSeenRef.current.seekedBack;
      if (position > 5 && duration > 0 && !preResume) {
        saveProgress(movie.id, Math.floor(progressToSave(position, duration)),
                     Math.floor(duration), userId);
      }
    });
    return () => sub.remove();
  }, [movie.id, userId, movie.is_live, startTime]);

  useEffect(() => () => { onLeaveCleanup?.(); }, [onLeaveCleanup]);

  const goNextEpisode = useCallback(() => {
    if (!seriesEpisodes) return false;
    const idx = seriesEpisodes.findIndex(e => e.id === movie.id);
    if (idx < 0 || idx + 1 >= seriesEpisodes.length) return false;
    const next = seriesEpisodes[idx + 1];
    navigation.replace('Player', {
      movie: next, startTime: 0, userId, seriesEpisodes,
    });
    return true;
  }, [seriesEpisodes, movie.id, navigation, userId]);

  // [AVI_WAIT_FOR_THE_CUT] AVI-class file that ends far before its
  // real duration: the
  // pending /vt conversion takes over instead of "episode ended".
  const rescueEarlyEnd = useCallback(() => {
    if (isLive || vtFix || !pendingVtRef.current) return false;
    const {position, duration} = progressRef.current;
    const real = knownDuration || duration || 0;
    // [AVI_DETERMINISTIC_ROUTE] The server returns no duration for
    // AVI, so requiring one made this rescue unreachable exactly
    // where it was needed. A pending conversion + an end with no
    // known real duration is itself the truncation signal.
    if (knownDuration && real - (position || 0) <= EARLY_END_GAP_S) return false;
    if (!knownDuration && (position || 0) <= EARLY_END_MOVED_S) return false;
    const vt = pendingVtRef.current;
    pendingVtRef.current = null;
    setVtFix({src: vt, at: VT_AT});
    return true;
  }, [isLive, vtFix, knownDuration]);

  const handleEnd = useCallback(() => {
    if (rescueEarlyEnd()) return;
    if (!isLive) goNextEpisode();
  }, [rescueEarlyEnd, isLive, goNextEpisode]);

  // One error policy: native recovery already ran. Route once to
  // /vh (audio decoder) or /vt (container/video decoder), advance
  // live source, else error screen. Return true = handled.
  const handleError = useCallback(e => {
    const route = routeForError(e, {
      isLive,
      triedVh: !!audioFix || audioFixFailedRef.current,
      triedVt: !!vtFix || vtFixFailedRef.current,
    });
    if (route === 'next-source') {
      if (advanceLiveSource()) return true;
      setNativeErr(errBrief(e));
      setNativeFailed(true);
      return true;
    }
    if (route === 'vh') {
      const base = buildSrc(movie, 0);
      const at = resumePoint();
      resolveFixSrc(base).then(fixed => {
        if (fixed) setAudioFix({src: fixed, at});
        else {
          audioFixFailedRef.current = true;
          setNativeErr(errBrief(e));
          setNativeFailed(true);
        }
      }).catch(() => {
        audioFixFailedRef.current = true;
        setNativeErr(errBrief(e));
        setNativeFailed(true);
      });
      return true;
    }
    if (route === 'vt') {
      const alt = vtFallbackSrc(buildSrc(movie, 0));
      if (alt) {
        setAudioFix(null);
        setVtFix({src: alt, at: VT_AT});
        return true;
      }
    }
    if (audioFix) audioFixFailedRef.current = true;
    if (vtFix) vtFixFailedRef.current = true;
    setNativeErr(errBrief(e));
    setNativeFailed(true);
    return true;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive, audioFix, vtFix, advanceLiveSource, movie]);

  // [RESUME_POINT_IS_SAFE] כל עוד לא ידוע אם ממשיכים או מתחילים מחדש, מה
  // שמתנגן מאחורי השאלה אינו צפייה. בלי זה, מי שחשב כמה שניות ויצא דרס את
  // המקום השמור שלו ב-"שנייה 6".
  // ── מסך השגיאה הוא לא סוף הדרך  [FAILURE_IS_NOT_THE_END] ─────────────
  //
  // הנגן הנייטיבי מנסה להתחבר מחדש כ-15 שניות ואז מוותר. מי שהאינטרנט שלו
  // נפל לדקה נשאר מול "לא ניתן לנגן" עם "חזרה" בלבד, גם אחרי שהרשת חזרה.
  // עכשיו יש "נסה שוב", ובשידור חי מנסים גם לבד, עד ארבע פעמים ברצף.
  const retryPlayback = useCallback(() => {
    audioFixFailedRef.current = false;
    vtFixFailedRef.current = false;
    if (isLive) {
      setLiveIdx(0);
    } else {
      const at = resumePoint();
      setResumeAt(at);
      setAudioFix(f => (f ? {...f, at} : f));
    }
    setNativeErr('');
    setNativeFailed(false);
    setAttempt(n => n + 1);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive, resumeAt]);

  const autoRetry = nativeFailed && isLive && autoRetries.current < LIVE_AUTO_RETRIES;
  useEffect(() => {
    if (!autoRetry) return undefined;
    const id = setTimeout(() => {
      autoRetries.current += 1;
      retryPlayback();
    }, LIVE_AUTO_RETRY_MS);
    return () => clearTimeout(id);
  }, [autoRetry, retryPlayback]);

  const resumePendingRef = useRef(false);
  resumePendingRef.current = resumeAt === null;
  const handleProgress = useCallback((pos, dur) => {
    if (resumePendingRef.current) return;
    if (isLive) {
      // הערוץ מתקדם באמת: הניתוק הבא מתחיל לספור ניסיונות מחדש.
      if (lastLivePos.current != null && pos > lastLivePos.current) autoRetries.current = 0;
      lastLivePos.current = pos;
    }
    progressRef.current = {position: pos, duration: dur || progressRef.current.duration};
    persistProgress(pos, dur);
  }, [persistProgress, isLive]);

  if (!src) {
    return (
      <View style={styles.error}>
        <Text style={styles.errorTitle}>לא נמצא קישור לניגון</Text>
        <Text style={styles.errorBody}>{movie.title || ''}</Text>
        <TvFocusable style={styles.errorBtn} focusNow onPress={() => navigation.goBack()}>
          <MetalFill />
          <Text style={styles.errorBtnTxt}>חזרה</Text>
        </TvFocusable>
      </View>
    );
  }

  const playerStart = audioFix ? audioFix.at
    : vtFix ? vtFix.at
    : isLive ? 0
    : (resumeAt != null ? resumeAt : startTime || 0);
  const routeKey = `${audioFix ? 'vh' : vtFix ? 'vt' : 'direct'}:${liveIdx}:${attempt}`;

  return (
    <View style={styles.container}>
      {!!liveToast && (
        <View style={styles.liveSwitch} pointerEvents="none">
          <Text style={styles.liveSwitchTxt} numberOfLines={2}>{liveToast}</Text>
        </View>
      )}
      {resumeAsk != null ? (
        <View style={styles.resumeWrap}>
          <View style={styles.resumeCard}>
            <Text style={styles.resumeTitle}>להמשיך מאיפה שעצרת?</Text>
            <Text style={styles.resumeSub} numberOfLines={2}>{movie.title || ''}</Text>
            <Text style={styles.resumeTime}>{fmtClock(resumeAsk)}</Text>
            <TvFocusable
              focusNow
              trapFocus
              dimUnfocused
              style={[styles.resumeBtn, styles.resumeBtnMain]}
              onPress={() => answerResume(resumeAsk)}>
              <MetalFill />
              <Text style={styles.resumeBtnMainTxt}>המשך מכאן</Text>
            </TvFocusable>
            <TvFocusable dimUnfocused trapFocus style={styles.resumeBtn}
              onPress={() => answerResume(0)}>
              <Text style={styles.resumeBtnTxt}>התחל מההתחלה</Text>
            </TvFocusable>
          </View>
        </View>
      ) : null}

      {isIframe ? (
        <WebView
          style={styles.player}
          source={{html}}
          allowsFullscreenVideo
          mediaPlaybackRequiresUserAction={false}
          javaScriptEnabled
          domStorageEnabled
          onMessage={event => {
            try {
              const m = JSON.parse(event.nativeEvent.data);
              if (m.type === 'close') navigation.goBack();
            } catch (_) {}
          }}
        />
      ) : nativeFailed ? (
        <View style={styles.dlErr}>
          <Text style={styles.dlErrTtl}>
            {isDownload ? 'לא ניתן לנגן את ההורדה' : 'לא ניתן לנגן את הווידאו'}
          </Text>
          <Text style={styles.dlErrSub}>
            {srcTag(src)}{nativeErr ? `\n${nativeErr}` : ''}
          </Text>
          {autoRetry && <Text style={styles.dlErrWait}>מתחבר שוב לערוץ בעוד רגע…</Text>}
          {!isDownload && (
            <TvFocusable style={styles.dlErrBtn} focusNow
              onPress={() => { autoRetries.current = 0; retryPlayback(); }}>
              <MetalFill />
              <Text style={styles.dlErrBtnTxt}>נסה שוב</Text>
            </TvFocusable>
          )}
          <TvFocusable style={[styles.dlErrBtn, !isDownload && styles.dlErrBack]}
            focusNow={isDownload} onPress={() => navigation.goBack()}>
            {isDownload && <MetalFill />}
            {isDownload
              ? <Text style={styles.dlErrBtnTxt}>חזרה</Text>
              : <Text style={styles.dlErrBackTxt}>חזרה</Text>}
          </TvFocusable>
        </View>
      ) : isTv ? (
        <TvNativePlayer
          key={routeKey}
          src={src}
          isLive={isLive}
          startTime={playerStart}
          hold={resumeAsk != null}
          knownDuration={knownDuration}
          debug={diagOn}
          initialRate={sessionRateRef.current}
          onRateChange={r => { sessionRateRef.current = r; }}
          onProgress={handleProgress}
          onEnd={handleEnd}
          onError={handleError}
          onPlayingChange={v => PipModule?.setVideoPlaying(!!v)}
        />
      ) : (
        <NativePlayer
          key={routeKey}
          src={src}
          title={movie.title}
          subtitle={isLive ? 'שידור חי' : episodeLabel}
          poster={movie.poster_url || ''}
          startTime={playerStart}
          hasNext={hasNext}
          nextLabel={nextEpTitle}
          knownDuration={knownDuration}
          isLive={isLive}
          initialRate={sessionRateRef.current}
          initialPaused={sessionPausedRef.current || resumeAsk != null}
          externalPaused={castPaused}
          onRateChange={r => { sessionRateRef.current = r; }}
          debug={diagOn}
          onClose={() => navigation.goBack()}
          onNext={goNextEpisode}
          onControlsChange={setCtrlsVisible}
          onPlayingChange={v => {
            sessionPausedRef.current = !v;
            PipModule?.setVideoPlaying(!!v);
          }}
          onFullscreen={enter => {
            StatusBar.setHidden(enter, 'fade');
            PipModule?.setFullscreen(enter);
            PipModule?.setLandscape(enter);
          }}
          onProgress={handleProgress}
          onEnd={handleEnd}
          onError={handleError}
        />
      )}

      {castable && CastLayer && !inPip ? (
        <CastLayer
          castUrl={castUrl}
          contentType={isHlsUrl(castUrl) ? 'application/x-mpegURL' : 'video/mp4'}
          isLive={isLive}
          title={movie.title || 'ZOVEX'}
          images={movie.poster_url ? [{url: movie.poster_url}] : []}
          startTime={progressRef.current.position || 0}
          onCasting={pauseLocalForCast}
          visible={ctrlsVisible && !inPip}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create(tvStyles({
  liveSwitch: {
    position: 'absolute', top: 74, left: 16, right: 16, zIndex: 95,
    alignItems: 'center',
  },
  liveSwitchTxt: {
    color: '#fff', fontSize: 13, fontWeight: '700', textAlign: 'center',
    backgroundColor: 'rgba(10,10,12,0.86)', borderRadius: BTN_R,
    paddingHorizontal: 14, paddingVertical: 8, overflow: 'hidden',
  },
  resumeWrap: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 90,
    backgroundColor: 'rgba(0,0,0,0.82)', alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 24,
  },
  resumeCard: {
    width: '100%', maxWidth: 380, backgroundColor: colors.surface, borderRadius: 32,
    borderWidth: 1, borderColor: colors.rimHi,
    paddingVertical: 26, paddingHorizontal: 22, alignItems: 'center',
  },
  resumeTitle: {color: '#fff', fontSize: 19, fontWeight: '700', textAlign: 'center'},
  resumeSub: {color: colors.textSecondary, fontSize: 13, marginTop: 6, textAlign: 'center'},
  resumeTime: {color: colors.primaryHi, fontSize: 30, fontWeight: '800', marginTop: 12,
               marginBottom: 20, fontVariant: ['tabular-nums']},
  resumeBtn: {width: '100%', paddingVertical: 15, borderRadius: BTN_R, overflow: 'hidden', marginTop: 10,
              alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.09)'},
  resumeBtnMain: {backgroundColor: colors.silver, marginTop: 0},
  resumeBtnMainTxt: {color: colors.ink, fontSize: 16, fontWeight: '800'},
  resumeBtnTxt: {color: colors.text, fontSize: 15, fontWeight: '600'},
  container: {flex: 1, backgroundColor: '#000'},
  player: {flex: 1, backgroundColor: '#000'},
  dlErr: {flex: 1, backgroundColor: '#000', alignItems: 'center',
          justifyContent: 'center', paddingHorizontal: 28},
  dlErrTtl: {color: '#fff', fontSize: 19, fontWeight: '800',
             textAlign: 'center', marginBottom: 12},
  dlErrSub: {color: 'rgba(255,255,255,0.7)', fontSize: 14, lineHeight: 22,
             textAlign: 'center', marginBottom: 26},
  dlErrBtn: {paddingHorizontal: 30, paddingVertical: 14, borderRadius: BTN_R, overflow: 'hidden',
             backgroundColor: colors.silver},
  dlErrBack: {marginTop: 14, backgroundColor: 'rgba(255,255,255,0.09)'},
  dlErrBackTxt: {color: colors.text, fontSize: 15, fontWeight: '700'},
  dlErrWait: {color: colors.text, fontSize: 14, textAlign: 'center', marginBottom: 18},
  dlErrBtnTxt: {color: colors.ink, fontSize: 15, fontWeight: '800'},
  error: {flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#000', padding: 28},
  errorTitle: {color: '#fff', fontSize: 20, fontWeight: '800', marginBottom: 10, textAlign: 'center'},
  errorBody: {color: '#bbb', fontSize: 14, lineHeight: 21, textAlign: 'center', marginBottom: 20},
  errorBtn: {
    backgroundColor: colors.silver, borderRadius: BTN_R, overflow: 'hidden',
    paddingHorizontal: 32, paddingVertical: 14, marginTop: 8,
  },
  errorBtnTxt: {color: colors.ink, fontSize: 15, fontWeight: '800'},
}));
