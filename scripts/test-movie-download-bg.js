#!/usr/bin/env node
/**
 * test-movie-download-bg — הורדת סרט ממשיכה ברקע, עם התראה וכפתור ביטול.
 *
 * דוד: "אין ביטול, ואני רוצה ממש שזה יפעל ברקע — שאני אראה בטלפון התראה
 * שזה פועל ברקע וזה ממשיך להוריד, שבהתראה יהיה לי כפתור ביטול אם אני רוצה".
 *
 * הורדה אמיתית אי אפשר לבדוק כאן. מה שכן אפשר לבדוק זה כל מה שמחזיר את
 * הבאג בשקט: שירות שלא נרשם במניפסט, הצפנה שרצה ב-JS ולכן מתה עם המסך,
 * מסך שלא בודק בפתיחה אם הורדה כבר רצה, או קובץ מוצפן שנשאר בלי כניסה
 * ברשימה כי האפליקציה הייתה סגורה כשהוא נגמר.
 *
 *     node scripts/test-movie-download-bg.js
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const has = p => fs.existsSync(path.join(root, p));

let pass = 0, fail = 0;
const t = (name, got, why) => {
  if (got === true) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log(`  ✗ ${name}${why ? '\n      ' + why : ''}`); }
};

const SVC = 'android/app/src/main/java/com/zovexapp/DownloadService.kt';
const MOD = 'android/app/src/main/java/com/zovexapp/MovieDownloadModule.kt';
const svc = read(SVC);
const mod = read(MOD);
const pkg = read('android/app/src/main/java/com/zovexapp/PipPackage.kt');
const man = read('android/app/src/main/AndroidManifest.xml');
const sec = read('android/app/src/main/java/com/zovexapp/SecureDownloadModule.kt');
const dl = read('src/api/downloads.js');
const home = read('src/screens/HomeScreen.js');

console.log('\n1. ההורדה יצאה מהאפליקציה לשירות חזית');
t('השירות קיים', has(SVC));
t('הוא Service אמיתי', /class DownloadService : Service\(\)/.test(svc));
t('startForeground עם סוג dataSync', /FOREGROUND_SERVICE_TYPE_DATA_SYNC/.test(svc),
  'בלי סוג, אנדרואיד 14 זורק את השירות מיד');
t('רשום במניפסט', /android:name="\.DownloadService"/.test(man),
  'שירות שלא רשום לא נפתח — ההורדה פשוט לא מתחילה');
t('המניפסט מצהיר על foregroundServiceType', /android:foregroundServiceType="dataSync"/.test(man));
t('ההרשאות קיימות',
  /FOREGROUND_SERVICE_DATA_SYNC/.test(man) && /POST_NOTIFICATIONS/.test(man));
t('המודול רשום ב-PipPackage', /MovieDownloadModule\(ctx\)/.test(pkg),
  'מודול שלא נרשם לא קיים ב-JS, וההורדה נופלת חזרה ל-RNFS בשקט');
t('שם המודול הוא MovieDownloader', /getName\(\) = "MovieDownloader"/.test(mod));
t('ההורדה רצה בחוט נפרד', /thread \{ run\(/.test(svc),
  'הורדה על החוט הראשי חוסמת את השירות ומקבלת ANR');

console.log('\n2. ההתראה — זה מה שהמשתמש רואה כשהוא יוצא');
t('יש כפתור ביטול בהתראה', /"ביטול", cancel\)/.test(svc));
t('הכפתור מפעיל את השירות ולא מסך', /PendingIntent\.getService\(/.test(svc),
  'getActivity היה פותח את האפליקציה במקום לעצור');
t('לחיצה על ההתראה פותחת את האפליקציה', /PendingIntent\.getActivity\(/.test(svc));
t('ההתראה מציגה פס התקדמות', /setProgress\(100, pct, false\)/.test(svc));
t('ההתראה מציגה MB ומהירות', /fmtBytes\(bytes\)/.test(svc) && /MB\/s/.test(svc),
  'אחוז לבדו נראה תקוע על קובץ של 1.6GB');
t('ההתראה לא מצפצפת בכל טיק',
  /IMPORTANCE_LOW/.test(svc) && /setOnlyAlertOnce\(true\)/.test(svc));
t('עדכון ההתראה מוגבל לפעמיים בשנייה', /now - lastPush >= 500/.test(svc));
t('בסיום ההתראה הנייחת מוסרת', /stopForeground\(STOP_FOREGROUND_REMOVE\)/.test(svc));
t('יש התראת סיום', /doneNotification\(/.test(svc));
t('אין התראת סיום על ביטול', /if \(!wasCancelled && nm != null\)/.test(svc),
  'המשתמש ביטל בעצמו — התראה על זה היא רעש');

console.log('\n3. הביטול');
t('הדגל אטומי', /AtomicBoolean/.test(svc),
  'חוט ההורדה קורא אותו, חוט אחר כותב אליו');
t('לולאת ההורדה בודקת את הדגל', /if \(cancelFlag\.get\(\)\) throw InterruptedException/.test(svc));
t('הביטול לא עוצר את השירות מיד', /\/\/ לא עוצרים כאן: חוט ההורדה רואה את הדגל/.test(svc),
  'עצירה מיד הייתה משאירה קובץ חלקי של מאות MB על המכשיר');
t('קובץ חלקי נמחק', /File\(part\)\.delete\(\)/.test(svc));
t('המודול חושף cancel', /fun cancel\(promise: Promise\)/.test(mod));
t('ה-JS חושף ביטול', /export function cancelDownload\(\)/.test(dl));

console.log('\n4. הקובץ נגמר מוצפן גם כשהאפליקציה סגורה');
t('ההצפנה רצה בשירות', /SecureDownloadModule\.encryptSync\(part, secure\)/.test(svc),
  'אם ההצפנה ב-JS, יציאה מהאפליקציה משאירה MP4 גלוי על המכשיר');
t('encryptSync קיים בנייטיב', /fun encryptSync\(/.test(sec));
t('encryptFile משתמש באותו קוד', /promise\.resolve\(encryptSync\(/.test(sec),
  'שני מימושי הצפנה נפרדים = קובץ שהוצפן בדרך אחת ולא נפתח בשנייה');
t('המקור הגלוי נמחק אחרי ההצפנה', /src\.delete\(\)/.test(sec));
t('היעד נמחק אם ההצפנה נכשלה', /dst\.delete\(\)/.test(sec));

console.log('\n5. הורדה שנגמרה כשהאפליקציה הייתה סגורה');
t('השירות כותב done.json', /\$id\.done\.json/.test(svc),
  'אין לשירות גישה ל-AsyncStorage — זו ההודעה היחידה שהוא יכול להשאיר');
t('ה-JS כותב meta.json לפני ההתחלה', /writeFile\(metaPathFor\(id\)/.test(dl),
  'אחרת אין שום דרך לדעת איזה סרט זה היה');
t('יש פונקציה שמחברת ביניהם', /export async function finalizePendingDownloads\(\)/.test(dl));
t('היא נקראת בעליית המסך', /finalizePendingDownloads\(\)\.catch\(\(\) => \{\}\)\)/.test(home)
  || /\.then\(\(\) => finalizePendingDownloads\(\)/.test(home));
t('שני הקבצים נמחקים אחרי שהכניסה נוספה',
  /unlink\(f\.path\)/.test(dl) && /unlink\(metaPathFor\(id\)\)/.test(dl),
  'אחרת אותה כניסה תתווסף שוב בכל פתיחה');
t('כניסה לא נוספת בלי הקובץ', /await RNFS\.exists\(done\.securePath\)/.test(dl),
  '"הורד" על קובץ שלא קיים = ניגון שנכשל');

console.log('\n6. חזרה לאפליקציה בזמן שההורדה רצה');
t('המסך שואל את השירות מה המצב', /bgStatus\(\)\.then\(/.test(home),
  'בלי זה המסך מציג "הורדה" כאילו כלום לא קורה — וזו בדיוק התחושה שזה התבטל');
t('המסך נרשם לאירועי התקדמות', /bgDownloads\.addListener\(BG_EVENT/.test(home));
t('הוא מסיר את ההרשמה', /return \(\) => sub\.remove\(\)/.test(home),
  'הרשמה שנשארת מצטברת בכל רינדור');
t('השירות משדר גם ל-JS', /\.emit\(EVENT, map\)/.test(svc));
t('שידור כשה-JS מושהה לא מפיל את ההורדה', /catch \(_: Throwable\) \{/.test(svc));
t('המודול מממש addListener/removeListeners',
  /fun addListener\(/.test(mod) && /fun removeListeners\(/.test(mod),
  'NativeEventEmitter מזהיר בלעדיהם');
t('אותה המרה למצב התקדמות לשני המסלולים', /export function bgProgress\(st\)/.test(dl),
  'ה-UI לא צריך לדעת מי מהשניים מוריד');

console.log('\n7. כפתור הביטול באפליקציה — "אין ביטול"');
t('הצ\'יפ הוא כפתור ולא תווית', /onPress=\{\(\) => onCancelDownload\?\.\(id\)\}/.test(home));
t('ה-prop מועבר מה-HomeScreen', /onCancelDownload=\{handleCancelDownload\}/.test(home));
t('הוא מועבר גם לשורות הפרקים',
  (home.match(/onCancelDownload=\{onCancelDownload\}/g) || []).length >= 2);
t('יש אישור לפני ביטול', /לעצור את ההורדה ולמחוק את מה שירד\?/.test(home),
  'לחיצה בטעות על צ\'יפ ההתקדמות אחרי 40 דקות הורדה');
t('הביטול עובר דרך השירות', /cancelDownload\(\)\.catch/.test(home),
  'ביטול ב-JS לא עוצר שירות נייטיבי');
t('אין ביטול בשלב ההצפנה', /\/\/ ההצפנה כבר רצה על הקובץ המלא/.test(home),
  'ביטול שם זורק הורדה שנגמרה, בשביל חלון של שניות');
t('ביטול אינו מוצג כשגיאה', /if \(!e\?\.cancelled\)/.test(home));
t('ההורדה מסמנת ביטול בנפרד', /\{cancelled: true\}/.test(dl));

console.log('\n8. גיבוי למכשיר שבו המודול חסר');
t('מסלול RNFS נשאר', /async function downloadWithRnfs\(/.test(dl));
t('הוא נבחר רק בלי המודול', /if \(!MovieDownloader\) return downloadWithRnfs\(/.test(dl));
t('אין הורדה בלי הצפנה',
  (dl.match(/רכיב ההצפנה אינו זמין בגרסה הזו/g) || []).length >= 2,
  'וידאו גלוי על המכשיר הוא בדיוק מה שתוקן כאן');
t('הורדה כפולה נדחית', /promise\.reject\("BUSY"/.test(mod));

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
