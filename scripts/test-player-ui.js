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
// שתי הבדיקות האלה נכתבו בסיבוב הקודם, כשהכפתור היה לבדו. אחרי
// [ACTION_ROW_WRAP] (סעיף 8) הכוונה הפוכה: בטלפון של 360dp השורה
// נשברת לשתיים, והכפתור מקבל את חצי הרוחב — שם שתי שורות קצרות
// עדיפות על "הס…". הגופן ירד ל-12.5 עם lineHeight קבוע, כדי ששתי
// השורות ייכנסו לגובה הכפתור.
t('הטקסט יכול לרדת לשתי שורות',
  /<Text style=\{mdStyles\.rmTxt\} numberOfLines=\{2\}>/.test(hs));
t('גודל הגופן הותאם לטקסט ולא לאימוג׳י',
  /rmTxt: \{fontSize: 12\.5,/.test(hs) && /lineHeight: 15/.test(hs),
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
  /onPress=\{\(\) => onRemoveFromHistory\(active, onClose\)\}/.test(hs) &&
  /after && after\(\);/.test(hs),
  'קודם onClose רץ מיד, גם כשלא באמת רצו למחוק');
t('ההחזרה למצב הקודם בכישלון נשמרה',
  /setHistory\(prev\);[^\n]*\n\s*Alert\.alert\('ההסרה נכשלה'/.test(hs));
t('ניקוי ההיסטוריה המלא לא נשבר',
  /Alert\.alert\('ניקוי היסטוריה',/.test(hs));

// ── 2. הנגן מדווח למערכת ─────────────────────────────────────────────────
console.log('\n2. הטלפון יודע מה מתנגן');

// [LIVE_HAS_NO_NOTIFICATION] שתי הבדיקות שהיו כאן קיבעו
// ‎showNotificationControls={!isLive}‎ בנימוק "התראה עם סרגל התקדמות ריק
// מבלבלת". הנימוק נפל מול דיווח מהשטח: "אני לוחץ עצור זה לא מגיב, אפילו
// למעלה... יש לי כפתור למעלה אם אני גולל למקום של ה-WiFi — בשידורים חיים
// אין את זה". ההיעדרות היא שמבלבלת, לא הסרגל. media3 ממילא לא מצייר סרגל
// על אורך לא ידוע.
t('showNotificationControls דולק',
  /\n\s*showNotificationControls\n/.test(np));
t('גם בשידור חי', !/showNotificationControls=\{!isLive\}/.test(np),
  'שידור חי בלי שום פקד בהתראה היה התלונה עצמה');
t('playInBackground דולק', /playInBackground=\{!isLive\}/.test(np),
  'בלעדיו ההתראה נעלמת ברגע שהמסך נכבה');
t('יש metadata להתראה', /metadata=\{vidMetadata\}/.test(np));
t('הכותרת היא שם הסרט', /title: title \|\| 'ZOVEX',/.test(np));
t('יש תמונה', /imageUri: poster \|\| undefined,/.test(np));
t('poster הוא prop של הנגן', /^\s{2}poster = '',$/m.test(np));
t('המסך מעביר את הפוסטר', /poster=\{movie\.poster_url \|\| ''\}/.test(ps));

t('אין VideoPlaybackService של RNV [ZV_PLAYER_CORE]',
  !/brentvatne/.test(mf));
t('התראה דרך MediaNotif/PipModule',
  /showMediaNotif/.test(read('src/components/ZvVideo.js')));
t('שירותי ההורדה וההעלאה לא נפגעו',
  /\.DownloadService/.test(mf) && /\.UploadService/.test(mf) &&
  (mf.match(/android:foregroundServiceType="dataSync"/g) || []).length >= 2);

// ── 3. הספינר וכפתור ההפעלה ──────────────────────────────────────────────
console.log('\n3. הספינר במקום הכפתור, לא מעליו');

// ‎&& !buffering‎ נוסף בסעיף 7: גם טעינה באמצע הסרט מדליקה את הגלגל,
// ולכן גם אז הכפתור חייב לפנות לו את המקום.
t('כפתור ההפעלה מצויר רק כשמוכן ולא בטעינה',
  /\{ready && !buffering \? \(\s*\n\s*<TouchableOpacity style=\{styles\.cbtn\}/.test(np));
t('בזמן הטעינה יש מקום ריק בדיוק בגודלו',
  /\) : \(\s*\n\s*<View style=\{styles\.cbtn\} \/>\s*\n\s*\)\}/.test(np),
  'בלי זה כפתורי הדילוג שלצדדים זזים ברגע שהסרט נטען');
t('הספינר עדיין קיים', /<ActivityIndicator color=\{ACCENT\} size="large" \/>/.test(np));
t('הספינר בכל מצב שבו אין תמונה', /\{\(!ready \|\| \(buffering && !isLive\)\) && \(/.test(np),
  'היה ‎!ready‎ בלבד, וזה בדיוק מה שהשאיר את הגרירה בלי שום חיווי');
t('הודעת השידור החי נשארה', /\{!!liveMsg && <Text style=\{styles\.liveMsg\}/.test(np));
t('כפתורי הדילוג לא נגענו בהם',
  (np.match(/onPress=\{\(\) => skip\(-?10\)\}/g) || []).length === 2);
// [SYSTEM_OWNS_PLAYBACK_TOO] הכפתור עודנו מהפך ועודנו מרענן את
// הפקדים — ועכשיו גם מצווה על הנגן ישירות. בלי זה, כשהמערכת
// עצרה מבחוץ וה-state נשאר "מנגן", לחיצה על ▶ לא עשתה כלום.
t('כפתור ההשהיה מהפך ומרענן פקדים',
  /const next = !pausedRef\.current;\n\s*setPaused\(next\);/.test(np) && /poke\(\);\n\s*\}\}>/.test(np));

// ── 4. ספינר נצחי ────────────────────────────────────────────────────────
console.log('\n4. אף מסלול לא נגמר בהמתנה אינסופית');
// דווח, עם צילום מסך: 0:00 / 0:00, ספינר, "תקוע ככה". ההערה שבקוד
// מתארת את הכשל הזה במדויק — ExoPlayer נשאר ב-BUFFERING בלי onLoad
// ובלי onError — אבל השומר שנבנה בשבילו רץ רק בשידור חי.

t('אין שעוני JS [ZV_PLAYER_CORE]', !/VOD_WAIT_MS|LIVE_WAIT_MS|watchdog: true/.test(np));
t('התאוששות בנייטיב', /No JS watchdog/.test(np));
t('הצופה רואה מה קורה', /'טוען את הסרט…'/.test(np));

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
  /variantCount\(src, isLive\)/.test(read('src/components/TvNativePlayer.js')));

// ── 6. סרט שהורד ─────────────────────────────────────────────────────────
console.log('\n6. הורדה שנכשלה לא מגיעה ל-WebView');
// דווח: סרט שהורד עד הסוף הציג "לא הצלחתי לנגן את הפריט הזה — direct 4".
// direct 4 הוא MEDIA_ERR_SRC_NOT_SUPPORTED של ה-WebView, כלומר הסרט כבר
// נפל עד סוף השרשרת. ושם אין לו סיכוי: השרת המקומי מכריז video/mp4 על
// כל קובץ, גם MKV, ואין לאן להסלים (vtFallbackSrc דורש כתובת /stream).

t('המסך יודע שזו הורדה', /const isDownload = !!movie\.__isDownload;/.test(ps));
t('כשל נייטיבי = מסך שגיאה, לא WebView',
  /nativeFailed \? \(/.test(ps) && /לא ניתן לנגן את ההורדה/.test(ps));
t('יש דרך לצאת', /<Text style=\{styles\.dlErrBtnTxt\}>חזרה<\/Text>/.test(ps));
t('אין useNative/browserFirst', !/useNative|browserFirstLive/.test(ps));

// הסיבה שהנגן הנייטיב נכשל מלכתחילה: כתובת מקומית היא /<token> בלי
// סיומת, ולכן הענף "בלי סיומת" ניחש HLS ראשון על קובץ וידאו רגיל.
const lsrc2 = read('src/utils/liveSource.js');
t('כתובת מקומית מקבלת ניסיון אחד progressive',
  /if \(!isLive\) return \[\{url: u\}\];/.test(lsrc2));

// ── 7. גלגל טעינה באמצע הסרט ─────────────────────────────────────────────
console.log('\n7. גלגל טעינה גם אחרי שהסרט כבר נפתח');
// "אם אני מעביר קצת אז זה טוען את התוכן, זה כאילו עושה גלגל טעינה —
//  אצלנו זה לא מראה את גלגל הטעינה, זה לא מראה כלום."

t('onBuffer מחובר', /onBuffer=\{\(\{isBuffering\}\) => \{[\s\S]{0,200}markBuffering\(!!isBuffering\);/.test(np),
  'זה האירוע היחיד שמבדיל בין "ממתין לנתונים" לבין "מנגן"');
t('יש מצב buffering', /const \[buffering, setBuffering\] = useState\(false\);/.test(np));
t('הדלקה מושהית, כיבוי מיידי',
  /if \(!on\) \{ setBuffering\(false\); return; \}/.test(np) &&
  /setTimeout\(\(\) => setBuffering\(true\),/.test(np) && /LIVE_BUF_DELAY_MS : BUF_DELAY_MS/.test(np),
  'בלי ההשהיה הגלגל מהבהב על כל גמגום של חלק שנייה');
t('ההשהיה מוגדרת פעם אחת', /const BUF_DELAY_MS = 350;/.test(np));
t('הטיימר מתנקה בפירוק',
  /if \(bufTimer\.current\) clearTimeout\(bufTimer\.current\);\n  \}, \[\]\);/.test(np));
t('מתאפס בהחלפת מקור',
  /setSrcVariant\(0\); setNativeLive\(false\); markBuffering\(false\);/.test(np),
  'טיימר תלוי ועומד לא ידליק גלגל על מקור חדש');
t('onLoad מכבה אותו', /setReady\(true\);[\s\S]{0,80}markBuffering\(false\);/.test(np));
t('השכבה מוצגת גם על buffering', /\{\(!ready \|\| \(buffering && !isLive\)\) && \(/.test(np));
t('כפתור ההפעלה לא נחת על הגלגל',
  /\{ready && !buffering \? \(/.test(np),
  'אותו תיקון של סעיף 3, גם במצב החדש');
t('ההחלטה תועדה', /\[MID_PLAY_SPINNER\]/.test(np));
t('ההוכחה שהאירוע קיים בגרסה שלנו',
  /onBuffer\?: \(e: OnBufferData\) => void; \/\/Android, iOS/.test(np) &&
  /OnBufferData = Readonly<\{isBuffering: boolean\}>/.test(np));
t('אין מנוע WebView', !/addEventListener\('waiting'/.test(ps));

// ── 8. שורת הפעולות בטלפון צר ────────────────────────────────────────────
console.log('\n8. "הס…" — שורת הפעולות בטלפון צר');

t('יש רוחב מינימלי לכפתורי המשנה', /const SEC_BTN_MIN = 78;/.test(hs),
  'בלעדיו flexBasis:0 גורם לכך ששום כפתור לעולם אינו "גדול מדי", ולכן flexWrap לא נדרך אף פעם');
t('הוא מוחל על ארבעת הכפתורים',
  (hs.match(/minWidth: SEC_BTN_MIN/g) || []).length >= 4);
t('ההחלטה תועדה', /\[ACTION_ROW_WRAP\]/.test(hs));
t('התווית יכולה לרדת לשתי שורות',
  /<Text style=\{mdStyles\.rmTxt\} numberOfLines=\{2\}>/.test(hs),
  'עדיף שתי שורות קצרות מאשר "הס…"');

// ── [WHO_FAILED_OUT_LOUD] הקוד של הכשל יוצא החוצה ──────────────────────
console.log('\n9. הנגן שוויתר אומר למה');

// nativeErr נכנס עד כה רק למסך השגיאה של ה-HTML, כלומר נראה רק כשגם
// ה-WebView נכשל — בדיוק הפוך ממה שצריך. בהקלטה של דוד הנגן הנייטיבי
// הציג 0:00 / 2:30:02 בשנייה 7.1 ובשנייה 7.5 כבר רץ ה-WebView; הסרט עלה
// ב-13.7. אי אפשר היה לדעת מהסרטון איזה משלושת הענפים ב-onError רץ.
{
  const psRaw = read('src/screens/PlayerScreen.js');
  const ps2 = psRaw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  t('הכשל מוצג במסך השגיאה עם הקוד',
    /nativeErr/.test(ps2) && /errBrief/.test(ps2));
  t('בלי לחסום לחיצות', /styles\.liveSwitch\} pointerEvents="none"/.test(ps2));
  t('errBrief מחזיר קוד ותיאור',
    /x\.errorString \|\| x\.errorException \|\| x\.message/.test(ps2));
  t('ומציג מסלול', /e\.zvRoute/.test(ps2));
  t('אין NATIVE_ERR ב-HTML', !/NATIVE_ERR = /.test(psRaw));
}
console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
