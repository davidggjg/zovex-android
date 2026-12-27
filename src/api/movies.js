import {getLanguage} from '../i18n';

const MAIN_SITE_ORIGIN = 'https://zovex.duckdns.org';
// /content/lite = אותו קטלוג בלי שדה ה-description הכבד (הכי גדול), עם ETag
// ותמיכה ב-?limit לציור מיידי. הגרסה הקודמת משכה את /content המלא עם ?t=<now>
// שמבטל כל caching — כל טעינה הורידה מגהבייטים מחדש. התיאור נמשך לפי דרישה
// (fetchItemDetail) כשפותחים סרט. זהה בדיוק לזרימה של האתר.
const LITE_URL = 'https://zovex.duckdns.org/content/lite';
const ITEM_URL = 'https://zovex.duckdns.org/content/item/';
// מונה גרסת התוכן בלבד (~25 בתים). עולה בכל שמירה בפאנל. משמש לבדוק אם כדאי
// למשוך קטלוג מחדש, בלי למשוך קטלוג. ראה add_content_version_endpoint.py.
const VERSION_URL = 'https://zovex.duckdns.org/content/version';
const BACKEND_URL = 'https://zovex.duckdns.org';

// [NO_ENDLESS_WAIT] לכל פנייה יש סוף.
//
// ל-fetch של React Native אין הגבלת זמן כלל (OkHttpClientProvider קובע 0,
// כלומר "לנצח"). חיבור שנתקע באמצע — מעבר בין Wi-Fi לסלולר, ראוטר עמוס —
// השאיר את הבקשה פתוחה עד סגירת האפליקציה, ובדיקת העדכון ורענון הקטלוג
// שחיכו לה לא רצו שוב. מבחוץ זה נראה כמו "פתאום לא מעודכן".
const SHORT_MS = 20000;
const FAST_MS = 45000;
const FULL_MS = 120000;   // הקטלוג המלא: רשת איטית צריכה להספיק
async function timed(url, opts, ms = SHORT_MS) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    return await fetch(url, {...opts, signal: c.signal});
  } finally {
    clearTimeout(t);
  }
}

let _moviesCache = null;
let _moviesCacheTime = 0;
// הגרסה שממנה נבנה מה ששמור אצלנו כרגע, מתוך הכותרת X-Content-Version.
let _moviesCacheVersion = null;
const CACHE_MS = 5 * 60 * 1000;

// ── בקשה אחת בכל רגע נתון ───────────────────────────────────────────────────
//
// הקטלוג המלא שוקל כ-18MB. המטמון מונע משיכה *חוזרת*, אבל הוא לא מונע שתי
// משיכות **במקביל**: כל עוד הראשונה לא חזרה, ‎_moviesCache‎ עדיין null וכל
// קריאה נוספת יוצאת לדרך בעצמה.
//
// זה בדיוק מה שקרה למשתמש מחובר. מסך הבית טוען בעקבות ‎user‎, והמשתמש השמור
// נקרא מהאחסון אחרי הרינדור הראשון — כלומר הטעינה רצה פעמיים: פעם כאורח
// ופעם כמחובר, בהפרש של מילישניות. שתי משיכות של 18MB בו-זמנית, ושני פענוחי
// JSON של אותו גודל, הן יותר ממה שמכשיר חלש מחזיק — והתוצאה היא בדיוק מה
// שדווח: מחובר אין תכנים, מנותק יש. מנותק אין משתמש שמור, ולכן יש טעינה אחת.
//
// המנעול כאן מצרף כל קורא נוסף לבקשה שכבר בדרך. זה נכון לכל הקוראים, גם
// לחזרה מהרקע ולסקר הגרסה, ולא רק למקרה שהתגלה.
const _inflight = new Map();
function once(key, run) {
  const live = _inflight.get(key);
  if (live) return live;
  const p = run().finally(() => { _inflight.delete(key); });
  _inflight.set(key, p);
  return p;
}

