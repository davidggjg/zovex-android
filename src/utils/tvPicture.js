// ── [TV_PICTURE_SIZE] גודל התמונה בנגן הטלוויזיה ────────────────────────
//
// דווח מהטלוויזיה: "הכתוביות בסרט מוסתרות, כאילו הנגן על זכוכית מגדלת".
//
// זה overscan. חלק לא קטן מהטלוויזיות והמקרנים חותכים 3%–5% משולי
// התמונה — שריד מימי השידור האנלוגי שנשאר כברירת מחדל אצל יצרנים
// רבים. בממשק אנחנו כבר מפצים על זה (OVERSCAN_X/Y ב-theme/tvScale,
// לפי ההנחיה של גוגל), אבל וידאו ממלא את המסך כולו בכוונה, ולכן מה
// שנחתך שם הוא **התוכן עצמו**: כתוביות צרובות בתחתית הפריים הן בדיוק
// הדבר הראשון שנעלם, ואחריהן שעון/לוגו בפינות.
//
// כמה בדיוק כל מסך חותך — אי אפשר לדעת מהקוד ואי אפשר למדוד מרחוק.
// לכן זו הגדרה שהצופה בוחר פעם אחת, ולא ניחוש שמוטבע באפליקציה.
// 100% הוא ברירת המחדל, כלומר בדיוק מה שהיה עד היום: מי שהמסך שלו לא
// חותך לא רואה שום שינוי.
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'zv_tv_picture_size';

/** האפשרויות, מהגדול לקטן. ‎1‎ = מסך מלא כמו היום. */
export const PICTURE_SIZES = [1, 0.95, 0.9];

export const PICTURE_LABEL = {
  1: 'מלא — 100%',
  0.95: 'מוקטן מעט — 95%',
  0.9: 'מוקטן — 90%',
};

/** ברירת המחדל. נקראת גם כשאין ערך שמור וגם כשהקריאה נכשלה. */
export const PICTURE_DEFAULT = 1;

function clean(v) {
  const n = Number(v);
  return PICTURE_SIZES.includes(n) ? n : PICTURE_DEFAULT;
}

export async function getPictureSize() {
  try {
    return clean(await AsyncStorage.getItem(KEY));
  } catch (_) {
    return PICTURE_DEFAULT;
  }
}

export async function setPictureSize(v) {
  const n = clean(v);
  try {
    await AsyncStorage.setItem(KEY, String(n));
  } catch (_) {}
  return n;
}
