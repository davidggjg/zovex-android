#!/usr/bin/env node
/**
 * test-bg-download — ההורדה ממשיכה ברקע, ואפשר לבטל אותה.
 *
 * דוד: "אם אני לוחץ הורדה אין לי ביטול, ואם אני יוצא מהאפליקציה וחוזר
 * זה מתבטל — אני רוצה שזה יפעל ברקע".
 *
 * אי אפשר לבדוק כאן הורדה אמיתית, אבל אפשר לבדוק את מה שנשבר בשקט:
 * מודול שלא נרשם, מסך שלא בודק בפתיחה אם כבר רצה הורדה, או כפתור
 * ביטול שמוסתר בדיוק בזמן ההורדה — כל אחד מהם מחזיר את הבאג.
 *
 *     node scripts/test-bg-download.js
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

const KT = 'android/app/src/main/java/com/zovexapp/ApkDownloadModule.kt';
const kt = read(KT);
const pkg = read('android/app/src/main/java/com/zovexapp/PipPackage.kt');
const js = read('src/components/UpdateScreen.js');

console.log('\n1. הצד הנייטיבי — ההורדה שייכת למערכת, לא לאפליקציה');
t('המודול קיים', fs.existsSync(path.join(root, KT)));
t('משתמש ב-DownloadManager של המערכת', /android\.app\.DownloadManager/.test(kt),
  'הורדה בתוך התהליך נהרגת ברגע שאנדרואיד מחליט לפנות זיכרון');
t('המודול רשום ב-PipPackage', /ApkDownloadModule\(ctx\)/.test(pkg),
  'מודול שלא נרשם פשוט לא קיים ב-JS, וההורדה נופלת חזרה למסלול הישן');
t('שם המודול הוא ApkDownloader', /getName\(\) = "ApkDownloader"/.test(kt));

console.log('\n2. מה שמאפשר לחזור ולמצוא את ההורדה');
t('המזהה נשמר בין הפעלות', /SharedPreferences|getSharedPreferences/.test(kt),
  'בלי לשמור את המזהה, אפליקציה שנפתחת מחדש לא יודעת שההורדה קיימת');
t('יש שאילתת מצב', /fun status\(/.test(kt));
t('יש ביטול', /fun cancel\(/.test(kt));
t('יש ניקוי אחרי הצלחה', /fun clear\(/.test(kt),
  'בלי זה השאילתה הבאה מדווחת שוב "הסתיים" ופותחת את המתקין פעמיים');

console.log('\n3. היעד נגיש גם למערכת וגם למתקין');
t('הורדה לתיקיית הקבצים החיצונית',
  /setDestinationInExternalFilesDir/.test(kt),
  'DownloadManager הוא תהליך אחר ואין לו גישה לאחסון הפרטי שלנו');
t('הנתיב מכוסה ב-FileProvider',
  /<external-files-path/.test(read('android/app/src/main/res/xml/file_paths.xml')),
  'בלי זה ApkInstaller לא יכול למסור את הקובץ למתקין המערכת');
t('קובץ זעיר נפסל', /MIN_SIZE/.test(kt),
  'דף שגיאה שירד בהצלחה הוא "התקנה נכשלה" בלי שום הסבר');

console.log('\n4. המסך — חזרה לאפליקציה מוצאת את ההורדה');
t('בדיקת מצב בפתיחת המסך',
  /ApkDownloader\.status\(\)\.then\(st => \{/.test(js),
  'בלי זה אפשר להוריד ברקע כמה שרוצים — המסך פשוט לא יודע');
t('מעקב חוזר אחרי הורדה שכבר רצה',
  /setMode\('downloading'\);\s*\n\s*onStatus\(st\);\s*\n\s*watch\(\);/.test(js));
t('המעקב נעצר כשהמסך נסגר', /return \(\) => \{ alive = false; stopPoll\(\); \};/.test(js),
  'טיימר שנשאר חי אחרי שהמסך נסגר ממשיך לרנדר רכיב שלא קיים');

console.log('\n5. ביטול');
t('כפתור ביטול בזמן הורדה',
  /mode === 'downloading' \? \{label: 'ביטול ההורדה', onPress: cancel\}/.test(js));
t('הכפתור השני אינו מוסתר בזמן הורדה',
  !/\{!!secondary && !busy &&/.test(js),
  'זה בדיוק הרגע שבו צריך אותו');
t('ביטול עוצר גם את מסלול הגיבוי', /RNFS\.stopDownload\(jobRef\.current\)/.test(js));
t('ביטול יזום אינו מוצג כתקלה', /if \(cancelled\.current\)/.test(js));

console.log('\n6. מה שהמשתמש רואה');
t('כתוב שאפשר לצאת', /אפשר לצאת מהאפליקציה — ההורדה ממשיכה ברקע/.test(js),
  'אין שום דרך אחרת לדעת שזה בטוח');
t('הכפתור הראשי אומר "ברקע"', /mode === 'downloading' \? 'מוריד ברקע…'/.test(js));
t('הפסקה מוסברת', /pausedText/.test(kt),
  'פס שעומד בלי סיבה נראה כמו תקיעה');

console.log('\n7. גיבוי למכשיר שבו שירות ההורדות כבוי');
t('יש מסלול גיבוי', /const startLegacy = useCallback/.test(js));
t('הנפילה למסלול הגיבוי שקטה', /\/\/ שירות ההורדות כבוי במכשיר\. ממשיכים במסלול הגיבוי בשקט\./.test(js));
t('המתקין מקבל את הנתיב הנכון', /openInstaller\(donePath\.current \|\| dest\)/.test(js),
  'הקובץ של DownloadManager יושב בתיקייה אחרת מזו של RNFS');

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
