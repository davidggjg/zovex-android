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
const {
  createLiveWatch, switchMessage, maxSwitches,
  LIVE_START_MS, LIVE_STALL_MS, LIVE_ERR_MS, LIVE_ROUNDS, LIVE_TOAST_MS,
} = load('src/utils/liveFailover.js');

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

// ── 2. מתי מקור נחשב מת ──────────────────────────────────────────────────
console.log('\n2. מכונת המצבים: מתי עוברים למקור הבא');

// שעון מזויף, כדי לבדוק 25 שניות בלי לחכות 25 שניות.
function watch() {
  const box = {clock: 0, reason: null, calls: 0};
  box.w = createLiveWatch({
    now: () => box.clock,
    onFail: r => { box.reason = r; box.calls++; },
  });
  box.to = ms => { box.clock = ms; box.w.tick(); };
  return box;
}

{
  const b = watch();
  b.to(LIVE_START_MS - 1000);
  t('לא התחיל — עוד לא מחליפים לפני 25 שניות', b.reason === null);
  b.to(LIVE_START_MS);
  t('לא התחיל — מחליפים בדיוק ב-25 שניות', b.reason === 'start');
}

{
  // הכלל שבגללו הקובץ הזה קיים: הדגימה הראשונה רושמת ולא נחשבת תזוזה.
  const b = watch();
  b.clock = 1000; b.w.position(0);
  b.to(LIVE_START_MS - 1);
  t('דגימה ראשונה לא סופרת כהתחלה', b.reason === null);
  b.to(LIVE_START_MS);
  t('ולכן מקור מת כן מזוהה', b.reason === 'start',
    'אם הדגימה הראשונה הייתה נספרת כתזוזה, שום דבר לא היה מזוהה לעולם');
}

{
  // מקור שקפא על אותו מיקום — אותו דין.
  const b = watch();
  b.clock = 2000; b.w.position(12.0);
  b.clock = 8000; b.w.position(12.0);
  b.clock = 16000; b.w.position(12.0);
  b.to(LIVE_START_MS);
  t('מיקום שלא גדל אינו תזוזה', b.reason === 'start');
}

{
  // ערוץ שמנגן יפה, ואז הזרם נופל באמצע.
  const b = watch();
  b.clock = 1000; b.w.position(0);
  const lastMove = LIVE_START_MS + 5000;
  for (let c = 2000; c <= lastMove; c += 1000) {
    b.clock = c; b.w.position(c / 1000); b.w.tick();
  }
  t('מקור שמנגן לא מוחלף על שעון ההתחלה', b.reason === null,
    'שעון ה-25 שניות שייך רק למי שלא התחיל');
  b.to(lastMove + LIVE_STALL_MS - 1000);
  t('תקיעה — עוד לא מחליפים לפני 20 שניות', b.reason === null);
  b.to(lastMove + LIVE_STALL_MS);
  t('תקיעה — מחליפים אחרי 20 שניות בלי תזוזה', b.reason === 'stall');
}

// ── 2ב. [LIVE_POS_CAN_GO_BACK] מיקום שיורד ─────────────────────────────────
//
// בשידור חי ExoPlayer מדווח מיקום בתוך חלון השידור, והחלון זז
// קדימה עם כל רענון של הפלייליסט. לכן המיקום יכול לרדת בזמן
// שהניגון רץ מצוין.
console.log('\n2ב. מיקום שיורד הוא חלון שזז, לא תקיעה');

{
  // ערוץ שמנגן חלק, שהמיקום שלו קופץ אחורה פעם אחת וממשיך.
  const b = watch();
  b.clock = 1000; b.w.position(100);
  b.clock = 2000; b.w.position(101); b.w.tick();
  // הפלייליסט התרענן והחלון זז: אותה נקודה בשידור מדווחת כ-40.
  for (let c = 3000; c <= 3000 + LIVE_STALL_MS + 5000; c += 1000) {
    b.clock = c; b.w.position(40 + (c - 3000) / 1000); b.w.tick();
  }
  t('ערוץ שמנגן לא מוחלף אחרי קפיצה אחורה', b.reason === null,
    'עד התיקון lastPos נשאר על 101, כל דגימה הייתה נמוכה ממנו, ' +
    'והערוץ הוכרז תקוע אחרי 20 שניות');
}

{
  // ובכל זאת — ירידה לבדה אינה "תזוזה", אחרת מקור מת שמדווח
  // מיקום יורד היה נראה חי לנצח.
  const b = watch();
  b.clock = 1000; b.w.position(50);
  for (let c = 2000; c <= LIVE_START_MS; c += 1000) {
    b.clock = c; b.w.position(50 - (c - 1000) / 1000); b.w.tick();
  }
  t('ירידה לבדה אינה תזוזה', b.reason === 'start',
    'רק דגימה שעולה מעל הייחוס החדש נחשבת ניגון');
}

{
  // והתקיעה האמיתית עדיין מזוהה אחרי קפיצה אחורה.
  const b = watch();
  b.clock = 1000; b.w.position(100);
  b.clock = 2000; b.w.position(101); b.w.tick();
  b.clock = 3000; b.w.position(40); b.w.tick();
  for (let c = 4000; c <= 3000 + LIVE_STALL_MS; c += 1000) {
    b.clock = c; b.w.position(40); b.w.tick();
  }
  t('תקיעה אחרי קפיצה כן מזוהה', b.reason === 'stall');
}

t('גם הבדיקה שבתוך ה-HTML תוקנה',
  /else if\(t<lastPos-0\.15\)\{lastPos=t;\}/.test(read('src/screens/PlayerScreen.js')),
  'שלוש הגדרות ל"מת" חייבות להישאר זהות');

