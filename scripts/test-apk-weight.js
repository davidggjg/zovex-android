#!/usr/bin/env node
/**
 * test-apk-weight — [UNIVERSAL_APK_CARRIED_FOUR_ABIS] מה נכנס ל-APK.
 *
 * דוד שאל אם אפשר להכניס את libVLC ולהישאר מתחת ל-85MB. הבדיקה של ה-APK
 * שפורסם (1.0.132, 68.6MB) הראתה קודם כל משהו אחר:
 *
 *     lib/x86_64        14.2MB
 *     lib/x86           13.7MB
 *     lib/arm64-v8a     13.4MB
 *     lib/armeabi-v7a    9.2MB
 *
 * 27.9MB — 44% מהקובץ — לארכיטקטורות שאף טלפון ואף סטרימר לא מריץ.
 *
 * הסיבה: ‎splits.abi.include‎ מעצב רק את קובצי ה-split. ה-APK
 * **האוניברסלי**, זה שמתפרסם בפועל, אורז כל ארכיטקטורה שאיזושהי תלות
 * הביאה איתה — ו-Firebase, Cast, play-integrity ומפענחי ה-FFmpeg כולם
 * מגיעים עם ארבע. רק ‎ndk.abiFilters‎ מסנן גם אותו.
 *
 * הבדיקה הזאת שומרת על הסינון. בלעדיה שורה אחת שתיעלם מחזירה 28MB
 * בשקט, ואיש לא ישים לב עד שה-APK שוב לא נכנס לתקציב.
 *
 *     node scripts/test-apk-weight.js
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
const code = f => read(f)
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

const g = code('android/app/build.gradle');
const props = read('android/gradle.properties');

// ── 1. הסינון עצמו ──────────────────────────────────────────────────────
console.log('\n1. האוניברסלי נושא שתי ארכיטקטורות');

t('יש בלוק ndk ב-defaultConfig',
  /defaultConfig \{[\s\S]*?\n\s*ndk \{[\s\S]{0,200}?abiFilters/.test(g),
  'ב-defaultConfig דווקא: שם הוא חל גם על ה-APK האוניברסלי');
t('arm64-v8a מסונן פנימה', /abiFilters[^\n]*"arm64-v8a"/.test(g));
t('armeabi-v7a מסונן פנימה', /abiFilters[^\n]*"armeabi-v7a"/.test(g));
{
  const m = /abiFilters([^\n]*)/.exec(g);
  const abis = m ? (m[1].match(/"[^"]+"/g) || []).map(s => s.replace(/"/g, '')) : [];
  t('ובדיוק שתיים', abis.length === 2, `נמצאו: ${abis.join(', ') || 'כלום'}`);
  t('בלי x86', !abis.includes('x86'), '13.7MB לאמולטורים');
  t('בלי x86_64', !abis.includes('x86_64'), 'עוד 14.2MB לאמולטורים');
}

// ── 2. מה שכבר היה, ולמה הוא לא הספיק ──────────────────────────────────
console.log('\n2. splits נשאר, אבל הוא לא זה שמסנן');

t('בלוק splits עדיין קיים', /splits \{[\s\S]{0,200}?abi \{/.test(g));
t('universalApk עדיין true', /universalApk true/.test(g),
  'הפצה ידנית: קובץ אחד שעובד בכל מקום');
t('ה-include עדיין שתי ARM',
  /include "arm64-v8a", "armeabi-v7a"/.test(g));
t('reactNativeArchitectures מוגבל גם הוא',
  /reactNativeArchitectures=arm64-v8a,armeabi-v7a/.test(props),
  'הוא מגביל רק את מה ש-RN בונה בעצמו, לא AAR של צד שלישי');

// ── 3. שלא נשבר משהו אחר באותו קובץ ────────────────────────────────────
console.log('\n3. שאר הבנייה שלמה');

t('הסוד עדיין מגיע ממשתנה סביבה',
  /System\.getenv\("ZV_APP_SECRET"\)/.test(g));
t('ועדיין לא כתוב בגיט', !/ZV_SECRET_OBF", "\\"[A-Za-z0-9+/=]{8}/.test(g));
t('מפענחי ה-FFmpeg נשארו',
  /org\.jellyfin\.media3:media3-ffmpeg-decoder/.test(g),
  'זה מה שנותן EC-3/DTS/TrueHD בלי המרה בשרת');
t('Cast נשאר', /play-services-cast-framework/.test(g));
t('גרסה ומספר בנייה תואמים',
  /versionCode (\d+)/.test(g) && /versionName "\d+\.\d+\.\d+"/.test(g));

// ── 4. תקציב ל-libVLC ──────────────────────────────────────────────────
console.log('\n4. ההערה שמסבירה את התקציב');

t('המדידה מתועדת בקוד', /UNIVERSAL_APK_CARRIED_FOUR_ABIS/.test(read('android/app/build.gradle')),
  'בלי המספרים, מישהו ימחק את abiFilters כי "זה נראה מיותר"');
t('ומחיר libVLC לשתי ארכיטקטורות מתועד',
  /libvlc-all 3\.6\.5[\s\S]{0,300}?37MB/.test(read('android/app/build.gradle')),
  'הסיבוב הקודם על VLC נזנח לפי מספר שנמדד על ארבע ארכיטקטורות');

// ── 5. [SO_FILES_ARE_STORED_RAW] הטעות שעלתה 50MB ───────────────────────
//
// ההערכה "‎~37MB‎" נבנתה על הגודל **הדחוס** של libvlc.so בתוך ה-AAR. ב-APK
// הוא מאוחסן גולמי (ברירת המחדל של AGP מאז 4.2), ולכן הבנייה הראשונה עם
// VLC יצאה 115.3MB במקום ~74MB. הבדיקה הזאת קיימת כדי שהדחיסה לא תיעלם
// בשקט ותחזיר את ה-APK מעל התקציב.
console.log('\n5. דחיסת הספריות הנייטיביות');
{
  const g = read('android/app/build.gradle');
  t('useLegacyPackaging דולק', /useLegacyPackaging\s*=\s*true/.test(g),
    'בלעדיו קובצי .so מאוחסנים גולמיים: 78MB רק ל-libVLC');
  t('בתוך בלוק jniLibs', /jniLibs\s*\{[\s\S]{0,120}useLegacyPackaging/.test(g),
    'packaging { jniLibs { ... } } — זו הצורה של AGP 8');
  t('והמדידה שהובילה לזה מתועדת', /SO_FILES_ARE_STORED_RAW/.test(g));
  t('עם המספר שנמדד בפועל', /115\.3MB/.test(g),
    'כדי שאיש לא יחזיר את ברירת המחדל "כי זה מהיר יותר"');
  t('והמחיר של הדחיסה כתוב במפורש', /מחלץ/.test(g),
    'התקנה איטית יותר ויותר מקום בדיסק — זה טרייד-אוף, לא שיפור חינם');
}

console.log(fail === 0
  ? `\n✓ apk-weight: ${pass} עברו, 0 נכשלו`
  : `\n✗ ${pass} עברו, ${fail} נכשלו`);
process.exit(fail ? 1 : 0);
