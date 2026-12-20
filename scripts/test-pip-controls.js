#!/usr/bin/env node
/**
 * test-pip-controls — החלון הצף, ההתראה, ופקדי השידור החי.
 *
 * דוד: "וואלה שידורים חיים עובדים מטורף. הבעיה שצילמתי לך זה שזה לא
 * משתף פעולה עם הטלפון — אני לוחץ עצור זה לא מגיב, אפילו למעלה. בדרך כלל
 * אם אני מפעיל משהו, כמו בסרטים, אז כן זה. יש לי כפתור למעלה אם אני גולל
 * למקום של ה-WiFi — בזה אין את זה. ובסרטים זה נגן בתוך נגן בתוך נגן
 * בחלון צף."
 *
 * שלוש תקלות נפרדות, ושלושתן אומתו בקוד:
 *
 *  1. [PIP_CONTROLS_WERE_DEAD_IN_THE_WEBVIEW] — ‎onPipControl‎ נרשם רק
 *     ב-NativePlayer. שידור חי בטלפון נפתח בנגן ה-WebView
 *     (‎browserFirstLive‎), ולכן בערוץ חי אף אחד לא שמע את לחיצת ההשהיה.
 *
 *  2. [LIVE_HAS_NO_NOTIFICATION] — ‎showNotificationControls={!isLive}‎
 *     כיבה את ההתראה בשידור חי, ובמסלול ה-WebView ממילא אין MediaSession
 *     כי WebView אינו מפרסם אחד למערכת.
 *
 *  3. [PIP_HIDES_OUR_CONTROLS] — מצב החלון הצף לא דווח ל-JS מעולם, ולכן
 *     כל ה-overlay של הנגן נדחס לתוך החלון הצף מתחת לכפתורי המערכת.
 *
 *     node scripts/test-pip-controls.js
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '\n      ' + extra : '')); }
};
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
// ההערות מצטטות בכוונה את הקוד הישן ("‎showNotificationControls={!isLive}‎",
// "‎if (SDK_INT < O) return‎"). ציטוט אינו שימוש, ולכן בדיקות "האם הקוד
// החי עדיין עושה את זה" רצות על הטקסט בלי הערות.
const code = f => read(f)
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

const pipJs = read('src/api/pip.js');
const np = code('src/components/NativePlayer.js');
const ps = code('src/screens/PlayerScreen.js');
const pipKt = code('android/app/src/main/java/com/zovexapp/PipModule.kt');
const mainKt = code('android/app/src/main/java/com/zovexapp/MainActivity.kt');
const mn = code('android/app/src/main/java/com/zovexapp/MediaNotif.kt');
const mf = read('android/app/src/main/AndroidManifest.xml');

// ── 1. האירוע החדש: מצב החלון הצף ───────────────────────────────────────
console.log('\n1. מצב החלון הצף מגיע ל-JS');

t('MainActivity מדווח על המעבר',
  /onPictureInPictureModeChanged[\s\S]{0,900}?PipModule\.notifyPipMode\(isInPictureInPictureMode\)/
    .test(mainKt),
  'בלי זה ל-React אין שום דרך לדעת שהחלון הצף נפתח');
t('PipModule חושף notifyPipMode', /fun notifyPipMode\(inPip: Boolean\)/.test(pipKt));
t('שם האירוע מוגדר בקוטלין', /const val EVENT_MODE = "zovexPipMode"/.test(pipKt));
t('ואותו שם בדיוק ב-JS', /PIP_MODE_EVENT = 'zovexPipMode'/.test(pipJs),
  'שני צדדים עם מחרוזת אחת — טעות הקלדה כאן היא אירוע שלא מגיע לאף אחד');
t('ה-emitter נרשם ב-initialize', /override fun initialize\(\)[\s\S]{0,400}?modeEmitter = \{/.test(pipKt));
t('ומתנקה ב-invalidate', /invalidate\(\)[\s\S]{0,300}?modeEmitter = null/.test(pipKt),
  'bridge שנסגר ו-emitter ששורד = דליפה');
t('האירוע נושא inPip', /putBoolean\("inPip", inPip\)/.test(pipKt));
t('onPipMode קורא את אותו שדה', /handler\(!!\(e && e\.inPip\)\)/.test(pipJs));
t('onPipMode מחזיר ביטול', /return \(\) => sub\.remove\(\);/.test(pipJs));

// ── 2. "נגן בתוך נגן בתוך נגן" ───────────────────────────────────────────
console.log('\n2. בחלון צף מצויר וידאו בלבד');

t('NativePlayer מאזין למצב', /useEffect\(\(\) => onPipMode\(setInPip\), \[\]\)/.test(np));
t('ויש לו state', /const \[inPip, setInPip\] = useState\(false\)/.test(np));
t('כל הפקדים עטופים ב-!inPip', /\{!inPip && \(<>/.test(np));
t('והעטיפה נסגרת', /<\/>\)\}\s*<\/View>\s*\);/.test(np));
{
  // ‎<Video>‎ חייב להישאר הילד הראשון ומחוץ לעטיפה: React מזהה רכיב לפי
  // סוג ומיקום, והוצאתו אל תוך תנאי הייתה מפרקת את הנגן בכל כניסה לחלון
  // צף — כלומר הסרט היה מתחיל מחדש בדיוק ברגע שיוצאים מהמסך.
  const video = np.indexOf('<Video');
  const wrap = np.indexOf('{!inPip && (<>');
  t('ה-<Video> נשאר מחוץ לעטיפה', video > 0 && wrap > video,
    'אחרת כניסה לחלון צף מקימה נגן חדש והניגון מתחיל מאפס');
}
t('המסך מסתיר גם את כפתור השידור',
  /visible=\{ctrlsVisible && !inPip\}/.test(ps),
  'CastLayer הוא רכיב נייטיב מעל ה-WebView — הוא לא מושפע מה-HTML');
t('וגם את הפקדים שבתוך ה-WebView',
  /getElementById\('overlay'\)[\s\S]{0,120}?style\.visibility/.test(ps));
t('visibility ולא display',
  !/getElementById\('overlay'\)[\s\S]{0,120}?style\.display/.test(ps),
  'הדף עצמו משחק עם opacity ב-showCtrls/hideCtrls; display היה מתנגש איתו');
t('ויציאה מהחלון מחזירה את השליטה לדף',
  /visibility=" \+ \(inPip \? "'hidden'" : "''"\)/.test(ps));

// ── 3. לחיצה על השהיה בערוץ חי ──────────────────────────────────────────
console.log('\n3. הכפתור בחלון הצף עובד גם בערוץ חי');

t('מסלול ה-WebView נרשם לפקדים',
  /if \(useNative\) return undefined;\s*return onPipControl\(/.test(ps),
  'זה בדיוק מה שהיה חסר: המאזין היחיד ישב ב-NativePlayer');
t('והוא לא רץ כששני הנגנים פעילים',
  /useEffect\(\(\) => \{\s*if \(useNative\) return undefined;[\s\S]{0,1400}?\}, \[useNative\]\);/.test(ps),
  'שני מאזינים לאותה לחיצה = השהיה והפעלה באותו רגע');
t('ההשהיה פועלת על <video> עצמו',
  /v\.paused\?v\.play\(\):v\.pause\(\);/.test(ps),
  'togglePlay שבדף חי בתוך IIFE ואינו נגיש להזרקה');
t('דילוג נחסם בלי אורך',
  /isFinite\(v\.duration\)&&v\.duration>0/.test(ps),
  'אותו לקח של [SEEK_WITHOUT_DURATION]: בלי אורך, כל חישוב נותן 0');
t('הדילוג מוגבל לתחום', /Math\.max\(0,Math\.min\(v\.duration,/.test(ps));
t('NativePlayer עדיין מאזין בעצמו', /onPipControl\(control => \{/.test(np));

// ── 4. שידור חי מקבל כפתור אחד, לא שלושה ────────────────────────────────
console.log('\n4. בערוץ חי יש רק הפעל/השהה');

t('יש דגל videoLive', /@Volatile var videoLive = false/.test(pipKt));
t('actionsFor מקצר בשידור חי',
  /if \(videoLive\) return listOf\(toggle\)/.test(pipKt),
  '10- ו-10+ לא עושים דבר בשידור חי');
t('הדגל נקבע מ-JS', /fun setLiveMode\(live: Boolean\)/.test(pipKt));
t('והמסך קורא לו', /PipModule\?\.setLiveMode\(!!isLive\)/.test(ps));
t('לפי isLive בלבד', /\}, \[isLive\]\);/.test(ps));
t('ההפעל/השהה נבנה פעם אחת',
  /val toggle =\s*\n\s*if \(playing\)/.test(pipKt),
  'קודם הוא היה משוכפל בתוך הרשימה');

// ── 5. ההתראה והכרטיס במרכז השליטה ──────────────────────────────────────
console.log('\n5. פקדים למעלה, גם בערוץ חי');

t('הנגן הנייטיבי מדווח תמיד',
  /\n\s*showNotificationControls\n/.test(np));
t('ולא רק כשזה לא שידור חי',
  !/showNotificationControls=\{!isLive\}/.test(np));
t('יש MediaNotif', fs.existsSync(path.join(root,
  'android/app/src/main/java/com/zovexapp/MediaNotif.kt')));
t('הוא בונה MediaSession', /MediaSession\(ctx\.applicationContext, "ZOVEX"\)/.test(mn),
  'בלי session אין כרטיס מדיה במרכז השליטה — רק הודעה ברשימה');
t('ה-session פעיל', /isActive = true/.test(mn));
t('ההתראה נושאת את ה-token',
  /MediaStyle\(\)[\s\S]{0,80}?setMediaSession\(s\.sessionToken\)/.test(mn));
t('אורך לא ידוע בשידור חי',
  /METADATA_KEY_DURATION, -1L/.test(mn),
  'אחרת המערכת מציירת סרגל התקדמות שלא זז לעולם');
t('מיקום לא ידוע ב-PlaybackState',
  /PLAYBACK_POSITION_UNKNOWN/.test(mn));
t('יש פעולת הפעל/השהה', /ACTION_PLAY_PAUSE/.test(mn));
t('הכפתור שולח את אותו broadcast של החלון הצף',
  /PipModule\.EXTRA_CONTROL, PipModule\.CONTROL_TOGGLE/.test(mn),
  'מסלול אחד לשתי מקורות הלחיצה — לא שני מסלולים שיתפצלו');
t('גם הקולבקים של האוזניות והרכב',
  /override fun onPause\(\) \{ fire\(ctx\) \}/.test(mn));
t('FLAG_IMMUTABLE על ה-PendingIntent',
  /PendingIntent\.FLAG_IMMUTABLE/.test(mn),
  'מ-Android 12 בלעדיו נזרקת IllegalArgumentException');
t('ערוץ בעוצמה נמוכה', /IMPORTANCE_LOW/.test(mn),
  'התראת מצב, לא הודעה: בלי צליל ובלי רטט');
t('הערוץ נוצר לפני השימוש',
  /ensureChannel\(ctx\)[\s\S]{0,400}?Notification\.Builder/.test(mn));
t('בלי Foreground Service', !/startForeground/.test(mn),
  'שירות קדמי שלא קורא startForeground בחמש שניות מקריס את האפליקציה');
t('ההתראה נסגרת ב-hide', /fun hide\(ctx: Context\)/.test(mn));
t('וה-session משוחרר איתה', /hide[\s\S]{0,500}?session = null/.test(mn));
t('העטיפה כולה מוגנת ב-try', (mn.match(/catch \(_: Throwable\)/g) || []).length >= 6,
  'הרשאת התראות שנדחתה אינה סיבה להפיל אפליקציה באמצע ערוץ');

// ── 6. החיבור מהמסך ─────────────────────────────────────────────────────
console.log('\n6. המסך מדליק ומכבה את ההתראה');

t('PipModule חושף showMediaNotif',
  /fun showMediaNotif\(title: String\?, subtitle: String\?, playing: Boolean\)/.test(pipKt));
t('ו-hideMediaNotif', /fun hideMediaNotif\(\)/.test(pipKt));
t('המסך מדליק על video_playing',
  /video_playing'[\s\S]{0,500}?showMediaNotif\(/.test(ps));
t('עם שם הסרט', /movie\.title \|\| 'ZOVEX',/.test(ps));
t('ו"שידור חי" כתת-כותרת', /isLive \? 'שידור חי'/.test(ps));
t('לא נשען על episodeLabel', !/isLive \? 'שידור חי' : \(episodeLabel/.test(ps),
  'episodeLabel מוגדר בגוף הרכיב אחרי return מוקדם, ו-onMessage נסגר עליו');
t('ומכבה ביציאה מהנגן',
  /setVideoPlaying\(false\);\s*PipModule\?\.hideMediaNotif\(\);/.test(ps),
  'אחרת נשארת התראה עם כפתור השהיה על ניגון שכבר אינו קיים');
t('גם סגירת ה-bridge מכבה',
  /invalidate\(\)[\s\S]{0,400}?MediaNotif\.hide\(reactContext\)/.test(pipKt));

// ── 7. הקולט שהיה חי רק מ-Android 8 ─────────────────────────────────────
console.log('\n7. הקולט משרת גם את ההתראה');

t('אין יותר חסם גרסה ב-ensureReceiver',
  !/fun ensureReceiver\(\)[\s\S]{0,200}?if \(Build\.VERSION\.SDK_INT < Build\.VERSION_CODES\.O\) return/
    .test(pipKt),
  'כפתור ההתראה עובד גם ב-API 24–25 ובמכשירים בלי PiP בכלל');
t('והוא נרשם לפני בדיקת ה-Activity',
  /videoPlaying = playing\s*\n\s*ensureReceiver\(\)\s*\n\s*val activity = currentActivity \?: return/
    .test(pipKt),
  'קודם הוא היה אחרי supportsPip — כלומר מת בטלפון בלי חלון צף');
t('NOT_EXPORTED נשמר', /Context\.RECEIVER_NOT_EXPORTED/.test(pipKt));
t('ה-broadcast מפורש לחבילה', /setPackage\(ctx\.packageName\)/.test(mn));

// ── 7ב. כפתור השידור נעלם עם הפקדים ─────────────────────────────────────
console.log('\n7ב. כפתור השידור הולך עם הפקדים');

// דוד, עם עיגול אדום סביב הפינה הימנית-עליונה: "למה זה נשאר שאני באמצע
// הסרט? זה אמור להיות ביחד עם הנגנים". CastLayer הוא רכיב נייטיב מעל
// הנגן, והמסך מחזיק בשבילו דגל נפרד — ctrlsVisible. את הדגל דיווח רק נגן
// ה-WebView; הנגן הנייטיבי, כלומר המסלול הרגיל של סרטים בטלפון, לא דיווח
// מעולם, ולכן הדגל נשאר על ערך ההתחלה true לנצח.
t('NativePlayer מקבל onControlsChange', /^\s*onControlsChange,$/m.test(np));
t('והוא מדווח על כל שינוי',
  /onControlsChange && onControlsChange\(shown && !inPip\)/.test(np));
t('התלויות מלאות', /\}, \[shown, inPip, onControlsChange\]\);/.test(np));
t('המסך מחבר אותו ל-ctrlsVisible',
  /onControlsChange=\{setCtrlsVisible\}/.test(ps));
t('וה-CastLayer עדיין קורא את אותו דגל',
  /visible=\{ctrlsVisible && !inPip\}/.test(ps));
t('נגן ה-WebView ממשיך לדווח בעצמו',
  /m\.type === 'ctrls'[\s\S]{0,120}?setCtrlsVisible/.test(ps),
  'שני המסלולים מזינים דגל אחד — לא שני מנגנונים נפרדים');

// ── 8. מה שאסור היה להישבר ──────────────────────────────────────────────
console.log('\n8. שום דבר אחר לא זז');

t('VideoPlaybackService עדיין מוצהר',
  /com\.brentvatne\.exoplayer\.VideoPlaybackService/.test(mf));
t('הרשאת ההתראות קיימת', /POST_NOTIFICATIONS/.test(mf));
t('אין שירות חדש במניפסט', !/MediaNotif/.test(mf),
  'ההתראה נדחפת מה-Activity, בלי שירות — ולכן אין מה להצהיר');
t('MediaNotif הוא object ולא מודול RN', /^object MediaNotif \{/m.test(mn));
t('PipPackage לא השתנה',
  !/MediaNotif/.test(read('android/app/src/main/java/com/zovexapp/PipPackage.kt')),
  'הכל עובר דרך PipModule הקיים — JS לא צריך NativeModule שני');
t('playInBackground לא נגעו בו', /playInBackground=\{!isLive\}/.test(np),
  'שידור חי שממשיך לרוץ עם מסך כבוי שורף נתונים בלי שאיש צופה');
t('הפקדים עדיין נעלמים אחרי זמן בלי PiP', /\{shown && \(/.test(np));
t('שומר-הזמן של [ONE_VOD_CLOCK] לא זז', /VOD_WAIT_MS = 12000/.test(np));
t('סרגל הגרירה של [SEEK_WITHOUT_DURATION] לא זז',
  /seekTargetFor\(e\.nativeEvent\.locationX/.test(np));

console.log(fail === 0
  ? `\n✓ pip-controls: ${pass} עברו, 0 נכשלו`
  : `\n✗ ${pass} עברו, ${fail} נכשלו`);
process.exit(fail ? 1 : 0);
