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

// ── [FS_IS_ROUTED_AND_PRIMARY] הטענות האלה התהפכו ──────────────────────
// ‎/fs‎ היה מנותק כי הוא לא היה מנותב ב-nginx והחזיר את דף הבית של
// האתר. הניתוב נפתח, נמדד (206 video/mp4, Range נתמך, moov בבית 32),
// והוא עכשיו המקור הראשי לסרטים. מה שנשמר מהבדיקה הישנה: שהוא חל
// **רק** על ‎/stream/<צאט>/<הודעה>‎ ולא נוגע בשאר המסלולים.
const code = ps.split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
// [ZV_PLAYER_CORE] fsSrc deleted with the WebView engine: direct
// /stream playback only, no /fs guessing.
t('אין fsSrc בכלל', !/fsSrc/.test(code));
t('אין ניתוב /fs', !/\/fs\//.test(code));

// ── הניתוב שחזר, ולמה ───────────────────────────────────────────────────
console.log('\n2. AVI גדול מנותב מראש להמרה');
// ההיסטוריה כאן חשובה כדי שלא נסתובב בעיגול שלישי:
//   1.0.108 — ניתבנו AVI מראש, כניחוש.
//   1.0.109 — הסרנו, כי התגלה ש-/fs הגיש HTML לכל סרט ולא רק ל-AVI.
//   עכשיו  — החזרנו, הפעם עם הוכחה מקוד המקור של Media3 1.3.1:
//            AviExtractor מכיר idx1 בלבד, עוצר ב-moviEnd של המקטע
//            הראשון, ולכן קובץ OpenDML (כל AVI מעל 1GB) "נגמר" באמצע —
//            ובלי onError, כלומר בלי שום הסלמה.

t('DEVICE_CANT_OPEN קיים', /const DEVICE_CANT_OPEN = \['avi', 'asf', 'mpeg-ps'\];/.test(ps),
  'avi/asf/mpeg-ps — אלה שלושת אלה ש-ExoPlayer לא מסיים');
t('matroska ו-webm אינם ברשימה',
  !/DEVICE_CANT_OPEN[\s\S]{0,60}matroska/.test(ps) &&
  !/const DEVICE_CANT_OPEN = \[[^\]]*webm/.test(ps),
  'MKV מתנגן מצוין; להמיר אותו זה 503 לכל צופה שלישי');
t('unknown אינו ברשימה',
  !/const DEVICE_CANT_OPEN = \[[^\]]*unknown/.test(ps),
  'מכולה שלא זוהתה אינה סיבה להמיר');
t('יש ניתוב לפי d.container',
  /d\.url && d\.kind === 'hls' && d\.container &&[\s\S]{0,40}DEVICE_CANT_OPEN\.includes\(d\.container\)/.test(ps));
t('הניתוב מתחיל מ-VT_AT',
  /DEVICE_CANT_OPEN\.includes\(d\.container\)\)[\s\S]{0,520}setVtFix\(\{src: d\.url, at: VT_AT\}\)/.test(ps));
// [AVI_WAIT_FOR_THE_CUT] הניתוב עצמו נכון — הנגן באמת לא מנגן
// OpenDML עד הסוף — אבל הוא לא אמור לקטוע סרט שכבר מתנגן.
// כשהניגון רץ, הכתובת מחכה ל-onEnd מוקדם. ראה test-player-sync.js.
t('אבל לא קוטע סרט שכבר רץ',
  /pendingVtRef\.current = d\.url;/.test(ps) && /const rescueEarlyEnd = useCallback\(/.test(ps),
  'המעבר המיידי החזיר סרטים תקינים להתחלה באמצע צפייה');
t('אין זיכרון מכולות', !/zovex_vt_items/.test(ps) && !/loadVtSet/.test(ps),
  'ההחלטה נלקחת מ-/vodinfo בכל פתיחה, בלי מטמון שמתיישן');
t('ההחלטה תועדה', /AVI-class/.test(ps));

// ── מה שנשאר ────────────────────────────────────────────────────────────
console.log('\n3. /vt נשאר נפילה-אחורה, לא ברירת מחדל');

t('הנפילה אחרי כשל אמיתי נשארה',
  /const alt = vtFallbackSrc\(buildSrc\(movie, 0\)\);/.test(ps));
t('אין נפילה פנימית ב-NativePlayer [ZV_PLAYER_CORE]',
  !/const alt = vtFallbackSrc\(src\)/.test(np));
t('אין אבחנת רצועות', !/onNoVideo|onNoAudio/.test(ps));
t('אין ניתוב native_ok מקדים', !/d\.native_ok/.test(ps));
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
t('ההסבר תועד', /\/vt starts at zero/.test(ps));

const setVt = ps.match(/setVtFix\(\{[^}]*\}\)/g) || [];
t('יש קריאות setVtFix', setVt.length >= 3, `נמצאו ${setVt.length}`);
t('כולן מתחילות מ-VT_AT',
  setVt.length >= 3 && setVt.every(s => /at: VT_AT/.test(s)),
  setVt.filter(s => !/at: VT_AT/.test(s)).join(' | '));
