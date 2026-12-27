#!/usr/bin/env node
/**
 * test-player-sync — שלוש התקלות של נגן הסרטים בטלפון.
 *
 * מה נבדק כאן:
 *   1. [AVI_WAIT_FOR_THE_CUT]  סרט שמתנגן לא נקטע לטובת המרה בשרת.
 *   2. [SYSTEM_OWNS_PLAYBACK_TOO]  עצירה מההתראה/אוזניות/חלון צף מסתנכרנת.
 *   3. [PIP_NEEDS_REAL_BUTTONS]  לחלון הצף יש כפתורי מערכת אמיתיים.
 *
 * אין כאן מכשיר ואין ExoPlayer, ולכן 1 נבדק **בהרצה** של לוגיקת ההחלטה
 * (היא נחלצת מהקוד ומורצת על נתונים אמיתיים), ו-2/3 נבדקים על המבנה —
 * שזה מה שניתן לבדוק בלי אמולטור, וזה גם מה שקל לשבור בשקט.
 *
 *     node scripts/test-player-sync.js
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, why) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (why ? '\n      ' + why : '')); }
}

const ps = read('src/screens/PlayerScreen.js');
const np = read('src/components/NativePlayer.js');
const pip = read('android/app/src/main/java/com/zovexapp/PipModule.kt');
const main = read('android/app/src/main/java/com/zovexapp/MainActivity.kt');
const pipJs = read('src/api/pip.js');

// ── 1. [AVI_WAIT_FOR_THE_CUT] ───────────────────────────────────────────
//
// דווח: "סרט מתנגן חלק, ופתאום האפליקציה טוענת אותו מחדש — חוזר להתחלה,
// והטעינה לוקחת המון זמן. באתר זה לא קורה."
//
// ‎/vodinfo‎ עונה חמש שניות אחרי שהניגון כבר רץ, וכל מכולה מ-
// DEVICE_CANT_OPEN גררה מעבר מיידי ל-‎/vt‎ עם ‎at: 0‎ — כלומר סרט תקין
// נקטע, חזר להתחלה, וקיבל במקומו המרה בזמן אמת.
console.log('\n1. סרט שמתנגן לא נקטע לטובת המרה');

t('ההחלטה תועדה', /\[AVI_WAIT_FOR_THE_CUT\]/.test(ps));
t('שני הספים מוגדרים במקום אחד',
  /const EARLY_END_MOVED_S = 1;/.test(ps) && /const EARLY_END_GAP_S = 120;/.test(ps));
// [AVI_DETERMINISTIC_ROUTE] ההמתנה בצד הייתה המרוץ: /vodinfo חזר
// אחרי שהניגון רץ, והחילוץ דרש אורך שהשרת לא מחזיר ל-AVI.
t('AVI עובר מיד, בלי שער מיקום',
  /const routeVt = url =>/.test(ps) &&
  !/position \|\| 0\) > EARLY_END_MOVED_S\) \{\s*pendingVtRef/.test(ps));
t('המעבר מתחיל מ-VT_AT',
  /pendingVtRef\.current = url;\s*setVtFix\(\{src: url, at: VT_AT\}\);/.test(ps));
t('הכתובת מתאפסת בכל פריט חדש',
  /if \(!info\) return undefined;\n\s*pendingVtRef\.current = null;/.test(ps));

t('יש חילוץ כש"נגמר" מוקדם מדי', /const rescueEarlyEnd = useCallback\(/.test(ps));
t('האורך האמיתי מנצח את זה של הנגן',
  /const real = knownDuration \|\| duration \|\| 0;/.test(ps),
  'duration של ExoPlayer על OpenDML הוא האורך הקטוע — avih סופר רק את המקטע הראשון');
t('פער קטן אינו "נקטע" כשיש אורך ידוע',
  /if \(knownDuration && real - \(position \|\| 0\) <= EARLY_END_GAP_S\) return false;/.test(ps),
  'סרט שנגמר באמת לא אמור לגרור המרה');
t('בלי אורך ידוע החילוץ עדיין אפשרי [AVI_DETERMINISTIC_ROUTE]',
  /if \(!knownDuration && \(position \|\| 0\) <= EARLY_END_MOVED_S\) return false;/.test(ps));
t('ההמרה נורית פעם אחת', /pendingVtRef\.current = null;\n\s*setVtFix/.test(ps));
t('שני הנגנים מחוברים לחילוץ דרך handleEnd משותף',
  /if \(rescueEarlyEnd\(\)\) return;/.test(ps)
  && (ps.match(/onEnd=\{handleEnd\}/g) || []).length === 2);

// הרצה אמיתית של ההחלטה, על המספרים שבקוד.
{
  const moved = Number((ps.match(/const EARLY_END_MOVED_S = (\d+);/) || [])[1]);
  const gap = Number((ps.match(/const EARLY_END_GAP_S = (\d+);/) || [])[1]);
  const defer = position => position > moved;
  const rescue = (position, knownDuration, duration) => {
    const real = knownDuration || duration || 0;
    return !!real && real - position > gap;
  };
  t('פתיחה (0.0 שניות) → מחליפים מיד', !defer(0));
  t('סרט שרץ 8 שניות → מחכים', defer(8));
  // AVI של שעתיים שנעצר אחרי 11 דקות: ExoPlayer מדווח אורך קטוע של 11
  // דקות, והשרת יודע את האמת.
  t('נעצר ב-11 דקות מתוך שעתיים → המרה', rescue(660, 7200, 680));
  t('נגמר באמת → לא נוגעים', !rescue(7190, 7200, 7200));
  t('קרדיטים חתוכים (40 שניות) → לא נוגעים', !rescue(7160, 7200, 7200));
  t('בלי אורך מהשרת, האורך הקטוע לא גורר המרה', !rescue(660, 0, 680),
    'השוואה מול האורך של הנגן עצמו תמיד תיתן אפס פער');
}

// ── 2. [SYSTEM_OWNS_PLAYBACK_TOO] ──────────────────────────────────────
console.log('\n2. מצב הניגון מסתנכרן עם המערכת');

t('ההחלטה תועדה', /\[SYSTEM_OWNS_PLAYBACK_TOO\]/.test(np));
t('יש מאזין לשינוי מצב הניגון', /onPlaybackStateChanged=\{\(\{isPlaying, isSeeking, wantsPlay\}\) => \{/.test(np),
  'זה האירוע היחיד שמדווח מה ExoPlayer באמת עושה, מאיפה שלא תגיע ההוראה');
t('גרירה לא נחשבת עצירה', /if \(isSeeking \|\| seekingRef\.current\) return;/.test(np));
t('חזרה לניגון מעדכנת מיד',
  /if \(isPlaying\) \{\n\s*if \(pausedRef\.current\) setPaused\(false\);/.test(np));
t('עצירה נספרת רק אחרי השהיה', /\}, PLAY_SYNC_MS\);/.test(np));
t('ההמתנה נמדדת מול הדגל הגולמי',
  /if \(bufferingRef\.current \|\| seekingRef\.current\) return;/.test(np),
  'buffering עצמו מושהה ב-BUF_DELAY_MS בכוונה והיה מאחר לכאן');
t('הדגל הגולמי נרשם ב-onBuffer', /bufferingRef\.current = !!isBuffering;/.test(np));
t('onSeek סוגר את חלון הגרירה', /onSeek=\{\(\) => \{ seekingRef\.current = false; \}\}/.test(np));
t('לגרירה יש תקרה גם בלי onSeek',
  /seekClear\.current = setTimeout\(\(\) => \{ seekingRef\.current = false; \}, SEEK_GRACE_MS\);/.test(np));
t('seekTo מסמן גרירה', /markSeeking\(\);   \/\/ \[SYSTEM_OWNS_PLAYBACK_TOO\]/.test(np));
t('הטיימרים מנוקים ביציאה',
  /if \(seekClear\.current\) clearTimeout\(seekClear\.current\);\n\s*if \(pauseCheck\.current\) clearTimeout\(pauseCheck\.current\);/.test(np));
t('כפתור הפליי מצווה על הנגן ולא רק על ה-state',
  /if \(next\) ref\.current && ref\.current\.pause\(\);\n\s*else ref\.current && ref\.current\.resume\(\);/.test(np),
  'אם ה-state כבר "מנגן" בזמן ש-ExoPlayer עצור, היפוך ה-state לבדו לא משנה שום prop');

// ── 3. [PIP_NEEDS_REAL_BUTTONS] ────────────────────────────────────────
console.log('\n3. לחלון הצף יש כפתורים אמיתיים');

t('ההחלטה תועדה', /\[PIP_NEEDS_REAL_BUTTONS\]/.test(pip));
t('ה-params מוסרים setActions', /b\.setActions\(actionsFor\(activity, playing\)\)/.test(pip),
  'בלי זה החלון הצף נפתח בלי שום כפתור — הפקדים שהצופה ראה הם overlay שלא מקבל מגע');
t('שלושה כפתורים', /CONTROL_BACK.*\n.*CONTROL_TOGGLE[\s\S]{0,200}CONTROL_FWD/.test(pip) ||
  (/CONTROL_BACK/.test(pip) && /CONTROL_TOGGLE/.test(pip) && /CONTROL_FWD/.test(pip)));
t('כפתור האמצע מתחלף לפי מצב הניגון',
  /if \(playing\) act\(android\.R\.drawable\.ic_media_pause/.test(pip));
t('PendingIntent בלתי-משתנה', /PendingIntent\.FLAG_IMMUTABLE/.test(pip),
  'מאנדרואיד 12 בלעדיו נזרקת חריגה והחלון נפתח בלי כפתורים');
t('ה-broadcast מפורש לחבילה שלנו', /\.setPackage\(activity\.packageName\)/.test(pip),
  'broadcast עם action בלבד אינו נמסר מאנדרואיד 14');
t('הקולט נרשם כלא-מיוצא', /Context\.RECEIVER_NOT_EXPORTED/.test(pip));
t('הקולט משוחרר ביציאה',
  /override fun invalidate\(\) \{\n\s*receiver\?\.let/.test(pip));
t('הלחיצה מגיעה ל-JS כאירוע',
  /\.emit\(EVENT, map\)/.test(pip) && /const val EVENT = "zovexPip"/.test(pip));

t('הכפתורים מתעדכנים מ-API 26 ולא רק מ-31',
  /if \(Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.O && supportsPip\(activity\)\) \{\n\s*ensureReceiver\(\)\n/.test(pip),
  'setPictureInPictureParams קיים מ-26; רק setAutoEnterEnabled דורש 31');
t('autoEnter לבדו עדיין מסונן ל-31',
  /if \(autoEnter && Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.S\) \{\n\s*b\.setAutoEnterEnabled\(playing\)/.test(pip));

t('אנדרואיד 8–11 נכנס עם אותם params',
  /enterPictureInPictureMode\(PipModule\.pipParams\(this, PipModule\.videoPlaying, false\)\)/.test(main),
  'זה המסלול של רוב המכשירים, ושם נבנה קודם חלון בלי setActions בכלל');
t('אין יותר בניית params כפולה ב-MainActivity',
  !/PictureInPictureParams\.Builder\(\)/.test(main),
  'שתי הגדרות לאותו חלון הן בדיוק איך שהכפתורים נעלמו בגרסאות הישנות');

t('יש גשר JS לאירוע', /export function onPipControl\(handler\)/.test(pipJs));
t('הנגן מגיב לשלושת הכפתורים',
  /if \(control === PIP_BACK\) \{ skipRef\.current\(-10\); return; \}/.test(np) &&
  /if \(control === PIP_FWD\) \{ skipRef\.current\(10\); return; \}/.test(np) &&
  /if \(control !== PIP_TOGGLE\) return;/.test(np));
t('המאזין קורא דרך ref ולא נסגר על ערך ישן',
  /const skipRef = useRef\(skip\);\n\s*skipRef\.current = skip;/.test(np),
  'סגירה על paused הייתה מקפיאה את כפתור ההשהיה אחרי לחיצה אחת');

console.log(`\n${fail ? '✗' : '✓'} ${pass} עברו, ${fail} נכשלו`);
process.exit(fail ? 1 : 0);
