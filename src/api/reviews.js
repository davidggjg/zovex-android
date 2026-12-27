// ─────────────────────────────────────────────────────────────────────────────
// ZOVEX · ביקורות ודירוגים על האפליקציה
//
// מודול נפרד ולא תוספת ל-movies.js, משתי סיבות:
//
// 1. ‎apiCall‎ שם בולע את קוד הסטטוס ומחזיר null על כל כשל. לביקורות זה לא
//    מספיק: צריך להבדיל בין "אין רשת" לבין "הנתיב לא קיים בשרת" (404), כי
//    עד שהראוטר מותקן בשרת זה בדיוק מה שיחזור — ואז המסך חייב לומר את זה
//    במשפט אחד ברור, ולא להציג "אין ביקורות" כאילו פשוט אף אחד לא כתב.
// 2. ‎movies.js‎ הוא הקטלוג. ביקורות אינן קטלוג, והן לא צריכות לשבת בקובץ
//    שמחזיק מטמון של 18MB.
//
// הבקשות נחתמות ממילא: המחתים של zv-auth מותקן על OkHttp גלובלית
// (OkHttpClientProvider), ולכן ‎fetch‎ רגיל כאן יוצא חתום בדיוק כמו כל
// קריאה אחרת. אין כאן שום סוד ואין מה להחזיק בקוד.
// ─────────────────────────────────────────────────────────────────────────────

const BACKEND_URL = 'https://zovex.duckdns.org';

// ‎g:<email>‎ — בדיוק אותו מזהה שפאנל התמיכה מייצר (resolveUserId שם).
// זהה בכוונה: מי שכותב ביקורת ומי שפותח פנייה הם אותו אדם מבחינת השרת,
// וכך גם חסימה של מי שמתעלל נשארת חסימה אחת.
export function reviewUserId(user) {
  return user && user.email ? 'g:' + user.email : null;
}

// ── מצבים שהמסך צריך להבדיל ביניהם ─────────────────────────────────────
// ok        — יש תשובה
// offline   — לא הגענו לשרת בכלל
// missing   — הגענו, והנתיב לא קיים (הראוטר עוד לא הותקן בשרת)
// denied    — אין הרשאה (403/401)
// error     — כל השאר
function state(status) {
  if (status === 404) return 'missing';
  if (status === 401 || status === 403) return 'denied';
  // ── 429 ────────────────────────────────────────────────────────────
  // השרת מגביל שליחות לפי כתובת רשת, כדי שלא יהיה אפשר להמציא אימיילים
  // ולהציף ביקורות מזויפות. זה מצב תקין ולא תקלה, ולכן הוא לא "error":
  // "משהו השתבש, נסו שוב" היה גורם לאדם ללחוץ שוב ושוב בלי להבין.
  if (status === 429) return 'busy';
  return 'error';
}

async function call(path, {method = 'GET', body = null, userId = null} = {}) {
  let res;
  // בלי הגבלת זמן, רשת תקועה השאירה כאן גלגל טעינה לנצח.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const headers = {'Content-Type': 'application/json'};
    if (userId) headers['x-user-id'] = userId;
    res = await fetch(`${BACKEND_URL}${path}`, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
  } catch {
    return {status: 'offline', data: null};
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    // ‎detail‎ הוא מה שהשרת רוצה שייאמר לאדם (כמה זמן להמתין, למשל).
    // הוא גובר על הנוסח הכללי שלנו, אבל רק אם הוא באמת טקסט.
    let detail = '';
    try {
      const j = await res.json();
      if (j && typeof j.detail === 'string') detail = j.detail.slice(0, 200);
    } catch (_) {}
    return {status: state(res.status), data: null, http: res.status, detail};
  }
  // ── 200 שאינו JSON פירושו "אין נתיב כזה" ──────────────────────────
  //
  // לשרת הזה אין 404: כל נתיב לא מוכר נופל ל-catch-all שמגיש את דף
  // האתר. כלומר כשהראוטר אינו רשום, התשובה היא 200 עם ‎<!doctype html>‎
  // ולא 404 — ובלי הבדיקה הזאת האפליקציה אומרת "משהו השתבש", שזו
  // הודעה שקרית: שום דבר לא השתבש, הנתיב פשוט לא קיים עדיין.
  const ctype = String((res.headers && res.headers.get &&
                        res.headers.get('content-type')) || '');
  if (ctype && ctype.indexOf('json') === -1) {
    return {status: 'missing', data: null, http: res.status};
  }
  try {
    return {status: 'ok', data: await res.json()};
  } catch {
    // גוף פגום בתשובה שהתיימרה להיות JSON. זו כן תקלה.
    return {status: 'error', data: null};
  }
}

