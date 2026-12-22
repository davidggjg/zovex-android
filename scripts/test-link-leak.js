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

// [ZV_PLAYER_CORE] One srcTag implementation (JS); no HTML copy.
ok(!/function srcTag\(u\)/.test(read('src/screens/PlayerScreen.js')),
   'אין srcTag בדף HTML — אין מנוע WebView');

console.log('2. שום מסך לא מציג כתובת');
const psc = code('src/screens/PlayerScreen.js');
ok(/srcTag\(src\)/.test(psc), 'מסך השגיאה משתמש בטביעת אצבע');
ok(/return scrubUrls\(\[where/.test(psc), 'errBrief מנקה כתובות מהודעת המנוע');
for (const f of ['src/components/NativePlayer.js', 'src/components/TvNativePlayer.js']) {
  const c = code(f);
  ok(!/String\(src\s*\|\|\s*''\)\.slice\(0,\s*120\)/.test(c),
     `${path.basename(f)}: חלונית האבחון לא מציגה את הכתובת`);
  ok(/srcTag\(src\)/.test(c), `${path.basename(f)}: משתמש בטביעת אצבע`);
}
ok(/scrubUrls\(x\.errorString/.test(code('src/components/TvNativePlayer.js')),
   'TvNativePlayer מנקה את errorString');

// ── 3. [ZV_PLAYER_CORE] Recovery order in native ────────────────────
console.log('3. סדר ההתאוששות בנייטיב');
{
  const kt = read('android/app/src/main/java/com/zovexapp/player/ZvPlayerView.kt');
  const np = code('src/components/NativePlayer.js');
  ok(!/isTransient|ioRetries/.test(np), 'אין ניסיונות JS כפולים');
  ok(/isTransientError/.test(kt), 'סיווג חולף בנייטיב');
  ok(/status in 400\.\.499/.test(kt), '404 לא מנוסה שוב, 408/429 כן');
  ok(/FLAG_ALLOW_NON_IDR_KEYFRAMES/.test(kt) && /FLAG_DETECT_ACCESS_UNITS/.test(kt),
     'דגלי TS בקוד, לא בטלאי CI');
  ok(/<url>/.test(kt), 'כתובות מנוקות מהשגיאה בנייטיב');
  ok(/variantSuspect/.test(np), 'החלפת סוג זרם רק על שגיאת ניתוח/לפני מוכנות');
}

console.log(`\n${pass} עברו, ${fail} נכשלו`);
process.exit(fail ? 1 : 0);
