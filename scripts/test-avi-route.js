#!/usr/bin/env node
/**
 * test-avi-route — הנגן הנייטיב קיבל דף HTML במקום סרט.
 *
 * דוד: "זה מנסה נגן, מראה בלאגן, קורס, פותח נגן, נגן קורס, נפתח נגן,
 * לא מתקבל, כל הזמן מתקבל חמש שניות, זה מגיע לשתי שניות, מוסיף עוד
 * כמה שניות, רואים את כל ההדלקות".
 *
 * ואז, אחרי שתליתי את זה בשרת: "זה לא מה שהשרת מגיש, השרת מגיש את זה
 * טוב. פתחתי VLC, זה טוען לי את כל הזמן של הסרט. את רוצה הוכחה? הנה"
 * — ושתי תמונות: אצלנו ‎0:02 / 0:15‎, וב-VLC על אותו פריט ‎0:02 ...
 * 1:34:20‎. הוא צדק, והבדיקה הזאת שומרת על מה שהתברר.
 *
 * ── מה באמת קרה ──────────────────────────────────────────────────────
 *
 * נמדד מול השרת החי:
 *
 *     GET /fs/-1003936100530/7170      → 200  text/html  (3947 בייט)
 *     GET /stream/-1003936100530/7170  → 403  application/json
 *     GET /vh/-1001/1/index.m3u8       → 403  application/json
 *
 * ‎/stream‎ ו-‎/vh‎ מגיעים ל-API ונבלמים בבדיקת החתימה — כלומר הם מנותבים.
 * ‎/fs‎ לא מנותב בכלל: הוא נופל ל-SPA fallback ומקבל את **דף הבית של
 * האתר**, עם 200 ועם Content-Type: text/html.
 *
 * ו-‎src={fsSrc(src) || src}‎ הפך כל כתובת ‎/stream‎ שהגיעה לנגן הנייטיב
 * בטלפון לכתובת ‎/fs‎ — כלומר הנגן קיבל דף HTML במקום סרט, על כל פריט
 * בקטלוג, תמיד. ExoPlayer נכשל בזיהוי מכולה, וזה מה שהדליק את כל
 * שרשרת הנפילה-אחורה: החלפת סוג זרם, שלושה ניסיונות חוזרים, ‎/vt‎,
 * ה-WebView. אלה "כל ההדלקות".
 *
 * הטלוויזיה הייתה תקינה כי שם ‎fsSrc‎ הופעל רק במסלול תיקון-הקול.
 *
 *     node scripts/test-avi-route.js
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

let pass = 0, fail = 0;
const t = (name, got, why) => {
  if (got === true) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log(`  ✗ ${name}${why ? '\n      ' + why : ''}`); }
};

const ps = read('src/screens/PlayerScreen.js');
const np = read('src/components/NativePlayer.js');

// ── הבאג עצמו ────────────────────────────────────────────────────────────
console.log('\n1. הנגן מקבל /stream, לא /fs');

t('הנגן בטלפון מקבל src כמו שהוא',
  /\[FS_IS_NOT_ROUTED\] ‎src‎ ולא ‎fsSrc\(src\)‎[\s\S]{0,40}src=\{src\}/.test(ps),
  '/fs מחזיר את דף הבית של האתר, לא וידאו');
t('גם מסלול תיקון-הקול בטלוויזיה',
  !/src=\{\(nativeAudio && fsSrc\(src\)\) \|\| src\}/.test(ps));
// ספירה על הקוד בלבד: ההערה שליד הנגן מזכירה את fsSrc בשמה, וזה בסדר.
const code = ps.split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
t('אין אף קריאה חיה ל-fsSrc',
  (code.match(/fsSrc\(/g) || []).length === 1,
  'נשארת רק ההגדרה עצמה; כל שימוש בה מחזיר HTML');
t('fsSrc לא נמחקה', /^function fsSrc\(src\) \{/m.test(ps),
  'כשייפתח ניתוב ל-/fs בשרת היא שווה את ההחזרה');
t('הסיבה תועדה ליד הפונקציה', /FS_IS_NOT_ROUTED/.test(ps));
t('המדידה עצמה תועדה',
  /GET \/fs\/-1003936100530\/7170\s+→ 200\s+text\/html/.test(ps),
  'בלי המספרים זה נראה כמו ניחוש, וזה לא היה ניחוש');

// ── מה שהוסר, ולמה ───────────────────────────────────────────────────────
console.log('\n2. אין ניתוב מראש להמרה לפי מכולה');
// זה היה התיקון הקודם שלי, והוא טיפל בתסמין של הבאג שלמעלה.
// ברגע שהנגן מקבל /stream אמיתי אין סיבה להניח שהוא נכשל על AVI.

t('DEVICE_CANT_OPEN הוסר', !/const DEVICE_CANT_OPEN = \[/.test(ps));
t('אין ניתוב לפי d.container', !/DEVICE_CANT_OPEN\.includes/.test(ps));
t('אין זיכרון מכולות', !/zovex_vt_items/.test(ps) && !/loadVtSet/.test(ps));
t('ההחלטה תועדה', /\[AVI_GOES_NATIVE\]/.test(ps));
t('תועד ש-AviExtractor בברירת המחדל', /AviExtractor/.test(ps));
t('תועד ש-MPEG-4 SP חובה ב-CDD', /CDD/.test(ps));
t('תועדה הסכנה שבהעמסת ההמרה',
  /VT_MAX_CONCURRENT=2/.test(ps) && /503/.test(ps),
  'כבר נמדד פעם אחת מה קורה כששולחים קבוצה שלמה להמרה');

// ── מה שנשאר ────────────────────────────────────────────────────────────
console.log('\n3. /vt נשאר נפילה-אחורה, לא ברירת מחדל');

t('הנפילה אחרי כשל אמיתי נשארה',
  /const alt = vtFallbackSrc\(buildSrc\(movie, 0\)\);/.test(ps));
t('הנפילה הפנימית ב-NativePlayer נשארה',
  /const alt = vtFallbackSrc\(src\);/.test(np));
t('האבחנה של "קול בלי תמונה" נשארה', /onNoVideo=\{\(\) => \{/.test(ps));
t('מסלול תיקון-הקול (native_ok) נשאר',
  /if \(d\.native_ok !== false \|\| !d\.url\) return;/.test(ps));
t('vtFallbackSrc עדיין /stream בלבד',
  /\^\(\.\*\)\\\/stream\\\/\(-\?\\d\+\)/.test(np),
  'ההרחבה ל-/fs הפילה כל סרט בקטלוג להמרה — ראה ההערה שם');

// ── המיקום ב-/vt ─────────────────────────────────────────────────────────
console.log('\n4. אין דילוג לתוך רשימה שעדיין גדלה');
// זה הבאג השני, והוא עדיין אמיתי: _vt_start בשרת מריץ ffmpeg בלי -ss
// ומגיש -hls_playlist_type event, כלומר רשימה שגדלה ובכל רגע קיימות בה
// רק השניות שכבר קודדו. זה ה-"0:15" בצילום של דוד. בקשת דילוג למיקום
// שעוד לא קודד נתקעת בקצה, מדווחת כשל, והמסלול מתחלף — לולאה.

t('VT_AT מוגדר ושווה 0', /const VT_AT = 0;/.test(ps));
t('ההסבר תועד', /VT_STARTS_AT_ZERO/.test(ps));

const setVt = ps.match(/setVtFix\(\{[^}]*\}\)/g) || [];
t('יש קריאות setVtFix', setVt.length >= 3, `נמצאו ${setVt.length}`);
t('כולן מתחילות מ-VT_AT',
  setVt.length >= 3 && setVt.every(s => /at: VT_AT/.test(s)),
  setVt.filter(s => !/at: VT_AT/.test(s)).join(' | '));
t('resumePoint נשאר במסלולים שבהם הוא נכון', /resumePoint\(\)/.test(ps),
  'ל-/vh יש פלייליסט VOD שלם, ושם הדילוג עובד');

// ── מה שלא נשבר ──────────────────────────────────────────────────────────
console.log('\n5. מה שלא נשבר');

t('onNoAudio לא נגענו בו', /onNoAudio=\{at => \{/.test(ps));
t('רשימת האילמים שלמה',
  /const SILENT_KEY = 'zovex_silent_items'/.test(ps) &&
  /async function rememberSilent/.test(ps) &&
  /async function forgetSilent/.test(ps));
t('forgetSilent עדיין נקרא בכל מסלולי הכשל',
  (ps.match(/forgetSilent\(movie\)/g) || []).length >= 3);
t('knownDuration עדיין מועבר לנגן', /knownDuration=\{knownDuration\}/.test(ps));
t('/vodinfo עדיין נקרא', /fetchVodInfo\(info\)/.test(ps));
t('VODINFO_TRIES נשאר', /const VODINFO_TRIES = 3;/.test(ps));

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
