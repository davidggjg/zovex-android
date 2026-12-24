// בדיקות למערכת הביקורות.
//
// שני סוגים, ובכוונה:
//
// 1. פונקציות טהורות מתוך api/reviews.js (סיכום, זמן יחסי, מזהה, טקסט
//    שגיאה) — נטענות ונקראות באמת.
// 2. שומרים על הגבולות שהוגדרו בבקשה: שדיווחי התקלות ממשיכים לאותו יעד,
//    שאין תקשורת בין משתמשים, שסדר הסרגל הוא מה שנקבע, ושאין אימייל
//    מנהל בקוד האפליקציה. אלה הדברים שאפשר לשבור בלי לשים לב, ולכן הם
//    נבדקים אוטומטית ולא בעין.

const fs = require('fs');
const path = require('path');
const babel = require('@babel/core');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

// הערות מוסרות לפני כל חיפוש טקסט. פעמיים בעבר בדיקה "עברה" בגלל שהמשפט
// שחיפשתי הופיע בהערה שמסבירה למה לא לעשות אותו דבר.
function strip(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('✗ ' + name + '\n   ' + e.message); }
};
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw new Error((m || '') + `\n   צפוי: ${JSON.stringify(b)}\n   קיבלתי: ${JSON.stringify(a)}`);
  }
};
const ok = (c, m) => { if (!c) throw new Error(m); };

// ── טעינת המודול ────────────────────────────────────────────────────────
const api = (() => {
  const src = read('src/api/reviews.js');
  const out = babel.transformSync(src, {
    filename: 'reviews.js',
    sourceType: 'module',
    presets: [[require.resolve('@babel/preset-env'),
               {targets: {node: '18'}, modules: 'commonjs'}]],
    configFile: false, babelrc: false,
  }).code;
  const mod = {exports: {}};
  // אין כאן fetch אמיתי: הבדיקות נוגעות בפונקציות הטהורות בלבד.
  new Function('module', 'exports', 'fetch', out)(mod, mod.exports, () => {
    throw new Error('לא אמור לצאת לרשת בבדיקה');
  });
  return mod.exports;
})();

// ── מזהה ────────────────────────────────────────────────────────────────
t('מזהה זהה לפאנל התמיכה: g:<email>', () => {
  eq(api.reviewUserId({email: 'a@b.com'}), 'g:a@b.com');
});
t('בלי אימייל אין מזהה', () => {
  eq(api.reviewUserId({}), null);
  eq(api.reviewUserId(null), null);
});

// ── סיכום הדירוגים ──────────────────────────────────────────────────────
t('ממוצע מחושב מהתפלגות כשהשרת לא שלח אותו', () => {
  const s = api.normalizeSummary({histogram: {5: 3, 4: 1}});
  eq(s.count, 4);
  eq(s.avg, 4.8);
});
t('ממוצע מהשרת מנצח', () => {
  eq(api.normalizeSummary({avg: 4.25, count: 8}).avg, 4.3);
});
t('התפלגות תמיד מלאה 1..5', () => {
  eq(Object.keys(api.normalizeSummary({}).histogram), ['1', '2', '3', '4', '5']);
});
t('מפתחות כמחרוזת (JSON) נקראים נכון', () => {
  eq(api.normalizeSummary({histogram: {'5': 2}}).count, 2);
});
t('אין ביקורות — אפס, לא NaN', () => {
  const s = api.normalizeSummary({});
  ok(s.avg === 0 && s.count === 0, 'ריק צריך להיות אפס, קיבלתי ' + JSON.stringify(s));
});
t('סיכום ריק הוא אותה צורה', () => {
  eq(Object.keys(api.emptySummary()).sort(), ['avg', 'count', 'histogram']);
});

