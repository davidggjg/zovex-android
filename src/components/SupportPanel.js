// ─────────────────────────────────────────────────────────────────────────────
// ZOVEX · פאנל התמיכה והביקורות
//
// ## למה זה רכיב ולא מסך
//
// דוד: "אני לא רוצה אף פעם שאחד מהפאנלים ייפתח בפני עצמו... אני רוצה
// שהכניסה לפאנל התמיכה תהיה כמו שאר הפאנלים, עם התפריט למטה."
//
// כשזה היה מסך בערימת הניווט הוא נפתח **מעל** מסך הבית, והסרגל התחתון
// נעלם איתו. כלומר התמיכה הייתה היחידה מבין חמש הלשוניות שבה פתאום אין
// ניווט, והדרך החוצה היא חץ אחד בפינה. זה שובר את הכלל הפשוט ביותר
// בממשק: הסרגל התחתון תמיד שם, והוא תמיד מראה איפה אתה.
//
// לכן כל התוכן כאן הוא רכיב, בדיוק כמו ProfilePanel, ומסך הבית מצייר
// אותו כעמוד מתחת לסרגל. ‎SupportScreen‎ נשאר קיים ועוטף את אותו רכיב,
// כדי שכניסות ישנות דרך הניווט ימשיכו לעבוד.
//
// ## מה לא השתנה
//
// שום דבר בלוגיקה. אותם hooks, אותן קריאות שרת, אותם שמות שדות, אותו
// ‎kind: 'support'‎ ואותו ‎g:<email>‎ — כלומר אותו ‎/feedback/send‎ ואותה
// תיבה אצל המנהל. מה שהשתנה הוא איפה הרכיב יושב ואיך הוא נראה.
//
// ## שלוש לשוניות, לא אחת
//
// "דעתי על האפליקציה" ו"משהו לא עובד לי" הן שתי כוונות שונות, ומי שבא
// לדווח על תקלה לא צריך לקרוא קודם ביקורות של אחרים.
// ─────────────────────────────────────────────────────────────────────────────
import React, {memo, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  View, Text, ScrollView, TextInput, Image, ActivityIndicator, Animated,
  StyleSheet, Linking, KeyboardAvoidingView, Platform, Alert,
} from 'react-native';
import TvFocusable from './TvFocusable';
import {MetalFill} from '../theme/metal';
import {claimTouch, edgeFlick} from './SwipePager';
import {StarRow, StarPicker, Histogram} from './Stars';
import {colors, font, radius, spacing, topLight, IS_TV, BTN_R} from '../theme/tokens';
import {tvStyles} from '../theme/tvScale';
import {TELEGRAM_URL, DISCORD_URL} from '../config/links';
import {sendFeedback, fetchMyFeedback} from '../api/movies';
import {
  reviewUserId, fetchReviews, fetchMyReview, submitReview, deleteMyReview,
  statusText, timeAgo, emptySummary,
} from '../api/reviews';

export const TABS = [
  {k: 'reviews', label: 'ביקורות'},
  {k: 'write', label: 'הדעה שלי'},
  {k: 'bug', label: 'דיווח תקלה'},
];
const MAX_TEXT = 600;

// מילה לכל דירוג. מספר לבדו הוא נתון; מילה היא משוב — המשתמש רואה מיד
// שהבחירה נקלטה, ושהיא אומרת מה שהוא התכוון.
const RATING_WORD = ['', 'גרוע', 'חלש', 'בסדר', 'טוב מאוד', 'מצוין'];

