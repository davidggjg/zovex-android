// ── [LIVE_FAILOVER] מתי ערוץ שידור חי נחשב מת, ומה עושים אז ─────────────
//
// לערוץ עם יותר ממקור אחד (ראה channelSources ב-liveSource.js) אין סיבה
// להשאיר את הצופה מול ספינר: עוברים למקור הבא. הקובץ הזה הוא ההחלטה
// **מתי**, והוא אחד לשלושת מסלולי הנגינה — נגן הטלפון, נגן הטלוויזיה
// ונגן ה-WebView — כדי שלא ייווצרו שלוש הגדרות שונות ל"מת".
//
// שלושת התנאים:
//
//   1. הווידאו לא התחיל לנגן תוך 25 שניות.
//   2. הווידאו התחיל ואז נתקע 20 שניות — זמן הנגינה לא מתקדם.
//   3. יש שגיאת נגן שנמשכת יותר מ-3 שניות.
//
// למה שגיאה לא מחליפה מיד: ExoPlayer זורק שגיאות רשת חולפות (timeout,
// חיבור שנקטע) גם על זרם שמיד מתאושש, והנגנים עצמם מנסים מחדש. החלפת
// מקור על כל שגיאה הייתה קורעת ערוץ תקין באמצע. לכן שגיאה פותחת חלון
// של 3 שניות, וכל תזוזה של זמן הנגינה סוגרת אותו.
//
// ── הדגימה הראשונה רושמת בלבד ──────────────────────────────────────────
//
// זאת הנקודה היחידה שבה קל לטעות וקשה לגלות: אם הדגימה הראשונה נחשבת
// כ"תזוזה" — כלומר מאפסת את שעון התקיעה ומסמנת שהניגון התחיל — אז מקור
// מת לעולם לא יזוהה. הוא יקבל קריאה אחת של ‎currentTime === 0‎, זה ייחשב
// התחלה, שעון התקיעה יתאפס, ומשם הכול נראה תקין לנצח.
//
// לכן ‎seen‎ נפרד מ-‎moved‎: הדגימה הראשונה שומרת את המיקום ולא נוגעת
// בשום שעון. רק דגימה שבה המיקום **גדל** נחשבת תזוזה.

// ── [ENGINE_BEFORE_SOURCE] ──────────────────────────────────────────────
// כמה זמן נותנים לנגן הנייטיבי על **המקור הראשון** לפני שמנסים את אותו
// מקור בדיוק במנוע הדפדפן. 12 שניות — בדיוק כמו שרשרת הנגנים באתר,
// ששם זה עובד: האתר מנגן את המקור הראשון, לא את החמישי.
//
// זה הסדר שהיה הפוך כאן: חמישה מקורות על אותו נגן (25 שניות כל אחד,
// שתי דקות) ורק אז מנוע אחר. דווח: "נכשל 2 מתוך 5, אני עדיין מחכה".
export const LIVE_ENGINE_MS = 12000;

export const LIVE_START_MS = 25000;   // לא התחיל לנגן
export const LIVE_STALL_MS = 20000;   // התחיל ונתקע
export const LIVE_ERR_MS = 3000;      // שגיאה שנמשכת
export const LIVE_TICK_MS = 1000;     // כל כמה זמן נבדק
export const LIVE_ROUNDS = 2;         // כמה סיבובים מלאים על הרשימה
export const LIVE_TOAST_MS = 5000;    // כמה זמן ההודעה על המסך

// פחות מזה הוא רעש מדידה, לא התקדמות.
const MOVE_EPS = 0.15;

/**
 * מכונת המצבים עצמה, בלי React — כדי שהיא תהיה ניתנת לבדיקה ולשימוש
 * מכל מסלול. ‎onFail(reason)‎ נקרא פעם אחת לכל מופע.
 *
 * reason: 'start' | 'stall' | 'error'
 */
export function createLiveWatch({now = () => Date.now(), onFail}) {
  const state = {
    startedAt: now(),
    seen: false,        // כבר נדגם מיקום אחד
    moved: false,       // המיקום כבר גדל, כלומר הניגון באמת רץ
    lastPos: 0,
    lastMoveAt: now(),
    errAt: 0,
    paused: false,
    done: false,
  };

  return {
    state,
    /** נקרא מכל דיווח התקדמות של הנגן. */
    position(pos) {
      if (state.done) return;
      const t = Number(pos) || 0;
      if (!state.seen) {
        // ראה ההערה למעלה: רושמים, ולא סופרים כתזוזה.
        state.seen = true;
        state.lastPos = t;
        return;
      }
      if (t > state.lastPos + MOVE_EPS) {
        state.lastPos = t;
        state.lastMoveAt = now();
        state.moved = true;
        state.errAt = 0;      // הניגון רץ — השגיאה הקודמת הייתה חולפת
      }
    },
    /**
     * הצופה עצר או המשיך. **השהיה אינה תקיעה**: בשידור חי אפשר לעצור,
     * וזמן הנגינה מפסיק להתקדם — בלי השורה הזאת שומר-הסף היה מחליף מקור
     * אחרי 20 שניות של עצירה מכוונת, כלומר על ערוץ שעובד מצוין.
     *
     * רק אחרי שהניגון התחיל: ‎paused‎ לפני שיש תמונה אינו תירוץ למקור מת.
     */
    paused(on) {
      // חזרה מהשהיה מקבלת חלון נקי: הנגן צריך למלא באפר מחדש, ולמדוד את
      // זה מול הרגע שלפני ההשהיה זה למדוד את הדבר הלא נכון.
      if (state.paused && !on) state.lastMoveAt = now();
      state.paused = !!on;
    },
    /** נקרא כשהנגן דיווח על שגיאה. פותח את חלון שלוש השניות. */
    error() {
      if (state.done) return;
      if (!state.errAt) state.errAt = now();
    },
    /** נקרא כל שנייה. מחזיר את הסיבה אם הוחלט להחליף מקור. */
    tick() {
      if (state.done) return null;
      const t = now();
      let reason = null;
      if (state.errAt && t - state.errAt >= LIVE_ERR_MS) reason = 'error';
      // עצירה מכוונת מקפיאה את שעון התקיעה. שגיאה שנמשכת — לא; היא
      // נבדקת מעליה בכוונה.
      else if (state.moved && state.paused) { state.lastMoveAt = t; return null; }
      else if (!state.moved && t - state.startedAt >= LIVE_START_MS) reason = 'start';
      else if (state.moved && t - state.lastMoveAt >= LIVE_STALL_MS) reason = 'stall';
      if (!reason) return null;
      state.done = true;
      onFail && onFail(reason);
      return reason;
    },
  };
}

/** הטקסט שהצופה רואה בכל מעבר. */
export function switchMessage(index, total) {
  return `המקור לא עובד — עובר למקור ${index + 1} מתוך ${total}`;
}

/**
 * כמה החלפות מותרות בסך הכול: ‎LIVE_ROUNDS‎ סיבובים מלאים על הרשימה.
 * עם שני מקורות — ארבע נגינות, כלומר שלוש החלפות, ואז השגיאה הרגילה.
 */
export function maxSwitches(total) {
  return total > 1 ? total * LIVE_ROUNDS - 1 : 0;
}
