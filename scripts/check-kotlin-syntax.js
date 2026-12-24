#!/usr/bin/env node
/**
 * check-kotlin-syntax — תופס שגיאות **תחביר** בקוד הקוטלין לפני שליחה לבנייה.
 *
 * למה: ‎const EVENT = "zovexPip"‎ בתוך ‎companion object‎ הוא שגיאת תחביר
 * בקוטלין (צריך ‎const val‎). כל הבדיקות כאן עברו ירוק, הבנייה רצה עשר
 * דקות ואז נפלה על "Expecting member declaration". אין שום סיבה לגלות
 * דבר כזה בענן.
 *
 * מה זה לא: זו **אינה** בנייה. אין כאן Android SDK ואין את ה-jar-ים של
 * React Native, ולכן כל ‎import android.*‎ מדווח כ"unresolved reference".
 * לכן מסוננות כל שגיאות ה*פתרון* ונבדקות רק שגיאות ה*ניתוח* — אלה
 * שהמנתח יורה לפני שהוא בכלל מגיע לטיפוסים. בדיוק אלה שעלו בבנייה.
 *
 * מדלג בשקט כשאין מהדר קוטלין (למשל ב-CI, שממילא מקמפל באמת).
 * נתיב מפורש: KOTLINC=/path/to/kotlinc node scripts/check-kotlin-syntax.js
 */
const {execFileSync} = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'android/app/src/main/java');

function findKotlinc() {
  if (process.env.KOTLINC && fs.existsSync(process.env.KOTLINC)) return process.env.KOTLINC;
  const guesses = [
    '/tmp/claude-0/s/594795942487/scratchpad/kotlin/kotlinc/bin/kotlinc',
    '/usr/local/bin/kotlinc',
    '/usr/bin/kotlinc',
  ];
  for (const g of guesses) if (fs.existsSync(g)) return g;
  try {
    return execFileSync('which', ['kotlinc'], {encoding: 'utf8'}).trim() || null;
  } catch (_) { return null; }
}

const kotlinc = findKotlinc();
if (!kotlinc) {
  console.log('check-kotlin-syntax: אין מהדר קוטלין כאן — מדלג (הבנייה מקמפלת באמת)');
  process.exit(0);
}

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, {withFileTypes: true})) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.kt')) out.push(p);
  }
  return out;
}
const files = walk(SRC, []);

let raw = '';
try {
  execFileSync(kotlinc, ['-nowarn', '-d', path.join(require('os').tmpdir(), 'zv-kt-out'), ...files],
    {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, JAVA_TOOL_OPTIONS: ''}});
} catch (e) {
  raw = String((e.stdout || '') + (e.stderr || ''));
}

// ── מה נחשב כאן שגיאה ─────────────────────────────────────────────────
//
// **רשימה חיובית**, לא שלילית. הניסיון הראשון היה לסנן שגיאות פתרון
// ולהשאיר את השאר — וזה נתן 12 התרעות שווא על קוד שמתקמפל מצוין: כש-
// ‎import android.*‎ לא נפתר, המהדר יורה אחריו גם "variable expected"
// ו-"'return' is not allowed here" על ביטויים תלויים. אלה לא שגיאות
// תחביר אלא נזק משני.
//
// לכן נבדקת אוצר-המילים של **המנתח** בלבד. הוא קבוע וקטן, והוא נורה
// לפני שהמהדר מגיע לטיפוסים בכלל — כלומר בלי תלות ב-SDK שאין כאן.
// "Expecting member declaration", שעל זה נפלה הבנייה, הוא בדיוק מתוכו.
const PARSE_ERROR = [
  /^expecting\b/,            // Expecting member declaration / ')' / an element
  /^unexpected token/,
  /^unbalanced /,
  /^unclosed /,
  /^missing '/,
  /^illegal escape/,
  /^incorrect character/,
  /^unsupported \[/,          // דגל מהדר לא קיים
  /^identifier expected/,
  /^name expected/,
  /^property getter or setter expected/,
  /^expected a member declaration/,
];

const bad = [];
for (const line of raw.split('\n')) {
  const m = /^(.*\.kt):(\d+):(\d+): error: (.*)$/.exec(line.trim());
  if (!m) continue;
  const msg = m[4].trim().toLowerCase();
  if (!PARSE_ERROR.some(r => r.test(msg))) continue;
  bad.push(`${path.relative(ROOT, m[1])}:${m[2]}:${m[3]} — ${m[4]}`);
}

if (bad.length) {
  console.error(`check-kotlin-syntax: ${bad.length} שגיאות תחביר בקוטלין:`);
  for (const b of bad.slice(0, 25)) console.error('  ✗ ' + b);
  process.exit(1);
}
console.log(`✓ check-kotlin-syntax: ${files.length} קבצי קוטלין, התחביר תקין`);