export default function SupportPanel({
  user,
  onNeedLogin,
  initialTab = 'reviews',
  // גובה הסרגל התחתון. התוכן חייב להיגמר מעליו, אחרת השורה האחרונה
  // יושבת מתחתיו ואי אפשר להגיע אליה.
  bottomInset = 0,
  active = true,   // הדף מוצג עכשיו; כשהוא מחוץ למסך לא פונים לשרת
}) {
  const uid = reviewUserId(user);
  const [tab, setTab] = useState(initialTab);
  const [w, setW] = useState(0);
  const pager = useRef(null);
  const idx = Math.max(0, TABS.findIndex(t => t.k === tab));

  // ── מה הופך את המעבר לחלק ───────────────────────────────────────────
  // דוד: "המעבר טיפה תקוע; שירוץ נורמלי ומהיר בין פאנל לפאנל".
  //
  // שלוש סיבות היו לתקיעות, וכולן מטופלות כאן:
  //
  // 1. הגלולה של הלשוניות רצה אנימציה נפרדת של 240ms שהתחילה רק **אחרי**
  //    שהאצבע עזבה והגלילה נחה. כלומר האצבע זזה, הכתוביות לא — וזה מה
  //    שהעין קוראת כ"תקוע". עכשיו ‎scrollX‎ הוא היסט הגלילה עצמו, הגלולה
  //    נגזרת ממנו ישירות על ה-thread של ה-UI, והיא זזה עם האצבע.
  //
  // 2. הלשונית שאליה החלקנו הייתה נבנית רק ב-‎onMomentumScrollEnd‎, ולכן
  //    במהלך ההחלקה ראינו עמוד **ריק** והתוכן נכנס בקפיצה בסוף. עכשיו
  //    שלוש הלשוניות נבנות ברגע שהאצבע מתחילה לגרור (ראה ‎onBeginDrag‎).
  //
  // 3. גרירה איטית שמסתיימת בלי תאוצה לא מפעילה ‎onMomentumScrollEnd‎
  //    בכלל, ואז ה-state נשאר על הלשונית הקודמת. עכשיו גם ‎onScrollEndDrag‎
  //    מסיים את ההחלטה.
  const scrollX = useRef(new Animated.Value(0)).current;
  const wRef = useRef(0);
  const tabRef = useRef(initialTab);

  // ── למה הטעינה עצלה ─────────────────────────────────────────────────
  // דפדוף מחזיק את שלוש הלשוניות באותו עץ. אם כולן היו נטענות עם
  // הפתיחה, כל כניסה לתמיכה הייתה שולחת שלוש בקשות לשרת — ולשונית
  // התקלות גם מתחילה סקר כל 15 שניות. לכן לשונית נבנית רק כשמגיעים
  // אליה, ומשם היא נשארת בנויה כדי שהחזרה אליה תהיה מיידית.
  // נשאר עצל לפתיחה עצמה (בקשה אחת, לא שלוש), ומפסיק להיות עצל ברגע
  // שהמשתמש נוגע: מי שגורר הולך להגיע לשם בעוד 200ms, ועמוד ריק באמצע
  // ההחלקה גרוע בהרבה מבקשה אחת מוקדמת.
  const [seen, setSeen] = useState(() => ({[initialTab]: true}));
  const dragFrom = useRef(0);
  const onBeginDrag = useCallback(e => {
    dragFrom.current = e.nativeEvent.contentOffset.x;
    setSeen(v => (TABS.every(t => v[t.k])
      ? v
      : TABS.reduce((acc, t) => { acc[t.k] = true; return acc; }, {})));
  }, []);

  // ── כיוון הדפדוף ────────────────────────────────────────────────────
  // מנוע הפריסה נעול על LTR (ראה i18n/lockLayoutDirection), ולכן
  // הלשונית הראשונה ("ביקורות") היא הימנית — כלומר העמוד **האחרון**
  // בגלילה האופקית. מכאן ההיפוך, והוא זהה לזה שבגלולת הלשוניות.
  const pageX = useCallback(i => (TABS.length - 1 - i) * w, [w]);

  const land = useCallback(k => {
    if (tabRef.current === k) return;
    tabRef.current = k;
    setSeen(v => (v[k] ? v : {...v, [k]: true}));
    setTab(k);
  }, []);

  // בלשונית הראשונה החלקה שמאלה יוצאת לדף הפרופיל; בתוך הדפדוף הוא קודם.
  const edge = useMemo(() => claimTouch(dir => dir < 0 && tabRef.current === TABS[0].k), []);

  const pickTab = useCallback(k => {
    const i = TABS.findIndex(t => t.k === k);
    if (i < 0) return;
    land(k);
    if (w && pager.current) pager.current.scrollTo({x: pageX(i), animated: true});
  }, [w, pageX, land]);

  // ── מתי ה-state מתעדכן ──────────────────────────────────────────────
  // כשחוצים את האמצע, לא כשהגלילה נחה: אחרת הטקסט הנבחר נדלק באיחור של
  // רבע שנייה אחרי שהעמוד כבר במקום. העלות היא השוואה אחת בפריים ועד
  // שתי קריאות ‎setState‎ בכל החלקה — והלשוניות עצמן עטופות ב-‎memo‎, ולכן
  // רינדור מחדש כאן לא נוגע בתוכן שלהן.
  const onTick = useCallback(e => {
    const width = wRef.current;
    if (!width) return;
    const i = TABS.length - 1 - Math.round(e.nativeEvent.contentOffset.x / width);
    const t = TABS[i];
    if (t) land(t.k);
  }, [land]);

  // ‎useMemo‎ ולא יצירה מחדש בכל רינדור: ‎Animated.event‎ עם מנוע מקורי
  // מחבר צומת מקורי לכל מופע, ושרשרת של מופעים מתים היא בדיוק הדליפה
  // שמאטה גלילה אחרי כמה מעברים.
  const onEndDrag = useCallback(e => {
    onTick(e);
    const n = e.nativeEvent;
    if (tabRef.current === TABS[0].k && Math.abs(n.contentOffset.x - dragFrom.current) < 2 &&
        Math.abs((n.velocity && n.velocity.x) || 0) > 0.25) edgeFlick(-1);
  }, [onTick]);

  const onScroll = useMemo(() => Animated.event(
    [{nativeEvent: {contentOffset: {x: scrollX}}}],
    {useNativeDriver: true, listener: onTick},
  ), [scrollX, onTick]);

  // כשהרוחב נודע לראשונה — לעמוד על הלשונית הפתוחה בלי אנימציה.
  const onLayout = useCallback(ev => {
    const next = ev.nativeEvent.layout.width;
    setW(prev => {
      if (prev === next) return prev;
      wRef.current = next;
      const i = Math.max(0, TABS.findIndex(t => t.k === tabRef.current));
      const x0 = (TABS.length - 1 - i) * next;
      // ‎scrollX‎ מקבל את הערך מראש כדי שהגלולה לא תתחיל משמאל ותקפוץ
      // ימינה בפריים הראשון.
      scrollX.setValue(x0);
      requestAnimationFrame(() => pager.current &&
        pager.current.scrollTo({x: x0, animated: false}));
      return next;
    });
  }, [scrollX]);

  const pages = [...TABS].reverse();   // סדר הגלילה: שמאל → ימין

  return (
    <View style={styles.root}>
      <TabBar tab={tab} onTab={pickTab} scrollX={scrollX} pagerW={w} />
      <KeyboardAvoidingView
        {...edge}
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Animated.ScrollView
          ref={pager}
          style={styles.flex}
          onLayout={onLayout}
          horizontal
          pagingEnabled
          bounces={false}
          overScrollMode="never"
          decelerationRate="fast"
          // בטלוויזיה אין אצבע, והניווט שם הוא בחצים — דפדוף אופקי רק
          // היה גונב את ה-focus מהתוכן.
          scrollEnabled={!IS_TV}
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          scrollEventThrottle={16}
          onScroll={onScroll}
          onScrollBeginDrag={onBeginDrag}
          onScrollEndDrag={onEndDrag}
          onMomentumScrollEnd={onTick}>
          {pages.map(t => (
            <View key={t.k} style={{width: w || 1}}>
              {!seen[t.k] ? null
                : t.k === 'reviews' ? <ReviewsTab uid={uid} bottomInset={bottomInset} active={active} />
                : t.k === 'write' ? (
                  <WriteTab user={user} uid={uid} onNeedLogin={onNeedLogin}
                            bottomInset={bottomInset} />
                ) : (
                  <BugTab user={user} uid={uid} onNeedLogin={onNeedLogin}
                          bottomInset={bottomInset} active={active} />
                )}
            </View>
          ))}
        </Animated.ScrollView>
      </KeyboardAvoidingView>
      {/* שלוש נקודות מתחת לתוכן: ברגע שאפשר להחליק, צריך לומר את זה.
          תווית "החלק" הייתה נקראת פעם אחת ואז מיותרת; נקודות נשארות
          שימושיות כי הן גם מראות איפה אתה מתוך כמה. */}
      {IS_TV ? null : (
        <View style={[styles.dots, {bottom: bottomInset + spacing.sm}]} pointerEvents="none">
          {TABS.map((t, i) => (
            <View key={t.k} style={[styles.dot2, i === idx && styles.dot2On]} />
          ))}
        </View>
      )}
    </View>
  );
}

