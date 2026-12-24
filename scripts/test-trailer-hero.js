#!/usr/bin/env node
/**
 * test-trailer-hero — [TRAILER_TAKES_THE_HERO] מקומו של הטריילר בחלון
 * הפרטים.
 *
 * דוד: "סיכמנו שהטריילר זה יהיה למעלה מעל התמונה, למה לא סידרת את זה",
 * ואחר כך במפורש: "להיות במקום התמונה למעלה, ואם לוחצים על איקס הוא
 * נעלם".
 *
 * קודם הטריילר ישב עמוק בתוך הגוף — מתחת לתמונה **ומתחת לתיאור** — כלומר
 * רק מי שגלל הגיע אליו בכלל.
 *
 * שתי מלכודות שהבדיקות כאן שומרות עליהן:
 *   1. כשהטריילר תופס את ה-hero אין יותר גרדיאנט לשים עליו כותרת, ולכן
 *      היא חייבת לחזור לראש הגוף — אחרת שם הסרט פשוט נעלם מהמסך.
 *   2. גובה המסגרת חייב להיות זהה לגובה התמונה. aspectRatio: 16/9 ברוחב
 *      מלא דוחף את כפתורי הניגון אל מחוץ לתצוגה, ומנוע ה-focus הגאומטרי
 *      של הטלוויזיה לא מוצא אותם — זו הסיבה שהמסגרת הייתה 40% שם.
 *
 *     node scripts/test-trailer-hero.js
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '\n      ' + extra : '')); }
};
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
// ההערות מצטטות בכוונה את המבנה הישן; ציטוט אינו שימוש.
const code = f => read(f)
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

const hs = code('src/screens/HomeScreen.js');

// ── 1. הטריילר תפס את מקום התמונה ───────────────────────────────────────
console.log('\n1. הטריילר במקום התמונה');

t('יש דגל אחד שמחליט', /const showTrailer = !!trailerKey && !trailerOff;/.test(hs));
t('הוא הענף הראשון בשרשרת ה-hero',
  /\{showTrailer \? \([\s\S]{0,3000}?\) : item\.thumbnail_url \? \(/.test(hs),
  'אחרת התמונה מנצחת והטריילר חוזר להיות מתחתיה');
t('ואחריו התמונה ואז הסמל', /: item\.thumbnail_url \? \([\s\S]{0,900}?\) : \(/.test(hs));
t('המסגרת יושבת ב-hero', /<View style=\{mdStyles\.trailerHero\}>/.test(hs));
{
  // סדר בקובץ = סדר על המסך בתוך ה-ScrollView.
  const hero = hs.indexOf('{showTrailer ? (');
  const body = hs.indexOf('<View style={mdStyles.body}>');
  t('ה-hero מופיע לפני הגוף', hero > 0 && body > hero,
    'הטריילר חייב להיות מעל התיאור והכפתורים, לא מתחתיהם');
}

// ── 2. מה שהיה שם קודם ─────────────────────────────────────────────────
console.log('\n2. הבלוק הישן שבתוך הגוף נעלם');

t('אין יותר trailerBox', !/trailerBox/.test(hs));
t('אין יותר trailerHead', !/trailerHead/.test(hs));
t('ואין יותר כפתור "סגור" בטקסט', !/trailerClose/.test(hs));
t('יש בדיוק iframe אחד של יוטיוב',
  (hs.match(/youtube\.com\/embed/g) || []).length === 1,
  'שתי העתקות = טריילר שמתנגן פעמיים');
t('ובדיוק WebView אחד של טריילר',
  (hs.match(/mdStyles\.trailerWeb/g) || []).length === 1);

// ── 3. ה-✕ מחזיר את התמונה ──────────────────────────────────────────────
console.log('\n3. ✕ סוגר את הטריילר והתמונה חוזרת');

t('יש כפתור ✕ על הטריילר', /mdStyles\.trailerX\}/.test(hs));
t('והוא מסמן trailerOff',
  /mdStyles\.trailerX[\s\S]{0,200}?setTrailerOff\(true\)/.test(hs));
t('הוא TvFocusable ולא TouchableOpacity',
  /<TvFocusable style=\{mdStyles\.trailerX\}/.test(hs),
  'בשלט אי אפשר היה להגיע לכפתור, כלומר מי שהטריילר הפריע לו נתקע איתו');
t('הוא מחוץ ל-TvFocusable שעוטף את ה-WebView',
  /<\/TvFocusable>\s*\n\s*(?:\{\/\*[\s\S]*?\*\/\}\s*\n\s*)?<TvFocusable style=\{mdStyles\.trailerX\}/
    .test(read('src/screens/HomeScreen.js')),
  'המסגרת חוסמת focus לילדים — ✕ בתוכה אינו נגיש לשלט בכלל');
t('✕ מימין', /trailerX: \{[\s\S]{0,120}?right: 12/.test(hs),
  'ה-✕ של כל החלון יושב משמאל; שני איקסים באותה פינה הם מלכודת');
t('ומעל השכבות', /trailerX: \{[\s\S]{0,160}?zIndex: 12/.test(hs));
t('טריילר שנכשל גם הוא מחזיר את התמונה',
  /onError=\{\(\) => setTrailerOff\(true\)\}/.test(hs) &&
  /onHttpError=\{\(\) => setTrailerOff\(true\)\}/.test(hs),
  'אחרת נשאר מלבן שחור במקום הפוסטר');

// ── 4. הכותרת לא נעלמת ─────────────────────────────────────────────────
console.log('\n4. שם הסרט עדיין על המסך');

t('הכותרת חוזרת לגוף כשהטריילר למעלה',
  /\{\(!item\.thumbnail_url \|\| showTrailer\) && \(/.test(hs),
  'בלי זה שם הסרט פשוט נעלם: הוא היה מצויר על הגרדיאנט של התמונה');
t('ועדיין מצויר על התמונה כשאין טריילר',
  /mdStyles\.thumbTitleWrap[\s\S]{0,400}?mdStyles\.title/.test(hs));

// ── 5. הגובה, והלקח של הטלוויזיה ───────────────────────────────────────
console.log('\n5. הגובה זהה לתמונה');

{
  const hero = /trailerHero: \{[^}]*height: (\d+)/.exec(hs);
  // בעיצוב האדום התמונה בטלפון גבוהה יותר. בטלוויזיה השוויון נשאר חובה:
  // שם גובה אחר מוציא את כפתורי הניגון מהתצוגה ומהשלט.
  const thumb = /thumbWrap: \{[^}]*height: IS_TV \? (\d+)/.exec(hs);
  t('בטלוויזיה trailerHero בגובה thumbWrap',
    !!hero && !!thumb && hero[1] === thumb[1],
    'אחרת סגירת הטריילר מקפיצה את כל המסך');
}
t('אין יותר aspectRatio במסגרת', !/trailerFrame: \{[^}]*aspectRatio/.test(hs),
  'רוחב מלא ביחס 16:9 דחף את כפתורי הניגון אל מחוץ לתצוגה');
t('ואין יותר 40% לטלוויזיה', !/trailerFrame: \{[^}]*IS_TV \? '40%'/.test(hs),
  'הפאנל הצדדי היה עקיפה של אותה בעיה; עכשיו אין בעיה לעקוף');
t('המסגרת ממלאת את ה-hero',
  /trailerFrame: \{\.\.\.StyleSheet\.absoluteFillObject/.test(hs));

// ── 6. מה שאסור היה להישבר ─────────────────────────────────────────────
console.log('\n6. שאר המסך לא זז');

t('baseUrl נשמר', /baseUrl: 'https:\/\/zovex\.duckdns\.org'/.test(hs),
  'בלעדיו יוטיוב דוחה את ההטמעה עם שגיאה 153');
t('scrollEnabled=false נשמר', /scrollEnabled=\{false\}/.test(hs));
t('nestedScrollEnabled נשמר', /nestedScrollEnabled/.test(hs),
  'בלעדיו ה-ScrollView בולע את הלחיצות וכלום בנגן לא מגיב');
t('מסך מלא עדיין מותר', /allowsFullscreenVideo/.test(hs));
t('ה-✕ של החלון כולו עדיין משמאל',
  /closeBtn: \{[\s\S]{0,200}?left: 14/.test(hs));
t('ה-hero הרגיל עדיין עם גרדיאנט', /<DarkGradient \/>/.test(hs));
t('ופריט בלי תמונה עדיין מקבל סמל', /mdStyles\.noThumb/.test(hs));

console.log(fail === 0
  ? `\n✓ trailer-hero: ${pass} עברו, 0 נכשלו`
  : `\n✗ ${pass} עברו, ${fail} נכשלו`);
process.exit(fail ? 1 : 0);
