#!/usr/bin/env node
/**
 * test-feel — השדרוג העיצובי לא שינה שום התנהגות.
 *
 * הבקשה הייתה מפורשת: לשדרג עיצוב, אנימציות ומעברים — ובלי לגעת בשום
 * פונקציה, לוגיקה או התנהגות של רכיב. בדיקה ויזואלית לא יכולה להוכיח את
 * זה, אבל אפשר לאכוף את הגבול עצמו, והוא מה שנבדק כאן.
 *
 * הסיכון האמיתי יושב ב-TvFocusable: כל כפתור וכל כרטיס באפליקציה עוברים
 * דרכו. שינוי שם הוא שינוי בכל מקום בבת אחת — וזה גם כוחו וגם הסכנה שבו.
 *
 *     node scripts/test-feel.js
 */
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
// הערות מוסרות לפני כל סריקה: הטקסט שמסביר שינוי מכיל בהכרח את המילים
// שהבדיקה מחפשת. נפלתי בזה כבר פעמיים.
const code = f => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

let pass = 0, fail = 0;
const t = (name, got, want = true) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log(`  ✗ ${name}\n      התקבל ${JSON.stringify(got)} ציפינו ${JSON.stringify(want)}`); }
};

console.log('\n1. TvFocusable — החוזה כלפי הקוראים לא השתנה');
const tf = code('src/components/TvFocusable.js');
t('onPress עדיין נקרא', /onPress=\{onPress\}/.test(tf));
t('disabled עדיין מועבר', /disabled=\{disabled\}/.test(tf));
t('שאר הפרופס עדיין עוברים הלאה', /\{\.\.\.rest\}/.test(tf));
t('הענף של הטלוויזיה לא נגע', /NativeTvFocusable/.test(tf) && /onSelect=/.test(tf));
// הפעולה חייבת לרוץ על onPress ולא על onPressIn: לחיצה שמתבצעת ברגע
// הנגיעה אי אפשר לבטל בהחלקת האצבע החוצה, וזו התנהגות אחרת.
t('הפעולה לא הועברה ל-onPressIn', /onPressIn=\{\(\) => to\(1/.test(tf));
t('ו-onPressIn לא מפעיל את הפעולה', !/onPressIn=\{onPress/.test(tf));

console.log('\n2. התנועה רצה ב-UI thread');
// JS עסוק בדיוק כשגוללים קטלוג — שם תגובה איטית ללחיצה הכי מורגשת.
const nativeDriver = (tf.match(/useNativeDriver: true/g) || []).length;
const jsDriver = (tf.match(/useNativeDriver: false/g) || []).length;
t(`${nativeDriver} אנימציות נייטיב`, nativeDriver >= 2);
t('ואף אחת לא על ה-JS', jsDriver, 0);
const sk = code('src/components/Skeleton.js');
t('גם השלד', /useNativeDriver: true/.test(sk) && !/useNativeDriver: false/.test(sk));

console.log('\n3. הכיווץ עדין');
// 3% נקלט כתגובה; 10% נראה כמו צעצוע וגם מזיז טקסט.
const scale = (tf.match(/outputRange: \[1, (0\.\d+)\]/) || [])[1];
t(`כיווץ ${scale}`, Number(scale) >= 0.94 && Number(scale) < 1);

console.log('\n4. המעברים בין מסכים');
const app = code('src/App.js');
t('הוגדרה אנימציה', /animation: IS_TV \? 'fade' : 'slide_from_right'/.test(app));
t('הנגן ב-fade', /name="Player"[\s\S]{0,200}animation: 'fade'/.test(app));
// מעבר ארוך נראה מרשים פעם אחת ומעצבן בפעם העשירית.
const durs = (app.match(/animationDuration: (?:IS_TV \? \d+ : )?(\d+)/g) || [])
  .map(x => Math.max(...x.match(/\d+/g).map(Number)));
t(`משכים ${durs.join(', ')} — כולם מתחת ל-320ms`, durs.every(d => d <= 320));

console.log('\n5. בטלוויזיה לא נוספה עבודה');
// החומרה שם חלשה, ושם גם דווחו קריסות. כל תוספת ויזואלית חייבת לדלג.
const home = code('src/screens/HomeScreen.js');
t('השלד הוא לטלפון בלבד', /IS_TV \? \([\s\S]{0,400}HomeSkeleton/.test(home));
t('מעבר המסכים קצר יותר בטלוויזיה', /animationDuration: IS_TV \? 160/.test(app));

console.log('\n6. הפריט הפעיל בסרגל נראה מבלי להתאמץ');
// העיצוב האדום (1.0.157): הבזק מעל הפעיל במקום גלולה, בכל חמש הלשוניות.
t('הבזק אדום מעל הפעיל, בכל חמש הלשוניות',
  (home.match(/\{is(Support|Mine|Fav|Search|Home)Active && <Flare style=\{styles\.bottomNavFlare\} \/>\}/g) || []).length, 5);
t('ולא שקוף כמו קודם', !/bottomNavItemActive: \{backgroundColor: 'transparent'\}/.test(home));


// ── ה-✕ סוגר, ולא ממשיך  [X_MEANS_STAY] ────────────────────────────
//
// דוד: "אמרו לי, אמור במקום להיכנס להישאר איפה שאתה — למה איקס
// בכל זאת מכניס אותך לדף".
//
// כי ה-✕ קרא לאותה פונקציה של "המשך לצפייה". שלושת התנאים
// כאן הם ההפרדה: ✕ ו"אחורה" מבטלים, ו"המשך" ממשיך.
console.log('\nה-✕ סוגר, ולא ממשיך');
t('ה-✕ מבטל',
  /<TvFocusable style=\{styles\.donClose\} onPress=\{cancelDonation\}>/.test(home));
t('"אחורה" עושה את אותו דבר בדיוק',
  /onRequestClose=\{cancelDonation\}>/.test(home));
t('והביטול באמת משאיר במקום',
  /const cancelDonation = useCallback\(\(\) => \{\s*\n\s*setShowDonation\(false\);\s*\n\s*donationCallback\.current = null;\s*\n\s*\}, \[\]\);/
    .test(home));
t('"המשך לצפייה" לא נגע',
  /onPress=\{handleDonationContinue\}>\s*\n\s*(?:<MetalFill \/>\s*\n\s*)?<Text style=\{styles\.donContinueTxt\}>המשך לצפייה<\/Text>/
    .test(home));

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
