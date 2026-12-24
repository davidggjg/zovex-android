// ── [SEEK_WITHOUT_DURATION] חישוב יעד הדילוג מסרגל ההתקדמות ──────────────
//
// דוד: "סרט רגיל mp4 במקור פתאום עושה לי בעיות, אני מעביר קצת וחוזר לי
// לאפס".
//
// החישוב בנגן הנייטיבי היה ‎f * (dur || 0)‎, וכשהאורך אינו ידוע ‎dur‎ הוא
// **0** — ולכן כל מיקום אצבע נתן 0. גרירה לאמצע, גרירה לסוף, ואפילו
// הקשה בודדת על הפס: כולן דילוג להתחלה.
//
// ומתי האורך אינו ידוע: בשניות שלפני ‎onLoad‎, בכל זרם פרוגרסיבי שמוגש
// בלי ‎Content-Length‎, בהמרה חיה (‎/vt‎) שהפלייליסט שלה גדל תוך כדי,
// ובפריט ש-‎/vodinfo‎ עוד לא ענה עליו. מכאן ה"פתאום": אותו קובץ בדיוק
// מתנהג אחרת לפי מה שהשרת הספיק להחזיר.
//
// הפונקציה כאן היא החישוב לבדו, בלי React ובלי ExoPlayer, כדי שאפשר
// יהיה להריץ אותו בבדיקות על הערכים שבאמת מגיעים מהשטח. ‎null‎ פירושו
// **אל תדלג** — לא "דלג ל-0".
//
// נגן ה-WebView שבאותו מסך כבר מוגן בדיוק מזה: ‎doSeek‎ שם פותח ב-
// ‎var dur=usableDur(vid); if(!dur)return;‎ (חפש ‎usableDur‎ ב-
// PlayerScreen). רק הנגן הנייטיבי נשאר בלי הבדיקה.
export function seekTargetFor(locationX, barW, dur) {
  // [SEEK_FINITE_ONLY] אורך אינסופי (HLS חי) או מיקום אצבע לא-מספרי
  // אינם יעד: null, לא Infinity ולא 0 (קפיצה להתחלה).
  if (!Number.isFinite(Number(dur)) || !(Number(dur) > 0)) return null;
  const x = Number(locationX);
  if (!Number.isFinite(x)) return null;
  const w = Number(barW) > 0 ? Number(barW) : 1;
  const f = Math.max(0, Math.min(1, x / w));
  // [SEEK_NEVER_TO_THE_END] גרירה לקצה הימני לא נוחתת על האורך עצמו:
  // שם onEnd מפעיל פרק הבא/יציאה במקום נחיתה ליד הסוף.
  return Math.min(f * Number(dur), Math.max(0, Number(dur) - 2));
}