// ── זמן יחסי ────────────────────────────────────────────────────────────
const NOW = 1700000000000;
t('עכשיו', () => eq(api.timeAgo(NOW - 5000, NOW), 'עכשיו'));
t('דקות', () => eq(api.timeAgo(NOW - 5 * 60000, NOW), 'לפני 5 דק׳'));
t('שעות', () => eq(api.timeAgo(NOW - 3 * 3600000, NOW), 'לפני 3 שע׳'));
t('אתמול', () => eq(api.timeAgo(NOW - 26 * 3600000, NOW), 'אתמול'));
t('מקבל גם ISO וגם מילישניות', () => {
  ok(api.timeAgo(new Date(NOW - 7200000).toISOString(), NOW) === 'לפני 2 שע׳',
     'ISO לא נקרא');
});
t('זמן לא תקין לא מפיל ולא מדפיס זבל', () => {
  eq(api.timeAgo(undefined, NOW), '');
  eq(api.timeAgo('לא תאריך', NOW), '');
});

// ── טקסט למשתמש ─────────────────────────────────────────────────────────
t('אין פרט טכני בטקסט שהמשתמש רואה', () => {
  for (const s of ['offline', 'missing', 'denied', 'error']) {
    const txt = api.statusText(s);
    ok(txt.length > 5, 'חסר טקסט ל-' + s);
    ok(!/40\d|50\d|HTTP|fetch|null|undefined/i.test(txt),
       `הטקסט ל-${s} מכיל פרט טכני: ${txt}`);
  }
});
t('404 נקרא כ"עוד לא זמין" ולא כ"אין ביקורות"', () => {
  ok(/זמינה/.test(api.statusText('missing')),
     'חייב להיות ברור שזו המערכת ולא היעדר ביקורות');
});

// ── הגבולות של הבקשה ────────────────────────────────────────────────────
// התוכן עבר ל-components/SupportPanel: מסך הבית מצייר אותו כעמוד מתחת
// לסרגל התחתון, ו-SupportScreen נשאר רק כעטיפה עם כותרת.
const support = strip(read('src/components/SupportPanel.js'));

