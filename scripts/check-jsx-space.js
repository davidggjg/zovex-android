// ── רווחים ששורדים את המהדר ────────────────────────────────────────────
//
// הבאג שעלה כאן: ‎<View>        {/* הערה */}‎ — הרווחים בין הסוגר לבין
// הסוגריים המסולסלים נשארים ילד-מחרוזת אמיתי, והאפליקציה קורסת עם
// "Text strings must be rendered within a <Text> component".
//
// הכלל במהדר: טקסט-JSX שכולו רווחים נמחק **רק אם הוא מכיל ירידת שורה**.
// רווחים באותה שורה שורדים. זה בלתי נראה בעין, ולכן הבדיקה הזאת.
//
// מותר רק בתוך משפחת Text, שם מחרוזת היא תוכן לגיטימי.

const fs = require('fs'), path = require('path');
const parser = require('@babel/parser');

const TEXTISH = /text$/i;

function walk(dir, out) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (f.endsWith('.js')) out.push(p);
  }
  return out;
}

function tagName(node) {
  const n = node.openingElement && node.openingElement.name;
  if (!n) return '';
  if (n.type === 'JSXIdentifier') return n.name;
  if (n.type === 'JSXMemberExpression') return n.property.name;
  return '';
}

const bad = [];
for (const file of walk(process.argv[2] || 'src', [])) {
  const src = fs.readFileSync(file, 'utf8');
  let ast;
  try {
    ast = parser.parse(src, {sourceType: 'module', plugins: ['jsx']});
  } catch (e) { continue; }

  (function visit(node, parentTag) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const c of node) visit(c, parentTag); return; }
    const isEl = node.type === 'JSXElement';
    const tag = isEl ? tagName(node) : parentTag;
    if (isEl && !TEXTISH.test(tag)) {
      for (const c of node.children || []) {
        if (c.type === 'JSXText' && c.value.trim() === '' &&
            c.value.length && !c.value.includes('\n')) {
          bad.push(`${file}:${c.loc.start.line}  <${tag}> מקבל ` +
                   `${c.value.length} רווחים כילד`);
        }
      }
    }
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'start' || k === 'end') continue;
      const v = node[k];
      if (v && typeof v === 'object') visit(v, tag);
    }
  })(ast.program, '');
}

if (bad.length) {
  console.error('רווחים ששורדים את המהדר (' + bad.length + '):');
  for (const b of bad) console.error('  ' + b);
  process.exit(1);
}
console.log('check-jsx-space: נקי');
