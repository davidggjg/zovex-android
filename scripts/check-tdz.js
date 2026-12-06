// ── משתנה שנקרא במערך התלויות לפני שהוגדר ───────────────────────────────
//
// הבאג שהקובץ הזה נולד בגללו: ‎goPage‎ הוכרז לפני ה-return המוקדם (חובה,
// אחרת סדר ההוקים משתנה), אבל ‎clearSearch‎ שבמערך התלויות שלו מוגדר 120
// שורות אחריו.
//
// ‎const‎ לפני ההגדרה אינו "undefined" אלא **זריקה** (TDZ), ומערך התלויות
// נקרא בכל רינדור — לכן זה לא באג שמתגלה בלחיצה, אלא מסך שלא עולה בכלל.
// ההודעה שהמשתמש רואה היא "משהו נשבר", והמסך ריק.
//
// למה ESLint לא תפס: ‎exhaustive-deps‎ דורש את ההפך — להוסיף למערך. שם
// אפילו יש ‎eslint-disable‎ בשורה הזאת.
//
// מה נבדק: בתוך גוף של רכיב (פונקציה בשם שמתחיל באות גדולה), כל מזהה
// במערך התלויות של hook, שמוכרז באותו גוף ב-‎const/let‎ **אחרי** המערך.
// קריאה בתוך גוף הפונקציה אינה בעיה — היא קורית אחרי האתחול.

const fs = require('fs'), path = require('path'), parser = require('@babel/parser');
const HOOKS = new Set(['useCallback', 'useMemo', 'useEffect', 'useLayoutEffect']);

function files(dir, out = []) {
  for (const e of fs.readdirSync(dir, {withFileTypes: true})) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.jsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

let bad = 0;
for (const f of files(process.argv[2] || 'src')) {
  let ast;
  try {
    ast = parser.parse(fs.readFileSync(f, 'utf8'),
      {sourceType: 'module', plugins: ['jsx']});
  } catch (e) { console.log(`שגיאת ניתוח ${f}: ${e.message}`); bad++; continue; }

  (function visit(node, scopeBody) {
    if (!node || typeof node !== 'object') return;

    // גוף של פונקציה = תחום הכרזות חדש
    const isFn = /Function/.test(node.type || '');
    const body = isFn && node.body && node.body.type === 'BlockStatement'
      ? node.body.body : null;

    if (body) {
      // מפה: שם → השורה שבה הוא מוכרז ב-const/let
      const declared = new Map();
      for (const st of body) {
        if (st.type === 'VariableDeclaration' && st.kind !== 'var') {
          for (const d of st.declarations) {
            if (d.id.type === 'Identifier') declared.set(d.id.name, d.id.loc.start.line);
          }
        }
      }
      scopeBody = declared;
    }

    if (node.type === 'CallExpression' && node.callee.type === 'Identifier' &&
        HOOKS.has(node.callee.name) && scopeBody) {
      const deps = node.arguments[1];
      if (deps && deps.type === 'ArrayExpression') {
        for (const el of deps.elements) {
          if (!el || el.type !== 'Identifier') continue;
          const line = scopeBody.get(el.name);
          if (line && line > el.loc.start.line) {
            bad++;
            console.log(`${f}:${el.loc.start.line}  "${el.name}" במערך התלויות, ` +
                        `אבל מוכרז ב-const/let רק בשורה ${line} — זריקה בכל רינדור`);
          }
        }
      }
    }

    for (const k in node) {
      const v = node[k];
      if (Array.isArray(v)) v.forEach(c => visit(c, scopeBody));
      else if (v && typeof v.type === 'string') visit(v, scopeBody);
    }
  })(ast, null);
}

console.log(bad ? `\n✗ ${bad} הפניות לפני הגדרה` : '✓ אין תלות שנקראת לפני שהוגדרה');
process.exit(bad ? 1 : 0);