// Some thumbnail_url values (mainly live-channel logos) are root-relative
// paths like "/zovex/live-logos/kan11.png" - that's fine for the web app
// (same origin), but React Native's <Image> needs a real absolute URL or it
// just silently fails to load. Resolve any relative path against the main
// site's origin here, once, at the data layer, so every screen gets a
// working URL without needing to know about this quirk.
//
// ── [EVERY_RELATIVE_FORM] למה לא מסתפק לטפל בנתיב שמתחיל ב-/ ────
//
// דוד: "יש כמה שידורים שמראה שאין להם פוסטר אבל אם אני הולך
// לאתר יש פוסטר".
//
// הדפדפן פותר **כל** כתובת יחסית מול המקור של הדף, לא רק
// כזו שמתחילה ב-‎/‎. ‎live-logos/kan11.png‎, ‎./logo.png‎ ו-‎//cdn/x.png‎
// כולן עובדות שם וכולן חזרו מכאן כמו שהן — ו-‎<Image>‎ של React
// Native פשוט לא מצייר אותן, בלי שגיאה ובלי רמז. משם "אין פוסטר".
//
// עכשיו כל צורה שאינה כתובת מלאה נפתרת מול המקור של האתר, בדיוק
// כמו שהדפדפן עושה. ‎data:‎ ו-‎file:‎ נשארים כמו שהם: הראשון הוא
// התמונה עצמה, והשני הוא קובץ שכבר ירד למכשיר.
function resolveImage(url) {
  if (!url) return url;
  const u = String(url).trim();
  if (!u) return url;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return u;   // http: https: data: file: …
  if (u.startsWith('//')) return 'https:' + u;    // פרוטוקול לפי הדף
  if (u.startsWith('/')) return MAIN_SITE_ORIGIN + u;
  return MAIN_SITE_ORIGIN + '/' + u.replace(/^\.?\/+/, '');
}

// במקום, ולא ‎map‎ עם העתק.
//
// הקטלוג הוא 27,000 פריטים. ‎{...m}‎ יצר עותק של כל אחד מהם, כלומר מערך
// שני שלם שחי במקביל לראשון עד שאוסף הזבל מגיע. המערך שהתקבל מ-JSON.parse
// שייך לנו בלבד ואיש לא ראה אותו עדיין, ולכן שינוי במקום הוא בטוח כאן —
// והוא חוסך את השיא הזה. על טלפון זה בזבוז; על קופסת טלוויזיה ישנה זה
// ההבדל בין לעבוד לבין להיגמר בזיכרון.
function _mapImages(raw) {
  for (let i = 0; i < raw.length; i++) {
    const m = raw[i];
    if (!m) continue;
    if (m.thumbnail_url) m.thumbnail_url = resolveImage(m.thumbnail_url);
    // [EVERY_RELATIVE_FORM] גם הרקע: הבאנר במסך הבית מצייר אותו
    // ישירות, ועד עכשיו איש לא פתר אותו בכלל.
    if (m.backdrop_url) m.backdrop_url = resolveImage(m.backdrop_url);
  }
  return raw;
}

// הקטלוג המלא (בלי description — נמשך לפי דרישה). בלי ?t=<now> כדי שה-ETag
// של השרת יעבוד: אחרי הפעם הראשונה השרת מחזיר 304 והלקוח משתמש ב-cache.
export async function fetchMovies() {
  const now = Date.now();
  if (_moviesCache && now - _moviesCacheTime < CACHE_MS) return _moviesCache;
  return once('full', async () => {
    try {
      const res = await timed(LITE_URL, undefined, FULL_MS);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const raw = await res.json();
      const data = _mapImages(raw);
      _moviesCache = data;
      _moviesCacheTime = Date.now();
      _moviesCacheVersion = _headerVersion(res);
      _lastError = '';
      return data;
    } catch (e) {
      _lastError = String((e && e.message) || e);
      return _moviesCache || [];
    }
  });
}

// ציור ראשון מהיר: 800 הפריטים החדשים ביותר בלבד. משמש לפריים הראשון של
// מסך הבית; ברקע קוראים ל-fetchMovies() כדי להשלים את השאר. לא נכתב ל-cache
// כדי לא לדרוס את הקטלוג המלא.
export async function fetchMoviesFast() {
  return once('fast', async () => {
    try {
      const res = await timed(LITE_URL + '?limit=800', undefined, FAST_MS);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const raw = await res.json();
      _lastError = '';
      return _mapImages(raw);
    } catch (e) {
      _lastError = String((e && e.message) || e);
      return _moviesCache || [];
    }
  });
}

// פריט בודד עם ה-description המלא, נמשך כשפותחים סרט. השרת מחזיר Cache-Control
// max-age=300, אז פתיחות חוזרות מיידיות.
export async function fetchItemDetail(id) {
  if (!id) return null;
  try {
    // השרת מחליף שם ותקציר בגרסה האנגלית של TMDB כשיש. פריט בלי tmdb_id
    // חוזר בעברית — וזו התנהגות תקינה, לא כשל.
    const lang = getLanguage();
    const q = lang && lang !== 'he' ? `?lang=${encodeURIComponent(lang)}` : '';
    const res = await timed(ITEM_URL + encodeURIComponent(id) + q);
    if (!res.ok) throw new Error('fetch failed');
    const m = await res.json();
    if (m && m.thumbnail_url) m.thumbnail_url = resolveImage(m.thumbnail_url);
    if (m && m.backdrop_url) m.backdrop_url = resolveImage(m.backdrop_url);
    return m;
  } catch {
    return null;
  }
}

