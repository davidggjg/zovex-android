#!/usr/bin/env node
// ── [RNV_PREFIXES_EVERY_CODE_WITH_2] פענוח קוד השגיאה של הנגן ────────────
//
// הצופה שלח צילום מסך של ההודעה:
//
//     הנגן הראשי ויתר (23003) ERROR_CODE_PARSING_CONTAINER_UNSUPPORTE…
//
// ב-media3 אין קוד 23003. ‎ReactExoplayerView.onPlayerError‎ (שורה 1723)
// בונה את הקוד כך, בלי תנאי, לכל שגיאה שהיא:
//
//     String errorCode = "2" + e.errorCode;
//
// ולכן ‎23003‎ = ‎"2"‎ + ‎3003‎, שהוא ‎ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED‎.
//
// זה גם מה ששבר את כל סדרת הניסיונות החוזרים: ‎isTransient‎ חיפש
// ‎2000..2999‎, וקיבל תמיד מספר בן חמש ספרות. אף שגיאה לא התאימה — גם
// תקלת רשת אמיתית (‎2001‎, שמגיעה כ-‎22001‎) — וכל גמגום רשת באמצע סרט
// תקין קפץ ישר להחלפת מסלול במקום לנסות שוב מאותו מקום.
//
// הבדיקה כאן מריצה את הפענוח האמיתי מתוך הקובץ, לא העתק שלו.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
// הערות בעברית מצטטות קוד ישן; בלעדיהן אסור שבדיקה תסתפק בציטוט.
const code = f => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.log('  ✗ ' + msg); } };

const NP = 'src/components/NativePlayer.js';
const np = code(NP);
const PS = code('src/screens/PlayerScreen.js');

// ── 1. המקור: react-native-video באמת מדביק "2" ──────────────────────────
console.log('\n1. הקידומת שמגיעה מ-react-native-video');
{
  const rnv = 'node_modules/react-native-video/android/src/main/java/' +
              'com/brentvatne/exoplayer/ReactExoplayerView.java';
  if (fs.existsSync(path.join(ROOT, rnv))) {
    const j = read(rnv);
    ok(/String errorCode = "2" \+ e\.errorCode;/.test(j),
       'ReactExoplayerView עדיין בונה errorCode כ-"2" + הקוד — אם זה השתנה, ' +
       'אפשר לפשט את הפענוח');
    ok(/getErrorCodeName\(e\.errorCode\)/.test(j),
       'errorString עדיין נושא את שם הקבוע של media3 — זה המקור האמין');
  } else {
    console.log('  … node_modules לא מותקן, מדלג על אימות המקור');
  }
}

// ── 2. הפענוח מקלף את הקידומת ────────────────────────────────────────────
console.log('2. errCode מקלף את הקידומת');
ok(/\^2\(\[1-5\]\\d\{3\}\)\$/.test(np),
   'errCode מזהה חמש ספרות שמתחילות ב-2 ומקלף אותן');
ok(/ERROR_CODE_\(\[A-Z0-9_\]\+\)/.test(np),
   'errCode קורא גם את שם השגיאה — הוא המקור האמין כשהמספר חסר');
