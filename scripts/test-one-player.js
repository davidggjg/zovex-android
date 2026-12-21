#!/usr/bin/env node
// ── [ONE_PLAYER_TWO_ENGINES] נגן אחד, שני מנועים ─────────────────────────
//
// דווח: "למה אי אפשר ליצור נגן משלנו שיודע להתמודד עם כל סוג, וזה נגן
// אחד שלא יכול להישבר... במקום לעשות 200 נגנים שכל פעם משהו אחד נשבר
// הולך לגיבוי. לנסות לאחד את כל הנגנים האלה לנגן אחד מטורף".
//
// מה שנבנה: ExoPlayer ו-libVLC מתחת **לאותם פקדים בדיוק**. כשל מכולה
// או מפענח (3xxx/4xxx) מחליף מנוע באותו מקום בסרט, במקום להוריד את
// הצופה להמרה בשרת ואחריה למנוע הדפדפן — שני מסכים נוספים, כל אחד עם
// פקדים משלו ומההתחלה.
//
// הבדיקה מוודאת שההחלפה היא באמת החלפת מנוע ולא נגן חדש: אותו ref,
// אותם מטפלי אירועים, אותו מיקום.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const code = f => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const ktCode = f => read(f).replace(/^\s*\/\/.*$/gm, '');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.log('  ✗ ' + msg); } };

const np = code('src/components/NativePlayer.js');
const vv = code('src/components/VlcVideo.js');
const view = ktCode('android/app/src/main/java/com/zovexapp/VlcVideoView.kt');
const mgr = ktCode('android/app/src/main/java/com/zovexapp/VlcVideoManager.kt');
const pkg = read('android/app/src/main/java/com/zovexapp/PipPackage.kt');
const gradle = read('android/app/build.gradle');

// ── 1. הספרייה בבנייה ────────────────────────────────────────────────────
console.log('\n1. libVLC נמצא בבנייה');
ok(/implementation\("org\.videolan\.android:libvlc-all:3\.6\.5"\)/.test(gradle),
   'התלות קיימת, בגרסה מקובעת');
