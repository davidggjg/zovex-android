// ── תפריט הצד של הטלוויזיה ──────────────────────────────────────────────
//
// הבקשה: "קטגוריות כאלה בצד, כאילו תפריט נפתח נסגר, כמו אפליקציות
// טלוויזיה אמיתית".
//
// מה שקל לשבור כאן בלי לשים לב, ולכן נעול בבדיקות:
//   1. שהתפריט לא ייגע בטלפון. בטלפון יש סרגל תחתון וכפתור קטגוריות,
//      ושני מנגנוני ניווט לאותו תפקיד הם בדיוק מה שמבלבל משתמש.
//   2. שהאנימציה תישאר על ה-thread של ה-UI. אנימציה על width רצה על JS,
//      וב-thread הזה בטלוויזיה כבר יושב סינון הקטלוג.
//   3. שהתוכן יפנה מקום לרצועה. בלי זה הכרטיס הימני בכל שורה מוסתר.

const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, bad = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { bad++; console.log('  ✗ ' + name + ': ' + e.message); }
};
const ok = (c, m) => { if (!c) throw new Error(m); };

const side = read('src/components/TvSidebar.js');
const home = read('src/screens/HomeScreen.js');

t('הרצועה קיימת ומייצאת את הרוחב שלה', () => {
  ok(/export const RAIL/.test(side) && /export const PANEL/.test(side),
     'הרוחב חייב להיות מיוצא — התוכן מפנה מקום לפיו');
  ok(/import TvSidebar, \{RAIL as TV_RAIL\}/.test(home), 'המסך לא מייבא את הרצועה');
});

t('נפתחת ונסגרת לפי focus, לא לפי לחיצה', () => {
  ok(/onFocusChange/.test(side), 'בלי דיווח focus אין מה שיפתח את התפריט');
  ok(/setTimeout\(\(\) => setOpen\(false\)/.test(side),
     'סגירה מיידית תגרום לריצוד בכל תזוזת חץ בתוך התפריט');
});

t('האנימציה לא רצה על ה-thread של JS', () => {
  ok(/useNativeDriver: true/.test(side), 'האנימציה הועברה ל-JS');
  ok(/translateX/.test(side), 'תזוזה ולא רוחב — width מחשב פריסה בכל פריים');
  ok(!/Animated[\s\S]{0,80}width:/.test(side), 'אנימציה על width');
});

t('בטלפון שום דבר לא השתנה', () => {
  ok(/\{!IS_TV && CatsButton\}/.test(home),
     'כפתור הקטגוריות חייב להישאר בטלפון');
  ok(/IS_TV && \(\s*<TvSidebar/.test(home.replace(/\{\/\*[\s\S]*?\*\/\}/g, '')),
     'הרצועה חייבת להיות טלוויזיה בלבד');
  ok(/const CatModal = \(/.test(home), 'חלון הקטגוריות של הטלפון נמחק');
});

t('התוכן מפנה מקום לרצועה', () => {
  ok(/rowsListContent:[\s\S]{0,120}IS_TV \? TV_RAIL/.test(home), 'שורות הקטגוריות');
  ok(/grid:[\s\S]{0,260}IS_TV \? TV_RAIL/.test(home), 'רשת החיפוש');
  ok(/topBar:[\s\S]{0,260}IS_TV \? 16 \+ TV_RAIL/.test(home), 'הסרגל העליון');
});

t('הבחירה היא בדיוק מה שהחלון עשה', () => {
  ok(/onPick=\{c => \{ setCategory\(c\); clearSearchRef\.current\?\.\(\); \}\}/.test(home),
     'בחירת קטגוריה חייבת להישאר אותה פעולה בדיוק');
});

t('הכיוון נכון תחת מנוע LTR', () => {
  ok(/row-reverse/.test(side),
     'מנוע הפריסה נעול על LTR — בלי row-reverse האייקון נוחת בשמאל');
  ok(/right: 0/.test(side), 'הרצועה חייבת להיות בקצה ימין');
});

console.log(`\n${bad ? '✗' : '✓'} tv-sidebar: ${pass} עברו, ${bad} נכשלו\n`);
process.exit(bad ? 1 : 0);