// ── סיכום + רשימה ──────────────────────────────────────────────────────
// קריאה אחת ולא שתיים: הסיכום (ממוצע, כמה דירגו, התפלגות) נגזר מאותן
// שורות ממילא, ושתי בקשות לאותו מידע הן עוד הלוך-חזור על רשת של טלפון.
export async function fetchReviews({limit = 50, offset = 0} = {}) {
  const r = await call(`/reviews/list?limit=${limit}&offset=${offset}`);
  if (r.status !== 'ok') return {status: r.status, items: [], summary: emptySummary()};
  const d = r.data || {};
  return {
    status: 'ok',
    items: Array.isArray(d.items) ? d.items : [],
    total: Number(d.total) || 0,
    summary: normalizeSummary(d),
  };
}

export function emptySummary() {
  return {avg: 0, count: 0, histogram: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}};
}

// השרת הוא מקור האמת לממוצע, אבל אם הוא שלח רק התפלגות — מחשבים ממנה.
// ככה המסך לא תלוי בשדה אחד מסוים, והצגת "4.6 מתוך 5" לא נשברת בגלל
// שינוי קטן בצד השרת.
export function normalizeSummary(d) {
  const h = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0};
  const raw = (d && d.histogram) || {};
  for (let i = 1; i <= 5; i++) h[i] = Number(raw[i] || raw[String(i)] || 0);
  const count = Number(d && d.count) || (h[1] + h[2] + h[3] + h[4] + h[5]);
  let avg = Number(d && d.avg) || 0;
  if (!avg && count) {
    avg = (h[1] + h[2] * 2 + h[3] * 3 + h[4] * 4 + h[5] * 5) / count;
  }
  return {avg: Math.round(avg * 10) / 10, count, histogram: h};
}

// הביקורת של המשתמש עצמו, כדי שהעמוד ייפתח עם מה שהוא כתב ולא עם טופס
// ריק. זה מה שהופך "לערוך את חוות הדעת" למובן מאליו.
export async function fetchMyReview(userId) {
  if (!userId) return {status: 'ok', review: null};
  const r = await call('/reviews/mine', {userId});
  if (r.status !== 'ok') return {status: r.status, review: null};
  return {status: 'ok', review: (r.data && r.data.review) || null};
}

// שמירה אחת גם לחדש וגם לעריכה: ביקורת אחת לכל משתמש. הגבלה אמיתית
// בשרת (מפתח ראשי על user_id) ולא רק כאן — אחרת מי ששולח פעמיים מקבל
// שתי שורות ומטה את הממוצע.
export async function submitReview({userId, name, picture, rating, text}) {
  if (!userId) return {status: 'denied'};
  const n = Math.round(Number(rating) || 0);
  if (n < 1 || n > 5) return {status: 'error'};
  const r = await call('/reviews/submit', {
    method: 'POST', userId,
    body: {rating: n, text: String(text || '').trim(),
           name: name || '', picture: picture || ''},
  });
  return {status: r.status, review: (r.data && r.data.review) || null,
          detail: r.detail || ''};
}

// מחיקת הביקורת של עצמי. לא "ניהול" — זכות בסיסית של מי שכתב.
export async function deleteMyReview(userId) {
  if (!userId) return {status: 'denied'};
  const r = await call('/reviews/mine', {method: 'DELETE', userId});
  return {status: r.status};
}

// ── טקסט לבני אדם ──────────────────────────────────────────────────────
//
// אותו כלל שנקבע במסך העדכון: שום פרט טכני לא מגיע למשתמש. "404" או
// "HTTP 500" לא אומרים לו כלום, והם גם לא נכונים מבחינתו — מבחינתו או
// שיש חיבור או שאין.
export function statusText(s) {
  switch (s) {
    case 'offline': return 'אין חיבור לשרת. בדקו את האינטרנט ונסו שוב.';
    case 'missing': return 'מערכת הביקורות עוד לא זמינה. נסו שוב בהמשך.';
    case 'denied': return 'אין הרשאה לפעולה הזאת.';
    case 'busy': return 'יותר מדי שליחות מהרשת הזאת. נסו שוב בעוד שעה.';
    case 'error': return 'משהו השתבש. נסו שוב בעוד רגע.';
    default: return '';
  }
}

// "לפני 3 דקות" / "אתמול" / תאריך. העין קוראת זמן יחסי מהר יותר מחותמת
// זמן, וזה מה שמעניין בביקורת: האם היא טרייה.
export function timeAgo(ts, now = Date.now()) {
  const t = typeof ts === 'number' ? ts : Date.parse(ts || '');
  if (!t || Number.isNaN(t)) return '';
  const d = Math.max(0, now - t);
  const m = Math.floor(d / 60000);
  if (m < 1) return 'עכשיו';
  if (m < 60) return `לפני ${m} דק׳`;
  const h = Math.floor(m / 60);
  if (h < 24) return `לפני ${h} שע׳`;
  const days = Math.floor(h / 24);
  if (days === 1) return 'אתמול';
  if (days < 30) return `לפני ${days} ימים`;
  const mo = Math.floor(days / 30);
  if (mo < 12) return `לפני ${mo} חודשים`;
  return new Date(t).toLocaleDateString('he-IL');
}

export default {
  reviewUserId, fetchReviews, fetchMyReview, submitReview, deleteMyReview,
  statusText, timeAgo,
  normalizeSummary, emptySummary,
};
