// ── [LOOK_ONLY] חוזה המראה של פקדי הנגן ─────────────────────────────────
//
// המשימה הייתה עיצוב בלבד, עם חוק אחד: לא נוגעים בשום לוגיקה. החבילה
// הזאת נועלת את שני הצדדים — מה שהשתנה בתצוגה, ובעיקר **מה שלא השתנה**
// בניגון. אם מישהו יחזיר את הוורוד, יחזיר תו גופן במקום צורה מצוירת, או
// יזיז שורה בלוגיקת הגרירה — הבנייה תיפול כאן.
const fs = require('fs');
const read = f => fs.readFileSync(f, 'utf8');
const np = read('src/components/NativePlayer.js');
const tv = read('src/components/TvNativePlayer.js');
// ההערות בקוד מתארות גם את מה שהוסר, ולכן בדיקת "X כבר לא קיים" חייבת
// לרוץ על הקוד בלבד. בלי זה ההערה שמסבירה למה ‎⚙‎ ירד הייתה מפילה את
// הבדיקה שמוודאת ש-‎⚙‎ ירד.
const strip = x => x
  .replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '')          // הערות בלוק, כולל הערות JSX
  .split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
const npCode = strip(np), tvCode = strip(tv);
const i18n = read('src/i18n/strings.js');

let pass = 0, fail = 0;
const t = (name, ok, why) => {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (why ? '\n      ' + why : '')); }
};

