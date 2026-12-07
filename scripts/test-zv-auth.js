#!/usr/bin/env node
/**
 * test-zv-auth — החלקים של zv-auth שאפשר לאמת בלי מכשיר.
 *
 * מה שנבדק כאן הוא בדיוק מה שנכשל בשקט: טעות של בית אחד בקידוד, ב-HKDF
 * או בבניית מחרוזת החתימה נראית מהמכשיר כמו "השרת דוחה אותנו", בלי שום
 * דרך לדעת מי משניהם טועה. הקריפטו עצמו מאומת בנפרד מול וקטורי RFC 5869
 * (ראה הקובץ ב-scratchpad); כאן נבדקים הכללים של הפרוטוקול ושל השילוב.
 *
 *     node scripts/test-zv-auth.js
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const t = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log(`  ✗ ${name}\n      התקבל  ${a}\n      ציפינו ${b}`); }
};
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

const KT = 'android/app/src/main/java/com/zovexapp/zvauth/';

console.log('\n1. הנתיבים המוגנים — בדיוק אלה שבפרוטוקול');
const icp = read(KT + 'ZvInterceptor.kt');
// מחלצים את הכללים מהקוד ומריצים אותם, במקום לבדוק שהקוד "מכיל" מחרוזות.
const rules = [];
for (const m of icp.matchAll(/path\.startsWith\("([^"]+)"\)/g)) rules.push(p => p.startsWith(m[1]));
for (const m of icp.matchAll(/path == "([^"]+)"/g)) rules.push(p => p === m[1]);
const isProtected = p => rules.some(r => r(p));

for (const p of ['/content', '/content/lite', '/content/version', '/content/item/5',
                 '/feedback/send', '/feedback/mine',
                 '/api/progress', '/api/progress/42', '/api/history', '/api/favorites',
                 '/api/refresh-stream',
                 // נתיב שנולד אחרי שהרשימה נכתבה, ולכן יצא בלי חתימה
                 // וקיבל "נדרש אימות אפליקציה". ה-middleware בשרת גלובלי
                 // — כל נתיב חדש חייב להיכנס לכאן ביום שהוא נולד.
                 '/reviews/list', '/reviews/mine', '/reviews/submit']) {
  t(`מוגן: ${p}`, isProtected(p), true);
}
console.log('\n   ולא מוגנים — חשוב לא פחות:');
for (const p of ['/api/auth/session', '/api/access', '/app/version', '/app/apk',
                 '/stream/123/456', '/vh/1/2', '/panel/bans', '/']) {
  t(`לא נחתם: ${p}`, isProtected(p), false);
}
t('לחיצת היד עצמה לא נחתמת (אחרת רקורסיה)',
  isProtected('/api/auth/session'), false);

console.log('\n2. מחרוזת החתימה');
const sign = (m, p, q, ts, n) => `${m}\n${p}${q ? '?' + q : ''}\n${ts}\n${n}`;
t('מבנה בן ארבע שורות', sign('GET', '/content', '', '17', 'n').split('\n').length, 4);
t('עם query', sign('GET', '/content', 'v=3', '17', 'n'), 'GET\n/content?v=3\n17\nn');
// הקוד חייב להשתמש בנתיב המקודד. נתיב מפוענח שובר חתימה על שמות עם
// רווח או עברית, וזה נראה כמו כשל אקראי על פריטים מסוימים בלבד.
t('הקוד משתמש ב-encodedPath', /req\.url\.encodedPath/.test(icp), true);
t('הקוד משתמש ב-encodedQuery', /req\.url\.encodedQuery/.test(icp), true);
t('לא משתמש בנתיב המפוענח', /req\.url\.pathSegments|url\.query\b/.test(icp), false);

console.log('\n3. HKDF ו-base64url — מול מימוש עצמאי');
const b64u = b => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hkdf = (ikm, salt, info, len) => {
  const prk = crypto.createHmac('sha256', salt.length ? salt : Buffer.alloc(32)).update(ikm).digest();
  let out = Buffer.alloc(0), tcur = Buffer.alloc(0), c = 1;
  while (out.length < len) {
    tcur = crypto.createHmac('sha256', prk)
      .update(Buffer.concat([tcur, info, Buffer.from([c++])])).digest();
    out = Buffer.concat([out, tcur]);
  }
  return out.subarray(0, len);
};
// RFC 5869 Test Case 1 — אותו וקטור שה-Kotlin נבדק מולו.
t('HKDF מול RFC 5869 Case 1',
  hkdf(Buffer.alloc(22, 0x0b), Buffer.from('000102030405060708090a0b0c', 'hex'),
       Buffer.from('f0f1f2f3f4f5f6f7f8f9', 'hex'), 42).toString('hex'),
  '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865');
t('base64url בלי ריפוד', b64u(Buffer.alloc(65)).includes('='), false);
const kt = read(KT + 'ZvCrypto.kt');
t('info הוא zovex-v1', /INFO = "zovex-v1"/.test(read(KT + 'ZvAuth.kt')), true);
t('אורך המפתח 32', /INFO\.toByteArray\(Charsets\.UTF_8\), 32\)/.test(read(KT + 'ZvAuth.kt')), true);
t('ה-salt הוא ה-sid', /sid\.toByteArray\(Charsets\.UTF_8\)/.test(read(KT + 'ZvAuth.kt')), true);

console.log('\n4. ערפול הסוד — הלוך ושוב');
// אותה נוסחה בדיוק שב-build.gradle וב-ZvAuth.appSecret.
const pad = crypto.createHash('sha256').update('zv:com.zovexapp:v1').digest();
const obf = secret => {
  const raw = Buffer.from(secret, 'utf8');
  return Buffer.from(raw.map((b, i) => b ^ pad[i % pad.length])).toString('base64');
};
const deobf = b64 => {
  const raw = Buffer.from(b64, 'base64');
  return Buffer.from(raw.map((b, i) => b ^ pad[i % pad.length])).toString('utf8');
};
for (const probe of ['abc', 'A'.repeat(43), 'סוד עם עברית', '0sG5-test_value+/=']) {
  t(`חוזר במדויק (${probe.length} תווים)`, deobf(obf(probe)), probe);
}
t('המעורבל שונה מהמקור', obf('hello') !== Buffer.from('hello').toString('base64'), true);

console.log('\n5. הסוד לא בגיט, ולא כמחרוזת גלויה בקוד');
const gradle = read('android/app/build.gradle');
t('מגיע ממשתנה סביבה', /System\.getenv\("ZV_APP_SECRET"\)/.test(gradle), true);
t('נשמר מעורבל ב-BuildConfig', /buildConfigField "String", "ZV_SECRET_OBF"/.test(gradle), true);
t('ה-workflow מעביר אותו', /ZV_APP_SECRET: \$\{\{ secrets\.ZV_APP_SECRET \}\}/
  .test(read('.github/workflows/build-apk.yml')), true);
// סריקה: אסור ששום קובץ בריפו יכיל מחרוזת שנראית כמו סוד מוזרק.
let leaked = [];
const walk = d => {
  for (const e of fs.readdirSync(d, {withFileTypes: true})) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (!/\.(js|kt|java|gradle|json|yml|md)$/.test(e.name)) continue;
    const txt = fs.readFileSync(p, 'utf8');
    if (/ZV_APP_SECRET\s*=\s*["'][A-Za-z0-9+/_-]{20,}["']/.test(txt)) {
      leaked.push(path.relative(root, p));
    }
  }
};
walk(root);
t('אין סוד מוטמע בשום קובץ', leaked, []);

console.log('\n6. x-user-id — ה-sub של גוגל, משותף עם האתר');
const us = read('src/api/userStore.js');
t('getUserId מעדיף את ה-sub', /_googleSub \|\| _anonId/.test(us), true);
t('בלי קידומת על ה-sub', /String\(sub\)/.test(us) && !/['"]g_['"]|['"]google_['"]/.test(us), true);
const home = read('src/screens/HomeScreen.js');
t('נקבע בכניסה לחשבון', /setGoogleSub\(info\.id\)/.test(home), true);
t('נקבע בשחזור משתמש שמור', /setGoogleSub\(info\?\.id \|\| null\)/.test(home), true);
t('מתאפס ביציאה', /setGoogleSub\(null\)/.test(home), true);

console.log('\n7. תקציב המשיכות — 120 לשעה');
const poll = Number((home.match(/const CATALOG_POLL_MS = (\d+) \* 1000/) || [])[1] || 0);
t('נמצא ערך לסקר', poll > 0, true);
const perHour = Math.floor(3600 / poll);
t(`הסקר לבדו (${perHour}/שעה) מתחת לרבע מהתקציב`, perHour <= 30, true);
t('נשאר מקום אמיתי למשיכות עצמן', 120 - perHour >= 90, true);
const mv = read('src/api/movies.js');
t('יש מטמון לקטלוג', /CACHE_MS/.test(mv), true);

console.log('\n8. מפתח הסשן לא נחשף ל-JS');
const mod = read(KT + 'ZvAuthModule.kt');
t('הגשר לא מחזיר את המפתח', /putString\("key"|\.key\b/.test(mod), false);
t('status לא כולל את המפתח', /"key" to/.test(read(KT + 'ZvAuth.kt')), false);

console.log('\n9. נפילה-אחורה במפתח המכשיר (קופסאות TV)');
const za = read(KT + 'ZvAuth.kt');
t('שלוש שכבות מוגדרות',
  /MODE_KEYSTORE/.test(za) && /MODE_SOFT_ENC/.test(za) && /MODE_SOFT_PLAIN/.test(za), true);
t('מסלול ה-Keystore עטוף ולא זורק', /private fun tryKeystore[\s\S]*?catch \(_: Throwable\) \{\s*null/.test(za), true);
t('ECDH נבדק בפועל לפני שמתחייבים', /private fun ecdhWorks/.test(za), true);
t('מפתח Keystore שלא עובד נמחק', /deleteEntry\(KEY_ALIAS\)/.test(za), true);
t('אחסון מוצפן עטוף בנפילה לרגיל', /catch \(_: Throwable\) \{\s*plainPrefs\(ctx\)/.test(za), true);
t('המצב נשמר כדי לא לנסות שוב מסלול שבור', /MODE_PREF/.test(za), true);
t('ספק ה-ECDH נגזר מהמצב ולא מגרסת אנדרואיד',
  /if \(keyMode == MODE_KEYSTORE\)[\s\S]{0,120}AndroidKeyStore/.test(za), true);
t('keyMode נחשף לאבחון', /"keyMode" to keyMode/.test(za), true);

console.log('\n10. לא שולחים בקשה מוגנת בלי חתימה');
t('אין session → תשובה מקומית ולא פנייה לשרת', /return noSession\(req\)/.test(icp), true);
t('לא נשארה נפילה ל-chain.proceed בלי חתימה',
  /\?: chain\.proceed\(req\)/.test(icp), false);
t('התשובה נושאת את סיבת הכישלון', /"detail", why|put\("detail", why\)/.test(icp), true);
t('ומציינת את מצב המפתח', /ZvAuth\.keyMode/.test(icp), true);

console.log('\n11. הסיבה מוצגת למשתמש');
t('מסך הבית מציג אותה כשאין תוכן', /zvFail/.test(home), true);
t('לא נשלח ל-/feedback/send (מוגן באותו אימות)',
  /feedback\/send/.test(read('src/api/access.js') + home.split('zvFail')[1]?.slice(0,400) || ''), false);

console.log('\n12. 401 → לחיצת יד וניסיון אחד בלבד');
t('מטפל רק ב-reauth', /marker != "reauth"/.test(icp), true);
t('קורא את הגוף בלי לצרוך אותו', /peekBody/.test(icp), true);
const retries = (icp.match(/forceHandshake\(\)/g) || []).length;
t('לחיצת יד אחת במסלול הזה', retries, 1);

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
