// ── [PIP_NEEDS_REAL_BUTTONS] כפתורי החלון הצף, בצד ה-JS ──────────────────
//
// הכפתורים בחלון הצף הם ‎RemoteAction‎-ים של המערכת (ראה PipModule.kt).
// לחיצה עליהם שולחת broadcast פנימי, והמודול מוסר אותו לכאן כאירוע אחד.
//
// למה זה חייב להיות כך ולא דרך הפקדים שלנו: אנדרואיד **אינו מעביר אירועי
// מגע** לחלון צף. ה-overlay של React Native מצויר שם אבל אינו לחיץ, וזה
// בדיוק מה שדווח — "מופיעים כפתורי הנגן, אבל אי אפשר ללחוץ עליהם בכלל".
import {DeviceEventEmitter} from 'react-native';

export const PIP_EVENT = 'zovexPip';

export const PIP_BACK = 'back10';
export const PIP_TOGGLE = 'toggle';
export const PIP_FWD = 'fwd10';

/**
 * נרשם ללחיצות על כפתורי החלון הצף. ‎handler(control)‎ מקבל את אחד
 * משלושת הקבועים למעלה. מחזיר פונקציית ביטול.
 */
export function onPipControl(handler) {
  const sub = DeviceEventEmitter.addListener(PIP_EVENT, e => {
    const control = e && e.control;
    if (control) handler(control);
  });
  return () => sub.remove();
}