// ── לשוניות ─────────────────────────────────────────────────────────────
//
// בקרה מקוטעת (segmented control) עם גלולה אחת שנעה, במקום שלושה
// כפתורים שכל אחד נדלק בנפרד. ההבדל אינו קישוטי: גלולה שנעה אומרת
// "אותו מתג, מצב אחר", ושלושה כפתורים אומרים "שלושה דברים נפרדים".
//
// מנוע הפריסה נעול על LTR (ראה i18n/lockLayoutDirection), ולכן תחת
// ‎row-reverse‎ הלשונית הראשונה היא **הימנית**. המיקום של הגלולה נמדד
// משמאל, ומכאן ההיפוך בחישוב.
function TabBar({tab, onTab, scrollX, pagerW}) {
  const [w, setW] = useState(0);
  const seg = w ? w / TABS.length : 0;

  // ── הגלולה נעה עם האצבע ─────────────────────────────────────────────
  // קודם הייתה כאן אנימציה עצמאית שהתחילה אחרי שהגלילה נחה. עכשיו
  // המיקום הוא פונקציה של היסט הגלילה: עמוד שלם (‎pagerW‎) שווה מקטע
  // שלם (‎seg‎), והאינטרפולציה לינארית וממשיכה מעבר לטווח — ולכן שורה
  // אחת מכסה את כל הלשוניות, בלי state ובלי טיימר, על ה-thread של ה-UI.
  const x = seg && pagerW
    ? scrollX.interpolate({inputRange: [0, pagerW], outputRange: [0, seg]})
    : 0;

  return (
    <View style={styles.tabsWrap}>
      <View style={styles.tabs} onLayout={e => setW(e.nativeEvent.layout.width)}>
        {seg ? (
          <Animated.View
            pointerEvents="none"
            style={[styles.pill, {width: seg - 8, transform: [{translateX: x}]}]}>
            <MetalFill />
          </Animated.View>
        ) : null}
        {TABS.map(t => (
          <TvFocusable
            key={t.k}
            style={styles.tab}
            onPress={() => onTab(t.k)}
            accessibilityRole="button"
            accessibilityLabel={t.label}>
            <Text style={[styles.tabTxt, tab === t.k && styles.tabTxtOn]}
                  numberOfLines={1}>
              {t.label}
            </Text>
          </TvFocusable>
        ))}
      </View>
    </View>
  );
}

// ── לשונית 1: הביקורות של כולם ──────────────────────────────────────────
const ReviewsTab = memo(function ReviewsTab({uid, bottomInset, active}) {
  const [state, setState] = useState('loading');
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState(emptySummary());

  const load = useCallback(async () => {
    setState('loading');
    const r = await fetchReviews({limit: 100});
    setItems(r.items);
    setSummary(r.summary);
    setState(r.status === 'ok' ? 'ok' : r.status);
  }, []);
  useEffect(() => { load(); }, [load]);
  // הדף נשאר טעון בין ביקורים, ולכן בכל כניסה חוזרת מרעננים בשקט.
  const visited = useRef(active);
  useEffect(() => {
    if (!active) return;
    if (!visited.current) { visited.current = true; return; }
    fetchReviews({limit: 100}).then(r => {
      if (r.status !== 'ok') return;
      setItems(r.items); setSummary(r.summary); setState('ok');
    }).catch(() => {});
  }, [active]);

  if (state === 'loading') {
    return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;
  }
  if (state !== 'ok') {
    return (
      <View style={styles.center}>
        <View style={styles.rule} />
        <Text style={styles.stateTitle}>אין חיבור כרגע</Text>
        <Text style={styles.stateTxt}>{statusText(state)}</Text>
        <TvFocusable style={styles.ghostBtn} onPress={load}>
          <Text style={styles.ghostTxt}>נסה שוב</Text>
        </TvFocusable>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.scroll, {paddingBottom: bottomInset + spacing.xxxl}]}
      showsVerticalScrollIndicator={false}>
      <SummaryCard summary={summary} />
      {/* ── למה כותרת לרשימה ───────────────────────────────────────────
          בלעדיה הדירוג הכללי והביקורות הן ערימה אחת של כרטיסים שנראים
          אותו דבר, ואי אפשר לדעת איפה נגמר הסיכום ואיפה מתחילות הדעות.
          המספר הוא ‎items.length‎ — אותה רשימה שמצוירת מתחת, בלי שום
          קריאה או חישוב נוסף. */}
      {items.length > 0 ? (
        <View style={styles.listHead}>
          <Text style={styles.listHeadTitle}>מה אנשים אומרים</Text>
          <Text style={styles.listHeadCount}>
            {items.length === 1 ? 'ביקורת אחת' : `${items.length} ביקורות`}
          </Text>
        </View>
      ) : null}
      {items.length === 0 ? (
        <View style={styles.emptyCard}>
          <View style={styles.rule} />
          <Text style={styles.emptyTitle}>עוד אין ביקורות</Text>
          <Text style={styles.emptyDesc}>
            {'אתם יכולים להיות הראשונים — עברו ל"הדעה שלי".'}
          </Text>
        </View>
      ) : (
        items.map(r => (
          <ReviewCard key={String(r.id || r.user_id)} r={r} mine={!!uid && r.user_id === uid} />
        ))
      )}
      {/* אין כאן תגובות ואין שרשורים: כל אחד אומר את דעתו, כולם קוראים.
          זו לא השמטה, זו הגדרה. */}
      <Text style={styles.noteTxt}>
        {'כל ביקורת עומדת בפני עצמה. אין תגובות ואין הודעות בין משתמשים.'}
      </Text>
    </ScrollView>
  );
});

