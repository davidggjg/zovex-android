#!/usr/bin/env node
// ── [RNV_PREFIXES_EVERY_CODE_WITH_2] פענוח קוד השגיאה של הנגן ────────────
//
// הצופה שלח צילום מסך של ההודעה:
//
//     הנגן הראשי ויתר (23003) ERROR_CODE_PARSING_CONTAINER_UNSUPPORTE…
//
// ב-media3 אין קוד 23003. ‎ReactExoplayerView.onPlayerError‎ (שורה 1723)
// בונה את הקוד כך, בלי תנאי, לכל שגיאה שהיא:
//
//     String errorCode = "2" + e.errorCode;
//
// ולכן ‎23003‎ = ‎"2"‎ + ‎3003‎, שהוא ‎ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED‎.
//
// זה גם מה ששבר את כל סדרת הניסיונות החוזרים: ‎isTransient‎ חיפש
// ‎2000..2999‎, וקיבל תמיד מספר בן חמש ספרות. אף שגיאה לא התאימה — גם
// תקלת רשת אמיתית (‎2001‎, שמגיעה כ-‎22001‎) — וכל גמגום רשת באמצע סרט
// תקין קפץ ישר להחלפת מסלול במקום לנסות שוב מאותו מקום.
//
// הבדיקה כאן מריצה את הפענוח האמיתי מתוך הקובץ, לא העתק שלו.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
// הערות בעברית מצטטות קוד ישן; בלעדיהן אסור שבדיקה תסתפק בציטוט.
const code = f => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.log('  ✗ ' + msg); } };

const NP = 'src/components/NativePlayer.js';
const np = code(NP);
const PS = code('src/screens/PlayerScreen.js');

// ── 1-4. [ZV_PLAYER_CORE] Real Media3 codes, no RNV prefix ──────────
console.log('\n1. הקודים אמיתיים מהליבה הנייטיבית');
{
  const kt = read('android/app/src/main/java/com/zovexapp/player/ZvPlayerView.kt');
  ok(/err\.putInt\("errorCode", e\.errorCode\)/.test(kt),
     'הנייטיב שולח את הקוד האמיתי, בלי קידומת "2"');
  ok(!/react-native-video/.test(read('package.json')),
     'react-native-video הוסר');
  ok(/Number\(x\.errorCode\)/.test(np), 'errCode קורא מספר ישיר');
  ok(!/ERR_BY_NAME|isTransient|ioRetries/.test(np),
     'אין פענוח קידומת ואין ניסיונות JS כפולים');
  // Transient classification lives in native now.
  ok(/isTransientError/.test(kt) && /2003/.test(kt) && /Response code/.test(kt),
     'סיווג חולף/קשיח בנייטיב, כולל HTTP 4xx');
}

// ── 5. השגיאה אומרת איפה היא קרתה ───────────────────────────────────────
console.log('5. [ERROR_SAYS_WHERE_IT_DIED] המסלול נוסע עם השגיאה');
ok(/e\.zvRoute =/.test(np), 'הנגן מצרף את המסלול לאירוע');
ok(/e\.zvVariant =/.test(np), 'הנגן מצרף את מספר הניסיון');
ok(/e\.zvCode = errCode\(e\)/.test(np), 'הנגן מצרף את הקוד המפוענח');
ok(/\/vt\/'\)\s*\?\s*'vt'/.test(np.replace(/\s+/g, ' ')) || /includes\('\/vt\/'\)/.test(np),
   'המסלול מבדיל בין הקובץ המקורי ל-/vt');
ok(/zvRoute/.test(PS) && /zvVariant/.test(PS),
   'errBrief מציג את המסלול');
ok(/x\.errorCode/.test(PS), 'errBrief מציג את הקוד האמיתי');
ok(/\[\$\{where\}\]/.test(PS) || /where && `\[\$\{where\}\]`/.test(PS),
   'המסלול מוצג בסוגריים מרובעים לפני הקוד');

// ── 6. המעבר בין הנגנים שומר על המקום ───────────────────────────────────
console.log('6. [HANDOVER_KEEPS_THE_PLACE] לא חוזרים להתחלה');
ok(/resumeFromRef\.current = posRef\.current \|\| 0;/.test(np),
   'onError זוכר את המיקום המדויק לפני כל מסלול התאוששות [EXACT_HANDOVER_POSITION]');
{
  const i = np.indexOf('onError={e => {');
  const j = np.indexOf('resumeFromRef.current =', i);
  const k = np.indexOf('srcVariant + 1 < variantCount', i);
  ok(i >= 0 && j > i && j < k,
     'שמירת המיקום קודמת להחלפת סוג הזרם, לא אחריה');
}
ok(/if \(!isLive\) \{[\s\S]{0,120}resumeFromRef/.test(np),
   'בשידור חי לא מנסים לחזור למיקום — אין לאן');
ok(/resumeFromRef\.current > 0\s*\n?\s*\? resumeFromRef\.current : \(startTime \|\| 0\)/.test(np),
   'onLoad מעדיף את המיקום המדויק על startTime, בלי מקסימום');
ok(/resumePoint\(\)/.test(PS) && /playerStart/.test(PS),
   'המעבר שומר מיקום מדויק');
ok(!/const at = vtFix \? vtFix\.at : audioFix \? audioFix\.at : \(isLive \? 0 : startTime\);/.test(PS),
   'החישוב הישן, שחזר להתחלה, לא קיים יותר');

// ── 7. תיקון קול הולך ל-/vh רק על שגיאת מפענח קול ───────────────────
console.log('7. [ZV_PLAYER_CORE] /vh רק על שגיאת קול אמיתית');
{
  const ps = code('src/screens/PlayerScreen.js');
  ok(/if \(d\.kind === 'mp4' && fallback\) return fallback;/.test(ps),
     'ב-MP4 תיקון הקול הולך ל-/vh');
  ok(/const fallback = audioFixSrc\(src\)/.test(ps), 'ה-fallback הוא /vh');
  ok(/return d\.url \|\| fallback;/.test(ps), 'בשאר המכולות d.url');
  ok(!/d\.native_ok/.test(ps), 'אין ניתוב מקדים לפי native_ok');
  ok(/routeForError/.test(ps), 'הניתוב לפי סוג שגיאה אמיתי');
}

// ── 8. [NO_VISIBLE_DROP_TO_ZERO] ────────────────────────────────────────
console.log('8. הסרגל לא נופל ל-0:00 בזמן החלפת מסלול');
ok(/const \[pos, setPos\] = useState\(startTime \|\| 0\)/.test(np),
   'המיקום הראשוני הוא היעד, לא אפס');
ok(/const posRef = useRef\(startTime \|\| 0\)/.test(np), 'וגם ה-ref');
ok(/NO_VISIBLE_DROP_TO_ZERO/.test(np), 'הסיבה מתועדת');

console.log(`\n${fail === 0 ? '✓' : '✗'} קודי שגיאה: ${pass} בדיקות, ${fail} כשלונות`);
process.exit(fail === 0 ? 0 : 1);