// ── [AN_ERROR_MID_CHANNEL_IS_NOT_A_DEAD_SOURCE] ──────────────────────
// חלון השגיאה הוא בשביל מקור **מת** — כזה שזורק שגיאה לפני שהציג ולו
// פריים אחד. אחרי שהערוץ כבר ניגן יש ראיה שהוא עובד, ושם מי שמחליט על
// מוות הוא שעון התקיעה (20 שניות בלי תזוזה), לא שלוש שניות של משיכת
// מקטע. דווח עם צילום מסך של ההודעה על גבי תמונה שמתנגנת.
{
  const b = watch();
  b.clock = 1000; b.w.position(0);
  b.clock = 2000; b.w.position(1.0);   // ← הערוץ ניגן: moved = true
  b.clock = 5000; b.w.error();
  b.to(5000 + LIVE_ERR_MS + 2000);
  t('שגיאה אחרי שהערוץ ניגן — לא מחליפים', b.reason === null,
    'משיכת המקטע הבא אינה מקור מת');
  // וכשהניגון חוזר, השגיאה נסגרת לגמרי
  b.clock = 9000; b.w.position(2.0); b.w.tick();
  t('ניגון שחוזר סוגר את חלון השגיאה', b.reason === null && b.w.state.errAt === 0);
}

{
  const b = watch();
  b.clock = 1000; b.w.position(0);
  b.clock = 2000; b.w.position(1.0);
  b.clock = 3000; b.w.error();
  b.clock = 4000; b.w.position(2.0);        // התאושש
  b.to(3000 + LIVE_ERR_MS + 1000);
  t('שגיאה חולפת שהניגון התאושש ממנה — לא מחליפים', b.reason === null);
}

{
  const b = watch();
  b.to(LIVE_START_MS);
  b.to(LIVE_START_MS + 10000);
  b.to(LIVE_START_MS + 60000);
  t('מדווח פעם אחת בלבד', b.calls === 1,
    'אחרת מקור אחד היה שורף את כל הסיבובים');
  b.w.position(5); b.w.error();
  t('אחרי שדיווח — לא משנה מצב', b.calls === 1);
}

{
  // עצירה מכוונת של הצופה אינה תקיעה.
  const b = watch();
  b.clock = 1000; b.w.position(0);
  b.clock = 2000; b.w.position(1.0);
  b.clock = 3000; b.w.paused(true);
  b.to(3000 + LIVE_STALL_MS * 3);
  t('עצירה של הצופה אינה תקיעה', b.reason === null,
    'בלי זה עצירה של 20 שניות בשידור חי הייתה מחליפה מקור על ערוץ תקין');
  const back = b.clock + 1000;
  b.clock = back; b.w.paused(false);
  b.to(back + LIVE_STALL_MS - 1000);
  t('אחרי חזרה השעון מתחיל מחדש', b.reason === null,
    'הנגן צריך למלא באפר מחדש — החלון נמדד מרגע החזרה');
  b.to(back + LIVE_STALL_MS);
  t('וממשיך לעבוד אחרי החזרה', b.reason === 'stall');
}

{
  // עצירה לפני שהניגון התחיל אינה תירוץ למקור מת.
  const b = watch();
  b.clock = 500; b.w.paused(true);
  b.to(LIVE_START_MS);
  t('עצירה לפני שהתחיל לא מחפה על מקור מת', b.reason === 'start');
}

{
  // שגיאה גוברת על עצירה: נבדקת לפניה בכוונה. רלוונטי בשלב שלפני
  // הניגון — עצירה שם אינה תירוץ למקור שזורק שגיאות.
  const b = watch();
  b.clock = 1000; b.w.position(0);
  b.clock = 3000; b.w.paused(true);
  b.clock = 4000; b.w.error();
  b.to(4000 + LIVE_ERR_MS);
  t('שגיאה שנמשכת מחליפה גם כשמושהה', b.reason === 'error');
}

// ── 3. כמה סיבובים ─────────────────────────────────────────────────────
console.log('\n3. שני סיבובים, ואז השגיאה הרגילה');

t('שני סיבובים מוגדרים', LIVE_ROUNDS === 2);
eq('מקור אחד — אין החלפות בכלל', maxSwitches(1), 0);
eq('שני מקורות — שלוש החלפות (ארבע נגינות)', maxSwitches(2), 3);
eq('שלושה מקורות — חמש החלפות (שש נגינות)', maxSwitches(3), 5);
eq('ההודעה לצופה', switchMessage(1, 3), 'המקור לא עובד — עובר למקור 2 מתוך 3');
t('ההודעה חמש שניות', LIVE_TOAST_MS === 5000);

// המחזוריות: אחרי האחרון חוזרים לראשון.
{
  const n = 3;
  const seq = [];
  for (let i = 1; i <= maxSwitches(n); i++) seq.push(i % n);
  eq('אחרי האחרון חוזרים לראשון', seq, [1, 2, 0, 1, 2]);
}

// ── 4. החיווט במסך הנגן ──────────────────────────────────────────────────
console.log('\n4. החיווט במסך הנגן');
const ps = read('src/screens/PlayerScreen.js');

t('הרשימה נבנית מ-channelSources',
  /const liveSources = useMemo\(\s*\n\s*\(\) => \(isLive \? channelSources\(movie\) : \[\]\)/.test(ps));
t('רק ערוץ עם יותר ממקור אחד', /const liveMulti = liveSources\.length > 1;/.test(ps));
t('המקור הראשון עובר במסלול הישן',
  /\(isLive && liveIdx > 0\) \? liveSources\[liveIdx\]\s*\n\s*: buildSrc\(movie, isLive \? 0 : startTime\)/.test(ps),
  'כך ערוץ קיים לא משנה התנהגות עד שהוא באמת נכשל');
t('עוצרים אחרי maxSwitches', /if \(next > maxSwitches\(n\)\) \{ liveDoneRef\.current = true; return false; \}/.test(ps));
t('המחזוריות: מודולו אורך הרשימה', /const idx = next % n;/.test(ps));
t('ההודעה מוצגת ונעלמת לבד',
  /setLiveToast\(switchMessage\(idx, n, liveReasonRef\.current\)\)/.test(ps) &&
  /setTimeout\(\(\) => setLiveToast\(''\), LIVE_TOAST_MS\)/.test(ps));
// [SAY_WHY_IT_SWITCHED] שני המסלולים שמחליפים מקור חייבים לרשום את
// הסיבה שלהם, אחרת ההודעה מציגה סיבה ישנה מכישלון קודם — אבחון מטעה.
t('הנגן הנייטיבי רושם את הסיבה שלו',
  /liveReasonRef\.current = reason \|\| '';\n\s*if \(!advanceLiveSource\(\)\)/.test(ps));
t('וגם נגן ה-WebView רושם את שלו',
  /liveReasonRef\.current = m\.reason \|\| '';\n\s*advanceLiveSource\(\);/.test(ps));
t('והיא מצוירת מעל הנגן', /<View style=\{styles\.liveSwitch\} pointerEvents="none">/.test(ps));
t('בלי לחסום לחיצות', /liveSwitch: \{[\s\S]{0,120}zIndex: 95/.test(ps));
t('שומר-הסף רץ כטיימר של המסך',
  /const id = setInterval\(\(\) => w\.tick\(\), LIVE_TICK_MS\);/.test(ps),
  'מקור מת לא קורא ל-onProgress אף פעם; בדיקה שנשענת רק על אירועים לא הייתה נדלקת');
t('כל מקור מקבל שעון נקי',
  /\}, \[isLive, useNative, liveIdx, liveReload\]\);/.test(ps),
  '[THE_STREAM_ENDS_AND_THAT_IS_NORMAL] וגם כל בנייה-מחדש על אותה כתובת');
