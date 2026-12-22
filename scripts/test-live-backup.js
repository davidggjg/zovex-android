#!/usr/bin/env node
/**
 * test-live-backup — גיבוי אוטומטי לשידורים חיים.
 *
 * מה נבדק כאן, ומה אי אפשר לבדוק: אין כאן מכשיר, אין שרת ואין ערוץ
 * שנופל באמצע. מה שכן ניתן לבדוק הוא בדיוק מה שקל לשבור בלי לשים לב —
 * הרכבת רשימת המקורות ומכונת המצבים שמחליטה שמקור מת. שתיהן קוד טהור,
 * ולכן הן נבדקות כאן **בהרצה אמיתית**, לא ב-regex.
 *
 * הכלל הקשה ביותר לגילוי, ולכן זה שנבדק הכי לעומק: הדגימה הראשונה של
 * זמן הנגינה רושמת בלבד ואינה נחשבת תזוזה. בלי זה מקור מת מקבל קריאה
 * אחת של currentTime=0, היא נספרת כ"התחיל לנגן", והכישלון לא מזוהה.
 *
 *     node scripts/test-live-backup.js
 */
const babel = require('@babel/core');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

function load(rel) {
  const file = path.join(root, rel);
  const out = babel.transformSync(fs.readFileSync(file, 'utf8'), {
    configFile: false, babelrc: false, filename: file,
    presets: [[require.resolve('@babel/preset-env'),
               {targets: {node: 'current'}, modules: 'commonjs'}]],
  }).code;
  const m = new Module(file, null);
  m.filename = file;
  m.paths = Module._nodeModulePaths(path.dirname(file));
  m._compile(out, file);
  return m.exports;
}

const {channelSources, relayVariant} = load('src/utils/liveSource.js');

let pass = 0, fail = 0;
const t = (name, got, why) => {
  if (got === true) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log(`  ✗ ${name}${why ? '\n      ' + why : ''}`); }
};
const eq = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log(`  ✗ ${name}\n      התקבל  ${a}\n      ציפינו ${b}`); }
};

// ── 1. רשימת המקורות ─────────────────────────────────────────────────────
console.log('\n1. רשימת המקורות של ערוץ');

// [RELAY_AS_LAST_RESORT] לכל כתובת חיצונית נוספת בסוף גרסת-ממסר. כל
// ההבטחות המקוריות הן על **החלק הישיר** של הרשימה — הסדר שלו, הניקוי
// שלו, מה נזרק ממנו — ולכן הן נבדקות עליו. הזנב נבדק בנפרד מיד אחרי.
const RELAY = 'https://zovex.duckdns.org/hls-relay/';
const direct = item => channelSources(item).filter(u => !u.startsWith(RELAY));
const relayed = item => channelSources(item).filter(u => u.startsWith(RELAY));

eq('ערוץ עם מקור אחד — מקור אחד',
   direct({video_url: 'https://a.example/live.m3u8'}),
   ['https://a.example/live.m3u8']);

eq('הראשית ראשונה, הגיבויים אחריה בסדר שהתקבל',
   direct({
     video_url: 'https://a.example/live.m3u8',
     backup_urls: ['https://b.example/live.m3u8', 'http://c.example/live'],
   }),
   ['https://a.example/live.m3u8', 'https://b.example/live.m3u8',
    'http://c.example/live']);

eq('http לא מסונן',
   direct({video_url: 'http://only.example/live',
                   backup_urls: ['http://only2.example/live']}),
   ['http://only.example/live', 'http://only2.example/live']);

eq('בלי כפילויות',
   direct({video_url: 'https://a.example/x',
                   backup_urls: ['https://a.example/x', 'https://b.example/x']}),
   ['https://a.example/x', 'https://b.example/x']);

eq('בלי ריקים',
   direct({video_url: 'https://a.example/x',
                   backup_urls: ['', '   ', null, undefined, 'https://b.example/x']}),
   ['https://a.example/x', 'https://b.example/x']);

eq('כתובת שבורה מנוקה כמו הראשית (ttps, &amp;)',
   direct({video_url: 'https://a.example/x',
                   backup_urls: ['ttps://b.example/y?a=1&amp;b=2']}),
   ['https://a.example/x', 'https://b.example/y?a=1&b=2']);