export function clearCache() {
  _moviesCache = null;
  _moviesCacheTime = 0;
  _moviesCacheVersion = null;
  // גם הבקשות שבדרך: ריענון יזום של המשתמש אמור להביא נתונים חדשים, לא
  // להצטרף לבקשה שיצאה לפני השינוי שהוא בא לראות.
  _inflight.clear();
}

// ── למה אין תוכן ────────────────────────────────────────────────────────────
// כל כשל כאן מוחזר כרשימה ריקה, וזה נכון — מסך ריק עדיף על קריסה. אבל בלי
// לשמור את הסיבה, "אין תכנים" הוא מסך שאי אפשר לאבחן, ובדיוק זה קרה: דווח
// שאין תוכן ולא היה שום מידע על מה נכשל. הסיבה האחרונה נשמרת כאן ומוצגת
// במסך הריק.
let _lastError = '';
export function lastLoadError() {
  return _lastError;
}

// ── זיהוי שינוי בקטלוג ───────────────────────────────────────────────────────
// מחיקה בפאנל מעלה את מונה הגרסה בשרת מיד, והשרת מגיש את הקטלוג החדש כבר
// בבקשה הבאה. מה שהשהה את זה היה הצד הזה: הקטלוג נמשך מחדש רק בחזרה מהרקע,
// ורק אם עברו CACHE_MS. אפליקציה שנשארה פתוחה על המסך לא משכה שוב אף פעם,
// ולכן פריט מחוק נשאר מוצג בלי גבול. הפתרון הוא לשאול את המספר הזה — לא את
// הקטלוג — ולמשוך מחדש רק כשהוא זז.

function _headerVersion(res) {
  const v = parseInt(res?.headers?.get?.('x-content-version'), 10);
  return Number.isFinite(v) ? v : null;
}

export function getCachedVersion() {
  return _moviesCacheVersion;
}

