// ── תמונות לקיר של הפתיח ומסך הכניסה ────────────────────────────────────────
//
// פעם ביום בוחרים 30 תמונות אקראיות מהקטלוג, מורידים אותן קטנות ושומרים בקובץ
// אחד במכשיר. הפתיח קורא מהקובץ, ולכן הוא עולה מיד וגם בלי אינטרנט.
// כל כשל כאן שקט: בלי קובץ מוצגים האיורים המובנים.

import RNFS from 'react-native-fs';
import {pickDaily, wallDay} from '../components/cinema';

const FILE = RNFS.CachesDirectoryPath + '/zv_wall.json';
const MAX_B64 = 160 * 1024;    // תמונה גדולה מזה לא נכנסת
const MAX_ALL = 1800 * 1024;   // תקרה לכל הקובץ, כדי שהפתיח ייפתח מיד
const AT_ONCE = 4;

let busy = null;

async function read() {
  try {
    if (!(await RNFS.exists(FILE))) return null;
    const o = JSON.parse(await RNFS.readFile(FILE, 'utf8'));
    return o && Array.isArray(o.list) ? o : null;
  } catch (_) { return null; }
}

/** התמונות השמורות, או רשימה ריקה. לעולם לא מעכב את הפתיח יותר מ-ms. */
export function loadWall(ms = 350) {
  return Promise.race([
    read().then(o => (o ? o.list : [])),
    new Promise(r => setTimeout(() => r([]), ms)),
  ]);
}

async function grab(url, i) {
  const tmp = `${RNFS.CachesDirectoryPath}/zv_wall_${i}.tmp`;
  try {
    const {statusCode, headers} = await RNFS.downloadFile({
      fromUrl: url, toFile: tmp, connectionTimeout: 8000, readTimeout: 8000,
    }).promise.then(r => ({statusCode: r.statusCode, headers: r.headers || {}}));
    if (statusCode !== 200) return null;
    const b64 = await RNFS.readFile(tmp, 'base64');
    if (!b64 || b64.length > MAX_B64) return null;
    const type = b64.startsWith('iVBOR') ? 'image/png'
      : b64.startsWith('UklGR') ? 'image/webp'
      : b64.startsWith('/9j/') ? 'image/jpeg'
      : /^image\//.test(headers['content-type'] || headers['Content-Type'] || '')
        ? (headers['content-type'] || headers['Content-Type']) : null;
    return type ? `data:${type};base64,${b64}` : null;
  } catch (_) {
    return null;
  } finally {
    RNFS.unlink(tmp).catch(() => {});
  }
}

/** מרענן פעם ביום. מחזיר את התמונות של היום. */
export function refreshWall(movies) {
  if (busy) return busy;
  busy = (async () => {
    const day = wallDay();
    const saved = await read();
    if (saved && saved.day === day && saved.list.length) return saved.list;
    const urls = pickDaily(movies);
    const list = [];
    let size = 0;
    for (let i = 0; i < urls.length && size < MAX_ALL; i += AT_ONCE) {
      const got = await Promise.all(urls.slice(i, i + AT_ONCE).map((u, j) => grab(u, i + j)));
      got.forEach(x => { if (x) { list.push(x); size += x.length; } });
    }
    if (list.length < 8) return saved ? saved.list : list;   // רשת חלשה: נשארים עם מה שיש
    await RNFS.writeFile(FILE, JSON.stringify({day, list}), 'utf8').catch(() => {});
    return list;
  })().catch(() => []).finally(() => { busy = null; });
  return busy;
}