// הדירוג הכללי. המספר גדול כי הוא הדבר שמחפשים ראשון, הכוכבים מתחתיו
// מאשרים אותו בצורה, וההתפלגות לצידו עונה על "ממה הממוצע הזה מורכב".
function SummaryCard({summary}) {
  const avg = summary.avg || 0;
  return (
    <View style={styles.sumCard}>
      <View style={styles.sumLeft}>
        <Text style={styles.sumAvg}>{avg ? avg.toFixed(1) : '—'}</Text>
        <Text style={styles.sumOutOf}>מתוך 5</Text>
        <StarRow value={avg} size={15} />
        <Text style={styles.sumCount}>
          {summary.count ? `${summary.count} דירוגים` : 'אין דירוגים'}
        </Text>
      </View>
      <View style={styles.sumDivider} />
      <View style={styles.sumRight}>
        <Histogram histogram={summary.histogram} />
      </View>
    </View>
  );
}

// ── צבע לאווטאר של מי שאין לו תמונה ─────────────────────────────────
//
// עיגול אפור עם אות הוא מה שמייצר את הרושם של "רשימה עצובה": חמישה
// כרטיסים זהים, ובכל אחד אותו עיגול. הצבע נגזר מהשם בלבד — אותו משתמש
// מקבל תמיד את אותו צבע, בכל מכשיר ובכל פתיחה, בלי שום נתון חדש
// ובלי שמירה של כלום. כל הגוונים כהים דיים כדי שאות לבנה תיקרא עליהם.
const AVATAR_COLORS = [
  '#8E0B12', '#3A3D46', '#1E3A5C', '#6B2A22', '#4A4C54', '#2F4A63',
];
function avatarColor(name) {
  const t = String(name || '');
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

// ── כרטיס ביקורת ────────────────────────────────────────────────────
//
// דוד: "תסדר את הקטע של איך שהביקורת של האנשים מופיע בצורה הרבה יותר
// יפה ומקצועית".
//
// מה היה: שם, ומתחתיו שורה אחת שבה נדחסו הכוכבים, נקודה מפרידה והזמן.
// שלושה סוגי מידע באותו גובה ובאותו גודל — ולכן אין היררכיה, והעין לא
// יודעת מה הדבר החשוב. התגית "הביקורת שלי" ישבה מעל הכל ודחפה את
// הכרטיס כולו למטה.
//
// מה עכשיו, וזו התבנית המקובלת בכל חנות אפליקציות: שלוש עמודות בשורה
// העליונה — אווטאר בימין (שם העין מתחילה), שם ודירוג באמצע, וזמן בקצה
// הנגדי. הדירוג מקבל גם מספר לצד הכוכבים, כי "4.0" נקרא מיד ואילו
// ספירת כוכבים דורשת רגע. הטקסט מתחיל בשורה חדשה עם אוויר מעליו.
//
// שום דבר בנתונים לא השתנה: אותם שדות בדיוק (‎name‎, ‎picture‎, ‎rating‎,
// ‎ts‎, ‎edited_ts‎, ‎text‎), אותו ‎timeAgo‎, ואותו ‎mine‎ שמגיע מבחוץ.
function ReviewCard({r, mine}) {
  const initial = (r.name || '•').trim().charAt(0);
  const rating = Number(r.rating) || 0;
  return (
    <View style={[styles.card, mine && styles.cardMine]}>
      <View style={styles.cardTop}>
        {r.picture ? (
          <Image source={{uri: r.picture}} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.avatarFallback,
                        {backgroundColor: avatarColor(r.name)}]}>
            <Text style={styles.avatarTxt}>{initial}</Text>
          </View>
        )}
        <View style={styles.flex}>
          <Text style={styles.cardName} numberOfLines={1}>
            {r.name || 'משתמש ZOVEX'}
          </Text>
          <View style={styles.cardMeta}>
            <StarRow value={rating} size={12} />
            {rating ? (
              <Text style={styles.cardRateNum}>{rating.toFixed(1)}</Text>
            ) : null}
          </View>
        </View>
        <View style={styles.cardSide}>
          <Text style={styles.cardTime}>{timeAgo(r.ts)}</Text>
          {r.edited_ts ? <Text style={styles.cardTime}>נערך</Text> : null}
          {mine ? (
            <View style={styles.mineTag}>
              <Text style={styles.mineTagTxt}>שלי</Text>
            </View>
          ) : null}
        </View>
      </View>
      {r.text ? <Text style={styles.cardTxt}>{r.text}</Text> : null}
    </View>
  );
}

