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
//   3. שהתוכן יפנה מקום לרצועה. בלי זה הכרטיס הראשון בכל שורה מוסתר.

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
  ok(/\{!IS_TV && catsButton\(cat\)\}/.test(home)
     && /<TvFocusable onPress=\{\(\) => setShowCatModal\(true\)\} style=\{styles\.catsModalBtn\}>/.test(home),
     'כפתור הקטגוריות חייב להישאר בטלפון');
  ok(/IS_TV && \(\s*<TvSidebar/.test(home.replace(/\{\/\*[\s\S]*?\*\/\}/g, '')),
     'הרצועה חייבת להיות טלוויזיה בלבד');
  ok(/const CatModal = \(/.test(home), 'חלון הקטגוריות של הטלפון נמחק');
});

t('התוכן מפנה מקום לרצועה', () => {
  ok(/rowsListContent:[\s\S]{0,120}paddingLeft: IS_TV \? TV_RAIL/.test(home), 'שורות הקטגוריות');
  ok(/grid:[\s\S]{0,260}paddingLeft: IS_TV \? TV_RAIL/.test(home), 'רשת החיפוש');
  ok(/topBar:[\s\S]{0,360}paddingLeft: IS_TV \? 16 \+ TV_RAIL/.test(home), 'הסרגל העליון');
});

t('הבחירה היא בדיוק מה שהחלון עשה', () => {
  ok(/onPick=\{c => \{ setCategory\(c\); clearSearchRef\.current\?\.\(\); goToTvContent\(\); \}\}/.test(home),
     'בחירת קטגוריה: אותה פעולה כמו בטלפון, ואז הסמן עובר לתוכן');
});

t('הכיוון נכון תחת מנוע LTR', () => {
  ok(/row-reverse/.test(side),
     'מנוע הפריסה נעול על LTR — בלי row-reverse פס הסימון נוחת בשמאל');
  ok(/textAlign: 'right'/.test(side), 'שמות בעברית מיושרים לימין');
});

// ── [TV_BACK_OPENS_CATEGORIES] ─────────────────────────────────────────
//
// מתחילת שורה חץ שמאלה מספיק. מהכרטיס העשירי הוא מוצא את התשיעי, ולכן
// "אחורה" הוא הדרך להגיע לתפריט מכל מקום.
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
  ok(/grab=\{tvMenuGrab\}/.test(home) && /onOpenChange=\{onTvMenuOpen\}/.test(home),
     'הפרופים לא מחוברים לרצועה');
  ok(/showSupportPage, tvMenuOpen\]\);/.test(home),
     'בלי tvMenuOpen בתלויות המאזין רואה ערך ישן ולעולם לא יגיע לשאלת היציאה');
});

t('המונה מגיע עד הפריט הנכון', () => {
  ok(/grabFocus=\{c === target\.cat \? target\.seq : 0\}/.test(side), 'הפריט שמקבל את המשיכה');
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
  ok(/חץ ימינה לחזרה לתוכן/.test(side), 'בלי זה היציאה מהתפריט היא ניחוש');
  ok(/'קטגוריות'\s*\n\s*: \(catName/.test(side), 'כשסגור חייב להיות כתוב מה זה');
});

// ── [TV_MENU_ON_THE_LEFT] ──────────────────────────────────────────────
// "הניווט להגיע לקטגוריות זה אחד הדברים הכי גרועים שראיתי".
t('התפריט בצד שבו השורות מתחילות, וחץ שמאלה מגיע אליו', () => {
  const wrap = (side.match(/\n  wrap: \{[\s\S]*?\n  \},/) || [''])[0];
  // [FOCUS_IGNORES_TRANSFORMS] ‎left: 0‎ היה חופף לכרטיס הראשון בפריסה,
  // ו-FocusFinder היה פוסל את התפריט כיעד.
  ok(/left: RAIL - PANEL/.test(wrap), 'במצב סגור הפאנל חייב להיות פרוס מחוץ למסך');
  ok(!/right: 0/.test(wrap), 'התפריט חזר לצד הרחוק מהסמן');
  ok(/outputRange: \[PANEL - RAIL, 0\]/.test(side), 'הפתיחה לא תגיע לקצה המסך');
});

t('כניסה בחץ נוחתת על הקטגוריה הנוכחית', () => {
  ok(/f && !openRef\.current && cat !== grabCatRef\.current\) aim\(grabCatRef\.current\)/.test(side),
     'אחרת הסמן נוחת על קטגוריה מקרית, לפי גובה הכרטיס');
  ok(/if \(grab > 0\) aim\(grabCatRef\.current\); \}, \[grab, aim\]\)/.test(side),
     'היעד נקבע ברגע הבקשה; תלות ב-grabCat תחטוף את הסמן אחרי בחירה');
});

t('[PICK_GOES_TO_CONTENT] בחירה מעבירה את הסמן לתוכן', () => {
  ok(/grabFocus=\{index === 0 \? tvPick : 0\}/.test(home), 'הכרטיס הראשון לא מקבל את הבקשה');
  ok(/if \(!o\) setTvPick\(0\)/.test(home), 'בלי איפוס, גלילה חזרה לראש תגנוב את הסמן');
});

t('[NO_DOTS] אין עיגולים', () => {
  const code = side.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  ok(!/[•◉⌂♥↺⤓↩◀]/.test(code), 'תווי גופן במקום שמות');
  ok(!/GLYPH|glyphFor/.test(code), 'טבלת הסימנים חזרה');
  ok(/\{!IS_TV && heroMovies\.length > 1 && \(/.test(home),
     'נקודות הבאנר בטלוויזיה הן תחנות focus בלי סימון');
});

console.log(`\n${bad ? '✗' : '✓'} tv-sidebar: ${pass} עברו, ${bad} נכשלו\n`);
process.exit(bad ? 1 : 0);
