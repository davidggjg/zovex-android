// ── דליפת קישורים אל המסך, וסדר ההתאוששות בזרם TS גולמי ────────────────
//
// דווח עם צילום מסך: מסך השגיאה של הנגן הציג את כתובת הפאנל המלאה,
// כולל המפתח שבתוכה. וכן: ערוץ ‎.ts‎ "נתקע וטוען מחדש אחרי כמה שניות".
// שני הדברים נבדקים כאן, כי שניהם נגעו באותם קבצים.

const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
// הסרת הערות: טענה על קוד לא תתקיים בזכות משפט בהערה.
const code = f => read(f).replace(/\/\*[\s\S]*?\*\//g, '')
                         .replace(/^\s*\/\/.*$/gm, '');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; } else { fail++; console.log('  ✗ ' + m); } };

// ── 1. srcTag ו-scrubUrls עצמם, מורצים באמת ────────────────────────────
console.log('\n1. טביעת האצבע של המקור');
const tagSrc = read('src/utils/srcTag.js').replace(/^export /gm, '');
const {srcTag, scrubUrls} = new Function(tagSrc + '\nreturn {srcTag, scrubUrls};')();

// כתובת מומצאת באותה צורה בדיוק כמו של פאנל Xtream אמיתי. **לא** כתובת
// אמיתית: קובץ מבחן נשמר ב-git ונקרא בידי כל מי שרואה את הריפו, וקישור
// חי בתוכו היה סותר בדיוק את מה שהקובץ הזה בא לשמור עליו.
const PANEL = 'http://panel.example:80/live/user/k3yk3yk3yk3yk3y/104520.ts';
const tag = srcTag(PANEL);
ok(!/panel\.example/.test(tag), 'המארח לא מופיע בטביעת האצבע');
ok(!/k3yk3yk3yk3yk3y/.test(tag), 'המפתח לא מופיע בטביעת האצבע');
ok(!/104520/.test(tag), 'מזהה הערוץ לא מופיע בטביעת האצבע');
ok(!/\//.test(tag), 'אין נתיב בטביעת האצבע');
ok(/חיצוני/.test(tag), 'מקור שאינו שלנו מסומן "חיצוני"');
ok(/\bts\b/.test(tag), 'המיכל כן מופיע — הוא נדרש לאבחון');
ok(/#[0-9a-f]{4}/.test(tag), 'יש גיבוב בן ארבע ספרות');
ok(srcTag(PANEL) === tag, 'אותה כתובת נותנת תמיד אותו מספר');
ok(srcTag(PANEL.replace('104520', '104521')) !== tag, 'כתובת אחרת נותנת מספר אחר');

ok(/^stream/.test(srcTag('https://zovex.duckdns.org/stream/-100/1914?exp=1&sig=a')),
   'מסלול /stream מזוהה');
ok(/^vh/.test(srcTag('https://zovex.duckdns.org/vh/-100/1914/index.m3u8')), 'מסלול /vh מזוהה');
ok(/^vt/.test(srcTag('https://zovex.duckdns.org/vt/-100/1914/index.m3u8')), 'מסלול /vt מזוהה');
ok(/^fs/.test(srcTag('https://zovex.duckdns.org/fs/-100/1914?sig=a')), 'מסלול /fs מזוהה');
ok(/^הורדה/.test(srcTag('http://127.0.0.1:8080/abc123')), 'הורדה מקומית מזוהה');
ok(srcTag('') === 'ללא מקור', 'מקור ריק');
ok(srcTag(null) === 'ללא מקור', 'מקור null לא מפיל');

const exo = 'InvalidResponseCodeException: Response code: 403, URL: ' + PANEL;
const clean = scrubUrls(exo);
ok(!/panel\.example/.test(clean), 'scrubUrls מוחק את המארח מהודעת המנוע');
ok(!/k3yk3yk3yk3yk3y/.test(clean), 'scrubUrls מוחק את המפתח');
ok(/403/.test(clean), 'scrubUrls משאיר את קוד הסטטוס — זה מה שצריך לאבחון');
ok(/<חיצוני ts #/.test(clean), 'במקום הכתובת נכנסת טביעת אצבע');
ok(scrubUrls('בלי שום כתובת') === 'בלי שום כתובת', 'טקסט בלי כתובת לא משתנה');
ok(!/example/.test(scrubUrls('a rtsp://example.com/x b')), 'גם rtsp מנוקה');

// שתי המימושים — ב-JS וב-HTML — חייבים להסכים
const ps = read('src/screens/PlayerScreen.js');
const htmlTag = ps.match(/function srcTag\(u\)\{[\s\S]*?\n\}/);
ok(!!htmlTag, 'srcTag קיים גם בתוך ה-HTML של נגן ה-WebView');
if (htmlTag) {
  // ה-HTML נמצא בתוך template literal, שמפענח רצף בריחה אחד לפני שהדף
  // נוצר. לכן בודקים את מה שבאמת מגיע לדפדפן, לא את מה שכתוב בקובץ —
  // ‎\\.‎ בקובץ הוא ‎\.‎ בדף. בלי זה המבחן עובר על ביטוי רגולרי שבור.
  const rendered = htmlTag[0].replace(/\\\\/g, '\\');
  const fn = new Function(rendered + '\nreturn srcTag;')();
  ok(fn(PANEL) === tag, 'srcTag של ה-HTML מחזיר בדיוק אותו דבר כמו זה של RN');
  ok(/\\\./.test(htmlTag[0]),
     'הביטוי הרגולרי בקובץ כתוב עם לוכסן כפול — אחרת הדף מקבל אותו שבור');
  ok(fn('https://zovex.duckdns.org/vh/-100/1914/index.m3u8') ===
     srcTag('https://zovex.duckdns.org/vh/-100/1914/index.m3u8'),
     'שתי המימושים מסכימים גם על /vh');
  // המיכל חייב להיחלץ באמת. ‎\.‎ שבור מתאים לכל תו ולכן נותן מיכל שגוי.
  ok(/\bts\b/.test(fn(PANEL)), 'גם בדף, המיכל ts נחלץ נכון');
  ok(/\bm3u8\b/.test(fn('http://h/a/b.m3u8')), 'וגם m3u8');
}
// אותה בדיקה ל-scrubUrls שבדף
{
  const m = ps.match(/function scrubUrls\(x\)\{[\s\S]*?\n\}/);
  ok(!!m, 'scrubUrls קיימת גם בדף');
  if (m) {
    const f = new Function(
      htmlTag[0].replace(/\\\\/g, '\\') + '\n' +
      m[0].replace(/\\\\/g, '\\') + '\nreturn scrubUrls;')();
    ok(!/panel\.example/.test(f('ERR: ' + PANEL)), 'scrubUrls שבדף מוחקת את הכתובת');
    ok(/403/.test(f('Response code: 403, URL: ' + PANEL)), 'ומשאירה את הסטטוס');
  }
}

// ── 2. אף מסך לא מקבל כתובת גולמית ─────────────────────────────────────
console.log('2. שום מסך לא מציג כתובת');
const psc = code('src/screens/PlayerScreen.js');
ok(!/String\(SRC\s*\|\|\s*''\)\.slice/.test(psc), 'זנב הכתובת הוסר ממסך השגיאה של ה-WebView');
ok((psc.match(/srcTag\(SRC\)/g) || []).length === 2,
   'שני מסכי השגיאה ב-HTML (כשל ותקיעה) משתמשים בטביעת אצבע');
ok(/scrubUrls\(detail\)/.test(psc), 'טקסט השגיאה עצמו מנוקה לפני שהוא מוצג');
ok(/detail:\s*scrubUrls\(detail\)/.test(psc), 'גם ההודעה שנשלחת ל-RN מנוקה');
ok(/return scrubUrls\(\[where/.test(psc), 'errBrief מנקה כתובות מהודעת המנוע');

for (const f of ['src/components/NativePlayer.js', 'src/components/TvNativePlayer.js']) {
  const c = code(f);
  ok(!/String\(src\s*\|\|\s*''\)\.slice\(0,\s*120\)/.test(c),
     `${path.basename(f)}: חלונית האבחון לא מציגה את הכתובת`);
  ok(/srcTag\(src\)/.test(c), `${path.basename(f)}: משתמש בטביעת אצבע`);
}
ok(/scrubUrls\(x\.errorString/.test(code('src/components/TvNativePlayer.js')),
   'TvNativePlayer מנקה גם את errorString וגם את JSON.stringify של השגיאה');
ok(!/JSON\.stringify\(x\)\.slice\(0, 160\)/.test(code('src/components/TvNativePlayer.js')),
   'אובייקט השגיאה כבר לא נשפך כמות שהוא');

// ── 3. [IO_IS_NOT_A_VERDICT_ON_THE_FILE] סדר ההתאוששות ─────────────────
console.log('3. תקלת רשת קודמת להחלפת סוג זרם');
const np = code('src/components/NativePlayer.js');
const iTrans = np.indexOf('isTransient(_code, e) && ioRetries.current');
const iVar = np.indexOf('variantSuspect && srcVariant + 1 < variantCount(curSrc, isLive)');
const iLive = np.indexOf('if (isLive && !liveRetried.current)');
ok(iTrans > 0, 'ענף התקלה החולפת קיים');
ok(iVar > 0, 'ענף החלפת סוג הזרם קיים');
ok(iTrans < iVar, 'תקלת רשת נבדקת לפני החלפת סוג הזרם');
ok(iVar < iLive, 'החלפת סוג הזרם עדיין לפני הניסיון החוזר של השידור החי');
ok((np.match(/ioRetries\.current \+= 1/g) || []).length === 1,
   'ענף התקלה החולפת מופיע פעם אחת בלבד — העותק הישן הוסר');
ok(/if \(!isLive\) resumeFromRef\.current = posRef\.current/.test(np),
   'בשידור חי לא נשמר מיקום לחזרה — seekTo על זרם חי אינסופי מזיק');

// ── 4. [A_404_NEVER_HEALS] 4xx אינו תקלה חולפת ─────────────────────────
console.log('4. 404 לא מנוסה שוב, 503 כן');
const mTr = np.match(/const isTransient = \(code, e\) => \{[\s\S]*?\n  \};/);
const mHs = np.match(/const httpStatus = e => \{[\s\S]*?\n  \};/);
const mHard = np.match(/const HARD_IO = \[[^\]]*\];/);
ok(!!mTr && !!mHs && !!mHard, 'isTransient, httpStatus ו-HARD_IO נמצאו בקובץ');
if (mTr && mHs && mHard) {
  const f = new Function(
    mHard[0] + '\n' + mHs[0] + '\n' + mTr[0] + '\nreturn {isTransient, httpStatus};')();
  const err = (code, str) => ({error: {errorCode: code, errorString: str || ''}});
  ok(f.httpStatus(err(22004, 'InvalidResponseCodeException: Response code: 404')) === 404,
     'סטטוס HTTP נקרא מתוך הודעת השגיאה');
  ok(f.httpStatus(err(22001, 'IO_NETWORK_CONNECTION_FAILED')) === 0,
     'בלי סטטוס בהודעה מחזיר 0');
  ok(f.isTransient(2004, err(0, 'Response code: 503')) === true, '503 — מנסים שוב');
  ok(f.isTransient(2004, err(0, 'Response code: 500')) === true, '500 — מנסים שוב');
  ok(f.isTransient(2004, err(0, 'Response code: 404')) === false, '404 — לא מנסים שוב');
  ok(f.isTransient(2004, err(0, 'Response code: 403')) === false, '403 — לא מנסים שוב');
  ok(f.isTransient(2004, err(0, 'Response code: 408')) === true, '408 (timeout) — כן חולף');
  ok(f.isTransient(2004, err(0, 'Response code: 429')) === true, '429 (עומס) — כן חולף');
  ok(f.isTransient(2001) === true, 'תקלת רשת בלי אובייקט שגיאה עדיין חולפת');
  ok(f.isTransient(1003) === true, 'timeout חולף');
  ok(f.isTransient(3003) === false, 'מכולה לא נתמכת אינה תקלה חולפת');
  ok(f.isTransient(2003) === false, 'סוג תוכן שגוי אינו חולף');
  ok(f.isTransient(2007) === false, 'cleartext אינו חולף');
}

// ── 5. [BROWSER_CANT_OPEN_RAW_TS] זרם TS גולמי מדלג על הדפדפן ──────────
console.log('5. TS גולמי לא נמסר למנוע דפדפן');
const lsSrc = read('src/utils/liveSource.js');
const mBco = lsSrc.match(/export function browserCantOpen\(url\) \{[\s\S]*?\n\}/);
const mSeg = lsSrc.match(/const lastSegment = [\s\S]*?\n\};/);
ok(!!mBco && !!mSeg, 'browserCantOpen נמצאה');
if (mBco && mSeg) {
  const bco = new Function(
    mSeg[0] + '\n' + mBco[0].replace('export ', '') + '\nreturn browserCantOpen;')();
  ok(bco(PANEL) === true, 'זרם .ts גולמי — הדפדפן לא יכול');
  ok(bco('http://h/live/u/p/1.mpeg') === true, '.mpeg — הדפדפן לא יכול');
  ok(bco('http://h/live/u/p/1.avi') === true, '.avi — הדפדפן לא יכול');
  ok(bco('http://h/live/u/p/1.m2ts') === true, '.m2ts — הדפדפן לא יכול');
  ok(bco('http://h/live/u/p/1.m3u8') === false, 'HLS כן נשאר בדפדפן');
  ok(bco('http://h/live/u/p/1.m3u8?t=1') === false, 'HLS עם query נשאר בדפדפן');
  ok(bco('http://h/live/u/p/999111') === false, 'כתובת בלי סיומת נשארת כפי שהייתה');
  ok(bco('http://h/live/u/p/1.mpd') === false, 'DASH נשאר בדפדפן');
  ok(bco('') === false, 'כתובת ריקה לא מפילה');
}
ok(/const browserFirstLive = false;/.test(psc), 'לייב בטלפון מתחיל בנייטיבי [NATIVE_FIRST_FOR_LIVE]');
ok(/browserCantOpen/.test(ps.match(/^import .*liveSource.*$/m)[0]),
   'browserCantOpen מיובאת מ-liveSource');

// ── 6. ‎.ts‎ עדיין מנוגן קודם כזרם ישיר ────────────────────────────────
console.log('6. סדר הדרכים ל-.ts לא השתנה');
ok(/\/\\\.\(\?:ts\|mpeg\|mpg\|mkv\|avi\|webm\)/.test(lsSrc.replace(/\\/g, '\\\\')) ||
   /ts\|mpeg\|mpg\|mkv\|avi\|webm/.test(lsSrc),
   'הענף של המיכלים הישירים עדיין קיים');
ok(lsSrc.indexOf('return [{url: u}, {url: u, type: \'m3u8\'}];') > 0,
   '.ts מנוסה קודם כזרם ישיר (progressive) ורק אחר כך כ-HLS');

// ── 7. [A_MISSED_SEGMENT_IS_NOT_A_DEAD_CHANNEL] ────────────────────────
// דווח: "כל דקה תקיעה של כמה שניות ואז זה ממשיך — זה לא שהמקור לא
// עובד, זה פשוט שהמקור צריך להוריד עוד קובץ".
console.log('7. מקטע שלא ירד אינו ערוץ מת');
const psRaw = read('src/screens/PlayerScreen.js');
const hlsErr = psRaw.match(/hls\.on\(Hls\.Events\.ERROR[\s\S]*?\n    \}\);/);
ok(!!hlsErr, 'מטפל השגיאות של hls.js נמצא');
if (hlsErr) {
  const h = hlsErr[0];
  ok(/Hls\.ErrorTypes\.NETWORK_ERROR/.test(h), 'שגיאת רשת מטופלת במפורש');
  ok(/hls\.startLoad\(\)/.test(h), 'ומתאוששים ממנה עם startLoad — מה שהספרייה מגדירה');
  ok(/hls\.recoverMediaError\(\)/.test(h), 'שגיאת פענוח עדיין מתאוששת כמקודם');
  ok(h.indexOf('NETWORK_ERROR') < h.indexOf("playFailed('hls '+code)"),
     'ההתאוששות קודמת לכישלון — אחרת אף פעם לא מגיעים אליה');
  ok(/_netN<4/.test(h), 'יש תקרה למספר ההתאוששויות');
  ok(/_p-_netPos>30/.test(h) && /_netN=0/.test(h) && /_recovered=0/.test(h),
     'שני המונים מתאפסים אחרי 30 שניות ניגון רצוף — ערב שלם לא מגיע לתקרה');
  ok(h.indexOf('_netPos>=0&&_p-_netPos>30') < h.indexOf('_netN<4'),
     'האיפוס נבדק לפני התקרה, אחרת הוא לא מועיל');
}

// ── 8. [AN_ERROR_MID_CHANNEL_IS_NOT_A_DEAD_SOURCE] ─────────────────────
console.log('8. שגיאה על ערוץ שכבר ניגן לא מחליפה מקור');
const lfSrc = read('src/utils/liveFailover.js');
ok(/if \(!state\.moved && state\.errAt && t - state\.errAt >= LIVE_ERR_MS\)/.test(lfSrc),
   'חלון השגיאה מוגבל לשלב שלפני הניגון');
ok(/if\(!moved&&errAt&&now-errAt>=LF_ERR_MS\)/.test(psRaw),
   'ואותו גידור בדיוק גם בתוך הדף — שלוש ההגדרות חייבות להישאר זהות');
ok(/export const LIVE_STALL_MS = 12000;/.test(lfSrc),
   'שעון התקיעה 12 שניות [STALL_12S_NOT_20S] — לא מחכים 20 על תמונה קפואה');

// מריצים את מכונת המצבים עצמה על התרחיש שצולם
{
  const mk = lfSrc.match(/export function createLiveWatch\(\{[\s\S]*?\n\}/);
  const consts = (lfSrc.match(/^export const LIVE_\w+ = \d+;/gm) || [])
    .join('\n').replace(/^export /gm, '');
  const eps = lfSrc.match(/const MOVE_EPS = [\d.]+;/);
  ok(!!mk && !!eps, 'createLiveWatch נמצאה');
  if (mk && eps) {
    const make = new Function(
      consts + '\n' + eps[0] + '\n' + mk[0].replace('export ', '') +
      '\nreturn createLiveWatch;')();
    let clock = 0, reason = null;
    const w = make({now: () => clock, onFail: r => { reason = r; }});
    clock = 1000; w.position(0);
    clock = 2000; w.position(1.0);          // הערוץ מנגן
    clock = 5000; w.error();                // המקטע הבא לא ירד
    for (let c = 6000; c <= 13000; c += 1000) { clock = c; w.tick(); }
    ok(reason === null, 'התרחיש שצולם: שגיאה באמצע לא מחליפה מקור מיד');
    clock = 13500; w.position(2.0); w.tick();
    ok(reason === null && w.state.errAt === 0, 'והניגון שחזר סגר את החלון');

    // ומנגד: מקור שבאמת מת עדיין מזוהה
    let c2 = 0, r2 = null;
    const w2 = make({now: () => c2, onFail: r => { r2 = r; }});
    c2 = 1000; w2.position(0);
    c2 = 2000; w2.error();
    for (let c = 3000; c <= 2000 + 3000; c += 500) { c2 = c; w2.tick(); }
    ok(r2 === 'error', 'מקור שזורק שגיאה לפני שהציג תמונה — עדיין מוחלף מהר');

    // ומקור שניגן ואז קפא באמת
    let c3 = 0, r3 = null;
    const w3 = make({now: () => c3, onFail: r => { r3 = r; }});
    c3 = 1000; w3.position(0);
    c3 = 2000; w3.position(1.0);
    for (let c = 3000; c <= 2000 + 20000 + 1000; c += 1000) { c3 = c; w3.position(1.0); w3.tick(); }
    ok(r3 === 'stall', 'ערוץ שניגן וקפא 20 שניות — עדיין מוחלף');
  }
}

// ── 9. [TS_FLAGS] הדגלים שמאפשרים ל-ExoPlayer לפתוח זרמי IPTV ─────────
// דווח: הערוץ מתנגן, ואז כל כמה שניות קפיצה לספינר "מתחבר לערוץ…"
// לשתי שניות וחזרה. מדריך פתרון התקלות של Media3 אומר שזרם MPEG-TS
// בלי AUD או בלי IDR keyframe גורם ל-ExoPlayer להיראות תקוע בטעינה,
// ושני הדגלים האלה הם הפתרון שהוא מורה עליו.
console.log('9. דגלי ה-TS של ExoPlayer');
const sh = read('scripts/exoplayer-ts-flags.sh');
ok(/FLAG_ALLOW_NON_IDR_KEYFRAMES/.test(sh), 'הדגל לפריים שאינו IDR');
ok(/FLAG_DETECT_ACCESS_UNITS/.test(sh), 'והדגל לזיהוי גבולות פריים');
ok(/setTsExtractorFlags/.test(sh), 'דרך setTsExtractorFlags');
ok(/mediaDataSourceFactory, zovexExtractors\(\)/.test(sh)
   && (sh.match(/zovexExtractors\(\)/g) || []).length >= 3,
   'ומוזרקים לשתי הבניות, כי react-native-video לא חושף אותם');
ok(/developer\.android\.com\/media\/media3\/exoplayer\/troubleshooting/.test(sh),
   'המקור הרשמי מצוטט בקובץ, כדי שלא ייחשב ניחוש');
ok(/עיוות חזותי/.test(sh), 'והמחיר מתועד: עיוות קצר בתחילת ניגון ואחרי קפיצה');
ok(/ZOVEX_TS_FLAGS/.test(sh) && /כבר מתוקן/.test(sh),
   'הטלאי מזהה את עצמו ולא מוחל פעמיים');
ok(/::warning::/.test(sh) && /exit 0/.test(sh),
   'ושינוי בחבילה מזהיר ולא מפיל את הבנייה');
const wf = read('.github/workflows/build-apk.yml');
ok(/bash scripts\/exoplayer-ts-flags\.sh/.test(wf), 'רשום ב-CI');
ok(wf.indexOf('exoplayer-http-timeouts.sh') < wf.indexOf('exoplayer-ts-flags.sh'),
   'ואחרי npm install, כמו שאר הטלאים');

console.log(`\n${pass} עברו, ${fail} נכשלו`);
process.exit(fail ? 1 : 0);
