#!/usr/bin/env node
/**
 * test-design — עקביות ויזואלית.
 *
 * למה בדיקה אוטומטית ולא עין: אף אחת מהתקלות כאן אינה שבורה בפני
 * עצמה, ולכן אף אחת מהן לא נתפסת בבדיקה ידנית. הן מצטברות לתחושה
 * של "לא נוח" שאי אפשר לנקוב בשמה — וזה בדיוק מה שדווח מהשטח.
 *
 *     node scripts/test-design.js
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '\n      ' + extra : '')); }
};

// המסכים שמשתמש רואה. מסכי האדמין אינם חלק מהמוצר ואינם נבדקים כאן.
function userFacing() {
  const out = [];
  const walk = d => {
    for (const e of fs.readdirSync(d, {withFileTypes: true})) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.name.endsWith('.js')) continue;
      if (/Admin|SavedUpload/.test(e.name)) continue;
      out.push(p);
    }
  };
  walk(path.join(root, 'src'));
  return out;
}
const files = userFacing();
const read = p => fs.readFileSync(p, 'utf8');
const rel = p => path.relative(root, p);

console.log('\n1. אדום אחד, לא שניים');
// אדום המותג הוא #E50924. #e50914 (האדום של נטפליקס) נבדל ממנו בספרה
// אחת, והיה פזור בשבעה קבצים. שני אדומים כמעט-זהים על אותו מסך הם
// חוסר דיוק שמרגישים בלי לדעת לנקוב בשמו.
const reds = [];
for (const f of files) {
  read(f).split('\n').forEach((l, i) => {
    if (/^\s*(\/\/|\*)/.test(l)) return;
    if (/#[eE]50914\b/.test(l) || /rgba\(\s*229,\s*9,\s*20\s*,/.test(l)) {
      reds.push(`${rel(f)}:${i + 1}`);
    }
  });
}
t('אין #e50914 בשום מקום', reds, []);
t('הפלטה מגדירה את האדום של הלוגו החדש, #E01019', /primary: '#E01019'/.test(read(path.join(root, 'src/theme/tokens.js'))), true);

console.log('\n2. ה-✕ באותה פינה בכל מסך');
// המשתמש לומד איפה סוגרים. כשזה זז בין מסכים הוא מפסיק לסמוך על מה
// שהוא כבר יודע.
const right = [];
for (const f of files) {
  const s = read(f);
  for (const m of s.matchAll(/\{[^{}]*position:\s*'absolute'[^{}]*\}/g)) {
    const blk = m.group ? m.group(0) : m[0];
    if (!/\bright:\s*\d/.test(blk) || /left:\s*0/.test(blk)) continue;
    // רק כפתורי סגירה/חזרה
    const name = (s.slice(0, m.index).match(/(\w+):\s*$/m) || [])[1] || '';
    if (/close|back/i.test(name)) right.push(`${rel(f)} → ${name}`);
  }
}
t('אין כפתור סגירה שמוצב מימין', right, []);
for (const [f, re] of [
  ['src/screens/LegalScreen.js', /topBar: \{[\s\S]{0,400}?flexDirection: 'row'/],
  ['src/screens/SettingsScreen.js', /top: \{flexDirection: 'row'/],
]) {
  t(`${path.basename(f)} — ✕ בשמאל`, re.test(read(path.join(root, f))), true);
}

console.log('\n3. בלי אימוג\'י כאייקוני ממשק');
// כל מכשיר מצייר אימוג'י בגודל, בצבע ובעובי משלו, ולכן רשימה שמשתמשת
// בהם נראית כאוסף של דברים זרים. בטקסט שהמשתמש קורא הם בסדר גמור.
// מפשיטים הערות לפני הסריקה: ההערה בתפריט *מונה* את האימוג'י שהוסרו
// ומסבירה למה, וסריקה נאיבית נופלת בדיוק על ההסבר. זו אותה מלכודת
// שתפסה את בדיקת ה-TvFocusable, ולכן היא מטופלת כאן מראש.
const stripComments = txt => txt
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter(l => !/^\s*(\/\/|\*)/.test(l)).join('\n');
const menu = stripComments(read(path.join(root, 'src/screens/HomeScreen.js')));
const block = menu.slice(menu.indexOf('userMenuBox'), menu.indexOf('userMenuBox') + 4000);
for (const e of ['📋', '⚙️', '📄', '💬', '🚪', '🧹']) {
  t(`אין ${e} בתפריט המשתמש`, !block.includes(e));
}

console.log('\n4. התחתית לא מכסה תוכן');
const home = read(path.join(root, 'src/screens/HomeScreen.js'));
const bc = Number((home.match(/const BOTTOM_CHROME = (\d+)/) || [])[1] || 0);
t('BOTTOM_CHROME מוגדר', bc > 0, String(bc));
// הריפוד התחתון נבדק לבדו. מאז נוסף גם ריפוד ימני בטלוויזיה (רוחב
// תפריט הצד), ולכן הביטוי אינו נצמד עוד לסוף השורה.
t('כל רשימה אנכית מפנה לו מקום',
  /rowsListContent: \{paddingBottom: IS_TV \? \d+ : BOTTOM_CHROME/.test(home)
  && /grid: \{[\s\S]{0,400}BOTTOM_CHROME/.test(home), true);
t('באנר הפרסומת הוסר', !fs.existsSync(path.join(root, 'src/components/AdBanner.js')), true);
t('הסרגל מחובר לקצה ולא מרחף',
  /bottomNavWrap: \{\s*position: 'absolute', left: 0, right: 0, bottom: 0/.test(home), true);


// ── 5. הכרטיס אומר מה הוא ──────────────────────────────────────────────
// בקשה שהועברה מצופה חיצוני: "שיהיה רשום אם כל סרט זה סרט או סדרה",
// ו"שיהיה דירוג מבחוץ, 5.3 עם כוכב".
console.log('\n5. הכרטיס אומר מה הוא');
t('סרט או סדרה — נקבע מהנתון',
  /const kind = isLive \? '' : item\.isSeries \? 'סדרה'/.test(home)
  && /: 'סרט'/.test(home),
  'בלי זה המשתמש לא יודע אם לחיצה תפתח סרט או רשימת פרקים');
t('הדירוג נקרא מהנתון ולא מומצא',
  /item\.vote_average != null/.test(home)
  && /Number\.isFinite\(rate\) && rate > 0/.test(home)
  && !/rate\s*\|\|\s*[0-9]/.test(home),
  'ברירת מחדל מספרית לדירוג היא המצאת נתון');
// ── למה שורת meta ולא תגים על הפוסטר ─────────────────────────────────
// שני תגים בשתי פינות של כל פוסטר הם שני ריבועים שמכסים את התמונה
// שבגללה בכלל נכנסים לכרטיס, וברשת של שש עמודות זה עשרים ריבועים על
// המסך. שורה אחת מתחת לשם נקראת בשטף אחד — "★ 7.4 · סרט · 2024" —
// ומשאירה את הפוסטר נקי.
t('הדירוג והסוג יושבים מתחת לשם, לא על הפוסטר',
  /cardMetaRow: \{flexDirection: 'row-reverse'/.test(home)
  && /cardMetaTxt: \{/.test(home)
  && /cardRate: \{/.test(home)
  && /★ \$\{rateTxt\}/.test(home), true);
t('אין יותר תגים צפים על הפוסטר לדירוג ולסרט',
  !/rateBadge:/.test(home) && !/badgeSoft:/.test(home), true);
// דוד: "שיהיה כתוב על כל אחד מהם סרט או סדרה רק למטה, לא גם על
// התמונה". התג והשורה אמרו את אותו דבר פעמיים, והתג כיסה את התמונה.
t('אין תג "סדרה" על הפוסטר — רק בשורה שמתחת',
  !/badgeText\}>סדרה</.test(home) && /'סדרה'/.test(home), true);
t('תג השידור החי נשאר',
  /badge: \{position: 'absolute', top: 8, right: 8/.test(home)
  && /liveBadge/.test(home),
  'LIVE אינו סוג הפריט אלא מצב, והוא משנה מה קורה בלחיצה');

// ── 6. השורה האופקית לא זזה ────────────────────────────────────────────
// דוד: "בהמשך צפייה יש באג קטן, זה זז טיפה בצורה לא צפויה".
console.log('\n6. השורה האופקית לא זזה');
t('getItemLayout מדווח את הרוחב האמיתי',
  /const CARD_STRIDE = CARD_W \+ 2 \* ts\(CARD_MARGIN\)/.test(home)
  && /length: CARD_STRIDE,\s*\n\s*offset: CARD_STRIDE \* i/.test(home)
  && /marginHorizontal: CARD_MARGIN/.test(home),
  'מספר שנכתב ביד ליד מרווח אמיתי אחר = סטייה שמצטברת לכל אורך השורה');
t('גוש הטקסט של הכרטיס בגובה קבוע',
  /cardText: \{height: CARD_TEXT_H/.test(home)
  && /height: CARD_TITLE_H, textAlignVertical: 'top'/.test(home)
  && /height: CARD_META_H/.test(home),
  'גובה שורה = גובה הכרטיס הגבוה שמחובר, ולכן כרטיס גבוה שנגלל פנימה דוחף את העמוד');
t('הגבהים מוכפלים בטלוויזיה',
  /const CARD_TITLE_H = ts\(/.test(home) &&
  /const CARD_META_H = ts\(16\);/.test(home) &&
  /const CARD_TEXT_H = CARD_TITLE_H \+ CARD_META_H;/.test(home),
  'height אינו מוכפל ב-tvStyles — בלי ts הגוש היה נשאר קטן והגופן גדל');

// ── 7. השורה הקצרה לא קופצת, והארוכה לא נעלמת ──────────────────────────
//
// נמדד בסרטון שדוד שלח: שני כרטיסים ב"המשך צפייה" מחליפים צד בלי
// שנגעו בהם. הסיבה היא אוויר בתוך ScrollView צר מהמסך, שהיישור שלו
// נקבע בשכבה הנייטיבית.
//
// התיקון הראשון הוחל על כל השורות, וזה הפיל אותן: בשורה שגולשת מהמסך
// המקום הפנוי שלילי, ו-‎justifyContent: 'flex-end'‎ דוחף את הכרטיסים
// הראשונים אל מחוץ למיכל — דוד ראה שורות עם כרטיס אחד והמון ריק.
// שתי הבדיקות כאן שומרות על שני הצדדים גם יחד.
console.log('\n7. השורה הקצרה לא קופצת, והארוכה לא נעלמת');
t('שורה שנכנסת למסך מיושרת ותופסת את כל הרוחב',
  /rowListFit: \{paddingLeft: 10, paddingRight: 10 \+ OVERSCAN_X, paddingVertical: ROW_AIR, flexGrow: 1,\s*\n\s*justifyContent: 'flex-end'\}/.test(home),
  'בלי flexGrow נשאר אוויר, והיישור בתוכו משתנה בכל בנייה מחדש של הרשימה');
t('ברירת המחדל של שורה היא ריווח בלבד',
  /rowList: \{paddingLeft: 10, paddingRight: 10 \+ OVERSCAN_X, paddingVertical: ROW_AIR\},/.test(home),
  'יישור על שורה שגולשת מהמסך חותך את הכרטיסים הראשונים');
t('היישור מותנה במדידה אמיתית של רוחב השורה',
  /const fits = items\.length \* CARD_STRIDE\s+<= SW - 20 - \(IS_TV \? TV_RAIL \+ OVERSCAN_X : 0\);/.test(home),
  'בלי התנאי אי אפשר לדעת אם יש מקום פנוי חיובי ליישר בתוכו');
t('השורה בוחרת את הסגנון לפי התנאי',
  /contentContainerStyle={fits \? styles\.rowListFit : styles\.rowList}/.test(home),
  'בלי הבחירה התנאי מחושב ולא משנה כלום');

console.log(`\n${fail === 0 ? '✓' : '✗'} ${pass} עברו, ${fail} נכשלו\n`);
process.exit(fail === 0 ? 0 : 1);
