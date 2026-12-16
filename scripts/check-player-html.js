#!/usr/bin/env node
/**
 * check-player-html — מקמפל כל <script> שה-WebView מקבל בפועל.
 *
 * למה הבדיקה הזאת קיימת
 * ─────────────────────
 * ה-HTML של הנגן נכתב בתוך template literal בתוך ‎PlayerScreen.js‎. כל
 * רצף בריחה חוקי בתוך template literal **מפוענח על ידי ה-JavaScript
 * החיצוני** לפני שהמחרוזת בכלל נוצרת. כלומר ‎'\n'‎ שנכתב בקוד הדף הופך
 * לירידת שורה **אמיתית** בתוך מחרוזת במרכאות בודדות — וזו שגיאת תחביר.
 *
 * מה שקרה בפועל: ב-1.0.114 נוספה שורת האבחון
 *     var full=(NATIVE_ERR?'exo: '+NATIVE_ERR+'\n':'')+...
 * ומאותו רגע **כל סקריפט הנגן לא נותח בכלל**. הדפדפן עוצר על השגיאה,
 * אף שורה בקובץ לא רצה — לא הנגן, לא שומר-הסף של 30 השניות, לא
 * ‎postMessage‎. הצופה רואה ספינר לנצח ושום הודעה, ואנחנו לא מקבלים שום
 * דיווח. בדיוק מה שדווח: "לא מציג שום שגיאה, לא מציג כלום, תקוע".
 *
 * כל הבדיקות הסטטיות שהיו קיימות עברו: ‎check-syntax‎ מקמפל את
 * ‎PlayerScreen.js‎, וה-template literal הוא מחרוזת חוקית לגמרי מבחינתו.
 * הקוד *שבתוך המחרוזת* אף פעם לא נבדק. זה מה שהבדיקה הזאת עושה.
 *
 * איך: בונים את ה-HTML מה-template האמיתי (קוראים אותו מה-AST, כדי שלא
 * יהיה עותק שני שיתיישן), ומקמפלים כל ‎<script>‎ בנפרד עם ‎vm.Script‎.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const babel = require('@babel/core');
const gen = require('@babel/generator').default;

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'src/screens/PlayerScreen.js');

const res = babel.transformSync(fs.readFileSync(FILE, 'utf8'), {
  filename: FILE, sourceType: 'module', ast: true, code: false,
  presets: [[require.resolve('@babel/preset-react')]], configFile: false, babelrc: false,
});

// ב-PlayerScreen.js יש כמה דפי HTML (יש גם דף קטן לשגיאת הורדה). בודקים
// את כולם, כדי שלא ייווצר דף שלישי שאף אחד לא בודק.
const pages = [];
babel.traverse(res.ast, {
  TemplateLiteral(p) {
    if (p.node.quasis[0].value.raw.indexOf('<!DOCTYPE html>') !== 0) return;
    const len = p.node.quasis.reduce((a, x) => a + x.value.raw.length, 0);
    pages.push({node: p.node, len, line: p.node.loc && p.node.loc.start.line});
  },
});
pages.sort((a, b) => b.len - a.len);
const node = pages.length ? pages[0].node : null;
if (!node) {
  console.error('check-player-html: לא נמצא ה-template של הנגן ב-PlayerScreen.js');
  process.exit(1);
}

// הספריות הארוזות נבדקות כמו שהן, בלי לקרוא 1.2MB לזיכרון פעמיים.
const readDefault = p => {
  const t = fs.readFileSync(path.join(ROOT, p), 'utf8');
  const i = t.indexOf('export default ');
  return JSON.parse(t.slice(i + 'export default '.length).replace(/;\s*$/, ''));
};

// ערכים מייצגים לכל ‎${...}‎ שבתבנית. המטרה היא תחביר, לא התנהגות:
// מה שחשוב הוא שכל ענף יגיע לפלט לפחות פעם אחת.
const sandbox = {
  escHtml: s => String(s).replace(/</g, '&lt;'),
  escAttr: s => String(s).replace(/"/g, '&quot;'),
  escapeForInlineScript: s => String(s).replace(/<\/script/gi, '<\\/script'),
  SHAKA_PLAYER_SOURCE: readDefault('src/assets/shakaPlayerSource.js'),
  HLS_JS_SOURCE: readDefault('src/assets/hlsJsSource.js'),
  movie: {title: 'בדיקה <b>'},
  nextEpTitle: 'פרק הבא',
  movieJson: JSON.stringify({id: 1, title: 'בדיקה'}),
  startTime: 0, nativeErr: 'ERROR_CODE_DECODING_FAILED',
  src: 'https://example.com/a/index.m3u8',
  LIVE_START_MS: 25000, LIVE_STALL_MS: 8000, LIVE_ERR_MS: 3000,
  LIVE_TICK_MS: 1000, LIVE_ENGINE_MS: 12000,
  NEXT_EP_MIN_LEAD: 20, NEXT_EP_MAX_LEAD: 90, NEXT_EP_LEAD_RATIO: 0.03,
  JSON, Math, String,
};

// כל צירוף של הדגלים שמשנים את ה-HTML — כדי שגם ענף שמופיע רק בשידור
// חי, רק בטלוויזיה או רק כשיש פרק הבא ייבדק.
const FLAGS = [
  {isLive: false, liveMulti: false, hasNext: false, isTv: false, hls: false, episodeLabel: ''},
  {isLive: false, liveMulti: false, hasNext: true, isTv: false, hls: true, episodeLabel: 'עונה 1 · פרק 2'},
  {isLive: true, liveMulti: true, hasNext: false, isTv: true, hls: true, episodeLabel: ''},
];

let bad = 0, checked = 0;
const combos = [];
for (const page of pages) for (const flags of FLAGS) combos.push({page, flags});
for (const {page, flags} of combos) {
  const ctx = Object.assign({}, sandbox, flags);
  vm.createContext(ctx);
  let html = '';
  page.node.quasis.forEach((q, i) => {
    html += q.value.cooked;
    if (i < page.node.expressions.length) {
      html += String(vm.runInContext('(' + gen(page.node.expressions[i]).code + ')', ctx));
    }
  });

  const label = 'שורה ' + page.line + ' · ' +
    (Object.entries(flags).filter(([, v]) => v === true).map(([k]) => k).join(',') || 'ברירת מחדל');
  const re = /<script[^>]*>([\s\S]*?)<\/script>/gi;
  let m, n = 0;
  while ((m = re.exec(html))) {
    n++; checked++;
    try {
      new vm.Script(m[1], {filename: `player-html:${label}:script${n}`});
    } catch (e) {
      bad++;
      const line = Number(String(e.stack).match(/script\d+:(\d+)/)?.[1] || 0);
      const src = m[1].split('\n');
      console.error(`✗ [${label}] script#${n}: ${e.message}`);
      if (line) {
        for (let i = Math.max(0, line - 2); i < Math.min(src.length, line + 1); i++) {
          console.error(`   ${i + 1 === line ? '>' : ' '} ${String(i + 1).padStart(4)} | ${src[i].slice(0, 120)}`);
        }
      }
    }
  }
  if (!n && page.len > 5000) { bad++; console.error(`✗ [${label}] אין בכלל <script> ב-HTML`); }
  if (process.env.ZV_DEBUG) console.error(`  [${label}] html=${html.length} scripts=${n}`);
}

if (bad) {
  console.error(`\ncheck-player-html: ${bad} סקריפטים שבורים.`);
  console.error('אם זה ‎\\n‎ בתוך מחרוזת — צריך ‎\\\\n‎: ה-template literal מפענח');
  console.error('רצף בריחה אחד לפני שהדף נוצר.');
  process.exit(1);
}
console.log(`✓ check-player-html: ${checked} סקריפטים, כולם מתקמפלים`);
