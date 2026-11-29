// ── קישור לשיתוף ────────────────────────────────────────────────────────────
//
// דווח: רוב הקישורים שמשתפים מהאפליקציה יוצאים כ-
//
//     https://zovex.duckdns.org/watch?id=ff4badba-b0e3-4a99-86b8-4350fcd68228
//
// בעוד שמהאתר יוצא קישור קריא. השוויתי לקוד האתר, וההבדל הוא לא
// בשיתוף אלא במה שנבנה לפניו:
//
//   • האתר משתף את ‎window.location.href‎ — הכתובת שכבר בשורת הכתובת.
//   • את הכתובת הזו הוא בונה ב-‎usePlayback.js‎, **וכשאין custom_slug הוא
//     גוזר slug מהכותרת**:
//         encodeURIComponent(title.replace(/ /g,"-")) + "-" + id.slice(0,6)
//   • האפליקציה לא עשתה את הצעד הזה בכלל, ולכן נפלה ישר ל-‎?id=<uuid>‎.
//
// ולכן רוב הקישורים מכוערים: לרוב הפריטים בקטלוג אין custom_slug.
//
// כאן משוכפלת אותה נוסחה בדיוק. "בדיוק" הוא לא קוסמטיקה — הפרסר של
// האתר (‎useSlugRouting.js‎) מפרק את הכתובת לפי כללים נוקשים, וכל סטייה
// תיתן קישור שנראה תקין ולא נפתח:
//
//   שלב 1  custom_slug של סדרה      → ‎<slug>/season-N-episode-M‎
//   שלב 2  custom_slug של סרט       → ‎<slug>/watch‎
//   שלב 3  שם סדרה בעברית מקודד     → ‎<שם-עם-מקפים>/עונה-N-פרק-M‎
//   שלב 4  shortId — ששת התווים האחרונים של ה-id, **ובדיוק שישה**
//          (האתר אוכף את האורך; בלעדיו "live" היה נתפס כמזהה)

const BASE = 'https://zovex.duckdns.org';

const dashed = s => encodeURIComponent(String(s || '').replace(/ /g, '-'));

/**
 * הכתובת שמשתפים לפריט. מחזירה תמיד כתובת שהאתר יודע לפתוח.
 */
export function shareUrlFor(item) {
  if (!item) return BASE;
  const id = String(item.id || '');

  // פרק בסדרה
  if (item.series_name && item.episode_number) {
    const season = item.season_number || 1;
    if (item.custom_slug) {
      return `${BASE}/${item.custom_slug}/season-${season}-episode-${item.episode_number}`;
    }
    return `${BASE}/${dashed(item.series_name)}/` +
           `${dashed(`עונה-${season}-פרק-${item.episode_number}`)}`;
  }

  // סדרה בלי פרק מסוים
  if (item.series_name) {
    return `${BASE}/${item.custom_slug || dashed(item.series_name)}`;
  }

  // סרט
  if (item.custom_slug) return `${BASE}/${item.custom_slug}/watch`;
  // ‎slice(0,6)‎ ולא יותר ולא פחות — ראה שלב 4 למעלה.
  if (id) return `${BASE}/${dashed(item.title || item.name)}-${id.slice(0, 6)}/watch`;
  return BASE;
}

export default shareUrlFor;