t('resumePoint נשאר במסלולים שבהם הוא נכון', /resumePoint\(\)/.test(ps),
  'ל-/vh יש פלייליסט VOD שלם, ושם הדילוג עובד');

// ── מה שלא נשבר ──────────────────────────────────────────────────────────
console.log('\n5. מה שלא נשבר');

t('רשימת האילמים נמחקה [ZV_PLAYER_CORE]',
  !/SILENT_KEY|rememberSilent|forgetSilent/.test(ps));
t('knownDuration עדיין מועבר לנגן', /knownDuration=\{knownDuration\}/.test(ps));
t('/vodinfo עדיין נקרא', /fetchVodInfo\(info\)/.test(ps));
t('VODINFO_TRIES נשאר', /const VODINFO_TRIES = 3;/.test(ps));

// ── ההורדה ────────────────────────────────────────────────────────────────
console.log('\n6. לא מורידים קובץ שאי אפשר יהיה לנגן');
// "מה שאני מוריד לא עובד, לא משנה מה" — אותו באג בדיוק, רק שבהורדה
// אין לנו לאן לברוח: הקובץ כבר על המכשיר ואין מי שימיר אותו.
const dl = read('src/api/downloads.js');
const hs = read('src/screens/HomeScreen.js');

t('יש בדיקה לפני הורדה', /await refuseUnplayable\(videoUrl\);/.test(dl));
t('היא רצה לפני שיורד ביט אחד',
  dl.indexOf('await refuseUnplayable(videoUrl);') <
  dl.indexOf('MovieDownloader.start('));
t('הרשימה זהה לזו שבנגן',
  /const DL_CANT_PLAY = \['avi', 'asf', 'mpeg-ps'\];/.test(dl));
t('המכולה נבדקת מול השרת ולא מנוחשת מהשם',
  /\/vodinfo\/\$\{m\[2\]\}\/\$\{m\[3\]\}/.test(dl) &&
  /d && d\.container \? String\(d\.container\) : null/.test(dl));
t('אין תשובה → מורידים',
  /} catch \(_\) \{\n    return null;\n  }/.test(dl) &&
  /if \(container && DL_CANT_PLAY\.includes\(container\)\)/.test(dl),
  'חסימה על סמך ניחוש גרועה מכשל');
t('לבדיקה יש תקרת זמן', /setTimeout\(\(\) => c\.abort\(\), 8000\)/.test(dl),
  '/vodinfo כבר נמדד נופל ב-11.1 שניות על חלק מהפריטים');
t('ההודעה מסבירה ולא סתם נכשלת',
  /אין טעם להוריד אותו/.test(dl) && /אפשר לצפות בו רגיל/.test(dl));
t('הכותרת במסך לא אומרת "שגיאה"',
  /Alert\.alert\('אי אפשר להוריד את הסרט הזה', e\.message\)/.test(hs),
  'כותרת שגיאה הייתה שולחת את הצופה לנסות שוב');
t('ההחלטה תועדה בשני הקבצים',
  /\[DL_CANT_PLAY_AVI\]/.test(dl) && /\[DL_CANT_PLAY_AVI\]/.test(hs));
t('מצוין מתי להסיר את החסימה',
  /PROMPT_VT_SEEK\.md §3\.5/.test(dl),
  'כשההורדה תקבל MP4 מהשרת אין יותר סיבה לחסום');

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