t('דיווחי תקלה ממשיכים לאותו יעד: sendFeedback מ-api/movies', () => {
  ok(/from '\.\.\/api\/movies'/.test(support), 'לא מיובא מ-api/movies');
  ok(/sendFeedback\(\{/.test(support), 'לא קורא ל-sendFeedback');
  ok(/kind: 'support'/.test(support), "חייב לשלוח kind: 'support' כמו החלונית");
});
t('אין נתיב חדש לדיווחי תקלה', () => {
  ok(!/\/feedback\//.test(support), 'הנתיב נבנה כאן במקום לעבור דרך api/movies');
});
t('השרשור הקיים (תשובות המנהל) נשמר', () => {
  ok(/fetchMyFeedback/.test(support), 'בלי זה תשובות המנהל לא מוצגות');
});

t('אין תקשורת בין משתמשים: אין תגובה לביקורת ואין הודעה פרטית', () => {
  ok(!/replyTo|onReply|\breply\b|שלח הודעה פרטית|הודעה למשתמש/i.test(support),
     'נמצא משהו שנראה כמו תגובה או הודעה בין משתמשים');
});
t('המסך אומר במפורש שאין תגובות', () => {
  ok(/אין תגובות ואין הודעות בין משתמשים/.test(support),
     'ההחלטה הזאת צריכה להיות כתובה למשתמש, לא רק בקוד');
});

t('ביקורות הן על האפליקציה, לא על תוכן', () => {
  ok(!/media_id|movie_id|item_id/.test(support),
     'מזהה תוכן בעמוד הביקורות פירושו ביקורת על סרט');
  ok(!/media_id|movie_id/.test(read('src/api/reviews.js')),
     'ל-API של הביקורות אין מה לדעת על פריטי תוכן');
});

t('אין אימייל מנהל בקוד האפליקציה', () => {
  const client = ['src/api/reviews.js', 'src/components/SupportPanel.js',
                  'src/screens/SupportScreen.js', 'src/components/ProfilePanel.js'];
  for (const f of client) {
    ok(!/ADMIN_EMAIL|@gmail\.com/.test(strip(read(f))),
       'נמצא אימייל/רשימת מנהלים ב-' + f);
  }
});
t('הרשאת הניהול נבדקת בשרת', () => {
  const r = read('server/reviews_router.py');
  ok(/_require_admin/.test(r) && /ZV_ADMIN_EMAILS/.test(r),
     'הראוטר לא בודק הרשאת מנהל');
  ok(/@router\.delete\("\/admin\/\{review_id\}"\)/.test(r), 'חסר נתיב מחיקה לניהול');
});
t('השרת לא מפרסם אימיילים לציבור', () => {
  const r = read('server/reviews_router.py');
  const pub = r.slice(r.indexOf('def _public'), r.indexOf('def _admin_view'));
  ok(!/"email"/.test(pub), 'האימייל יוצא בתשובה הציבורית');
});
t('ביקורת אחת לכל משתמש — נאכף במפתח ראשי', () => {
  ok(/user_id\s+TEXT PRIMARY KEY/.test(read('server/reviews_router.py')),
     'בלי מפתח ראשי אפשר לשלוח עשר ביקורות ולהטות את הממוצע');
});

// ── החלונית לא הוסרה ────────────────────────────────────────────────────
t('SupportModal נשאר בפרויקט ומחובר (טלוויזיה)', () => {
  ok(fs.existsSync(path.join(ROOT, 'src/components/SupportModal.js')),
     'הקובץ נמחק — בטלוויזיה אין תמיכה');
  const home = strip(read('src/screens/HomeScreen.js'));
  ok(/<SupportModal/.test(home), 'החלונית לא מוצגת יותר באף מקום');
  ok(/if \(IS_TV\) \{ setShowSupport\(true\); return; \}/.test(home),
     'בטלוויזיה חייבת להיפתח החלונית ולא העמוד');
  ok(/setShowSupportPage\(true\)/.test(home), 'בטלפון חייב להיפתח העמוד');
});

// ── התמיכה היא עמוד, לא מסך שבולע את הניווט ──────────────────────────
// דוד: "אני לא רוצה אף פעם שאחד מהפאנלים ייפתח בפני עצמו... שהכניסה
// לפאנל התמיכה תהיה כמו שאר הפאנלים, עם התפריט למטה."
t('עמוד התמיכה יושב מתחת לסרגל התחתון, כמו הפרופיל', () => {
  const home = strip(read('src/screens/HomeScreen.js'));
  ok(!/navigation\.navigate\('Support'/.test(home),
     'ניווט למסך נפרד מעלים את הסרגל התחתון');
  ok(/const SupportPage = has\(4\) && \(/.test(home)
     && /const has = i => !IS_TV && /.test(home),
     'העמוד חייב להיות רכיב של מסך הבית (ולהיות בנוי כבר בזמן הגרירה)');
  const order = [home.indexOf('{SupportPage}'), home.indexOf('{BottomNav}')];
  ok(order[0] > 0 && order[1] > order[0],
     'העמוד חייב להיות מצויר לפני הסרגל, אחרת הסרגל מתחתיו');
  ok(/<SwipePane pos=\{pager\.pos\} index=\{4\} active=\{page === 4\} style=\{styles\.profilePage\}>/
       .test(home.slice(home.indexOf('const SupportPage'))),
     'אותו מכל בדיוק כמו עמוד הפרופיל — zIndex נמוך מהסרגל');
  ok(/bottomInset=\{keyboardUp \? 0 : BOTTOM_CHROME\}/.test(home),
     'ריפוד בגובה הסרגל, ויורד איתו כשהמקלדת עולה');
  ok(/isSupportActive/.test(home), 'הלשונית חייבת להידלק כשהעמוד פתוח');
  ok(/if \(showSupportPage\) \{ setShowSupportPage\(false\); return true; \}/.test(home),
     '"אחורה" חייב להחזיר מהעמוד');
});
t('העמוד רשום בערימת הניווט', () => {
  const app = strip(read('src/App.js'));
  ok(/name="Support" component=\{SupportScreen\}/.test(app), 'Support לא רשום');
});

// ── החלקה בין הלשוניות בתוך התמיכה ───────────────────────────────────
// בקשה שהועברה מצופה חיצוני: לעבור בין שלוש הלשוניות באצבע.
t('אפשר להחליק בין שלוש הלשוניות', () => {
  ok(/pagingEnabled/.test(support), 'אין דפדוף אופקי');
  ok(/TABS\.length - 1 - /.test(support),
     'תחת LTR הלשונית הראשונה היא הימנית — בלי ההיפוך הכיוון מתהפך');
  ok(/scrollEnabled=\{!IS_TV\}/.test(support),
     'בטלוויזיה אין אצבע, ודפדוף רק גונב focus');
});

// ── המעבר עצמו ───────────────────────────────────────────────────────
// דוד: "המעבר טיפה תקוע, תסדר שירוץ נורמלי ומהיר בין פאנל לפאנל".
// שלוש הדרישות למטה הן בדיוק שלוש הסיבות שבגללן זה הרגיש תקוע.
t('הגלולה נעה עם האצבע, לא אחריה', () => {
  ok(/<Animated\.ScrollView/.test(support),
     'בלי Animated.ScrollView אין היסט גלילה שאפשר לגזור ממנו');
  ok(/onScroll=\{onScroll\}/.test(support) && /useNativeDriver: true/.test(support),
     'אנימציה על ה-thread של JS נתקעת בדיוק כשהגלילה עמוסה');
  ok(/scrollX\.interpolate\(\{inputRange: \[0, pagerW\]/.test(support),
     'המיקום של הגלולה חייב להיגזר מהגלילה ולא מטיימר נפרד');
  ok(!/Animated\.timing\(x/.test(support),
     'אנימציה שמתחילה אחרי שהגלילה נחה = איחור שנראה כתקיעה');
});
t('אין עמוד ריק באמצע ההחלקה', () => {
  ok(/onScrollBeginDrag=\{onBeginDrag\}/.test(support),
     'בלי זה הלשונית נבנית רק בסוף התנועה והתוכן נכנס בקפיצה');
  ok(/TABS\.every\(t => v\[t\.k\]\)/.test(support),
     'ברגע שהאצבע נוגעת — שלוש הלשוניות מוכנות');
});
t('גרירה איטית מסיימת את המעבר גם בלי תאוצה', () => {
  ok(/onScrollEndDrag=\{onEndDrag\}/.test(support)
     && /const onEndDrag = useCallback\(e => \{\s*\n\s*onTick\(e\);/.test(support)
     && /onMomentumScrollEnd=\{onTick\}/.test(support),
     'בלי onScrollEndDrag גרירה בלי תאוצה משאירה את הלשוניות מאחור');
});
t('הלשוניות עטופות ב-memo', () => {
  ok(/const ReviewsTab = memo\(/.test(support)
     && /const WriteTab = memo\(/.test(support)
     && /const BugTab = memo\(/.test(support),
     'בלי memo כל חציית אמצע מרנדרת מחדש 100 ביקורות באמצע ההחלקה');
});
t('לשונית נטענת רק כשמגיעים אליה', () => {
  ok(/const \[seen, setSeen\]/.test(support),
     'שלוש לשוניות שנטענות יחד = שלוש בקשות לשרת בכל פתיחה');
  ok(/!seen\[t\.k\] \? null/.test(support), 'הטעינה אינה עצלה');
});
// ── מי מקבל את האצבע בתוך התמיכה ────────────────────────────────────
// הדפדוף של שלוש הלשוניות תופס את כל רוחב המסך, ולכן בלי יוצא מן הכלל
// לקצה לא הייתה שום דרך לצאת מהתמיכה באצבע. היוצא מן הכלל צר: רק
// החלקה שמתחילה ב-32 הפיקסלים שבשוליים, ורק במסך הזה.
t('מהתמיכה יוצאים מהקצה, ומדפדפים בכל שאר השטח', () => {
  const home = strip(read('src/screens/HomeScreen.js'));
  ok(/capture: showSupportPage,/.test(home),
     'בלי capture בתמיכה הדפדוף הפנימי בולע כל החלקה ואין יציאה באצבע');
  ok(/\{\.\.\.pager\.panHandlers\}/.test(home), 'המחווה לא מחוברת למסך');
  const edge = strip(read('src/components/EdgeSwipe.js'));
  ok(/capture = false/.test(edge), 'ברירת המחדל חייבת להישאר bubble');
  ok(/onMoveShouldSetPanResponderCapture: capture \? claim : \(\) => false/.test(edge),
     'capture חייב להיות אותו תנאי קצה בדיוק, אחרת הוא גוזל שורות');
});

// ── סדר הסרגל התחתון ────────────────────────────────────────────────────
// מבוקש, מימין לשמאל: בית, חיפוש, מועדפים, פרופיל, תמיכה.
//
// מנוע הפריסה נעול על LTR (i18n/lockLayoutDirection), ולכן הילד הראשון
// בקוד הוא **השמאלי** על המסך. כלומר הסדר בקוד הוא ההפוך מהסדר הנראה.
// זאת בדיוק הטעות שקל לעשות כאן, ולכן יש בדיקה.
t('סדר הלשוניות על המסך, מימין לשמאל: בית, חיפוש, מועדפים, פרופיל, תמיכה', () => {
  const home = strip(read('src/screens/HomeScreen.js'));
  const bar = home.slice(home.indexOf('const BottomNav ='),
                         home.indexOf('const NAV_CATEGORIES'));
  const order = [];
  const re = />([^<>{}]*?)<\/Text>/g;
  let m;
  while ((m = re.exec(bar))) {
    const label = m[1].trim();
    if (['בית', 'חיפוש', 'מועדפים', 'פרופיל', 'תמיכה'].includes(label)) order.push(label);
  }
  // order הוא סדר הקוד = שמאל לימין. ההיפוך שלו הוא מה שרואים.
  eq(order.slice().reverse(), ['בית', 'חיפוש', 'מועדפים', 'פרופיל', 'תמיכה'],
     'הסדר שנראה על המסך (מימין לשמאל) אינו מה שנקבע');
});
t('סדר ההחלקה תואם את סדר הסרגל, בכל חמשת העמודים', () => {
  const home = strip(read('src/screens/HomeScreen.js'));
  ok(/const PAGES = \['home', 'search', 'favorites', 'profile', 'support'\]/.test(home),
     'ההחלקה והסרגל חייבים להסכים על הסדר, אחרת החלקה מרגישה שבורה');
  ok(/showSupportPage \? 4 : showProfile \? 3 : showSearchScreen \? 1/.test(home),
     'החיפוש הוא שכבה מעל קטגוריה, ולכן הוא נבדק לפניה');
  ok(/if \(next !== 'search' && showSearchScreen\) \{[\s\S]{0,160}clearSearchRef\.current\?\.\(\);\s*\n\s*setSearchFilterCat\('הכל'\); setSearchFilterYear\('all'\);/.test(home),
     'יציאה מהחיפוש חייבת לנקות אותו כמו שהסרגל מנקה');
  const sw = home.slice(home.indexOf('enabled: !IS_TV'), home.indexOf('canGo: i =>'));
  ok(sw.length > 40 && !/showSearchScreen/.test(sw) && !/showSupportPage/.test(sw),
     'שני העמודים האלה חייבים להיות בשרשרת, לא מחוצה לה');
});
t('אין "הרשימה שלי" ואין "שלי" בסרגל', () => {
  const home = strip(read('src/screens/HomeScreen.js'));
  const bar = home.slice(home.indexOf('const BottomNav ='),
                         home.indexOf('const NAV_CATEGORIES'));
  ok(!/>שלי</.test(bar) && !/הרשימה שלי/.test(bar), 'השם הישן נשאר בסרגל');
});

// ── הפרופיל ─────────────────────────────────────────────────────────────
t('בפרופיל יש הפניה לתמיכה וביקורות', () => {
  ok(/תמיכה וביקורות/.test(strip(read('src/components/ProfilePanel.js'))),
     'חסרה הפניה מהפרופיל');
});
// ── אין ניהול בתוך האפליקציה ──────────────────────────────────────────
//
// הניהול עבר לפאנל הניהול הראשי, מחוץ לאפליקציה, לבקשת דוד. זו גם
// ההחלטה הנכונה מבחינת אבטחה: ‎x-user-id‎ נשלח על ידי הלקוח ואינו
// מאומת, ולכן מסך ניהול שנשען עליו היה אוסף אימיילים של מי שכתב
// ביקורת לכל מי שטורח לזייף כותרת. הבדיקה הזאת נועלת את ההסרה — אין
// טעם להחזיר מסך כזה לאפליקציה בלי אימות אמיתי.
t('אין מסך ניהול ביקורות באפליקציה', () => {
  ok(!fs.existsSync(path.join(ROOT, 'src/screens/AdminReviewsScreen.js')),
     'מסך הניהול חזר לאפליקציה');
  for (const f of ['src/App.js', 'src/components/ProfilePanel.js',
                   'src/screens/HomeScreen.js', 'src/api/reviews.js']) {
    const c = strip(read(f));
    ok(!/AdminReviews|adminListReviews|adminDeleteReview|fetchAdminFlag/.test(c),
       'שארית של ניהול ב-' + f);
  }
});

// ── 429 מהשרת ─────────────────────────────────────────────────────────
// השרת מגביל שליחות לפי כתובת רשת. אם זה יוצג כ"משהו השתבש", אדם ילחץ
// שוב ושוב ויקבל את אותה תשובה בלי להבין מה קורה.
// ── 200 עם HTML ───────────────────────────────────────────────────────
// לשרת אין 404: נתיב לא מוכר מחזיר את דף האתר עם 200. בלי הבדיקה הזאת
// "הראוטר לא מותקן" נראה באפליקציה כמו תקלה אקראית.
t('תשובה שאינה JSON נקראת כ"עוד לא זמין"', () => {
  const api = strip(read('src/api/reviews.js'));
  ok(/content-type/.test(api), 'סוג התוכן לא נבדק');
  ok(/indexOf\('json'\) === -1[\s\S]{0,120}'missing'/.test(api),
     'HTML במקום JSON חייב להיקרא כ"הנתיב לא קיים"');
});

t('מגבלת השליחות מוצגת כהודעה מובנת', () => {
  const api = strip(read('src/api/reviews.js'));
  ok(/status === 429/.test(api), '429 לא מזוהה');
  ok(/case 'busy'/.test(api), 'אין נוסח למצב הזה');
  ok(/typeof j\.detail === 'string'/.test(api), 'הודעת השרת לא נקראת');
  ok(/r\.status === 'busy' && r\.detail \? r\.detail : statusText/.test(support),
     'הודעת השרת גוברת רק ב-429; בשאר המקרים היא נכתבה למפתח');
});
t('מדיניות הפרטיות נשארה בפרופיל', () => {
  ok(/מדיניות פרטיות/.test(strip(read('src/components/ProfilePanel.js'))),
     'נשברה בקשה קודמת');
});

// ── דברים שאסור להם להישבר ──────────────────────────────────────────────
t('המנוע נעול על LTR — השורות בעמוד מסובבות מפורשות', () => {
  // row ולא row-reverse בשורה שיש לה התחלה עברית = אווטאר בצד הלא נכון.
  const must = ['tabs', 'sumCard', 'cardTop', 'cardMeta', 'inputRow'];
  // הכותרת עברה ל-SupportScreen (העטיפה), ושם היא נבדקת בנפרד.
  ok(/header: \{flexDirection: 'row-reverse'/.test(strip(read('src/screens/SupportScreen.js'))),
     'הכותרת של מסך העטיפה חייבת להיות row-reverse');
  for (const k of must) {
    const m = new RegExp(k + ": \\{flexDirection: 'row-reverse'").test(support);
    ok(m, `${k} חייב להיות row-reverse`);
  }
});

t('אין אנימציה על ה-JS thread בעמוד החדש', () => {
  ok(!/useNativeDriver:\s*false/.test(support), 'אנימציה על JS thread');
});
t('כפתורים בעמוד עוברים דרך TvFocusable', () => {
  ok(/TvFocusable/.test(support), 'בלי זה אין תגובה ללחיצה ואין שלט');
  ok(!/TouchableOpacity/.test(support), 'TouchableOpacity לא מגיב ולא נגיש בשלט');
});
t('הדירוג חסום ל-1..5 בשני הצדדים', () => {
  const r = read('src/api/reviews.js');
  ok(/n < 1 \|\| n > 5/.test(r), 'הלקוח לא בודק טווח');
  ok(/ge=1, le=5/.test(read('server/reviews_router.py')), 'השרת לא בודק טווח');
});
t('אורך הביקורת מוגבל בשני הצדדים', () => {
  ok(/MAX_TEXT/.test(support), 'אין הגבלה בלקוח');
  ok(/MAX_TEXT = 600/.test(read('server/reviews_router.py')), 'אין הגבלה בשרת');
});

// ── איך ביקורת נראית ─────────────────────────────────────────────────
// דוד: "תסדר את הקטע של איך שהביקורת של האנשים מופיע בצורה הרבה יותר
// יפה ומקצועית". הבדיקות נועלות את המבנה, לא את הטעם.
t('הכרטיס בנוי משלוש עמודות', () => {
  ok(/cardTop: \{flexDirection: 'row-reverse', alignItems: 'flex-start'/.test(support),
     'יישור למרכז מזיז את האווטאר ואת הזמן כששם נשבר לשתי שורות');
  ok(/styles\.cardSide/.test(support) && /cardSide: \{alignItems: 'flex-start'/.test(support),
     'הזמן צריך עמודה בקצה הנגדי, לא להידחס מתחת לשם');
});
t('לדירוג יש גם מספר, לא רק כוכבים', () => {
  ok(/cardRateNum/.test(support) && /rating\.toFixed\(1\)/.test(support),
     '"4.0" נקרא במבט; ספירת כוכבים דורשת רגע');
});
t('אווטאר בלי תמונה מקבל צבע מהשם', () => {
  ok(/function avatarColor\(name\)/.test(support)
     && /AVATAR_COLORS\[h % AVATAR_COLORS\.length\]/.test(support),
     'עיגול אפור זהה בכל כרטיס הוא מה שנראה "עצוב"');
  ok(!/Math\.random/.test(support),
     'צבע מוגרל היה משתנה בכל רינדור — אותו משתמש חייב אותו צבע');
});
t('ההארה נשמרת לכרטיס הסיכום בלבד', () => {
  const card = support.match(/card: \{[^}]*\}/);
  ok(!!card && !/topLight/.test(card[0]),
     'עשרים משטחים מוארים זהים מבטלים זה את זה');
  ok(/sumCard: \{[\s\S]{0,400}topLight/.test(support), 'הסיכום איבד את העומק');
});
t('לרשימה יש כותרת ומניין', () => {
  ok(/listHead/.test(support) && /מה אנשים אומרים/.test(support), 'אין כותרת');
  ok(/items\.length === 1 \? 'ביקורת אחת'/.test(support),
     'המניין נגזר מאותה רשימה שמצוירת, בלי קריאה נוספת');
});

console.log(`\nreviews: ${pass} עברו, ${fail} נכשלו`);
process.exit(fail ? 1 : 0);