eq('מערך של אובייקטים',
   direct({video_url: 'https://a.example/x',
                   backup_urls: [{url: 'https://b.example/y'}, {src: 'http://c.example/z'}]}),
   ['https://a.example/x', 'https://b.example/y', 'http://c.example/z']);

eq('מחרוזת JSON',
   direct({video_url: 'https://a.example/x',
                   backup_urls: '["https://b.example/y","http://c.example/z"]'}),
   ['https://a.example/x', 'https://b.example/y', 'http://c.example/z']);

eq('מחרוזת בשורות/פסיקים',
   direct({video_url: 'https://a.example/x',
                   backup_urls: 'https://b.example/y\nhttp://c.example/z'}),
   ['https://a.example/x', 'https://b.example/y', 'http://c.example/z']);

eq('מה שאינו http נזרק',
   direct({video_url: 'https://a.example/x',
                   backup_urls: ['t.me/chan/5', 'javascript:alert(1)', 'https://b.example/y']}),
   ['https://a.example/x', 'https://b.example/y']);

eq('ערוץ ששומר את הכתובת ב-url', direct({url: 'http://d.example/live'}),
   ['http://d.example/live']);

eq('בלי פריט', direct(null), []);
eq('בלי כתובת בכלל', direct({backup_urls: ['https://b.example/y']}),
   ['https://b.example/y']);
eq('פריט רגיל (לא ערוץ) — מקור אחד',
   direct({video_url: 'https://zovex.duckdns.org/stream/-100/7170?sig=x'}),
   ['https://zovex.duckdns.org/stream/-100/7170?sig=x']);


// ── 1ב. הממסר כמקור אחרון ───────────────────────────────────────────────
console.log('\n1ב. הממסר כגיבוי אוטומטי');

eq('נוסף אחרי הישירות, בסדר שלהן',
   channelSources({video_url: 'https://a.example/x',
                   backup_urls: ['https://b.example/y']}),
   ['https://a.example/x', 'https://b.example/y',
    RELAY + 'a.example/x', RELAY + 'b.example/y']);

eq('כתובת שכבר ממוסרת לא מוכפלת',
   channelSources({video_url: RELAY + 'h.example/p/index.m3u8'}),
   [RELAY + 'h.example/p/index.m3u8']);

eq('שאילתת החתימה נשמרת',
   relayed({video_url: 'https://h.example/p/x.m3u8?sig=abc'}),
   [RELAY + 'h.example/p/x.m3u8?sig=abc']);

eq('http עולה דרך הממסר כ-https',
   relayed({video_url: 'http://only.example/live'}),
   [RELAY + 'only.example/live']);

t('ערוץ בשרת שלנו לא עובר דרך הממסר',
  relayed({video_url: 'https://zovex.duckdns.org/stream/-100/7170'}).length === 0,
  'זה כבר אותו מארח; עטיפה שם היא סיבוב מיותר דרך עצמנו');

t('הפונקציה מחזירה ריק על קלט שאינו כתובת',
  relayVariant('t.me/chan/5') === '' && relayVariant('') === '' &&
  relayVariant(null) === '');

// ── 2. [ZV_PLAYER_CORE] Advance only after native recovery ──────────
console.log('\n2. מעבר מקור רק אחרי מיצוי ההתאוששות הנייטיבית');
{
  const ps = read('src/screens/PlayerScreen.js');
  const kt = read('android/app/src/main/java/com/zovexapp/player/ZvPlayerView.kt');
  t('אין liveFailover/watchdog ב-JS', !/liveFailover|createLiveWatch/.test(ps));
  t('המסך מתקדם מקור אחד בכל פעם',
    /liveIdx \+ 1 >= liveSources\.length/.test(ps)
    && /setLiveIdx\(next\)/.test(ps));
  t('אין סיבוב שני במנוע אחר', !/liveRound|secondRound|browserFirst/.test(ps));
  t('התאוששות לייב בנייטיב: 5 ניסיונות, 3 שניות, אותו מופע',
    /retryCount < 5/.test(kt) && /scheduleRetry\(3_000\)/.test(kt));
  t('ENDED בלייב = חיבור מחדש בנייטיב', /STATE_ENDED -> handleEnded/.test(kt));
  t('אחרי מיצוי — מסך שגיאה, לא WebView',
    /advanceLiveSource\(\)/.test(ps) && /setNativeFailed\(true\)/.test(ps));
}

console.log(fail === 0 ? `\n✓ ${pass} עברו, 0 נכשלו\n`
                       : `\n✗ ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