ok(/const ERR_BY_NAME = \{/.test(np), 'יש טבלת שם→קוד');
ok(np.indexOf('const ERR_BY_NAME') < np.indexOf('export default function NativePlayer'),
   'ERR_BY_NAME מוגדר מחוץ לרכיב, לא נבנה מחדש בכל render');
for (const [name, n] of [['TIMEOUT', 1003], ['IO_NETWORK_CONNECTION_FAILED', 2001],
                         ['IO_NETWORK_CONNECTION_TIMEOUT', 2002], ['IO_BAD_HTTP_STATUS', 2004]]) {
  ok(new RegExp(name + ':\\s*' + n).test(np), `הטבלה מכירה ${name} = ${n}`);
}

// ── 3. הריצה בפועל: כל משפחת שגיאה מגיעה לסיווג הנכון ───────────────────
console.log('3. ריצה אמיתית של הפענוח על מה שהנגן שולח');
{
  // חילוץ errCode + ERR_BY_NAME + isTransient מהקובץ עצמו והרצתם.
  const src = read(NP);
  const grab = (startMark, endMark) => {
    const a = src.indexOf(startMark);
    if (a < 0) return '';
    const b = src.indexOf(endMark, a);
    return b < 0 ? '' : src.slice(a, b + endMark.length);
  };
  const tbl = grab('const ERR_BY_NAME = {', '};');
  const fn  = grab('const errCode = e => {', '\n  };');
  const tr  = grab('const HARD_IO = [', '\n    (code === 1003 || (code >= 2000 && code < 3000)) && HARD_IO.indexOf(code) < 0;');
  ok(!!tbl && !!fn && !!tr, 'אפשר לחלץ את שלושת החלקים מהקובץ');

  let errCode = null, isTransient = null;
  try {
    // eslint-disable-next-line no-new-func
    const made = new Function(tbl + '\n' + fn + '\n' + tr +
                              '\nreturn {errCode, isTransient};')();
    errCode = made.errCode; isTransient = made.isTransient;
    ok(true, 'הקוד שחולץ רץ');
  } catch (err) {
    ok(false, 'הקוד שחולץ לא רץ: ' + err.message);
  }

  if (errCode && isTransient) {
    const ev = (c, n) => ({error: {errorCode: '2' + c,
      errorString: 'ExoPlaybackException: ERROR_CODE_' + n}});
    const cases = [
      [1003, 'TIMEOUT', true,  'timeout כללי'],
      [2000, 'IO_UNSPECIFIED', true,  'קלט/פלט לא מוגדר'],
      [2001, 'IO_NETWORK_CONNECTION_FAILED', true, 'חיבור נכשל'],
      [2002, 'IO_NETWORK_CONNECTION_TIMEOUT', true, 'חיבור בtimeout'],
      [2004, 'IO_BAD_HTTP_STATUS', true,  'סטטוס HTTP רע'],
      [2008, 'IO_READ_POSITION_OUT_OF_RANGE', true, 'קריאה מחוץ לטווח'],
      [2003, 'IO_INVALID_HTTP_CONTENT_TYPE', false, 'סוג תוכן שגוי — לא חולף'],
      [2006, 'IO_NO_PERMISSION', false, 'אין הרשאה — לא חולף'],
      [2007, 'IO_CLEARTEXT_NOT_PERMITTED', false, 'cleartext חסום — לא חולף'],
      [3003, 'PARSING_CONTAINER_UNSUPPORTED', false, 'מכולה לא נתמכת'],
      [3001, 'PARSING_CONTAINER_MALFORMED', false, 'מכולה פגומה'],
      [4001, 'DECODER_INIT_FAILED', false, 'מפענח לא עלה'],
      [4003, 'DECODING_FAILED', false, 'פענוח נכשל'],
    ];
    for (const [c, n, transient, label] of cases) {
      ok(errCode(ev(c, n)) === c, `${label}: 2${c} מפוענח ל-${c} (קיבל ${errCode(ev(c, n))})`);
      ok(isTransient(errCode(ev(c, n))) === transient,
         `${label}: סווג ${transient ? 'כחולף' : 'ככשל אמיתי'}`);
    }
    // השגיאה מצילום המסך של הצופה
    ok(errCode(ev(3003, 'PARSING_CONTAINER_UNSUPPORTED')) === 3003,
       'השגיאה שהצופה צילם — 23003 — היא 3003 של media3');
    // בלי מספר בכלל
    ok(errCode({error: {errorString: 'ExoPlaybackException: ERROR_CODE_IO_BAD_HTTP_STATUS'}}) === 2004,
       'בלי errorCode, הפענוח נשען על השם');
    // קוד גולמי, אם react-native-video יתוקן יום אחד
    ok(errCode({error: {errorCode: 2001, errorString: 'x'}}) === 2001,
       'קוד גולמי בלי קידומת עדיין מפוענח נכון');
    ok(errCode({}) === 0, 'אירוע ריק מחזיר 0 ולא NaN');
    ok(errCode(null) === 0, 'null מחזיר 0');
    // רגרסיה: הבאג עצמו
    ok(!isTransient(22001), 'המספר עם הקידומת (22001) אינו נחשב קוד תקין בעצמו');
  }
}

// ── 4. הסיווג הישן לא חזר ────────────────────────────────────────────────
console.log('4. הבאג לא חוזר');
ok(!/const isTransient = code => code === 1003 \|\| \(code >= 2000 && code < 3000\);/.test(np),
   'הסיווג הישן, שלא התאים לאף שגיאה, לא קיים יותר');
ok(/HARD_IO/.test(np), 'יש רשימת שגיאות קלט/פלט שאינן חולפות');
ok(/isTransient\(_code\) && ioRetries\.current < MAX_IO_RETRIES/.test(np),
   'סדרת הניסיונות החוזרים עדיין תלויה ב-isTransient');

// ── 5. השגיאה אומרת איפה היא קרתה ───────────────────────────────────────
console.log('5. [ERROR_SAYS_WHERE_IT_DIED] המסלול נוסע עם השגיאה');
ok(/e\.zvRoute =/.test(np), 'הנגן מצרף את המסלול לאירוע');
ok(/e\.zvVariant =/.test(np), 'הנגן מצרף את מספר הניסיון');
ok(/e\.zvCode = errCode\(e\)/.test(np), 'הנגן מצרף את הקוד המפוענח');
ok(/\/vt\/'\)\s*\?\s*'vt'/.test(np.replace(/\s+/g, ' ')) || /includes\('\/vt\/'\)/.test(np),
   'המסלול מבדיל בין הקובץ המקורי ל-/vt');
ok(/zvRoute/.test(PS) && /zvVariant/.test(PS),
   'errBrief מציג את המסלול');
ok(/e\.zvCode \|\| x\.errorCode/.test(PS),
   'errBrief מעדיף את הקוד המפוענח על פני הקוד עם הקידומת');
ok(/\[\$\{where\}\]/.test(PS) || /where && `\[\$\{where\}\]`/.test(PS),
   'המסלול מוצג בסוגריים מרובעים לפני הקוד');

// ── 6. המעבר בין הנגנים שומר על המקום ───────────────────────────────────
console.log('6. [HANDOVER_KEEPS_THE_PLACE] לא חוזרים להתחלה');
ok(/resumeFromRef\.current =\s*\n?\s*Math\.max\(resumeFromRef\.current \|\| 0, posRef\.current \|\| 0\)/.test(np),
   'onError זוכר את המיקום לפני כל מסלול התאוששות');
{
  const i = np.indexOf('onError={e => {');
  const j = np.indexOf('resumeFromRef.current =', i);
  const k = np.indexOf('srcVariant + 1 < variantCount', i);
  ok(i >= 0 && j > i && j < k,
     'שמירת המיקום קודמת להחלפת סוג הזרם, לא אחריה');
}
ok(/if \(!isLive\) \{[\s\S]{0,120}resumeFromRef/.test(np),
   'בשידור חי לא מנסים לחזור למיקום — אין לאן');
ok(/Math\.max\(resumeFromRef\.current \|\| 0, startTime \|\| 0\)/.test(np),
   'onLoad עדיין מעדיף את המיקום השמור על startTime');
ok(/Math\.max\(progressRef\.current\.position \|\| 0, startTime \|\| 0\)/.test(PS),
   'הנגן המשני נבנה עם המיקום האמיתי ולא עם startTime');
ok(!/const at = vtFix \? vtFix\.at : audioFix \? audioFix\.at : \(isLive \? 0 : startTime\);/.test(PS),
   'החישוב הישן, שחזר להתחלה, לא קיים יותר');

// ── 7. [SERVER_HANDS_BACK_A_DEAD_ROUTE] ‎/fs‎ לא מתקבל מהשרת ────────────
//
// הצופה צילם: ‎הנגן הראשי ויתר ([fs] 3003 ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED)‎
// על MP4 תקין. ‎/vodinfo‎ מחזיר ‎url‎ שמצביע ל-‎/fs‎, ו-‎/fs‎ אינו מנותב
// ב-nginx — הוא מחזיר את דף הבית של האתר. נמדד מול השרת החי:
//
//     GET /fs/-1003936100530/1914            → 200 text/html 3947B
//     GET /vh/-1003936100530/1914/index.m3u8 → 200 application/vnd.apple.mpegurl
//
// כלומר ExoPlayer קיבל HTML, ו-‎/vh‎ — ה-fallback — עבד כל הזמן.
console.log('7. ‎/fs‎ נדחה, ‎/vh‎ מנצח');
{
  const ps = code('src/screens/PlayerScreen.js');
  ok(/function liveRoute\(url\)/.test(ps), 'יש שומר שמסנן מסלולים מתים');
  ok(/\/\\\/fs\\\/\//.test(ps) || /fs\\\//.test(ps),
     'והוא מזהה ‎/fs‎ לפי הנתיב');
  ok(/return liveRoute\(d && d\.url\) \|\| fallback;/.test(ps),
     'resolveFixSrc נופל ל-‎/vh‎ כש-‎d.url‎ הוא ‎/fs‎');
  ok(/if \(d\.native_ok !== false \|\| !liveRoute\(d\.url\)\) return;/.test(ps),
     'ומסלול תיקון הקול לא יוצא לדרך על כתובת מתה');
  ok(/setAudioFix\(\{src: liveRoute\(d\.url\), at\}\)/.test(ps),
     'וגם לא מציב אותה כמקור');
  ok(/setVtFix\(\{src: liveRoute\(d\.url\), at: VT_AT\}\)/.test(ps),
     'אותו דבר במסלול ההמרה');
  ok(/pendingVtRef\.current = liveRoute\(d\.url\)/.test(ps),
     'וגם בכתובת שממתינה בצד');
  // כל שורת קוד שנוגעת ב-d.url חייבת לעבור דרך השומר.
  {
    // ‎d.hls_url||d.url‎ בתוך ה-HTML של נגן הדפדפן הוא ‎d‎ אחר לגמרי —
    // התשובה של ‎/api/refresh-stream‎, לא של ‎/vodinfo‎ — ולכן אינו נבדק.
    const bare = ps.split('\n')
      .filter(l => /\bd\.url\b/.test(l) && !/liveRoute\(/.test(l)
                   && !/hls_url/.test(l));
    ok(bare.length === 0,
       'אין שימוש ב-d.url שעוקף את השומר' +
       (bare.length ? '\n      ' + bare.map(l => l.trim()).join('\n      ') : ''));
  }
  // ההערות מתועדות בקובץ עצמו, ולכן נבדקות על ה-read ולא על code().
  const psRaw = read('src/screens/PlayerScreen.js');
  ok(/SERVER_HANDS_BACK_A_DEAD_ROUTE/.test(psRaw), 'המדידה מתועדת בקוד');
  ok(/200 text\/html  3947B/.test(psRaw), 'עם התשובה שנמדדה בפועל');
  ok(/application\/vnd\.apple\.mpegurl/.test(psRaw),
     'ושל ‎/vh‎, שעבד — כדי שאיש לא "יתקן" את זה בחזרה');
}

// ── 8. [NO_VISIBLE_DROP_TO_ZERO] ────────────────────────────────────────
console.log('8. הסרגל לא נופל ל-0:00 בזמן החלפת מסלול');
ok(/const \[pos, setPos\] = useState\(startTime \|\| 0\)/.test(np),
   'המיקום הראשוני הוא היעד, לא אפס');
ok(/const posRef = useRef\(startTime \|\| 0\)/.test(np), 'וגם ה-ref');
ok(/NO_VISIBLE_DROP_TO_ZERO/.test(np), 'הסיבה מתועדת');

console.log(`\n${fail === 0 ? '✓' : '✗'} קודי שגיאה: ${pass} בדיקות, ${fail} כשלונות`);
process.exit(fail === 0 ? 0 : 1);