ok(/ndk\s*\{[\s\S]{0,200}abiFilters "arm64-v8a", "armeabi-v7a"/.test(gradle),
   'שתי ארכיטקטורות בלבד — אחרת libVLC היה מוסיף ~37MB נוספים לחינם');
ok(/LGPL-2\.1/.test(gradle), 'הרישוי מתועד ליד התלות');

// ── 2. הרכיב הנייטיב רשום ────────────────────────────────────────────────
console.log('2. הרכיב רשום באפליקציה');
ok(/VlcVideoManager\(\)/.test(pkg), 'VlcVideoManager נרשם ב-createViewManagers');
ok(/const val REACT_CLASS = "ZvVlcVideo"/.test(mgr), 'שם הרכיב הנייטיב');
ok(new RegExp("const NAME = 'ZvVlcVideo'").test(vv),
   'צד ה-JS מבקש בדיוק את אותו שם');
for (const p of ['source', 'paused', 'muted', 'rate', 'seek']) {
  ok(new RegExp('@ReactProp\\(name = "' + p + '"\\)').test(mgr), `ה-prop ${p} מוצהר`);
}
for (const [ev, cb] of [['topVlcLoad', 'onVlcLoad'], ['topVlcProgress', 'onVlcProgress'],
                        ['topVlcError', 'onVlcError'], ['topVlcEnd', 'onVlcEnd'],
                        ['topVlcBuffer', 'onVlcBuffer']]) {
  ok(mgr.includes(ev) && mgr.includes(cb), `האירוע ${ev} ממופה ל-${cb}`);
  ok(vv.includes(cb), `צד ה-JS מאזין ל-${cb}`);
}

// ── 3. אותו ממשק כמו react-native-video ──────────────────────────────────
console.log('3. העטיפה מציגה את ממשק הנגן הראשי');
ok(/useImperativeHandle\(ref, \(\) => \(\{[\s\S]{0,200}seek:/.test(vv),
   'ref.seek(seconds) קיים — הפקדים שלנו קוראים לו');
ok(/onLoad && onLoad\(\{/.test(vv), 'onLoad נקרא');
ok(/duration: d\.duration/.test(vv), 'עם אורך');
ok(/audioTracks: \[\]/.test(vv) && /videoTracks: \[\]/.test(vv) &&
   /textTracks: \[\]/.test(vv),
   'רשימות רצועות ריקות ולא חסרות — NativePlayer בודק .length עליהן');
ok(/onProgress && onProgress\(\{/.test(vv), 'onProgress נקרא');
ok(/seekableDuration/.test(vv), 'עם אורך שניתן לדילוג, כמו במנוע הראשי');
ok(/onError && onError\(e\.nativeEvent/.test(vv), 'onError נקרא עם אותו מבנה');
ok(/onEnd && onEnd\(\)/.test(vv), 'onEnd נקרא');
ok(/onBuffer && onBuffer\(/.test(vv), 'onBuffer נקרא — [MID_PLAY_SPINNER] תלוי בו');
ok(!/\{\.\.\.rest\}/.test(vv),
   'props של ExoPlayer בלבד לא נשלחים לרכיב שלא מכיר אותם');
ok(/VLC_AVAILABLE/.test(vv) && /getViewManagerConfig/.test(vv),
   'הרכיב בודק שהוא קיים בבנייה לפני שמשתמשים בו');
ok(/VLC_AVAILABLE \? requireNativeComponent/.test(vv),
   'requireNativeComponent נקרא רק כשהרכיב קיים — אחרת זו קריסה בעלייה');

// ── 4. ההחלפה היא החלפת מנוע, לא נגן חדש ────────────────────────────────
console.log('4. נגן אחד: אותם פקדים, אותו ref');
ok(/const \[engine, setEngine\] = useState\('exo'\)/.test(np),
   'יש מצב מנוע, ו-ExoPlayer הוא ברירת המחדל');
ok(/const VideoEngine = engine === 'vlc' && VLC_AVAILABLE \? VlcVideo : Video;/.test(np),
   'הרכיב נבחר בשורה אחת');
ok(/<VideoEngine/.test(np), 'ה-JSX משתמש ברכיב הנבחר');
ok(!/<Video\b/.test(np.replace(/<VideoEngine/g, '')),
   'אין יותר שימוש ישיר ב-<Video> — אחרת מנוע אחד לא היה מקבל את הפקדים');
{
  // מטפל אירועים אחד לכל אירוע, לא שניים
  for (const h of ['onLoad={', 'onProgress={', 'onError={', 'onEnd={', 'onBuffer={']) {
    const n = (np.match(new RegExp(h.replace(/[{]/g, '\\{'), 'g')) || []).length;
    ok(n === 1, `${h} מופיע פעם אחת בלבד (נמצא ${n}) — אין שכפול בין המנועים`);
  }
}
ok(/key=\{`\$\{retryKey\}:\$\{srcVariant\}:\$\{engine\}`\}/.test(np),
   'ה-key כולל את המנוע — בלעדיו ההחלפה לא קורית בפועל');

// ── 5. מתי מחליפים ──────────────────────────────────────────────────────
console.log('5. מתי עוברים ל-VLC');
ok(/engine === 'exo' && VLC_AVAILABLE && !isLive &&\s*\n?\s*_code >= 3000 && _code < 5000/.test(np),
   'רק על כשל מכולה (3xxx) או מפענח (4xxx), ורק בווידאו לפי דרישה');
{
  const iVlc = np.indexOf("setEngine('vlc')");
  // vtFallbackSrc מוגדר בראש הקובץ — מחפשים את **הקריאה** שבתוך onError.
  const iVt  = np.indexOf('const alt = vtFallbackSrc(src)');
  ok(iVlc > 0 && iVt > 0 && iVlc < iVt,
     'החלפת המנוע קודמת להמרה בשרת — היא זולה יותר ולא נראית כמו נגן אחר');
}
ok(/setEngine\('exo'\)[\s\S]{0,80}\[src, markBuffering\]/.test(np),
   'כתובת חדשה חוזרת ל-ExoPlayer; סרט אחד שנפל לא גורר את הבא');
ok(/e\.zvEngine = engine/.test(np), 'השגיאה שעולה למעלה אומרת באיזה מנוע היא קרתה');
ok(/zvEngine === 'vlc' \? 'VLC' : null/.test(code('src/screens/PlayerScreen.js')),
   'וההודעה על המסך מציגה את זה');
ok(/engine === 'vlc' \? '·VLC' : ''/.test(np),
   'שורת האבחון מסמנת את המנוע');
ok(/engine === 'vlc' \? '' :/.test(np),
   'ולא מציגה "אודיו[אין] וידאו[אין]" ב-VLC, שבו אין רשימות רצועות');

// ── 6. המנוע הנייטיב עצמו ───────────────────────────────────────────────
console.log('6. הקוד הנייטיב');
ok(/class VlcVideoView\(private val ctx: ThemedReactContext\) : FrameLayout\(ctx\)/.test(view),
   'התצוגה היא FrameLayout — מה ש-RN יודע למקם');
ok(/VLCVideoLayout\(ctx\)/.test(view), 'משתמש ב-VLCVideoLayout של libVLC');
ok(/attachViews\(layout, null, true, false\)/.test(view),
   'עם כתוביות משובצות (הפרמטר השלישי) — VLC מרנדר אותן בעצמו');
ok(/setHWDecoderEnabled\(true, false\)/.test(view),
   'פענוח חומרה כשאפשר, ונפילה לתוכנה כשלא — force=false, וזו כל הנקודה');
ok(/--http-reconnect/.test(view),
   'VLC מחדש חיבור שנקטע במקום לוותר');
ok(/:start-time=/.test(view),
   'מתחיל מהמיקום הנכון בפתיחת המדיה, בלי להוריד את ההתחלה לחינם');
ok(/mp\.setTime\(ms\)/.test(view),
   'setTime נקרא כמתודה — הוא מחזיר ערך ולכן אינו property בקוטלין');
ok(/setVolume\(if \(m\) 0 else 100\)/.test(view),
   'וגם setVolume, מאותה סיבה');
ok(/now - lastProgressAt < 250L/.test(view),
   'TimeChanged מדולל — הוא נורה בתדירות גבוהה מדי לגשר');
ok(/EncounteredError/.test(view) && /EndReached/.test(view),
   'שגיאה וסוף־קובץ מדווחים למעלה');
ok(/ev\.timeChanged \/ 1000\.0/.test(view) && /lengthMs \/ 1000\.0/.test(view),
   'הזמנים נשלחים בשניות — אותן יחידות כמו במנוע הראשי');
ok(/putString\("errorCode", "9001"\)/.test(view),
   'קוד שגיאה מחוץ לטווח media3, כדי שאפשר לזהות בצילום מסך שזה המנוע השני');
ok(/fun dispose\(\)/.test(view) && /onDropViewInstance/.test(mgr),
   'שחרור מסודר כשהתצוגה יורדת — אחרת נשארים נגן וספרייה פתוחים');
ok(/detachViews\(\)[\s\S]{0,200}release\(\)/.test(view),
   'detach לפני release, בסדר הזה');
ok(/override fun requestLayout\(\)/.test(view) && /measureAndLayout/.test(view),
   '[RN_SWALLOWS_REQUEST_LAYOUT] מעבר מדידה ידני — בלעדיו הווידאו 0x0 ושחור');
ok(/MeasureSpec\.EXACTLY/.test(view), 'המדידה מכריחה את הגודל שה-RN נתן');
ok(/maybeLoad\(force = true\)/.test(view),
   'Playing מדווח פתיחה גם בלי אורך — אחרת זרם בלי אורך משאיר ספינר נצחי');
ok(/if \(lengthMs <= 0L && !force\) return/.test(view),
   'ובלי force עדיין דורשים אורך חיובי');

// ── 7. [LGPL_CREDIT] הקרדיט שהרישיון מחייב ──────────────────────────────
//
// libVLC מופץ תחת LGPL-2.1. הקישור דינמי ולכן האפליקציה אינה חייבת
// להיפתח, אבל הרישיון כן מחייב לציין את השימוש ולהפנות למקור. בלי זה
// ההפצה אינה תקינה מבחינה רישויית — ולכן זו בדיקה ולא הערה.
console.log('7. הקרדיט לתוכנה הפתוחה');
{
  const legal = read('src/config/legal.js');
  ok(/תוכנה פתוחה/.test(legal), 'יש מקטע "תוכנה פתוחה" בעברית');
  ok(/'Open Source'/.test(legal), 'ו-Open Source באנגלית');
  ok((legal.match(/LGPL-2\.1/g) || []).length >= 4,
     'libVLC ומפענחי FFmpeg מצוינים עם הרישיון, בשתי השפות');
  ok(/code\.videolan\.org\/videolan\/vlc/.test(legal),
     'ההפניה למקור קיימת — זו הדרישה המעשית של LGPL');
  ok(/מקושרת\s*' \+\s*'?דינמית|דינמית/.test(legal) && /dynamically/.test(legal),
     'ומצוין שהקישור דינמי וניתן להחלפה');
  ok(/Apache-2\.0/.test(legal), 'ExoPlayer/Media3 מצוין גם הוא');
  ok(/LGPL_CREDIT/.test(legal), 'הסיבה מתועדת בקוד');
}

console.log(`\n${fail === 0 ? '✓' : '✗'} נגן אחד שני מנועים: ${pass} בדיקות, ${fail} כשלונות`);
process.exit(fail === 0 ? 0 : 1);
