#!/usr/bin/env node
/**
 * test-no-video — "שומעים אבל לא רואים את הווידאו".
 *
 * דוד: "חבר שלי אמר לי שיש דברים שכן שומעים אבל לא רואים את הווידאו,
 * אני הלכתי לאותו וידאו ואני כן רואה — כנראה סוגים של טלפונים".
 *
 * הכשל הזה שקט: ExoPlayer לא בוחר רצועת וידאו שאין לה מפענח במכשיר,
 * מנגן את הקול, ולא זורק שום שגיאה. כל סולם הנפילה-אחורה שלנו תלוי
 * בשגיאה, ולכן אף מדרגה בו לא נדרכת.
 *
 * הבדיקות כאן שומרות על שלוש השכבות שמונעות את זה: הטלאי שמסנן את
 * רצועות הווידאו לפי הפסק של ExoPlayer עצמו, הזיהוי בשני הנגנים
 * הנייטיביים, והתאום שלו ב-WebView.
 *
 *     node scripts/test-no-video.js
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

const SH = 'scripts/exoplayer-video-track-support.sh';
const sh = read(SH);
const np = read('src/components/NativePlayer.js');
const tv = read('src/components/TvNativePlayer.js');
const ps = read('src/screens/PlayerScreen.js');

console.log('\n1. הטלאי: הפסק של ExoPlayer עצמו, לא ניחוש לפי mime');
t('הסקריפט קיים', fs.existsSync(path.join(root, SH)));
t('מריץ אחרי npm install בבנייה',
  /bash scripts\/exoplayer-video-track-support\.sh/.test(read('.github/workflows/build-apk.yml')),
  'טלאי שלא רץ הוא טלאי שלא קיים');
t('נשען על getTrackSupport', /info\.getTrackSupport\(/.test(sh),
  'isFormatSupported של החבילה לא בודק פרופיל ורמה בכלל — 10 ביט עובר אותו');
t('FORMAT_HANDLED עובר', /C\.FORMAT_HANDLED/.test(sh));
t('EXCEEDS_CAPABILITIES נשאר ברשימה', /C\.FORMAT_EXCEEDS_CAPABILITIES/.test(sh),
  'רצועה כזאת כן מתנגנת, אולי בקרטוע — פסילה שלה תשלח להמרה בחינם');
t('שאלה שנכשלה לא פוסלת רצועה', /return true;/.test(sh),
  'ספק צריך לפעול לטובת הניגון, לא לטובת ההמרה');
t('הוא idempotent', /if grep -q "zovexTrackPlayable"/.test(sh),
  'הבנייה מריצה אותו אחרי כל npm install');
t('היעדר הטלאי אינו מייצר זיהוי שגוי', /SKIP:/.test(sh) && !/exit 1/.test(sh.split('python3')[1] || ''),
  'בלי הטלאי הסינון רק צר יותר, ולכן מתריעים ולא מפילים את הבנייה');

console.log('\n2. הזיהוי בנגן הטלפון');
t('יש prop onNoVideo', /^\s*onNoVideo,$/m.test(np));
t('התנאי הוא "יש קול, אין וידאו"',
  /!vtr\.length && at\.some\(t => t\.selected\)/.test(np),
  'בלי דרישת הקול, קובץ שלא התחיל בכלל ייראה כמו קובץ בלי תמונה');
t('לא נדלק על שידור חי', /if \(!isLive && !vtr\.length/.test(np),
  'שם פרטי הרצועות מגיעים מאוחר, ויש לו שומר-זמן ושרשרת נגנים משלו');
t('לא נדלק כשאנחנו כבר על ההמרה', /onNoVideo && !vtSrc/.test(np),
  'אחרת זה לופ: ההמרה נטענת, נבדקת, ומומרת שוב');
t('זה לא משנה את ענף onError', /onError && onError\(e\)/.test(np));

console.log('\n3. הזיהוי בנגן הטלוויזיה');
t('אותו תנאי בדיוק',
  /!\(d\?\.videoTracks \|\| \[\]\)\.length &&\s*\n\s*at\.some\(t => t\.selected\) && !vtSrc/.test(tv));
t('נופל לאותו /vt', (tv.match(/const alt = vtFallbackSrc\(src\);/g) || []).length === 2,
  'פעם אחת מהאבחנה ב-onLoad, ופעם אחת מענף השגיאה שהיה שם קודם');
t('בונה מופע נקי למקור החדש', /setReady\(false\);\s*\n\s*setVtSrc\(alt\);/.test(tv),
  'ExoPlayer ממשיך עם המקור הישן כשמחליפים לו רק source');

console.log('\n4. מה המסך עושה עם זה');
t('המסך מחבר onNoVideo', /onNoVideo=\{\(\) => \{/.test(ps));
t('ניסיון אחד בלבד', /if \(vtFix \|\| vtFixFailedRef\.current\) return;/.test(ps),
  'בלי הדגל, כשל בהמרה מחזיר אותנו לאותה אבחנה ומתחיל סיבוב נוסף');

// ── תיקון של ציפייה שהייתה כאן וטעתה ─────────────────────────────────────
//
// כאן נדרש קודם ‎at: Math.max(0, at || 0)‎, בנימוק "קפיצה לתחילת הסרט
// באמצע צפייה היא תקלה בפני עצמה". הנימוק נכון לכל מסלול — חוץ מזה.
//
// ‎_vt_start‎ בשרת מריץ ffmpeg בלי ‎-ss‎ ומגיש ‎-hls_playlist_type event‎,
// כלומר רשימה שגדלה תוך כדי ובכל רגע קיימות בה רק השניות שכבר קודדו.
// בקשת דילוג ל-01:12:00 שלוש שניות אחרי שההמרה התחילה היא בקשה למיקום
// שאינו קיים: הנגן נתקע בקצה, מדווח כשל, המסלול מתחלף, ה-key מתחלף,
// והנגן נטען מחדש. זאת הלולאה שדוד דיווח עליה על קבצי AVI.
//
// לכן המיקום נזנח בכוונה. ראה VT_STARTS_AT_ZERO ב-PlayerScreen
// ו-scripts/test-avi-route.js.
t('מתחיל מאפס, כי /vt מתחיל מאפס',
  /setVtFix\(\{src: alt, at: VT_AT\}\)/.test(ps),
  'דילוג לתוך רשימת event שעדיין גדלה הוא הלולאה עצמה');
t('מחליף key כדי שהמקור יוחלף בפועל',
  /setVtFix\(\{src: alt, at: VT_AT\}\);\s*\n\s*setWvKey/.test(ps));
t('המסלול הוא /vt ולא /vh', /vtFallbackSrc\(buildSrc\(movie, 0\)\)/.test(ps),
  '/vh מתקן קול; כאן הבעיה היא בווידאו');

console.log('\n5. התאום ב-WebView');
t('יש בדיקת וידאו', /function probeVideo\(\)/.test(ps));
t('היא נדלקת ב-playing', /probeAudio\(\);probeVideo\(\);/.test(ps));
t('הסימן הוא webkitVideoDecodedByteCount',
  /vid\.webkitVideoDecodedByteCount/.test(ps));
t('גם videoWidth נבדק', /vid\.videoWidth>0/.test(ps),
  'יש מכשירים שמדווחים בייטים מפוענחים ולא מציגים כלום');
t('דורשת שהקול כן מתפענח', /if\(a>0&&vid\.currentTime>2\.5&&!vid\.paused\)/.test(ps),
  'אחרת כל טעינה איטית מטלגרם תיראה כמו קובץ בלי תמונה');
t('נעצרת אחרי 90 שניות', /if\(ticks>90\)\{vidProbeDone=true;stopVidProbe\(\);\}/.test(ps),
  'דגימה שלא נגמרת היא דליפה');
t('לא מסיקה בדפדפן בלי מדידה', /if\(v===undefined\|\|\(v>0&&vid\.videoWidth>0\)\)/.test(ps));
t('ההודעה מטופלת', /m\.type === 'no_video'/.test(ps));
t('גם שם ניסיון אחד', /if \(!vtFix && !vtFixFailedRef\.current\) \{/.test(ps));

console.log('\n6. מה שלא נשבר');
t('בדיקת הקול נשארה כמו שהייתה',
  /postMsg\(\{type:'no_audio',position:vid\.currentTime\}\)/.test(ps) &&
  /m\.type === 'no_audio'/.test(ps));
t('שתי הדגימות אינן חולקות מצב',
  /audioProbeDone/.test(ps) && /vidProbeDone/.test(ps) &&
  !/vidProbeDone=true;stopAudioProbe/.test(ps));
t('onNoAudio עדיין מחובר', /onNoAudio=\{at => \{/.test(ps));

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