// ── לשונית 2: הדעה שלי ──────────────────────────────────────────────────
// אותו טופס גם לכתיבה וגם לעריכה. "עריכה" היא לא מסך אחר — זה אותו
// טופס שנפתח עם מה שכבר כתבת, וזו הסיבה שאין צורך להסביר איך עורכים.
const WriteTab = memo(function WriteTab({user, uid, onNeedLogin, bottomInset}) {
  const [state, setState] = useState('loading');
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [existing, setExisting] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    if (!uid) { setState('ok'); return; }
    setState('loading');
    const r = await fetchMyReview(uid);
    if (r.review) {
      setRating(Number(r.review.rating) || 0);
      setText(String(r.review.text || ''));
      setExisting(true);
    }
    setState(r.status === 'ok' ? 'ok' : r.status);
  }, [uid]);
  useEffect(() => { load(); }, [load]);

  const save = useCallback(async () => {
    if (!uid || saving || rating < 1) return;
    setSaving(true);
    setMsg('');
    const r = await submitReview({
      userId: uid, name: user?.name, picture: user?.picture, rating, text,
    });
    setSaving(false);
    if (r.status === 'ok') {
      setExisting(true);
      setMsg('נשמר. תודה — הביקורת שלכם מופיעה עכשיו לכולם.');
    } else {
      // ── מתי הודעת השרת גוברת, ומתי לא ────────────────────────────
      // ב-429 רק השרת יודע כמה זמן להמתין, ולכן הנוסח שלו עדיף.
      // בכל שאר המקרים הטקסט שלו נכתב למפתח ולא למשתמש — "נדרש אימות
      // אפליקציה" הופיע על המסך כאילו המשתמש עשה משהו לא בסדר, בזמן
      // שזו הייתה תקלה שלנו מול השרת.
      setMsg(r.status === 'busy' && r.detail ? r.detail : statusText(r.status));
    }
  }, [uid, saving, rating, text, user]);

  const remove = useCallback(() => {
    Alert.alert('למחוק את הביקורת?', 'אפשר לכתוב חדשה בכל רגע.', [
      {text: 'ביטול', style: 'cancel'},
      {text: 'מחק', style: 'destructive', onPress: async () => {
        const r = await deleteMyReview(uid);
        if (r.status === 'ok') {
          setExisting(false); setRating(0); setText('');
          setMsg('הביקורת נמחקה.');
        } else { setMsg(statusText(r.status)); }
      }},
    ]);
  }, [uid]);

  if (!uid) return <LoginGate onNeedLogin={onNeedLogin} what="לכתוב ביקורת" />;
  if (state === 'loading') {
    return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;
  }
  // ── לומר את זה לפני הכתיבה, לא אחריה ────────────────────────────────
  // קודם הטופס נפתח כרגיל גם כשהשרת אינו מוכן, והמשתמש גילה את זה רק
  // אחרי שכתב ולחץ "פרסום". זה הזמן הכי גרוע להיתקל בזה.
  if (state === 'missing' || state === 'offline') {
    return (
      <View style={styles.center}>
        <View style={styles.rule} />
        <Text style={styles.stateTitle}>עוד רגע</Text>
        <Text style={styles.stateTxt}>{statusText(state)}</Text>
        <TvFocusable style={styles.ghostBtn} onPress={load}>
          <Text style={styles.ghostTxt}>נסה שוב</Text>
        </TvFocusable>
      </View>
    );
  }

  const left = MAX_TEXT - text.length;

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.scroll, {paddingBottom: bottomInset + spacing.xxxl}]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>הדירוג שלכם</Text>
        <Text style={styles.sectionHint}>כמה כוכבים ZOVEX מקבל מכם?</Text>
        <View style={styles.pickerWrap}>
          <StarPicker value={rating} onChange={setRating} size={38} />
          {/* המילה שמורה מקום גם כשאין בחירה, אחרת הכרטיס קופץ בגובה
              ברגע שלוחצים על הכוכב הראשון. */}
          <Text style={[styles.ratingWord, !rating && styles.ratingWordOff]}>
            {rating ? RATING_WORD[rating] : 'בחרו דירוג'}
          </Text>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>מה תרצו לומר?</Text>
        <Text style={styles.sectionHint}>
          {'על האפליקציה עצמה — מה עובד טוב, מה פחות, מה שווה לשפר.'}
        </Text>
        <TextInput
          style={styles.area}
          value={text}
          onChangeText={v => setText(v.slice(0, MAX_TEXT))}
          placeholder="הביקורת שלכם…"
          placeholderTextColor={colors.textMuted}
          multiline
          textAlign="right"
        />
        <View style={styles.counterRow}>
          <Text style={[styles.counter, left < 40 && styles.counterLow]}>
            {`${text.length} / ${MAX_TEXT}`}
          </Text>
        </View>

        {msg ? (
          <View style={styles.msgBox}><Text style={styles.msg}>{msg}</Text></View>
        ) : null}

        <TvFocusable
          style={[styles.primaryBtn, (saving || rating < 1) && styles.primaryBtnOff]}
          onPress={save}
          disabled={saving || rating < 1}>
          {!(saving || rating < 1) && <MetalFill />}
          <Text style={[styles.primaryTxt, (saving || rating < 1) && styles.primaryTxtOff]}>
            {saving ? 'שומר…' : existing ? 'עדכון הביקורת' : 'פרסום הביקורת'}
          </Text>
        </TvFocusable>
        {rating < 1 ? <Text style={styles.hintBelow}>בחרו דירוג כדי לפרסם</Text> : null}

        {existing ? (
          <TvFocusable style={styles.dangerBtn} onPress={remove}>
            <Text style={styles.dangerTxt}>מחיקת הביקורת שלי</Text>
          </TvFocusable>
        ) : null}
      </View>

      <Text style={styles.noteTxt}>
        {'הביקורת מפורסמת בשמכם ובתמונת הפרופיל מגוגל, ונראית לכל המשתמשים.'}
      </Text>
    </ScrollView>
  );
});

