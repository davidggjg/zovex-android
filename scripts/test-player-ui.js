#!/usr/bin/env node
/**
 * test-player-ui — שלוש הערות של דוד על הממשק, בשורה אחת.
 *
 * 1. "יש סתם כפתור פח, אני יודע שהוא מוחק מההיסטוריה אבל אנשים צריכים
 *    לדעת שהוא מוחק מההיסטוריה — את לא יכולה לשים אייקון של פח וזה
 *    ייקח."
 *
 * 2. "הנגן לא מאוחד, הוא לא משדר לטלפון את הנתונים, הטלפון לא יודע אם
 *    מתנגן משהו, לא נותן עצור, לא נותן כלום."
 *
 * 3. "הכפתור של הפליי לא משתתף פעולה עם הגלגלת שמסתובבת, הוא גם יותר
 *    גדול מזה."
 *
 *     node scripts/test-player-ui.js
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

const np = read('src/components/NativePlayer.js');
const hs = read('src/screens/HomeScreen.js');
const ps = read('src/screens/PlayerScreen.js');
const mf = read('android/app/src/main/AndroidManifest.xml');

// ── 1. כפתור הפח ─────────────────────────────────────────────────────────
console.log('\n1. הכפתור אומר מה הוא עושה, ושואל לפני');

t('אין יותר אימוג׳י פח בכפתור', !/<Text style=\{mdStyles\.rmTxt\}>🗑<\/Text>/.test(hs),
  'אימוג׳י מצויר אחרת בכל מכשיר — אותה בעיה שכבר תועדה על ה-⏩ בנגן');
t('יש טקסט במקומו', /הסר מהרשימה/.test(hs));
t('הטקסט לא נשבר לשתי שורות',
  /<Text style=\{mdStyles\.rmTxt\} numberOfLines=\{1\}>/.test(hs));
t('גודל הגופן הותאם לטקסט ולא לאימוג׳י',
  /rmTxt: \{fontSize: 13,/.test(hs),
  '18 היה גודל של אימוג׳י בודד');
t('כפתור הטלוויזיה כבר לא ברוחב של אימוג׳י',
  !/rmBtn: IS_TV\s*\n\s*\?\s*\{width: 52,/.test(hs));

t('המחיקה שואלת קודם',
  /Alert\.alert\(\s*\n?\s*'הסרה מהרשימה',/.test(hs),
  'מחיקה בלחיצה אחת מכפתור שאי אפשר לדעת מה הוא עושה');
t('השאלה מזכירה את שם הפריט', /item\?\.title \|\| 'הפריט'/.test(hs));
t('השאלה אומרת שהתוכן נשאר',
  /התוכן עצמו יישאר בקטלוג ואפשר לצפות בו שוב/.test(hs));
t('יש ביטול והוא ברירת המחדל',
  /\{text: 'ביטול', style: 'cancel'\}/.test(hs));
t('ההסרה מסומנת כהרסנית', /\{text: 'הסר', style: 'destructive'/.test(hs));
t('החלון נסגר רק אחרי אישור',
  /onPress=\{\(\) => onRemoveFromHistory\(item, onClose\)\}/.test(hs) &&
  /after && after\(\);/.test(hs),
  'קודם onClose רץ מיד, גם כשלא באמת רצו למחוק');
t('ההחזרה למצב הקודם בכישלון נשמרה',
  /setHistory\(prev\);[^\n]*\n\s*Alert\.alert\('ההסרה נכשלה'/.test(hs));
t('ניקוי ההיסטוריה המלא לא נשבר',
  /Alert\.alert\('ניקוי היסטוריה',/.test(hs));

// ── 2. הנגן מדווח למערכת ─────────────────────────────────────────────────
console.log('\n2. הטלפון יודע מה מתנגן');

t('showNotificationControls דולק', /showNotificationControls=\{!isLive\}/.test(np));
t('לא בשידור חי', /showNotificationControls=\{!isLive\}/.test(np),
  'התראה עם סרגל התקדמות ריק מבלבלת');
t('playInBackground דולק', /playInBackground=\{!isLive\}/.test(np),
  'בלעדיו ההתראה נעלמת ברגע שהמסך נכבה');
t('יש metadata להתראה', /metadata=\{\{/.test(np));
t('הכותרת היא שם הסרט', /title: title \|\| 'ZOVEX',/.test(np));
t('יש תמונה', /imageUri: poster \|\| undefined,/.test(np));
t('poster הוא prop של הנגן', /^\s{2}poster = '',$/m.test(np));
t('המסך מעביר את הפוסטר', /poster=\{movie\.poster_url \|\| ''\}/.test(ps));

t('VideoPlaybackService מוצהר',
  /com\.brentvatne\.exoplayer\.VideoPlaybackService/.test(mf),
  'בלי השירות הדגל showNotificationControls לא עושה כלום');
t('סוג השירות הוא mediaPlayback',
  /VideoPlaybackService"[\s\S]{0,120}android:foregroundServiceType="mediaPlayback"/.test(mf));
t('יש intent-filter של MediaSessionService',
  /androidx\.media3\.session\.MediaSessionService/.test(mf));
t('exported=false', /VideoPlaybackService"\s*\n\s*android:exported="false"/.test(mf));
t('יש הרשאת FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  /android\.permission\.FOREGROUND_SERVICE_MEDIA_PLAYBACK/.test(mf));
t('שירותי ההורדה וההעלאה לא נפגעו',
  /\.DownloadService/.test(mf) && /\.UploadService/.test(mf) &&
  (mf.match(/android:foregroundServiceType="dataSync"/g) || []).length >= 2);

// ── 3. הספינר וכפתור ההפעלה ──────────────────────────────────────────────
console.log('\n3. הספינר במקום הכפתור, לא מעליו');

t('כפתור ההפעלה מצויר רק כשמוכן',
  /\{ready \? \(\s*\n\s*<TouchableOpacity style=\{styles\.cbtn\}/.test(np));
t('בזמן הטעינה יש מקום ריק בדיוק בגודלו',
  /\) : \(\s*\n\s*<View style=\{styles\.cbtn\} \/>\s*\n\s*\)\}/.test(np),
  'בלי זה כפתורי הדילוג שלצדדים זזים ברגע שהסרט נטען');
t('הספינר עדיין קיים', /<ActivityIndicator color=\{ACCENT\} size="large" \/>/.test(np));
t('הספינר עדיין רק כשלא מוכן', /\{!ready && \(/.test(np));
t('הודעת השידור החי נשארה', /\{!!liveMsg && <Text style=\{styles\.liveMsg\}/.test(np));
t('כפתורי הדילוג לא נגענו בהם',
  (np.match(/onPress=\{\(\) => skip\(-?10\)\}/g) || []).length === 2);
t('ההיגיון של ההשהיה לא השתנה',
  /onPress=\{\(\) => \{ setPaused\(p => !p\); poke\(\); \}\}/.test(np));

// ── 4. ספינר נצחי ────────────────────────────────────────────────────────
console.log('\n4. אף מסלול לא נגמר בהמתנה אינסופית');
// דווח, עם צילום מסך: 0:00 / 0:00, ספינר, "תקוע ככה". ההערה שבקוד
// מתארת את הכשל הזה במדויק — ExoPlayer נשאר ב-BUFFERING בלי onLoad
// ובלי onError — אבל השומר שנבנה בשבילו רץ רק בשידור חי.

t('[VOD_WATCHDOG] מתועד', /\[VOD_WATCHDOG\]/.test(np));
t('השומר כבר לא מוגבל לשידור חי',
  !/if \(!isLive \|\| ready\) \{/.test(np),
  'זה היה התנאי שכיבה אותו בדיוק בסרטים');
t('רץ בכל מצב שאינו מוכן', /if \(ready\) \{ setLiveMsg\(''\); return; \}/.test(np));
t('לסרט יש המתנה ארוכה יותר',
  /const VOD_WAIT_MS = 25000;/.test(np) && /const LIVE_WAIT_MS = 12000;/.test(np),
  'סרט מטלגרם מתחיל לאט יותר מערוץ — עדיף לא לקטוע אחד שהיה מתחיל');
t('ההמתנה נבחרת לפי הסוג', /isLive \? LIVE_WAIT_MS : VOD_WAIT_MS/.test(np));
t('לסרט יש דגל ניסיון משלו',
  /const vodRetried = useRef\(false\);/.test(np) &&
  /else vodRetried\.current = true;/.test(np),
  'שיתוף liveRetried היה גורם לסרט לרשת ניסיון של ערוץ');
t('ניסיון אחד ואז מעבר הלאה',
  /onErrorRef\.current && onErrorRef\.current\(\{watchdog: true\}\);/.test(np));
t('הצופה רואה מה קורה', /'טוען את הסרט…'/.test(np),
  'ספינר עירום לא מבדיל בין "עובד" ל"נתקע"');

// ── 5. ניסיון אחד, לא ארבעה ──────────────────────────────────────────────
console.log('\n5. כתובת הסרט אינה פאנל IPTV');

const lsrc = read('src/utils/liveSource.js');
t('[NOT_XTREAM] מתועד', /\[NOT_XTREAM\]/.test(lsrc));
t('הניחושים מוגבלים לשידור חי', /if \(!isLive\) return \[\{url: u\}\];/.test(lsrc));
t('streamVariants מקבל isLive',
  /export function streamVariants\(url, \{isLive = false\} = \{\}\)/.test(lsrc));
t('buildStreamSource מעביר אותו', /streamVariants\(url, \{isLive\}\)/.test(lsrc));
t('variantCount מעביר אותו',
  /export function variantCount\(url, isLive = false\)/.test(lsrc));
t('הנגן בטלפון מעביר isLive', /variantCount\(curSrc, isLive\)/.test(np));
t('הנגן בטלוויזיה מעביר isLive',
  /variantCount\(curUrl, isLive\)/.test(read('src/components/TvNativePlayer.js')));

// ── 6. סרט שהורד ─────────────────────────────────────────────────────────
console.log('\n6. הורדה שנכשלה לא מגיעה ל-WebView');
// דווח: סרט שהורד עד הסוף הציג "לא הצלחתי לנגן את הפריט הזה — direct 4".
// direct 4 הוא MEDIA_ERR_SRC_NOT_SUPPORTED של ה-WebView, כלומר הסרט כבר
// נפל עד סוף השרשרת. ושם אין לו סיכוי: השרת המקומי מכריז video/mp4 על
// כל קובץ, גם MKV, ואין לאן להסלים (vtFallbackSrc דורש כתובת /stream).

t('[DOWNLOAD_HAS_NO_WEBVIEW] מתועד', /\[DOWNLOAD_HAS_NO_WEBVIEW\]/.test(ps));
t('המסך יודע שזו הורדה', /const isDownload = !!movie\.__isDownload;/.test(ps));
t('יש ענף שגיאה משלה', /const downloadFailed = isDownload && nativeFailed;/.test(ps));
t('והוא מצויר לפני ה-WebView',
  ps.indexOf(') : downloadFailed ? (') > 0 &&
  ps.indexOf(') : downloadFailed ? (') < ps.indexOf('<WebView'));
t('ההודעה אומרת מה לעשות',
  /אפשר למחוק את ההורדה ולהוריד שוב/.test(ps));
t('יש דרך לצאת', /<Text style=\{styles\.dlErrBtnTxt\}>חזרה<\/Text>/.test(ps));
t('useNative לא השתנה לשאר התוכן',
  /const useNative = !isIframe && !!src && !nativeFailed;/.test(ps),
  'ה-WebView נשאר נפילה-אחורה אמיתית לכל מה שאינו הורדה');
t('הסיבה המקורית מקושרת ל-NOT_XTREAM', /ראה \[NOT_XTREAM\]/.test(ps));

// הסיבה שהנגן הנייטיב נכשל מלכתחילה: כתובת מקומית היא /<token> בלי
// סיומת, ולכן הענף "בלי סיומת" ניחש HLS ראשון על קובץ וידאו רגיל.
const lsrc2 = read('src/utils/liveSource.js');
t('כתובת מקומית מקבלת ניסיון אחד progressive',
  /if \(!isLive\) return \[\{url: u\}\];/.test(lsrc2));

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