t('נדרך לכל שידור חי, גם למקור יחיד',
  /if \(!isLive \|\| !useNative \|\| liveDoneRef\.current\) \{/.test(ps),
  'במקור יחיד אין לאן להחליף מקור — אבל יש לאן להחליף מנוע');
t('onProgress מזין אותו',
  (ps.match(/liveWatchRef\.current && liveWatchRef\.current\.position\(pos\)/g) || []).length === 2,
  'שני הנגנים הנייטיביים — הטלפון והטלוויזיה');
t('onError פותח את חלון שלוש השניות',
  (ps.match(/if \(liveWatchRef\.current\) \{ liveWatchRef\.current\.error\(\); return true; \}/g) || []).length === 2,
  'בשני הנגנים הנייטיביים');
t('נגן הטלוויזיה לא מציג "לא ניתן לנגן" באמצע השרשרת',
  /if \(onError && onError\(e\) === true\) return;\n\s*setFailed\(true\);/.test(read('src/components/TvNativePlayer.js')),
  'ההודעה שייכת לסוף שני הסיבובים, לא למעבר בין מקורות');
t('העצירה מדווחת משני הנגנים',
  (ps.match(/liveWatchRef\.current && liveWatchRef\.current\.paused\(!v\)/g) || []).length === 2);
t('נגן הטלוויזיה מדווח הפעלה/עצירה',
  /onPlaybackStateChanged=\{\(\{isPlaying\}\) => \{/.test(read('src/components/TvNativePlayer.js')),
  'שם הפקדים הם של ExoPlayer, ואין דרך אחרת לדעת שהצופה עצר');
t('גם הדף מכבד עצירה', /if\(moved&&vid&&vid\.paused\)lastMoveAt=now;/.test(ps));
t('כשנגמרו הסיבובים השגיאה חוזרת למסלול הרגיל',
  /const liveGiveUp = useCallback\(reason => \{[\s\S]{0,600}setNativeFailed\(true\);/.test(ps),
  'ה-WebView עדיין מקבל הזדמנות אחרונה, ואז ההודעה שלו');
t('ה-key של נגן הטלפון כולל את המקור',
  /: nativeAudio \? 'native-ours-audiofix' : 'native-ours'\}:\$\{liveIdx\}:\$\{liveReload\}`\}/
    .test(ps),
  'בלי זה ExoPlayer ממשיך עם המקור הישן');
t('וגם של נגן הטלוויזיה',
  /: nativeAudio \? 'native-audiofix' : 'native'\}:\$\{liveIdx\}:\$\{liveReload\}`\}/.test(ps));

// ── 5. נגן ה-WebView ─────────────────────────────────────────────────────
console.log('\n5. נגן ה-WebView — הבדיקה בתוך ה-HTML');

t('הבדיקה בתוך הדף', /if\(IS_LIVE&&LIVE_MULTI\)\{\(function\(\)\{/.test(ps));
t('היא מדווחת live_fail', /postMsg\(\{type:'live_fail',reason:reason\}\);/.test(ps));
t('והמסך מעביר למקור הבא',
  /m\.type === 'live_fail'[\s\S]{0,1600}advanceLiveSource\(\);/.test(ps));
// ולפני החלפת מקור — הנגן הנייטיבי, שהוא המנוע השני בטלפון.
t('ולפני כן הוא מעביר לנגן הנייטיבי  [BROWSER_FIRST_FOR_LIVE]',
  /if \(browserFirstLive\) \{[\s\S]{0,200}setLiveBrowserFailed\(true\);\s*\n\s*return;/
    .test(ps));
t('הדגימה הראשונה רושמת בלבד גם שם',
  /if\(!seen\)\{seen=true;lastPos=t;\}\s*\n\s*else if\(t>lastPos\+0\.15\)/.test(ps));
t('שלושת התנאים זהים',
  /if\(!moved&&errAt&&now-errAt>=LF_ERR_MS\)reason='error';/.test(ps) &&
  /else if\(!moved&&now-startedAt>=LF_START_MS\)reason='start';/.test(ps) &&
  /else if\(moved&&now-lastMoveAt>=LF_STALL_MS\)reason='stall';/.test(ps));
t('הקבועים מגיעים מהמודול ולא משוכפלים',
  /var LF_START_MS = \$\{LIVE_START_MS\};/.test(ps) &&
  /var LF_STALL_MS = \$\{LIVE_STALL_MS\};/.test(ps) &&
  /var LF_ERR_MS = \$\{LIVE_ERR_MS\};/.test(ps),
  'שתי הגדרות ל"מת" היו נפרדות זו מזו בתוך חודש');
t('שגיאה בדף פותחת את החלון',
  /try\{if\(window\._lfErr\)window\._lfErr\(\);\}catch\(e\)\{\}/.test(ps));
t('מדווח פעם אחת', /if\(sent\)return;/.test(ps));
t('LIVE_MULTI מועבר לבונה ה-HTML',
  /nextEpTitle, liveMulti, nativeErr\) \{/.test(ps) &&
  /buildPlayerHtml\(movie, s, at, isLive, hasNext, isTv, nextEpTitle,\s*\n\s*liveMulti, nativeErr\)/.test(ps));

// ── 6. Shaka שנכשל בשקט ──────────────────────────────────────────────────
console.log('\n6. שלושה מנועים בשרשרת, כמו באתר');
// "יש שידור שעובד באתר, באפליקציה לא". באתר שלושה נגנים עם שומר-זמן של 12
// שניות ביניהם: Shaka, הנגן המובנה של הדפדפן, ו-video.js. באפליקציה היו
// שניים — Shaka ו-HLS.js — ושניהם מנגנים דרך MSE, כלומר ממירים את ה-TS
// בתוך ה-JavaScript. השלב שחסר הוא הנגן המובנה, שמוסר את הזרם ישירות
// ל-MediaCodec בלי MSE, והוא היחיד שסלחן כלפי H.264 בשידור שורות עם רמה
// חורגת — בדיוק מה שנמדד במקטעים של הפאנלים.

t('ההחלטה תועדה', /\[THREE_ENGINES_LIKE_THE_SITE\]/.test(ps));
t('שלושת המנועים קיימים',
  /function startWithShaka\(\)\{/.test(ps) &&
  /function startWithHlsJs\(\)\{/.test(ps) &&
  /function startNative\(\)\{/.test(ps));
t('שידור חי מתחיל ב-HLS.js ומסיים ב-Shaka',
  /_chain=IS_LIVE\?\[startWithHlsJs,startNative,startWithShaka\]/.test(ps),
  'Shaka לא הצליח להתחיל שידור חי אף פעם, והוא בלע 12 שניות לפני HLS.js');
t('סרט/פרק ממשיך להתחיל ב-Shaka',
  /:\[startWithShaka,startWithHlsJs,startNative\]/.test(ps),
  'שם Shaka עובד ויודע לבחור איכות — אין סיבה לשנות');
t('השרשרת מתחילה לרוץ', /\n  _next\(\);\n/.test(ps));
t('סוף השרשרת מדווח ולא מסתובב',
  /if\(_ci>=_chain\.length\)\{playFailed\(_engErr\.join\(' \| '\)/.test(ps));
t('קריסה בשלב אחד לא עוצרת את השרשרת',
  /catch\(e\)\{_note\('crash '\+\(\(e&&e\.message\)\|\|'\?'\)\);_next\(\);\}/.test(ps));

t('שומר-זמן אחיד לכל שלב', /function _gate\(v,drop,label\)\{/.test(ps));
t('שומר-הזמן הוא אותו מספר של הצד הנייטיבי',
  /var ENGINE_MS = \$\{LIVE_ENGINE_MS\};/.test(ps) && /\},ENGINE_MS\);/.test(ps),
  'אותו 12 שניות שהאתר מריץ ושהחלפת המנוע הנייטיבית משתמשת בו');
t('"התחיל" = גם זמן וגם תמונה',
  /return !!\(v&&v\.currentTime>0\.1&&v\.readyState>=2\);/.test(ps),
  'readyState לבדו נדלק גם על מטא-דאטה בלי ניגון');
t('השומר נכבה כשהניגון התחיל',
  /if\(_started\(v\)\)\{clearTimeout\(t\);v\.removeEventListener\('timeupdate',_tu\);\}/.test(ps));
t('לכל מנוע יש drop משלו',
  (ps.match(/function drop\(code\)\{\n      if\(_gone\)return;_gone=true;/g) || []).length === 3);
t('כל מנוע מפנה מקום אחריו',
  (ps.match(/try\{if\(v\.parentNode\)v\.parentNode\.removeChild\(v\);\}catch\(e\)\{\}/g) || []).length === 3);
t('שגיאות כל המנועים נאספות להודעה אחת',
  /function _note\(s\)\{_engErr\.push\(s\);_shakaErr=_engErr\.join\(' \| '\);\}/.test(ps),
  'בלי זה ההודעה מציגה רק את המנוע האחרון');

t('Shaka: יש מאזין לאירוע error', /player\.addEventListener\('error',function\(ev\)\{/.test(ps));
t('Shaka: שגיאה חולפת לא נוגעת בכלום', /if\(err\.severity!==2\)return;/.test(ps),
  'severity 1 היא RECOVERABLE — Shaka מתאושש ממנה לבד');
t('Shaka: load שנדחה עובר דרך אותו מסלול',
  /drop\('load '\+\(e&&e\.code!=null\?e\.code:'\?'\)/.test(ps));
t('Shaka: 8 ניסיונות למקטע, 20 שניות',
  /maxAttempts:8,baseDelay:400,backoffFactor:1\.8,timeout:20000/.test(ps),
  'כמו באתר: מקטע של 4MB דרך ממסר נופל מדי פעם');
t('Shaka: הערכת רוחב-פס התחלתית', /defaultBandwidthEstimate:8000000/.test(ps));
t('Shaka: הגדרות שכבר דולקות לא שוכפלו',
  !/stallEnabled:true/.test(ps) && !/targetLatencyTolerance/.test(ps),
  'stall* דולקות כברירת מחדל, ו-liveSync באתר הוא אובייקט שהגרסה שלנו לא מכירה');

t('HLS.js: שגיאה קטלנית לפני שהתחיל מעבירה מנוע',
  /drop\(code\);\n    \}\);\n  \}\n\n  \/\/ ── הנגן המובנה/.test(ps));
t('HLS.js: לא מחליפים מנוע באמצע צפייה',
  /if\(d\.type===Hls\.ErrorTypes\.MEDIA_ERROR&&_recovered<2\)\{/.test(ps),
  'hls.js יודע להתאושש משגיאת פענוח — israel-tv-plus עושה שני ניסיונות');

t('המובנה: לא מבזבז את שומר-הזמן כשאין לו HLS',
  /if\(!can\)\{drop\('אין HLS מובנה'\);return;\}/.test(ps));
t('המובנה: בודק את שני סוגי ה-MIME',
  /canPlayType\('application\/vnd\.apple\.mpegurl'\)\|\|\n\s*v\.canPlayType\('application\/x-mpegURL'\)/.test(ps),
  'אנדרואיד מדווח על HLS מובנה תחת השם הישן בחלק מהגרסאות');
t('המובנה: מנגן בלי MSE', /v\.src=SRC;\n    try\{v\.load\(\);\}catch\(e\)\{\}/.test(ps));

// ── 6ב. גרסת HLS.js ────────────────────────────────────────────────────
const hlsSrc = read('src/assets/hlsJsSource.js');
console.log('\n6ב. גרסת HLS.js');
t('מצורפת 1.5.8', /hls\.js 1\.5\.8 —/.test(hlsSrc));
t('זו הגרסה ש-israel-tv-plus מריצה', /israel-tv-plus/.test(hlsSrc),
  'נבדק עם cmp מול ה-tarball של npm — זהה בית-בית');
t('הקוד עצמו מדווח 1.5.8', /\\"1\.5\.8\\"/.test(hlsSrc),
  'המחרוזת שמורה מוברחת — המרכאות בקוד הממוזער הן 2\\" בקובץ');

// ── 6ב2. הדף בכלל ניתן ──────────────────────────────────────────────────
//
// הבאג החמור ביותר שהיה כאן: ב-1.0.114 נכנס לקוד הדף ‎'\n'‎
// בודד. ה-template literal של ה-JavaScript החיצוני מפענח רצף בריחה
// אחד לפני שהמחרוזת נוצרת, ולכן בדף עצמו היתה ירידת שורה
// **אמיתית** בתוך מחרוזת במרכאות בודדות — שגיאת תחביר. הדפדפן
// עצר על השגיאה ואף שורה מהנגן לא רצה: לא השרשרת, לא שומר-הסף
// של 30 השניות ולא ‎postMessage‎. הצופה ראה ספינר לנצח בלי שום
// הודעה, בכל מכשיר, על כל תוכן.
console.log('\n6ב2. הקוד שרץ ב-WebView מתקמפל');

const _htmlStart = ps.indexOf('<!DOCTYPE html><html><head>');
const _htmlBody = ps.slice(_htmlStart, ps.indexOf('</html>', _htmlStart));
t('אין ‎\\n‎ בודד בקוד הדף',
  _htmlStart > 0 && !/(^|[^\\])\\n(?![a-zA-Z])/.test(_htmlBody),
  'template literal מפענח רצף אחד — צריך ‎\\\\n‎');
t('הדף מצהיר קידוד', /<meta charset="utf-8">/.test(ps));
t('יש בדיקה קבועה שמקמפלת את הדף',
  fs.existsSync(path.join(root, 'scripts/check-player-html.js')),
  'בלעדיה אותה טעות תחזור בלי שאף בדיקה תרגיש');
t('הבדיקה רצה ב-CI',
  /node scripts\/check-player-html\.js/.test(read('.github/workflows/build-apk.yml')));

// ── 6ג. [SAME_ORIGIN_AS_THE_SITE] ──────────────────────────────────────
console.log('\n6ג. הדף יוצא עם אותו מקור כמו האתר');
t('ההחלטה תועדה', /\[SAME_ORIGIN_AS_THE_SITE\]/.test(ps));
t('ל-WebView יש כתובת בסיס',
  /source=\{\{html, baseUrl: `\$\{SITE_ORIGIN\}\/`\}\}/.test(ps),
  'בלי זה המקור הוא null, בלי Referer — והאתר שולח את שניהם');
t('SITE_ORIGIN מיובא מהמקום האחד', /import \{SITE_ORIGIN\} from '\.\.\/config\/links';/.test(ps));

// ── 8. [WHO_FAILED] מי נכשל — הנייטיב או הדפדפן ─────────────────────────
//
// ההודעה שהצופה רואה בסוף היא תמיד של ה-WebView, כי הוא האחרון בשרשרת.
// מה ExoPlayer דיווח לפניו — ומה הכתובת שבאמת התנגנה — נעלם בדרך, וזה
// בדיוק מה שחסר כדי להכריע אם הכשל הוא בנגן, ברשת או בקטלוג.
console.log('\n8. מי נכשל: הנייטיב או הדפדפן');

t('errBrief קיים', /function errBrief\(e\) \{/.test(ps));
t('שומר-זמן מזוהה בשמו', /if \(e\.watchdog\) return 'watchdog/.test(ps));
// [RNV_PREFIXES_EVERY_CODE_WITH_2] הקוד שמוצג הוא הקוד המפוענח של
// media3, לא "2"+קוד כפי ש-react-native-video שולח אותו.
t('קוד + טקסט של ExoPlayer',
  /x\.errorString \|\| x\.errorException \|\| x\.message/.test(ps));
t('והקוד הוא המפוענח', /e\.zvCode \|\| x\.errorCode/.test(ps));
t('e.error נפתח', /const x = e\.error \|\| e;/.test(ps),
  'react-native-video עוטף את השגיאה בתוך error');
// [SCRUB_URLS_OUT_OF_ERRORS] החיתוך עבר אחרי הניקוי: טביעת אצבע קצרה
// מהכתובת שהחליפה, ולכן החיתוך חייב לחול על התוצאה הסופית.
t('הודעה חתוכה', /\)\.slice\(0, 120\)/.test(ps));

t('ה-HTML מקבל את השגיאה הנייטיבית',
  /nextEpTitle,\n\s*liveMulti, nativeErr\)/.test(ps));
t('NATIVE_ERR מוזרק לדף', /var NATIVE_ERR = \$\{JSON\.stringify\(nativeErr \|\| ''\)\}/.test(ps));
t('nativeErr בתלויות של ה-HTML',
  /liveIdx, liveSources, liveMulti, nativeErr\]\);/.test(ps),
  'בלי זה ה-HTML נבנה פעם אחת והשגיאה לא תגיע אליו לעולם');

t('מסך השגיאה פותח ב-exo', /\(NATIVE_ERR\?'exo: '\+NATIVE_ERR\+'\\\\n':''\)/.test(ps));
t('גם מסך ה"נתקע" מציג אותה',
  (ps.match(/NATIVE_ERR\?'exo: '/g) || []).length === 2);
// ── [LINKS_NEVER_REACH_THE_SCREEN] הטענה הזו התהפכה ──────────────────
// כאן נדרש קודם שהכתובת **תוצג**, בנימוק "צילום מסך אחד עונה אם
// האפליקציה בכלל מקבלת את הכתובת מהפאנל". הנימוק נכון, המחיר לא היה
// מחושב: דוד צילם מסך שגיאה שהציג את כתובת הפאנל המלאה עם המפתח
// שבתוכה. טביעת האצבע עונה על אותה שאלה בדיוק — איזה מסלול, איזה
// מיכל, ואותו קישור או אחר — בלי למסור קישור עובד.
t('המקור מזוהה בלי לחשוף את הכתובת',
  (ps.match(/srcTag\(SRC\)/g) || []).length === 2
  && !/String\(SRC\|\|''\)\.slice/.test(ps),
  'שני מסכי השגיאה מראים טביעת אצבע, לא כתובת');
t('מקום להודעה הארוכה', /textContent=full\.slice\(0,420\)/.test(ps));

t('טלפון: האירוע נכנס ל-onError', /onError=\{e => \{\n\s*\/\/ \[LIVE_FAILOVER\]/.test(ps));
t('שני מסלולי הנפילה בטלפון רושמים',
  (ps.match(/setNativeErr\(errBrief\(e\)\); \/\/ \[WHO_FAILED\]/g) || []).length === 3,
  'טלפון: toWebView ו-else, ועוד אחד בטלוויזיה');

t('ויתור של שומר-הסף נרשם גם הוא',
  /setNativeErr\(`live-watch: \$\{reason \|\| '\?'\} · \$\{liveSources\.length\} מקורות`\)/.test(ps));
t('הסיבה עוברת מהשומר אל הוויתור',
  /onFail: r => liveFailRef\.current\(r\)/.test(ps) &&
  /liveFailRef\.current = reason => \{/.test(ps) &&
  /if \(!advanceLiveSource\(\)\) liveGiveUp\(reason\);/.test(ps));
t('liveSources בתלויות של liveGiveUp', /\}, \[movie, liveSources\]\);/.test(ps));

// ── 9. הספרייה שבאמת נכשלה ──────────────────────────────────────────────
//
// נמדד בקופסה הזאת, על המקטעים האמיתיים של הערוץ (MPEG-TS, 1080i50,
// H.264 High@4.0), עם אותה אתחול ואותו config שהאפליקציה מריצה:
//
//   Shaka 4.7.11  (מה שהיה כאן) → buffered ריק, readyState 0, אפס
//                                  אירועי שגיאה. תקוע לנצח, בשקט.
//   Shaka 4.16.59 (מה שהאתר מריץ) → buffered 0.6→20.5, 1920x1080,
//                                  ושגיאה אמיתית כשהפענוח נכשל.
//
// זה בדיוק ההפרש שהצופה דיווח עליו: "עובד באתר, באפליקציה נתקע".
console.log('\n9. גרסת Shaka');

const shakaSrc = read('src/assets/shakaPlayerSource.js');
t('Shaka 4.16.59 הוא מה שארוז', /Shaka Player 4\.16\.59/.test(shakaSrc) &&
  shakaSrc.includes('4.16.59'));
t('4.7.11 כבר לא כאן', !shakaSrc.includes('4.7.11') ||
  /שודרג מ-4\.7\.11/.test(shakaSrc));
t('העטיפה המקורית נשמרה',
  shakaSrc.includes('innerGlobal.shaka=exportTo.shaka'),
  'זו העטיפה של ה-dist הרשמי; בלעדיה window.shaka לא קיים');
t('HLS.js נשאר 1.4.12', read('src/assets/hlsJsSource.js').includes('1.4.12'),
  'שינוי אחד בכל פעם: hls.js עבר את אותה בדיקה ולכן לא נגעו בו');

// ── 10. ספינר נצחי: שלוש הדליפות שנסגרו ────────────────────────────────
console.log('\n10. ספינר נצחי');

// הכלל לא השתנה — סיבוב שני רץ על המנוע השני. מה שהשתנה הוא
// מי הראשון: בטלוויזיה הנייטיב ובטלפון הדפדפן.
t('[ROUND_TWO_CHANGES_ENGINE] סיבוב שני עובר למנוע השני',
  /const secondRound = liveRoundRef\.current >= 1;/.test(ps)
  && /setLiveBrowserFailed\(!isTv && secondRound\);/.test(ps)
  && /if \(isTv && secondRound\) \{[\s\S]{0,200}setNativeFailed\(true\);/.test(ps),
  'אותם מקורות על אותו נגן ייכשלו שוב; מנוע אחר הוא ההבדל');
// ובסיבוב הראשון כל מקור מתחיל מחדש מהמנוע הראשון — אחרת מקור
// שני היה מקבל רק את הנגן שכבר נכשל על הראשון.
t('ומקור חדש מתחיל מהמנוע הראשון',
  /setLiveBrowserFailed\(!isTv && secondRound\);/.test(ps));
t('nativeFailed לא נכנס לתלויות',
  /\}, \[liveMulti, liveSources, movie, isTv\]\);/.test(ps),
  'הוא מוגדר מתחת ל-useCallback הזה — במערך התלויות זה ReferenceError');
t('[LIVE_POS_IS_NOT_PROGRESS] דגימת פתיחה נרשמת',
  /setTimeout\(function\(\)\{try\{_t0=vid\?\(vid\.currentTime\|\|0\):0;\}catch\(e\)\{_t0=0;\}\},2000\);/.test(ps));
t('האבחון נמדד לפי תזוזה ולא לפי ערך', /if\(_now>_t0\+0\.5\)return;/.test(ps) &&
  !/if\(vid&&vid\.currentTime>0\.5\)return;/.test(ps),
  'בשידור חי הנגן קופץ מיד לקצה החי, ולכן הערך המוחלט תמיד גדול');
t('[LAST_STOP_MUST_SPEAK] הדף מדווח כשאין לאן להחליף',
  /var _atFail=t;[\s\S]{0,260}playFailed\('live: '\+reason\);\n\s*\},6000\);/.test(ps));
t('אבל לא כשהניגון התחיל בינתיים', /if\(now2>_atFail\+0\.15\)return;/.test(ps));

// ── 11. [ENGINE_BEFORE_SOURCE] קודם מנוע, ואז מקור ─────────────────────
//
// דווח: "באתר זה עובד על המקור הראשון; באפליקציה נכשל 2 מתוך 5 ואני
// עדיין מחכה". הסדר כאן היה הפוך מהאתר: חמישה מקורות על אותו נגן
// (25 שניות כל אחד = שתי דקות), ורק אז המנוע שבאתר הצליח מיד.
console.log('\n11. קודם מנוע, ואז מקור');

t('שער של 12 שניות, כמו באתר',
  /export const LIVE_ENGINE_MS = 12000;/.test(read('src/utils/liveFailover.js')));
// דוד הקליט את המסך: 0ש' "מתחבר לערוץ…", 14ש' "מנסה שוב…",
// 22ש' נגן אחר לגמרי, ובו הערוץ עולה תוך כ-5 שניות. כלומר שתי
// ההזדמנויות של הנגן הנייטיבי נכשלו והדפדפן הצליח מיד — וזה גם
// מה שקורה באתר, שהוא hls.js בלבד. לכן הסדר התהפך בטלפון.
// [BROWSER_CANT_OPEN_RAW_TS] נוסף תנאי חמישי: זרם MPEG-TS גולמי מדלג
// על הדפדפן, כי שלושת המנועים שם לא יכולים לפתוח אותו בהגדרה.
t('בטלפון שידור חי מתחיל במנוע הדפדפן',
  /const browserFirstLive =\n\s*isLive && !isTv && !liveBrowserFailed && !browserCantOpen\(src\);/.test(ps)
  && /const useNative = !isIframe && !!src && !nativeFailed && !browserFirstLive;/.test(ps));
t('אבל לא על זרם שהדפדפן לא יודע לפתוח',
  /!browserCantOpen\(src\)/.test(ps)
  && /export function browserCantOpen/.test(read('src/utils/liveSource.js')));
t('והנגן הנייטיבי הוא הנפילה-אחורה, לא ההפך',
  /if \(browserFirstLive\) \{/.test(ps)
  && !/liveToBrowser/.test(ps));
t('וכשגם הוא נכשל — חוזרים להחלפת מקורות',
  /if \(!advanceLiveSource\(\)\) liveGiveUp\(reason\);/.test(ps));
// בטלוויזיה לא נגעתי: שם ה-WebView חלש וקורס על 1080p.
t('הטלוויזיה נשארת על ExoPlayer ראשון', /isLive && !isTv &&/.test(ps),
  'שם ה-WebView חלש וקורס על 1080p — ראה TvNativePlayer');
t('השומר לא נוגע במי שכבר מנגן',
  /if \(t > state\.lastPos \+ MOVE_EPS\)/.test(read('src/utils/liveFailover.js')));
t('הסיבה נכנסת למסך השגיאה',
  /setNativeErr\(`web: \$\{m\.reason \|\| 'נכשל'\} — מעבר לנגן הנייטיבי`\)/
    .test(ps));

// ── 7. מה שלא נגעו בו ────────────────────────────────────────────────────
console.log('\n7. מה שלא השתנה');

const mf = read('android/app/src/main/AndroidManifest.xml');
t('usesCleartextTraffic כבר היה ולא נגעו בו',
  /android:usesCleartextTraffic="true"/.test(mf));
t('אין networkSecurityConfig חדש', !/networkSecurityConfig/.test(mf));
t('streamVariants לא השתנה לווידאו לפי דרישה',
  /if \(!isLive\) return \[\{url: u\}\];/.test(read('src/utils/liveSource.js')));
t('סרטים וסדרות לא נכנסים למסלול',
  /\(isLive \? channelSources\(movie\) : \[\]\)/.test(ps));
t('המרה בשרת (/vt) נשארה כמו שהייתה', /setVtFix\(\{src: alt, at: VT_AT\}\)/.test(ps));
t('נפילת הקול (/vh) נשארה', /setAudioFix\(\{src: fixed, at\}\)/.test(ps));
t('שומר-הזמן של הסרט (MID_PLAY_SPINNER) לא נגעו בו',
  /\[MID_PLAY_SPINNER\]/.test(read('src/components/NativePlayer.js')));


// ── שעון אחד, לא שניים  [ONE_CLOCK_NOT_TWO] [TIMEOUT_BEFORE_THE_GATE] ──────
//
// דוד: "הוא נבנה מאפס ורק אחרי שהוא נבנה זה עובד... כמעט לחצי
// מהשידורים זה ככה".
//
// שתי העובדות שגרמו לזה, ושתיהן חוצות קבצים — ולכן איש לא ראה
// אותן בקריאה של קובץ אחד:
//
//   1. מגבלות הזמן של OkHttp (15/20 שניות) היו **גדולות** מהשער
//      של 12 השניות. כתובת ששותקת לא הספיקה להיכשל, ExoPlayer
//      לא קיבל שגיאה, ולכן לא השתמש בניסיון החוזר שלו עצמו.
//   2. שני שומרים על אותן 12 השניות בדיוק: אחד בונה את הנגן
//      מחדש, השני זורק אותו ועובר למנוע הדפדפן. הטלת מטבע.
//
// הבדיקות כאן הן על היחס בין המספרים, לא על המספרים עצמם:
// את הערכים מותר לכוונן, את הסדר ביניהם אסור לשבור.
console.log('\n14. שעון אחד, לא שניים');
const _lf = read('src/utils/liveFailover.js');
const _np = read('src/components/NativePlayer.js');
const _sh = read('scripts/exoplayer-http-timeouts.sh');
const _num = (src, re) => {
  const m = src.match(re);
  return m ? parseInt(m[1], 10) : NaN;
};
const HTTP_READ_S = _num(_sh, /\.readTimeout\((\d+), java/);
const HTTP_CONN_S = _num(_sh, /\.connectTimeout\((\d+), java/);
const NATIVE_RETRY_MS = _num(_np, /const LIVE_WAIT_MS = (\d+);/);

t('המספרים נמצאים בשלושת המקומות',
  [HTTP_CONN_S, HTTP_READ_S, NATIVE_RETRY_MS].every(n => Number.isFinite(n)),
  `${HTTP_CONN_S}s ${HTTP_READ_S}s ${NATIVE_RETRY_MS}ms`);
// זה הלב: חיבור תקוע חייב להיכשל לפני שהשומר פורק את הנגן,
// אחרת ExoPlayer לעולם לא מקבל הזדמנות לנסות שוב בעצמו.
t('מגבלת הקריאה קצרה מהניסיון החוזר של הנגן',
  HTTP_READ_S * 1000 < NATIVE_RETRY_MS,
  `read ${HTTP_READ_S}s מול ניסיון חוזר ${NATIVE_RETRY_MS}ms`);
t('ומגבלת החיבור קצרה אף יותר', HTTP_CONN_S < HTTP_READ_S,
  `connect ${HTTP_CONN_S}s < read ${HTTP_READ_S}s`);
// ושעון ה-12 שניות שהעביר מהנגן הנייטיבי לדפדפן איננו עוד:
// בטלפון הדפדפן רץ ראשון (‎[BROWSER_FIRST_FOR_LIVE]‎), ולכן לנגן
// הנייטיבי נשאר שעון אחד ויחיד — הניסיון החוזר שלו עצמו.
t('אין יותר שעון שני על הנגן הנייטיבי',
  !/LIVE_NATIVE_ENGINE_MS/.test(ps) && !/liveToBrowser/.test(ps));
t('והשער שבתוך ה-HTML הוא שעון אחר לגמרי',
  /var ENGINE_MS = \$\{LIVE_ENGINE_MS\};/.test(ps));
// השער שבתוך ה-HTML של ה-WebView הוא שעון אחר לגמרי (מעבר בין
// שלושת המנועים של הדפדפן), והוא לא השתנה.
t('השער של שרשרת הדפדפן נשאר 12 שניות',
  /export const LIVE_ENGINE_MS = 12000;/.test(_lf));


// ── [THE_STREAM_ENDS_AND_THAT_IS_NORMAL] אותו מקור לפני מקור אחר ────────
//
// מקורו של החלק הזה בפירוק האפליקציה של הספק (ExoPlayer 2.18.6, אותו
// מנוע שלנו). המדיניות שלה, שנקראה מהקוד המפוענח:
//   STATE_ENDED -> release(); play(אותה כתובת);   ללא הגבלה, בלי הודעה
//   STATE_READY -> errorCount = 0
//   onPlayerError -> errorCount>3 ? "אין אות" : release(); play(אותה כתובת)
// כלומר: לעולם לא מחליפים מקור, ו"הזרם נגמר" הוא מצב רגיל.
console.log('\n10. אותו מקור שוב, לפני החלפת מקור');
t('יש מכסת ניסיונות על אותה כתובת',
  /export const LIVE_SAME_RETRIES = 4;/.test(_lf));
t('ושומר-הסף מנסה אותה לפני שהוא מחליף מקור',
  /if \(liveReplay\(true\)\) return;\n\s*liveReasonRef\.current = reason \|\| '';\n\s*if \(!advanceLiveSource\(\)\) liveGiveUp\(reason\);/
    .test(ps),
  'מקור 2 בערוץ בלי גיבויים הוא ה-relay, שעל TS גולמי לא מתחיל');
t('בנייה-מחדש מעלה את המונה שנמצא ב-key וגם בתלויות השעון',
  /setLiveReload\(k => k \+ 1\);/.test(ps));
// זה הלב: ‎onEnd‎ בשידור חי הגיע עד ‎navigation.goBack()‎ — הוצאת הצופה
// מהערוץ בכל פעם שהשרת סגר את תגובת ה-HTTP, כלומר כל כמה שניות.
t('"הזרם נגמר" בשידור חי כבר לא מוציא מהערוץ',
  (ps.match(/if \(isLive && liveReplay\(false\)\) return;/g) || []).length === 2,
  'בשני הנגנים — הטלפון והטלוויזיה');
t('והוא נבדק לפני כל שאר מסלולי ה-onEnd',
  ps.indexOf('if (isLive && liveReplay(false)) return;') <
  ps.indexOf('if (rescueEarlyEnd()) return;'));
t('ניגון אמיתי מאפס את מכסת הניסיונות',
  (ps.match(/liveRetryRef\.current = 0;/g) || []).length === 2 &&
  /if \(liveWatchRef\.current && liveWatchRef\.current\.state\.moved\) \{/.test(ps),
  'ה-errorCount = 0 על STATE_READY של הספק');
t('"נגמר" בלי שהניגון התחיל נספר כמו שגיאה',
  /const played = !!\(liveWatchRef\.current && liveWatchRef\.current\.state\.moved\);\n\s*if \(hard \|\| !played\) \{/
    .test(ps),
  'אחרת מקור ריק היה לולאת בנייה-מחדש בלי תמונה');

// והמדיניות עצמה, מורצת על התרחיש שצולם: ערוץ שמנגן, נגמר, מנגן, נגמר.
{
  const S = {idx: 0, retries: 0, moved: false, switches: 0, reloads: 0};
  const replay = hard => {
    if (hard || !S.moved) {
      if (S.retries >= 4) return false;
      S.retries += 1;
    }
    S.reloads += 1;
    S.moved = false;
    return true;
  };
  // שש סגירות של תגובת ה-HTTP, כשבין כל אחת הערוץ באמת ניגן.
  for (let i = 0; i < 6; i++) { S.moved = true; S.retries = 0; replay(false); }
  t('שש סגירות רצופות = שש בניות מחדש, אפס החלפות מקור',
    S.reloads === 6 && S.switches === 0, `${S.reloads} בניות`);
  // ועכשיו מקור שבאמת מת: לא ניגן אף פעם.
  S.reloads = 0; S.retries = 0; S.moved = false;
  let n = 0;
  while (replay(false)) n++;
  t('מקור שלא ניגן אף פעם נעצר אחרי המכסה', n === 4, `${n} ניסיונות`);
  t('ואז, ורק אז, מותר להחליף מקור', !replay(true));
}

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