// ── לשונית 3: דיווח תקלה ────────────────────────────────────────────────
// זהו פאנל התמיכה הקיים, באותו יעד בדיוק: אותו ‎sendFeedback‎, אותו
// ‎kind: 'support'‎, אותו ‎g:<email>‎. מה שהשתנה הוא איפה הוא יושב ואיך
// הוא נראה.
const BugTab = memo(function BugTab({user, uid, onNeedLogin, bottomInset, active}) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const scrollRef = useRef(null);
  const pollRef = useRef(null);

  const refresh = useCallback(async () => {
    if (!uid) return;
    const th = await fetchMyFeedback(uid);
    if (th) setMessages(Array.isArray(th.messages) ? th.messages : []);
    setLoading(false);
  }, [uid]);

  useEffect(() => {
    if (!uid) { setLoading(false); return undefined; }
    if (!active) return undefined;
    refresh();
    pollRef.current = setInterval(refresh, 15000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [uid, refresh, active]);

  const send = useCallback(async () => {
    const t = text.trim();
    if (!t || sending || !uid) return;
    setSending(true);
    const sent = {from: 'user', text: t, kind: 'support', ts: new Date().toISOString()};
    setMessages(m => [...m, sent]);
    setText('');
    // ‎kind: 'support'‎ — בדיוק מה שהחלונית שלחה. אותו נתיב, אותו יעד,
    // אותה תיבה אצל המנהל.
    const ok = await sendFeedback({
      userId: uid, name: user?.name, email: user?.email, text: t, kind: 'support',
    });
    setSending(false);
    if (ok) { refresh(); return; }
    // [MESSAGE_NOT_LOST] קודם הודעה שלא נשלחה נשארה על המסך כאילו נשלחה,
    // ונעלמה ברענון הבא. עכשיו היא חוזרת לתיבה ואומרים שלא נשלחה.
    setMessages(m => m.filter(x => x !== sent));
    setText(cur => cur || t);
    Alert.alert('ההודעה לא נשלחה', 'אין כרגע חיבור לשרת. ההודעה נשמרה בתיבה — נסו לשלוח שוב.');
  }, [text, sending, uid, user, refresh]);

  if (!uid) return <LoginGate onNeedLogin={onNeedLogin} what="לדווח על תקלה" />;

  return (
    <View style={styles.flex}>
      <ScrollView
        ref={scrollRef}
        style={styles.flex}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scrollRef.current &&
          scrollRef.current.scrollToEnd({animated: true})}>
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>משהו לא עובד?</Text>
          <Text style={styles.sectionHint}>
            {'תארו מה קרה, באיזה מסך, ומה ציפיתם שיקרה. אנחנו עונים כאן באותו מקום.'}
          </Text>
        </View>

        {loading ? (
          <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>
        ) : messages.length === 0 ? (
          <Text style={styles.noteTxt}>{'עוד לא דיווחתם כלום. התשובות שלנו יופיעו כאן.'}</Text>
        ) : (
          messages.map((m, i) => {
            const mine = m.from === 'user';
            return (
              <View key={i} style={[styles.bubbleRow, mine ? styles.rowRight : styles.rowLeft]}>
                <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleAdmin]}>
                  {!mine ? <Text style={styles.adminName}>ZOVEX · צוות</Text> : null}
                  <Text style={[styles.bubbleTxt, mine && styles.bubbleTxtMine]}>{m.text}</Text>
                </View>
              </View>
            );
          })
        )}

        <View style={styles.channels}>
          <TvFocusable style={styles.dcRow}
            onPress={() => Linking.openURL(DISCORD_URL).catch(() => {})}>
            <Text style={styles.dcTxt}>הצטרפו לשרת הדיסקורד</Text>
          </TvFocusable>
          <TvFocusable style={styles.tgRow}
            onPress={() => Linking.openURL(TELEGRAM_URL).catch(() => {})}>
            <Text style={styles.tgTxt}>או פנו אלינו בטלגרם</Text>
          </TvFocusable>
        </View>
      </ScrollView>

      <View style={[styles.inputRow, {paddingBottom: bottomInset + spacing.md}]}>
        <TextInput
          style={styles.input}
          value={text}
          onChangeText={setText}
          placeholder="תארו את התקלה…"
          placeholderTextColor={colors.textMuted}
          multiline
          textAlign="right"
        />
        <TvFocusable
          style={[styles.sendBtn, (!text.trim() || sending) && styles.sendBtnOff]}
          onPress={send}
          disabled={!text.trim() || sending}>
          {!(!text.trim() || sending) && <MetalFill />}
          <Text style={[styles.sendTxt, (!text.trim() || sending) && styles.sendTxtOff]}>{sending ? '…' : 'שלח'}</Text>
        </TvFocusable>
      </View>
    </View>
  );
});

// בלי אימייל אין דרך לחסום מי שמתעלל, וזו אותה החלטה בדיוק שהייתה
// בחלונית — לא נוספה כאן מגבלה חדשה.
function LoginGate({onNeedLogin, what}) {
  return (
    <View style={styles.center}>
      <View style={styles.rule} />
      <Text style={styles.emptyTitle}>{`צריך חשבון Google כדי ${what}`}</Text>
      <Text style={styles.emptyDesc}>
        {'הקריאה פתוחה לכולם. הכתיבה דורשת חשבון, כדי שכל ביקורת תהיה של מישהו.'}
      </Text>
      <TvFocusable style={styles.primaryBtnWide} onPress={onNeedLogin}>
        <MetalFill />
        <Text style={styles.primaryTxt}>להתחברות</Text>
      </TvFocusable>
    </View>
  );
}

// ── עיצוב ───────────────────────────────────────────────────────────────
//
// ‎row-reverse‎ בכל שורה שיש לה "התחלה" עברית: המנוע נעול על LTR (ראה
// i18n/lockLayoutDirection), ולכן הכיוון נקבע כאן מפורשות ולא מהשפה.
//
// ‎COL‎ הוא רוחב עמודת התוכן. בטלפון הוא רחב מהמסך וממילא לא מגביל;
// בטאבלט הוא מונע שורות טקסט שנמתחות על 900 פיקסלים, שזה רוחב שאי
// אפשר לקרוא בו — העין מאבדת את תחילת השורה הבאה.
const COL = 640;