console.log('\n1. צבע מותג אחד');
t('הכחול של ZOVEX הוא צבע הנגן', /const ACCENT = '#1D5CFF';/.test(np));
t('וגם בטלוויזיה', /const ACCENT = '#1D5CFF';/.test(tv));
t('הוורוד הישן נעלם משני הנגנים',
  !/#e91e8c/i.test(npCode) && !/#e91e8c/i.test(tvCode));
t('לטקסט כחול יש גוון מואר נפרד',
  /const ACCENT_TXT = '#7CA6FF';/.test(np),
  'כחול מלא על רקע כהה לא נקרא כטקסט דק');
// הכחול נשאר במקומות שהוגדרו: פס ההתקדמות, המצב הפעיל, וכפתור הפרק הבא
// שבכרטיס. הכפתור הקטן בסרגל הפך ללבן בכוונה.
t('הכפתור הקטן "הפרק הבא" אינו בצבע המותג',
  /nextBtn: \{backgroundColor: '#fff'/.test(np));

console.log('\n2. אין תווי גופן כאייקונים');
t('‎▶‎ ו-‎❚❚‎ ירדו מנגן הטלפון', !/'▶'/.test(npCode) && !/'❚❚'/.test(npCode));
t('וגם מנגן הטלוויזיה', !/'▶'/.test(tvCode) && !/'❚❚'/.test(tvCode));
t('במקומם צורות מצוירות', /playTri:/.test(np) && /pauseBar:/.test(np)
  && /playTri:/.test(tv) && /pauseBar:/.test(tv));
t('גלגל השיניים ‎⚙‎ ירד', !/⚙/.test(npCode),
  'הוא יצא אמוג\'י צבעוני בחלק מהמכשירים ולא אמר מה המהירות');
t('במקומו המספר עצמו', /<Text style=\{\[styles\.rateTxt, rate !== 1 && styles\.rateTxtOn\]\}>/
  .test(np));
// חצי הדילוג לא נגעו: הם PNG ב-144 פיקסל שנוצרו מה-SVG של האתר, ובדיוק
// הניסיון לצייר אותם מחדש הוא מה שנראה שבור.
t('אייקוני הדילוג הקיימים לא הוחלפו',
  /source=\{BACK10\}/.test(np) && /source=\{FWD10\}/.test(np));

console.log('\n3. פס ההתקדמות');
t('יש פס "כמה נטען"', /buf: \{position: 'absolute'/.test(np));
t('והוא מוזן מ-playableDuration שהליבה כבר שולחת',
  /const pb = p\.playableDuration \|\| 0;/.test(np));
t('הוא לעולם לא נסוג מתחת למיקום',
  /const bufFrac = dur > 0 \? Math\.max\(frac, Math\.min\(1, buffered \/ dur\)\) : 0;/.test(np),
  'אחרת גרירה קדימה הייתה נראית כאילו הבאפר התרוקן');
t('הפס מתעבה בגרירה', /trackFat: \{height: 7/.test(np) && /scrub && styles\.trackFat/.test(np));
t('והידית גדלה איתו', /dotFat: \{width: 20/.test(np));
t('הידית לבנה ולא כחולה', /dot: \{position: 'absolute'[\s\S]{0,80}backgroundColor: '#fff'/.test(np),
  'ידית כחולה על פס כחול נעלמת');
t('הזמן מופיע מעל האצבע', /bubble: \{position: 'absolute'/.test(np)
  && /<Text style=\{styles\.bubbleTxt\}>\{fmt\(pos\)\}<\/Text>/.test(np));
t('והבועה לא חוסמת מגע', /<View pointerEvents="none"\s*\n\s*style=\{\[styles\.bubble,/.test(np));
t('גם בטלוויזיה יש פס', /fill: \{position: 'absolute'[\s\S]{0,120}backgroundColor: ACCENT\}/.test(tv));

console.log('\n4. יעדי מגע — 48 נקודות לפחות');
[['xbtn', 48], ['rateBtn', 48], ['fsBtn', 48], ['cbtn', 64]].forEach(([k, min]) => {
  const m = np.match(new RegExp(k + ': \\{[^}]*?(?:width|minWidth): (\\d+)'));
  t(`${k} ≥ ${min}`, !!m && Number(m[1]) >= min, m ? `נמצא ${m[1]}` : 'לא נמצא');
});
[['sheetOpt', 48], ['nextBtn', 48], ['nextCardBtn', 48]].forEach(([k, min]) => {
  const m = np.match(new RegExp(k + ': \\{[^}]*?minHeight: (\\d+)'));
  t(`${k} ≥ ${min}`, !!m && Number(m[1]) >= min, m ? `נמצא ${m[1]}` : 'לא נמצא');
});
t('כפתורי השלט בטלוויזיה גדולים יותר, ומוכפלים לפי המסך',
  /btn: \{\s*\n\s*width: ts\(76\), height: ts\(60\), borderRadius: 10/.test(tv),
  'width/height אינם מוכפלים ב-tvStyles, והרדיוס חייב להתאים למסגרת ה-focus');
t('בטלוויזיה אותם אייקוני דילוג כמו בטלפון, ולא טקסט בתוך עיגול',
  /source=\{BACK10\}/.test(tv) && /source=\{FWD10\}/.test(tv) && !/>[-+]10</.test(tv));

console.log('\n5. שידור חי');
t('‎● LIVE‎ באנגלית ירד', !/● LIVE/.test(npCode));
t('במקומו נקודה אדומה וטקסט בשפת הממשק',
  /<Text style=\{styles\.liveTxt\}>\{t\('player\.live'\)\}<\/Text>/.test(np)
  && /liveDot: \{width: 7[\s\S]{0,70}#FF3B41/.test(np));
t('והמחרוזת קיימת בשתי השפות',
  /'player\.live': 'שידור חי'/.test(i18n) && /'player\.live': 'LIVE'/.test(i18n));
// אדום הוא צבע סמנטי של "משדר עכשיו" בכל נגן, והוא אינו צבע המותג.
t('האדום הזה אינו מתחרה בכחול', !/liveDot[\s\S]{0,60}1D5CFF/.test(np));

console.log('\n6. המסגרת השחורה הפכה לדהייה');
t('הרקע האטום ירד מהסרגל העליון',
  !/topbar: \{[\s\S]{0,260}backgroundColor: 'rgba\(0,0,0,0\.55\)'/.test(np));
t('וגם מהתחתון', !/bottombar: \{[\s\S]{0,200}backgroundColor: 'rgba\(0,0,0,0\.45\)'/.test(np));
t('ובמקומם תמונת הצללה אחת, לא פסים',
  /const shade = src => \(\s*<Image source=\{src\}[^>]*resizeMode="stretch"/.test(np)
  && !/fadeRows|Array\.from\(\{length: 8\}/.test(np));
t('הדהייה מצוירת בשני הסרגלים',
  /\{shade\(SHADE_TOP\)\}/.test(np) && /\{shade\(SHADE_BOTTOM\)\}/.test(np));
t('והיא לא בולעת מגע',
  (np.match(/<View style=\{StyleSheet\.absoluteFill\} pointerEvents="none">/g) || [])
    .length === 2);

console.log('\n7. מה שאסור היה לגעת בו — ועדיין שלם');
// כל אחת מהשורות האלה היא לוגיקה שעובדת. הבדיקה כאן אינה "יפה" אלא
// שומרת שהעיצוב לא זלג פנימה.
t('הגרירה עדיין מעדכנת את אותם שלושה דברים, באותו סדר',
  /dragging\.current = true;\s*\n\s*setScrub\(true\);[^\n]*\n\s*previewRef\.current = at;\s*\n\s*setPos\(at\);/
    .test(np));
t('ושחרור האצבע עדיין קורא ל-seekTo',
  /onPanResponderRelease: e => \{[\s\S]{0,320}seekTo\(at\);/.test(np));
t('ביטול גרירה עדיין מחזיר למיקום המאושר',
  /onPanResponderTerminate: \(\) => \{[\s\S]{0,320}setPos\(posRef\.current\);/.test(np));
t('בלי אורך אין גרירה — השער לא זז',
  /onStartShouldSetPanResponder: \(\) => durRef\.current > 0,/.test(np));
t('הספינר עדיין במקום הפליי ולא מעליו',
  /\{ready && !buffering \? \(/.test(np)
  && /\) : \(\s*\n\s*<View style=\{styles\.cbtn\} \/>\s*\n\s*\)\}/.test(np),
  'זה היה קיים לפני העיצוב ונשאר בדיוק כך');
t('לחיצה על פליי עדיין פוקדת על הנגן ולא רק מהפכת state',
  /const next = !pausedRef\.current;\s*\n\s*setPaused\(next\);/.test(np));
t('הדילוגים ±10 עדיין קוראים ל-skip',
  /onPress=\{\(\) => skip\(-10\)\}/.test(np) && /onPress=\{\(\) => skip\(10\)\}/.test(np));
t('בשידור חי עדיין אין פס ואין דילוגים',
  (np.match(/\{!uiLive && \(/g) || []).length >= 3);
t('כרטיס הפרק הבא עדיין מחוץ ל-shown',
  /\{nearEnd && \(\s*\n\s*<View style=\{styles\.nextCard\}>/.test(np),
  'הוא צריך להישאר על המסך גם כשהפקדים נעלמים');
t('והכפיל הקטן עדיין נסתר בחלון הזה', /\{hasNext && !nearEnd && \(/.test(np));
t('בחירת מהירות עדיין קוראת ל-setRate', /onPress=\{\(\) => \{ setRate\(r\); setRateSheet\(false\); poke\(\); \}\}/
  .test(np));
t('הדיווח כלפי מעלה לא השתנה',
  /onProgress && onProgress\(stale \? pend\.target : reported, d2\);/.test(np));
t('ואין קריאת רשת או מקור חדשה בשכבת התצוגה',
  !/fetch\(|XMLHttpRequest|liveSources|advanceLiveSource/.test(np));

console.log(`\n${fail === 0 ? '✓' : '✗'} מראה הנגן: ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
