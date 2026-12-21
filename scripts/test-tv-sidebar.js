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

// ── [TV_BACK_OPENS_CATEGORIES] ─────────────────────────────────────────
//
// הרצועה בקצה הימני, השורות רצות שמאלה-ימינה, ועל טלוויזיה
// removeClippedSubviews כבוי — כלומר חיפוש ה-focus מוצא תמיד את הכרטיס
// הבא ולא את התפריט. "אחורה" הוא הדרך להגיע לשם מכל מקום.
const kt = read('android/app/src/main/java/com/zovexapp/TvFocusableViewManager.kt');
const foc = read('src/components/TvFocusable.js');

t('"אחורה" בטלוויזיה מביא לתפריט, ובפעם השנייה שואל על יציאה', () => {
  ok(/if \(IS_TV\) \{[\s\S]{0,80}?if \(!tvMenuOpen\) \{ setTvMenuGrab\(v => v \+ 1\); return true; \}[\s\S]{0,40}?setShowExit\(true\);/
     .test(home), 'סדר שתי הלחיצות הוא כל המנגנון');
  // המשיכה חייבת לבוא **לפני** שאלת היציאה, אחרת לעולם לא תגיע.
  ok(home.indexOf('setTvMenuGrab(v => v + 1)') < home.lastIndexOf('setShowExit(true);'),
     'המשיכה אחרי שאלת היציאה שקולה לכך שאינה קיימת');
  // ובטלפון שום דבר מזה לא רץ: "אחורה" חוזר לאנדרואיד.
  ok(/if \(category !== 'הכל'\) \{ setCategory\('הכל'\); return true; \}[\s\S]{0,400}?return false;/
     .test(home), 'בטלפון "אחורה" חייב להמשיך להחזיר את ההחלטה לאנדרואיד');
  ok(!/if \(IS_TV\) \{ setShowExit\(true\); return true; \}/.test(home),
     'המעבר הישן לשאלת היציאה היה עוקף את התפריט');
});

t('המסך יודע אם הסמן בתפריט, ומזין את המונה', () => {
  ok(/const \[tvMenuOpen, setTvMenuOpen\] = useState\(false\)/.test(home), 'חסר tvMenuOpen');
  ok(/const \[tvMenuGrab, setTvMenuGrab\] = useState\(0\)/.test(home), 'חסר tvMenuGrab');
  ok(/grab=\{tvMenuGrab\}/.test(home) && /onOpenChange=\{setTvMenuOpen\}/.test(home),
     'הפרופים לא מחוברים לרצועה');
  ok(/showSupportPage, tvMenuOpen\]\);/.test(home),
     'בלי tvMenuOpen בתלויות המאזין רואה ערך ישן ולעולם לא יגיע לשאלת היציאה');
});

t('המונה מגיע עד הפריט הנכון', () => {
  ok(/grabFocus=\{c === grabCat \? grab : 0\}/.test(side), 'הפריט שמקבל את המשיכה');
  ok(/list\.includes\(current\) \? current : list\[0\]/.test(side),
     'הסמן צריך לנחות על הקטגוריה הנוכחית, ועל הראשונה רק כשאין התאמה');
  ok(/onOpenChange\(open\)/.test(side), 'הרצועה לא מדווחת למסך');
});

t('המשיכה חוזרת ואינה חד-פעמית', () => {
  // זה הלב: hasFocus ו-focusNow שתיהן נעולות ב-initialFocusDone, ולכן אף
  // אחת מהן לא יכולה לשרת לחיצה שהמשתמש חוזר עליה.
  ok(/fun grabFocusNow\(seq: Int\)/.test(kt), 'חסרה הפונקציה הנייטיבית');
  const body = (kt.match(/fun grabFocusNow\(seq: Int\) \{[\s\S]*?\n    \}/) || [''])[0];
  ok(body && !/initialFocusDone/.test(body),
     'נעילה חד-פעמית בתוך המשיכה מבטלת את כל התכלית');
  ok(/seq == grabSeq\) return/.test(body),
     'בלי מונה, רינדור מחדש של React היה שולח את אותו ערך ומושך focus שוב');
  ok(/takeover = true/.test(body),
     'בלי takeover הבקשה מוותרת לכרטיס שמחזיק focus — וזה בדיוק מי שצריך לקחת ממנו');
  ok(/@ReactProp\(name = "grabFocus", defaultInt = 0\)/.test(kt), 'הפרופ לא רשום');
  ok(/grabFocus=\{grabFocus\}/.test(foc), 'TvFocusable לא מעביר את הפרופ הלאה');
});

t('הרמז על המסך אומר מה לעשות', () => {
  ok(/open \? '◀ חזרה לתוכן' : '↩'/.test(side),
     'מקש שאיש לא יודע עליו שווה לכלום — כשסגור חייב להופיע הסימן');
});

console.log(`\n${bad ? '✗' : '✓'} tv-sidebar: ${pass} עברו, ${bad} נכשלו\n`);
process.exit(bad ? 1 : 0);
