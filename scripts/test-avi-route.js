#!/usr/bin/env node
/**
 * test-avi-route — "קבצי AVI לא עובדים טוב אצלנו".
 *
 * דוד: "זה מנסה נגן, מראה בלאגן, קורס, פותח נגן, נגן קורס, נפתח נגן,
 * לא מתקבל, כל הזמן מתקבל חמש שניות, זה מגיע לשתי שניות, מוסיף עוד
 * כמה שניות, ככה מוסיף עוד כמה שניות, רואים את כל ההדלקות".
 *
 * שני באגים נפרדים הרכיבו את זה, ושניהם מאומתים כאן.
 *
 * ── 1. התשובה של השרת נזרקה לפח ───────────────────────────────────────
 * ‎/vodinfo‎ על AVI מחזיר, בשרת החי (vps-bot/main.py, vodfix_info):
 *
 *     {"container": "avi", "browser_ok": false, "audio_ok": false,
 *      "kind": "hls", "url": ".../vt/<chat>/<msg>/index.m3u8?exp=&sig="}
 *
 * כלומר "זה AVI, הוא לא יתנגן ישירות, קח ‎/vt‎". התנאי היחיד שהפעיל
 * מסלול תיקון באפליקציה היה ‎native_ok === false‎ — ו-‎native_ok‎ נקבע
 * בשרת **רק** ל-matroska/webm. על AVI הוא פשוט אינו קיים, ולכן
 * ‎undefined !== false‎ והאפקט יצא מיד בלי לעשות דבר.
 *
 * התוצאה: ExoPlayer מנסה את ה-AVI → ‎srcVariant‎ מחליף סוג זרם ומנסה
 * שוב → ‎MAX_IO_RETRIES‎ ניסיונות → נפילה פנימית ל-‎/vt‎ → ה-WebView.
 * כל שלב הוא טעינת נגן שהצופה רואה על המסך. אלה "כל ההדלקות".
 *
 * ── 2. דילוג לתוך רשימה שעדיין גדלה ───────────────────────────────────
 * ‎_vt_start‎ בשרת מריץ ‎ffmpeg -i <src>‎ **בלי ‎-ss‎**, עם
 * ‎-hls_playlist_type event‎ ו-‎-hls_list_size 0‎. ב-HLS, ‎event‎ אומר
 * שהרשימה גדלה תוך כדי ושאין בה ‎#EXT-X-ENDLIST‎ עד סוף ההמרה — כלומר
 * בכל רגע קיימות רק השניות ש-ffmpeg כבר הספיק לקודד. זה "מגיע לשתי
 * שניות ומוסיף עוד כמה שניות".
 *
 * ולכן צופה שחזר לסרט מ-01:12:00 גרם לבקשת דילוג ל-72 דקות בתוך רשימה
 * שבה קיימות 20 שניות: הנגן נתקע בקצה, מדווח כשל, המסלול מתחלף, ה-key
 * מתחלף, הנגן נטען מחדש — ושוב. זאת הלולאה.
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

// ── הרשימה עצמה ──────────────────────────────────────────────────────────
console.log('\n1. אילו מכולות נשלחות להמרה — ואילו לא');

const m = ps.match(/const DEVICE_CANT_OPEN = \[([^\]]*)\]/);
t('DEVICE_CANT_OPEN מוגדר', !!m);
const list = m ? m[1].split(',').map(s => s.trim().replace(/^'|'$/g, '')).filter(Boolean) : [];

t("כולל avi", list.includes('avi'));
t("כולל asf (wmv)", list.includes('asf'));
t("כולל mpeg-ps", list.includes('mpeg-ps'));

// הגבול החשוב. נמדד בשרת: שימוש ב-browser_ok כדי להחליט עבור הנגן
// הנייטיבי שלח את כל ה-MKV בקטלוג להמרה, ותקרת VT_MAX_CONCURRENT=2
// החזירה 503 לכל צופה שלישי. ראה fix_vodinfo_audio.py.
t("לא כולל matroska", !list.includes('matroska'),
  'ExoPlayer מנגן MKV מצוין; המרה שלו מחזירה 503 לצופה השלישי');
t("לא כולל webm", !list.includes('webm'));
t("לא כולל flv", !list.includes('flv'));
t("לא כולל ogg", !list.includes('ogg'));
t("לא כולל mpeg-ts", !list.includes('mpeg-ts'));
t("לא כולל unknown", !list.includes('unknown'),
  'ניחוש עולה המרה בשרת על קובץ שאולי תקין לגמרי');

// ── הניתוב עצמו ──────────────────────────────────────────────────────────
console.log('\n2. התשובה של /vodinfo נקראת, לא נזרקת');

t('הניתוב לפי container קיים',
  /DEVICE_CANT_OPEN\.includes\(d\.container\)/.test(ps));
t('דורש גם kind === hls וגם url',
  /d\.url && d\.kind === 'hls' && d\.container/.test(ps),
  'בלי url אין לאן ללכת, ובלי kind זו לא תשובת המרה');

const iVt = ps.indexOf('DEVICE_CANT_OPEN.includes(d.container)');
const iNative = ps.indexOf('if (d.native_ok !== false');
t('נבדק לפני בדיקת native_ok', iVt > 0 && iNative > 0 && iVt < iNative,
  'native_ok אינו קיים על AVI, ולכן בדיקתו קודם מוציאה מהאפקט');
t('בודק native_ok עדיין קיים ולא נשבר', iNative > 0,
  'מסלול תיקון הקול ל-MKV עם ec-3 חייב להישאר');

// ── המיקום ───────────────────────────────────────────────────────────────
console.log('\n3. אין דילוג לתוך רשימה שעדיין גדלה');

t('VT_AT מוגדר', /const VT_AT = 0;/.test(ps));
t('ההסבר תועד', /VT_STARTS_AT_ZERO/.test(ps));
t('מוזכר ש-ffmpeg רץ בלי -ss', /בלי ‪?-ss|בלי .{0,3}-ss/.test(ps));

const setVt = ps.match(/setVtFix\(\{[^}]*\}\)/g) || [];
t('יש קריאות setVtFix', setVt.length >= 4, `נמצאו ${setVt.length}`);
t('כולן מתחילות מ-VT_AT',
  setVt.length >= 4 && setVt.every(s => /at: VT_AT/.test(s)),
  setVt.filter(s => !/at: VT_AT/.test(s)).join(' | '));
t('אף אחת לא מדלגת ל-resumePoint',
  !setVt.some(s => /resumePoint/.test(s)));
t('אף אחת לא מדלגת ל-m.position',
  !setVt.some(s => /m\.position/.test(s)));

// resumePoint נשאר בשימוש במסלולים האחרים — שם הוא נכון
t('resumePoint לא נמחק ממסלול תיקון הקול', /resumePoint\(\)/.test(ps),
  'ל-/vh יש פלייליסט VOD שלם, ושם הדילוג עובד ונכון');

// ── הזיכרון ──────────────────────────────────────────────────────────────
console.log('\n4. פעם אחת משלמים על הבירור, לא בכל צפייה');

t('VT_KEY מוגדר', /const VT_KEY = 'zovex_vt_items';/.test(ps));
t('מפתח נפרד מרשימת האילמים',
  /zovex_vt_items/.test(ps) && /zovex_silent_items/.test(ps) &&
  !/VT_KEY = SILENT_KEY/.test(ps));
t('loadVtSet / rememberVt / forgetVt קיימים',
  /async function loadVtSet/.test(ps) &&
  /async function rememberVt/.test(ps) &&
  /async function forgetVt/.test(ps));
t('מסומן גם לפי שם הסדרה',
  /for \(const k of silentKeys\(movie\)\) s\.add\(k\);/.test(ps),
  'פרק אחד מלמד על כל הסדרה — אותו דפוס של רשימת האילמים');
t('גג 500 פריטים, כמו ברשימת האילמים',
  /JSON\.stringify\(\[\.\.\.s\]\.slice\(-500\)\)/.test(ps));
t('אפקט שפותח ישר על /vt לפריט מוכר',
  /loadVtSet\(\)\.then\(s => \{/.test(ps) &&
  /silentKeys\(movie\)\.some\(k => s\.has\(k\)\)/.test(ps));
t('הפתיחה הישירה בונה כתובת /vt',
  /const alt = vtFallbackSrc\(buildSrc\(movie, 0\)\);/.test(ps));

// ── יציאה מהסימון ────────────────────────────────────────────────────────
console.log('\n5. סימון שגוי אינו הורג סדרה לנצח');
// זה מה שקרה לסמולוויל עם רשימת האילמים: 215 פרקים ננעלו על מסלול
// שלא עבד. אותה מלכודת בדיוק קיימת כאן.

t('כשל ב-/vt מוחק את הסימון',
  /vtFixFailedRef\.current = true;\s*\n\s*forgetVt\(movie\);/.test(ps));
t('גם נפילה ל-WebView מוחקת אותו',
  (ps.match(/if \(vtFix\) forgetVt\(movie\);/g) || []).length >= 2,
  'שני מסלולי onError, שניהם צריכים לשחרר');
t('מוחק רק כש-/vt אכן היה המסלול',
  /if \(vtFix\) forgetVt\(movie\)/.test(ps),
  'בלי התנאי כל כשל רגיל היה מוחק סימון תקין');
t('forgetSilent לא נפגע',
  (ps.match(/forgetSilent\(movie\)/g) || []).length >= 3);

// ── סימולציה של ההחלטה ───────────────────────────────────────────────────
console.log('\n6. סימולציה: תשובות אמיתיות של /vodinfo');

// ההחלטה כפי שהיא בקוד, מיושמת כאן על התשובות שהשרת באמת מחזיר.
const CANT = list;
const decide = d => {
  if (!d) return 'none';
  if (d.url && d.kind === 'hls' && d.container && CANT.includes(d.container)) {
    return 'vt';
  }
  if (d.native_ok !== false || !d.url) return 'none';
  return 'audiofix';
};

const cases = [
  // AVI — vodfix_info, ענף 415, _cont="avi", _route="vt"
  [{container: 'avi', browser_ok: false, audio_ok: false, kind: 'hls',
    url: '/vt/-100/7170/index.m3u8'}, 'vt', 'AVI הולך ישר להמרה'],
  // MKV עם ec-3 — native_ok=false, יש תוכנית Cues ולכן /vh
  [{container: 'matroska', browser_ok: false, audio_ok: false, kind: 'hls',
    audio: ['EAC3'], native_ok: false, duration: 2730,
    url: '/vh/-100/7171/index.m3u8'}, 'audiofix', 'MKV עם ec-3 — תיקון קול'],
  // MKV עם AAC — native_ok=true, אין לגעת
  [{container: 'matroska', browser_ok: false, audio_ok: false, kind: 'hls',
    audio: ['AAC'], native_ok: true, duration: 2730,
    url: '/vh/-100/7172/index.m3u8'}, 'none', 'MKV תקין מתנגן מקומית'],
  // MKV בלי Cues — השרת נשאר /vt, אבל native_ok עדיין קובע
  [{container: 'matroska', browser_ok: false, audio_ok: false, kind: 'hls',
    audio: ['AAC'], native_ok: true,
    url: '/vt/-100/7173/index.m3u8'}, 'none',
   'MKV בלי Cues עם קול תקין — עדיין לא מעמיסים את השרת'],
  // webm — browser_ok=true, יוצא מוקדם בשרת
  [{container: 'webm', browser_ok: true, audio_ok: true, kind: 'direct',
    url: '/stream/-100/7174'}, 'none', 'webm מתנגן בכל מקום'],
  // MP4 תקין — הענף השני של vodfix_info
  [{audio: ['AAC'], audio_ok: true, video: ['h264'], video_ok: true,
    kind: 'mp4', duration: 5400, url: '/stream/-100/7175'}, 'none',
   'MP4 תקין — בלי מכולה בתשובה, בלי נגיעה'],
  // MP4 עם קול שבור
  [{audio: ['EAC3'], audio_ok: false, video: ['h264'], video_ok: true,
    kind: 'hls', duration: 5400, native_ok: false,
    url: '/vh/-100/7176/index.m3u8'}, 'audiofix', 'MP4 עם ec-3'],
  // WMV
  [{container: 'asf', browser_ok: false, audio_ok: false, kind: 'hls',
    url: '/vt/-100/7177/index.m3u8'}, 'vt', 'WMV כמו AVI'],
  // מכולה לא מזוהה — לא מנחשים
  [{container: 'unknown', browser_ok: false, audio_ok: false, kind: 'hls',
    url: '/vt/-100/7178/index.m3u8'}, 'none',
   'מכולה לא מזוהה — לא שולחים להמרה על סמך ניחוש'],
  // השרת לא ענה
  [null, 'none', 'אין תשובה — מנגנים כרגיל'],
  // תשובה בלי url
  [{container: 'avi', browser_ok: false, kind: 'hls'}, 'none',
   'AVI בלי url — אין לאן ללכת'],
];

for (const [d, want, why] of cases) {
  const got = decide(d);
  t(`${why} → ${want}`, got === want, `קיבלנו ${got}`);
}

// ── מה שלא נשבר ──────────────────────────────────────────────────────────
console.log('\n7. מה שלא נשבר');

t('vtFallbackSrc עדיין /stream בלבד',
  /\^\(\.\*\)\\\/stream\\\/\(-\?\\d\+\)/.test(np),
  'ההרחבה ל-/fs הפילה כל סרט בקטלוג להמרה — ראה ההערה שם');
t('הנפילה הפנימית ב-NativePlayer נשארה',
  /const alt = vtFallbackSrc\(src\);/.test(np));
t('onNoVideo עדיין מחובר', /onNoVideo=\{\(\) => \{/.test(ps));
t('onNoAudio לא נגענו בו', /onNoAudio=\{at => \{/.test(ps));
t('zovex_silent_items לא הוחלף', /const SILENT_KEY = 'zovex_silent_items'/.test(ps));
t('knownDuration עדיין מועבר לנגן', /knownDuration=\{knownDuration\}/.test(ps));

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