const styles = StyleSheet.create(tvStyles({
  root: {flex: 1},
  flex: {flex: 1},
  scroll: {padding: spacing.lg, paddingTop: spacing.sm, gap: spacing.md,
           width: '100%', maxWidth: COL, alignSelf: 'center'},

  tabsWrap: {paddingHorizontal: spacing.lg, paddingBottom: spacing.md,
             width: '100%', maxWidth: COL, alignSelf: 'center'},
  // מסלול אחד עם גלולה שנעה בתוכו, ולא שלושה כפתורים נפרדים.
  tabs: {flexDirection: 'row-reverse', borderRadius: radius.pill, padding: 4,
         backgroundColor: colors.glass,
         borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  pill: {position: 'absolute', top: 4, bottom: 4, left: 4,
         borderRadius: radius.pill, overflow: 'hidden', backgroundColor: colors.silver},
  tab: {flex: 1, paddingVertical: 11, alignItems: 'center', justifyContent: 'center',
        borderRadius: radius.pill},
  tabTxt: {color: colors.textSecondary, fontSize: font.label, fontWeight: font.weightMed},
  tabTxtOn: {color: colors.ink, fontWeight: font.weightBold},

  // מחוון העמודים. יושב מעל התוכן, בלי לתפוס גובה בפריסה.
  dots: {position: 'absolute', left: 0, right: 0, flexDirection: 'row-reverse',
         justifyContent: 'center', gap: 6},
  dot2: {width: 5, height: 5, borderRadius: 3, backgroundColor: colors.glassBorder},
  dot2On: {backgroundColor: colors.primaryHi, width: 16},

  center: {flex: 1, alignItems: 'center', justifyContent: 'center',
           padding: spacing.xl, gap: spacing.md},
  // ── למה קו ולא אמוג'י ─────────────────────────────────────────────
  // דוד: "נראה עצוב כזה וילדותי". אמוג'י בגודל 32 במעגל אפור הוא בדיוק
  // זה — הוא קובע לממשק את טון הצבע והסגנון של מקלדת הטלפון, ולא של
  // המוצר. קו דק בצבע המותג מעל כותרת חזקה עושה את אותה עבודה (לומר
  // "כאן מתחיל משהו") בלי להכניס סגנון זר.
  rule: {width: 44, height: 3, borderRadius: 2, backgroundColor: colors.primary,
         marginBottom: 4},
  stateTitle: {color: colors.text, fontSize: font.section, fontWeight: font.weightBold,
               textAlign: 'center'},
  stateTxt: {color: colors.textSecondary, fontSize: font.body, textAlign: 'center',
             lineHeight: 22, maxWidth: 320},
  ghostBtn: {backgroundColor: colors.glass, borderRadius: radius.pill,
             paddingHorizontal: spacing.xxl, paddingVertical: 11,
             borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  ghostTxt: {color: colors.text, fontSize: font.label, fontWeight: font.weightMed},

  // ── הדירוג הכללי ──────────────────────────────────────────────────
  sumCard: {flexDirection: 'row-reverse', alignItems: 'center',
            backgroundColor: colors.surface, borderRadius: 26,
            padding: spacing.lg, gap: spacing.lg,
            borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder,
            ...topLight(0.08)},
  sumLeft: {alignItems: 'center', gap: 4, minWidth: 96},
  sumAvg: {color: colors.text, fontSize: 44, fontWeight: '800', lineHeight: 48,
           letterSpacing: -1},
  sumOutOf: {color: colors.textMuted, fontSize: font.caption, marginTop: -4,
             marginBottom: 4},
  sumCount: {color: colors.textMuted, fontSize: font.caption, marginTop: 2},
  sumDivider: {width: StyleSheet.hairlineWidth, alignSelf: 'stretch',
               backgroundColor: colors.glassBorder, marginVertical: 4},
  sumRight: {flex: 1},

  // ── כותרת הרשימה ──────────────────────────────────────────────────
  listHead: {flexDirection: 'row-reverse', alignItems: 'center',
             justifyContent: 'space-between', paddingHorizontal: 2,
             paddingTop: spacing.sm},
  listHeadTitle: {color: colors.text, fontSize: font.cardTitle,
                  fontWeight: font.weightBold},
  listHeadCount: {color: colors.textMuted, fontSize: font.caption,
                  fontWeight: font.weightMed},

  // ── כרטיס ─────────────────────────────────────────────────────────
  // בלי ‎topLight‎ כאן, בכוונה: על כרטיס אחד זה עומק, על עשרים כרטיסים
  // זהים זה עשרים משטחים מוארים שמתחרים על אותה תשומת לב. ההארה נשארת
  // על כרטיס הסיכום בלבד, וזה מה שאומר "זה הכרטיס החשוב".
  card: {backgroundColor: colors.surface, borderRadius: 26,
         padding: spacing.lg,
         borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  cardMine: {borderColor: colors.primary, backgroundColor: colors.surfaceElevated},
  mineTag: {backgroundColor: colors.focusTint, borderRadius: radius.pill,
            paddingHorizontal: 8, paddingVertical: 2, marginTop: 2},
  mineTagTxt: {color: colors.primaryHi, fontSize: 10,
               fontWeight: font.weightBold},
  // ‎flex-start‎ ולא ‎center‎: שם ארוך שנשבר לשתי שורות היה מזיז את
  // האווטאר ואת הזמן למטה, כלומר שלוש עמודות שמתיישרות אחרת בכל כרטיס.
  cardTop: {flexDirection: 'row-reverse', alignItems: 'flex-start',
            gap: spacing.md},
  avatar: {width: 42, height: 42, borderRadius: 21,
           backgroundColor: colors.surfaceElevated,
           borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  avatarFallback: {alignItems: 'center', justifyContent: 'center',
                   borderColor: 'rgba(255,255,255,0.18)'},
  avatarTxt: {color: '#fff', fontSize: font.body, fontWeight: font.weightBold},
  cardName: {color: colors.text, fontSize: font.cardTitle, fontWeight: font.weightBold,
             textAlign: 'right'},
  cardMeta: {flexDirection: 'row-reverse', alignItems: 'center', gap: 7, marginTop: 5},
  // המספר לצד הכוכבים: "4.0" נקרא במבט, ספירת כוכבים דורשת רגע.
  cardRateNum: {color: colors.textSecondary, fontSize: font.caption,
                fontWeight: font.weightBold},
  cardSide: {alignItems: 'flex-start', gap: 2, paddingTop: 1},
  cardTime: {color: colors.textMuted, fontSize: font.caption, textAlign: 'left'},
  cardTxt: {color: colors.textSecondary, fontSize: font.body, lineHeight: 23,
            textAlign: 'right', marginTop: spacing.md},

  emptyCard: {backgroundColor: colors.surface, borderRadius: 26,
              padding: spacing.xxl, alignItems: 'center', gap: 10,
              borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder,
              ...topLight(0.07)},
  emptyTitle: {color: colors.text, fontSize: font.section, fontWeight: font.weightBold,
               textAlign: 'center'},
  emptyDesc: {color: colors.textSecondary, fontSize: font.body, textAlign: 'center',
              lineHeight: 21, maxWidth: 320},
  noteTxt: {color: colors.textMuted, fontSize: font.caption, textAlign: 'center',
            lineHeight: 18, paddingHorizontal: spacing.md, paddingTop: 2},

  // ── טפסים ─────────────────────────────────────────────────────────
  sectionTitle: {color: colors.text, fontSize: font.section, fontWeight: font.weightBold,
                 textAlign: 'right'},
  sectionHint: {color: colors.textSecondary, fontSize: font.label, textAlign: 'right',
                lineHeight: 20},
  pickerWrap: {alignItems: 'center', paddingTop: spacing.md, gap: 8},
  ratingWord: {color: colors.primaryHi, fontSize: font.label,
               fontWeight: font.weightBold, height: 20},
  ratingWordOff: {color: colors.textMuted, fontWeight: font.weightMed},
  area: {backgroundColor: colors.bg, borderRadius: 20,
         color: colors.text, fontSize: font.body, padding: spacing.md,
         minHeight: 120, maxHeight: 220, marginTop: spacing.sm, lineHeight: 21,
         borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
         textAlignVertical: 'top'},
  counterRow: {flexDirection: 'row-reverse', justifyContent: 'flex-start'},
  counter: {color: colors.textMuted, fontSize: font.caption},
  counterLow: {color: colors.warning},
  msgBox: {backgroundColor: colors.focusTint, borderRadius: 12,
           paddingHorizontal: spacing.md, paddingVertical: 10, marginTop: spacing.sm},
  msg: {color: colors.text, fontSize: font.label, textAlign: 'right', lineHeight: 20},
  hintBelow: {color: colors.textMuted, fontSize: font.caption, textAlign: 'center',
              marginTop: 6},

  primaryBtn: {backgroundColor: colors.silver, overflow: 'hidden', borderRadius: BTN_R,
               paddingVertical: 15, alignItems: 'center', marginTop: spacing.md},
  primaryBtnWide: {backgroundColor: colors.silver, overflow: 'hidden', borderRadius: BTN_R,
                   paddingVertical: 15, alignItems: 'center',
                   paddingHorizontal: spacing.xxxl, marginTop: spacing.sm},
  primaryBtnOff: {backgroundColor: colors.surfaceElevated},
  primaryTxtOff: {color: colors.textMuted},
  primaryTxt: {color: colors.ink, fontSize: font.body, fontWeight: font.weightBold},
  dangerBtn: {paddingVertical: 12, alignItems: 'center', marginTop: 2},
  dangerTxt: {color: colors.primaryHi, fontSize: font.label, fontWeight: font.weightMed},

  // ── שיחת התמיכה ───────────────────────────────────────────────────
  bubbleRow: {flexDirection: 'row'},
  rowRight: {justifyContent: 'flex-end'},
  rowLeft: {justifyContent: 'flex-start'},
  bubble: {maxWidth: '84%', borderRadius: 18, paddingHorizontal: spacing.md,
           paddingVertical: 11},
  bubbleMine: {backgroundColor: colors.primary, borderBottomRightRadius: 6},
  bubbleAdmin: {backgroundColor: colors.surfaceElevated, borderBottomLeftRadius: 6,
                borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  adminName: {color: colors.primaryHi, fontSize: font.caption,
              fontWeight: font.weightBold, marginBottom: 3, textAlign: 'right'},
  bubbleTxt: {color: colors.textSecondary, fontSize: font.body, lineHeight: 21,
              textAlign: 'right'},
  bubbleTxtMine: {color: '#fff'},

  channels: {gap: spacing.sm, marginTop: spacing.lg},
  dcRow: {backgroundColor: colors.surfaceElevated, borderRadius: BTN_R, paddingVertical: 14,
          borderWidth: 1, borderColor: colors.glassBorder,
          alignItems: 'center'},
  dcTxt: {color: '#fff', fontSize: font.body, fontWeight: font.weightBold},
  tgRow: {alignItems: 'center', paddingVertical: 8},
  tgTxt: {color: colors.textSecondary, fontSize: font.label, fontWeight: font.weightMed},

  inputRow: {flexDirection: 'row-reverse', alignItems: 'flex-end', gap: spacing.sm,
             paddingHorizontal: spacing.lg, paddingTop: spacing.md,
             width: '100%', maxWidth: COL, alignSelf: 'center',
             borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.glassBorder,
             backgroundColor: colors.bg},
  input: {flex: 1, backgroundColor: colors.surfaceElevated, borderRadius: 24,
          color: colors.text, paddingHorizontal: spacing.lg, paddingVertical: 11,
          maxHeight: 110, fontSize: font.body, lineHeight: 20,
          borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border},
  sendBtn: {backgroundColor: colors.silver, overflow: 'hidden', borderRadius: BTN_R,
            paddingHorizontal: spacing.xl, paddingVertical: 13},
  sendBtnOff: {backgroundColor: colors.surfaceElevated},
  sendTxtOff: {color: colors.textMuted},
  sendTxt: {color: colors.ink, fontWeight: font.weightBold, fontSize: font.body},
}));

export {IS_TV};