// גרסת התוכן בשרת, או null אם אין חיבור / הנקודה עוד לא הותקנה בשרת.
// null גורר "אל תעשה כלום": ההתנהגות נשארת כמו קודם ולא נגרמת משיכה מיותרת.
export async function fetchContentVersion() {
  try {
    const res = await timed(VERSION_URL);
    if (!res.ok) return null;
    const j = await res.json();
    const v = parseInt(j && j.version, 10);
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

// true רק כשידוע בוודאות שהשרת מחזיק תוכן חדש יותר ממה ששמור אצלנו.
export async function isCatalogStale() {
  if (_moviesCacheVersion == null) return false;
  const server = await fetchContentVersion();
  return server != null && server !== _moviesCacheVersion;
}

// ── Backend API ──────────────────────────────────────────────────────────────

async function apiCall(path, method = 'GET', body = null, userId = null) {
  try {
    const headers = {'Content-Type': 'application/json'};
    if (userId) headers['x-user-id'] = userId;
    const res = await timed(`${BACKEND_URL}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function saveProgress(mediaId, position, duration, userId) {
  if (!userId || !mediaId) return;
  await apiCall('/api/progress', 'POST', {media_id: mediaId, position, duration}, userId);
}

export async function loadProgress(mediaId, userId) {
  if (!userId || !mediaId) return 0;
  const res = await apiCall(`/api/progress/${mediaId}`, 'GET', null, userId);
  return res?.position || 0;
}

export async function saveHistory(mediaId, title, thumbnailUrl, userId) {
  if (!userId || !mediaId) return;
  await apiCall(
    '/api/history',
    'POST',
    {media_id: mediaId, title, thumbnail_url: thumbnailUrl || ''},
    userId,
  );
}

export async function fetchHistory(userId) {
  if (!userId) return [];
  const res = await apiCall('/api/history', 'GET', null, userId);
  return Array.isArray(res) ? res : [];
}

// מחיקה מהיסטוריה ומ"המשך צפייה" — מעדכנת את השרת, לא רק את ה-UI,
// אחרת הפריט חוזר ברענון הבא. מחזירות false בכישלון (כמו removeFavorite)
// כדי שנדע להחזיר את הכרטיס למסך במקום להעמיד פנים שהמחיקה הצליחה.
export async function removeFromHistory(mediaId, userId) {
  if (!userId || !mediaId) return false;
  const res = await apiCall(
    `/api/history/${encodeURIComponent(String(mediaId))}`, 'DELETE', null, userId);
  return !!res;
}

export async function clearHistory(userId) {
  if (!userId) return false;
  const res = await apiCall('/api/history', 'DELETE', null, userId);
  return !!res;
}

// "המשך צפייה" מגיע מ-progress, ולכן ההסרה ממנו היא מחיקת ההתקדמות.
export async function removeProgress(mediaId, userId) {
  if (!userId || !mediaId) return false;
  const res = await apiCall(
    `/api/progress/${encodeURIComponent(String(mediaId))}`, 'DELETE', null, userId);
  return !!res;
}

// ── טריילרים ─────────────────────────────────────────────────────────────────
// מחזיר מפתח יוטיוב, או null כשאין. השרת מחזיק את מפתח ה-TMDB ואת המטמון —
// ראה fix_add_trailers.py. null הוא תשובה תקינה ולא שגיאה: לחצי מהקטלוג אין
// tmdb_id, ולתוכן ישראלי לרוב אין טריילר ב-TMDB בכלל.

export async function fetchTrailerKey(id) {
  if (!id) return null;
  try {
    const res = await timed(`${BACKEND_URL}/content/trailer/${encodeURIComponent(String(id))}`);
    if (!res.ok) return null;
    const j = await res.json();
    return j && j.key ? String(j.key) : null;
  } catch {
    return null;
  }
}

// ── מועדפים ──────────────────────────────────────────────────────────────────
// נשמרים בשרת ולא במכשיר: מועדפים מקומיים נעלמים בהתקנה מחדש ולא עוברים
// בין טלפון לטלוויזיה. אותו מנגנון בדיוק כמו ההיסטוריה (x-user-id).
// הקריאות מחזירות false בכישלון ולא זורקות, כדי שלחיצה על לב ברשת גרועה
// לא תפיל מסך.

export async function fetchFavorites(userId) {
  if (!userId) return [];
  const res = await apiCall('/api/favorites', 'GET', null, userId);
  return Array.isArray(res) ? res : [];
}

export async function addFavorite(item, userId) {
  if (!userId || !item?.id) return false;
  const res = await apiCall('/api/favorites', 'POST', {
    media_id: String(item.id),
    title: item.title || item.name || '',
    thumbnail_url: item.thumbnail_url || '',
  }, userId);
  return !!res;
}

export async function removeFavorite(mediaId, userId) {
  if (!userId || !mediaId) return false;
  const res = await apiCall(
    `/api/favorites/${encodeURIComponent(String(mediaId))}`, 'DELETE', null, userId);
  return !!res;
}

// קבוצת המזהים המועדפים, לציור מהיר של הלב על כל כרטיס בלי קריאה לכל אחד.
export async function fetchFavoriteIds(userId) {
  const list = await fetchFavorites(userId);
  return new Set(list.map(f => String(f.media_id)));
}

// ── Support / feedback ───────────────────────────────────────────────────────
// גרסת האפליקציה. חייבת להתאים ל-versionName ב-build.gradle. השרת משווה אליה
// כדי להחליט אם צריך לכפות עדכון.
// חייבת להתאים ל-versionName ב-build.gradle. היא עמדה על 1.0.22 בעוד
// ה-gradle כבר על 1.0.24 — שתי גרסאות פער, כלומר האפליקציה דיווחה על
// עצמה מספר שאינו נכון והשוואת הגרסאות מול השרת התבססה עליו.
// חייב להיות זהה ל-versionName ב-android/app/build.gradle. זה המספר
// שדיאלוג העדכון משווה מול /app/version של השרת, ולכן פער כאן שקול
// לכיבוי בדיקת העדכונים: הוא היה 1.0.42 מול 1.0.43 בבנייה, והשרת הכריז
// על 1.0.41 — כלומר כל משתמש נענה "אתה מעודכן" לנצח.
// שלב check-version-sync ב-build-apk.yml מפיל את הבנייה אם השניים נפרדים.
export const APP_VERSION = '1.0.161';

export async function sendFeedback({userId, name, email, text, kind}) {
  if (!userId || !text) return false;
  const res = await apiCall('/feedback/send', 'POST', {
    user_id: userId, name: name || '', email: email || '',
    text, kind: kind || 'support',
  });
  return !!res;
}

export async function fetchMyFeedback(userId) {
  if (!userId) return {messages: []};
  const res = await apiCall(`/feedback/mine?user_id=${encodeURIComponent(userId)}`, 'GET');
  // null = לא הגענו לשרת. קודם חזרה כאן רשימה ריקה, ורגע בלי רשת מחק מהמסך
  // את כל השיחה.
  return res || null;
}

// משווה שתי גרסאות "x.y.z". מחזיר -1/0/1.
export function cmpVersion(a, b) {
  const pa = String(a || '0').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

// מחזיר {latest,min,url,notes} או null אם אין חיבור.
export async function fetchAppVersion() {
  return apiCall('/app/version', 'GET');
}
