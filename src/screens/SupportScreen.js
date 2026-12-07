// ─────────────────────────────────────────────────────────────────────────────
// ZOVEX · עמוד תמיכה וביקורות
//
// ## למה עמוד ולא חלונית
//
// החלונית שעלתה מלמטה (SupportModal) החזיקה גובה של 88% מהמסך, ובתוכה
// צ'אט בגובה קבוע של 340 פיקסלים. זה עבד כשהתוכן היה "שלח הודעה", אבל
// עכשיו יש כאן שלושה דברים שונים — דירוג כללי, ביקורות של כולם, ודיווח
// תקלה — ואלה לא נכנסים לחלונית. גרוע מזה: חלונית אומרת "משהו קטן שתסגור
// עוד שנייה", והביקורות הן מקום שנשארים בו וקוראים.
//
// החלונית **לא הוסרה**: בטלוויזיה היא עדיין מה שנפתח. שם אין מקלדת
// אמיתית, הניווט הוא בחצים, והחלפת מסך שלם עם שלוש לשוניות ושני שדות
// טקסט על קופסה חלשה היא בדיוק סוג השינוי שמייצר מסך שחור. הטלפון מקבל
// את העמוד; הטלוויזיה נשארת עם מה שעובד שם היום.
//
// ## שלוש לשוניות, לא אחת
//
// "דעתי על האפליקציה" ו"משהו לא עובד לי" הן שתי כוונות שונות לגמרי, ומי
// שבא לדווח על תקלה לא צריך לקרוא קודם ביקורות של אחרים. לכן הפרדה
// ברורה, עם הלשונית הציבורית ראשונה.
//
// ## היעד של הדיווחים לא זז
//
// לשונית הדיווח קוראת בדיוק ל-‎sendFeedback‎ ול-‎fetchMyFeedback‎ של
// ‎api/movies.js‎, עם אותו ‎kind‎ ואותו ‎user_id‎ בפורמט ‎g:<email>‎. כלומר
// אותו ‎/feedback/send‎, אותו שרת, אותו מקום שבו המנהל רואה ועונה, ואותו
// שרשור תשובות שהיה. לא נוסף ניתוב ולא הוחלף יעד.
// ─────────────────────────────────────────────────────────────────────────────
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  View, Text, ScrollView, TextInput, Image, ActivityIndicator,
  StyleSheet, Linking, KeyboardAvoidingView, Platform, Alert,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import TvFocusable from '../components/TvFocusable';
import {StarRow, StarPicker, Histogram} from '../components/Stars';
import {AuroraBackdrop} from '../theme/components';
import {colors, font, radius, spacing, topLight, IS_TV} from '../theme/tokens';
import {tvStyles} from '../theme/tvScale';
import {TELEGRAM_URL, DISCORD_URL} from '../config/links';
import {sendFeedback, fetchMyFeedback} from '../api/movies';
import {
  reviewUserId, fetchReviews, fetchMyReview, submitReview, deleteMyReview,
  statusText, timeAgo, emptySummary,
} from '../api/reviews';

const USER_KEY = 'zovex_google_user';
const TABS = [
  {k: 'reviews', label: 'ביקורות'},
  {k: 'write', label: 'הדעה שלי'},
  {k: 'bug', label: 'דיווח תקלה'},
];
const MAX_TEXT = 600;

export default function SupportScreen({navigation, route}) {
  // המשתמש מגיע כפרמטר ממסך הבית (אובייקט פשוט, בלי פונקציות), ואם
  // המסך נפתח בדרך אחרת — נקרא מהאחסון. לא משכפל כאן את ההתחברות עצמה:
  // זרימת גוגל יושבת במקום אחד במסך הבית, ושני עותקים שלה הם שני מקומות
  // שיכולים להתפצל.
  const [user, setUser] = useState((route && route.params && route.params.user) || null);
  useEffect(() => {
    if (user) return;
    AsyncStorage.getItem(USER_KEY)
      .then(v => { if (v) setUser(JSON.parse(v)); })
      .catch(() => {});
  }, [user]);

  const uid = reviewUserId(user);
  const [tab, setTab] = useState((route && route.params && route.params.tab) || 'reviews');

  return (
    <View style={styles.root}>
      <AuroraBackdrop height={360} />
      <Header navigation={navigation} />
      <TabBar tab={tab} onTab={setTab} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {tab === 'reviews' ? <ReviewsTab uid={uid} /> : null}
        {tab === 'write' ? (
          <WriteTab user={user} uid={uid} onNeedLogin={() => navigation.goBack()} />
        ) : null}
        {tab === 'bug' ? (
          <BugTab user={user} uid={uid} onNeedLogin={() => navigation.goBack()} />
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

function Header({navigation}) {
  return (
    <View style={styles.header}>
      <TvFocusable
        style={styles.backBtn}
        onPress={() => navigation.goBack()}
        hitSlop={{top: 12, bottom: 12, left: 12, right: 12}}
        accessibilityRole="button"
        accessibilityLabel="חזרה">
        <Text style={styles.backTxt}>›</Text>
      </TvFocusable>
      <View style={styles.headerMid}>
        <Text style={styles.headerTitle}>תמיכה וביקורות</Text>
        <Text style={styles.headerSub}>מה חושבים על ZOVEX, ואיך לדווח על תקלה</Text>
      </View>
      <View style={styles.backBtn} />
    </View>
  );
}

// ── לשוניות ─────────────────────────────────────────────────────────────
// גלולה אדומה מתחת ללשונית הפעילה, באותה שפה של הסרגל התחתון. צבע נקלט
// לפני צורה, ולכן "איפה אני" נקרא במבט אחד.
function TabBar({tab, onTab}) {
  return (
    <View style={styles.tabs}>
      {TABS.map(x => (
        <TvFocusable
          key={x.k}
          style={[styles.tab, tab === x.k && styles.tabOn]}
          onPress={() => onTab(x.k)}
          accessibilityRole="button"
          accessibilityLabel={x.label}>
          <Text style={[styles.tabTxt, tab === x.k && styles.tabTxtOn]}>{x.label}</Text>
        </TvFocusable>
      ))}
    </View>
  );
}

// ── לשונית 1: הביקורות של כולם ──────────────────────────────────────────
function ReviewsTab({uid}) {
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

  if (state === 'loading') {
    return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;
  }
  if (state !== 'ok') {
    return (
      <View style={styles.center}>
        <Text style={styles.stateEmoji}>📡</Text>
        <Text style={styles.stateTxt}>{statusText(state)}</Text>
        <TvFocusable style={styles.retryBtn} onPress={load}>
          <Text style={styles.retryTxt}>נסה שוב</Text>
        </TvFocusable>
      </View>
    );
  }

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.scroll}>
      <SummaryCard summary={summary} />
      {items.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.stateEmoji}>✍️</Text>
          <Text style={styles.emptyTitle}>עוד אין ביקורות</Text>
          <Text style={styles.emptyDesc}>
            {'אתם יכולים להיות הראשונים — עברו ל"הדעה שלי".'}
          </Text>
        </View>
      ) : (
        items.map(r => <ReviewCard key={String(r.id || r.user_id)} r={r} mine={uid && r.user_id === uid} />)
      )}
      {/* אין כאן תגובות ואין שרשורים: כל אחד אומר את דעתו, כולם קוראים.
          ראה את ההחלטה הזאת בעמוד עצמו — זו לא השמטה, זו הגדרה. */}
      <Text style={styles.noteTxt}>
        {'כל ביקורת עומדת בפני עצמה. אין תגובות ואין הודעות בין משתמשים.'}
      </Text>
    </ScrollView>
  );
}

// הדירוג הכללי. המספר גדול כי הוא הדבר שמחפשים ראשון, הכוכבים מתחתיו
// מאשרים אותו בצורה, וההתפלגות לצידו עונה על "ממה הממוצע הזה מורכב".
function SummaryCard({summary}) {
  const avg = summary.avg || 0;
  return (
    <View style={styles.sumCard}>
      <View style={styles.sumLeft}>
        <Text style={styles.sumAvg}>{avg ? avg.toFixed(1) : '—'}</Text>
        <StarRow value={avg} size={16} />
        <Text style={styles.sumCount}>
          {summary.count ? `${summary.count} דירוגים` : 'אין דירוגים'}
        </Text>
      </View>
      <View style={styles.sumRight}>
        <Histogram histogram={summary.histogram} />
      </View>
    </View>
  );
}

function ReviewCard({r, mine}) {
  const initial = (r.name || '•').trim().charAt(0);
  return (
    <View style={[styles.card, mine && styles.cardMine]}>
      <View style={styles.cardTop}>
        {r.picture ? (
          <Image source={{uri: r.picture}} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.avatarFallback]}>
            <Text style={styles.avatarTxt}>{initial}</Text>
          </View>
        )}
        <View style={styles.flex}>
          <Text style={styles.cardName} numberOfLines={1}>
            {r.name || 'משתמש ZOVEX'}{mine ? '  ·  הביקורת שלי' : ''}
          </Text>
          <View style={styles.cardMeta}>
            <StarRow value={Number(r.rating) || 0} size={11} />
            <Text style={styles.cardTime}>{timeAgo(r.ts)}</Text>
            {r.edited_ts ? <Text style={styles.cardTime}>· נערך</Text> : null}
          </View>
        </View>
      </View>
      {r.text ? <Text style={styles.cardTxt}>{r.text}</Text> : null}
    </View>
  );
}

// ── לשונית 2: הדעה שלי ──────────────────────────────────────────────────
// אותו טופס גם לכתיבה וגם לעריכה. "עריכה" היא לא מסך אחר — זה אותו
// מסך שנפתח עם מה שכבר כתבת, וזו הסיבה שאין צורך להסביר איך עורכים.
function WriteTab({user, uid, onNeedLogin}) {
  const [state, setState] = useState('loading');
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [existing, setExisting] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!uid) { setState('ok'); return; }
    (async () => {
      const r = await fetchMyReview(uid);
      if (r.review) {
        setRating(Number(r.review.rating) || 0);
        setText(String(r.review.text || ''));
        setExisting(true);
      }
      setState(r.status === 'ok' ? 'ok' : r.status);
    })();
  }, [uid]);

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
      // הודעת השרת קודמת לנוסח הכללי: רק היא יודעת כמה זמן להמתין.
      setMsg(r.detail || statusText(r.status));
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
        <Text style={styles.stateTxt}>{statusText(state)}</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.scroll}>
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>הדירוג שלכם</Text>
        <Text style={styles.sectionHint}>כמה כוכבים ZOVEX מקבל מכם?</Text>
        <View style={styles.pickerWrap}>
          <StarPicker value={rating} onChange={setRating} />
        </View>

        <Text style={[styles.sectionTitle, {marginTop: spacing.lg}]}>מה תרצו לומר?</Text>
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
        <Text style={styles.counter}>{`${text.length} / ${MAX_TEXT}`}</Text>

        {msg ? <Text style={styles.msg}>{msg}</Text> : null}

        <TvFocusable
          style={[styles.primaryBtn, (saving || rating < 1) && styles.primaryBtnOff]}
          onPress={save}
          disabled={saving || rating < 1}>
          <Text style={styles.primaryTxt}>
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
}

// ── לשונית 3: דיווח תקלה ────────────────────────────────────────────────
// זהו פאנל התמיכה הקיים, באותו יעד בדיוק. מה שהשתנה: הוא יושב בעמוד
// ולא בחלונית, ויש לו מקום להתפרש.
function BugTab({user, uid, onNeedLogin}) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const scrollRef = useRef(null);
  const pollRef = useRef(null);

  const refresh = useCallback(async () => {
    if (!uid) return;
    const th = await fetchMyFeedback(uid);
    setMessages(Array.isArray(th.messages) ? th.messages : []);
    setLoading(false);
  }, [uid]);

  useEffect(() => {
    if (!uid) { setLoading(false); return undefined; }
    refresh();
    pollRef.current = setInterval(refresh, 15000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [uid, refresh]);

  const send = useCallback(async () => {
    const t = text.trim();
    if (!t || sending || !uid) return;
    setSending(true);
    setMessages(m => [...m, {from: 'user', text: t, kind: 'support', ts: new Date().toISOString()}]);
    setText('');
    // ‎kind: 'support'‎ — בדיוק מה שהחלונית שלחה. אותו נתיב, אותו יעד,
    // אותה תיבה אצל המנהל.
    const ok = await sendFeedback({
      userId: uid, name: user?.name, email: user?.email, text: t, kind: 'support',
    });
    setSending(false);
    if (ok) refresh();
  }, [text, sending, uid, user, refresh]);

  if (!uid) return <LoginGate onNeedLogin={onNeedLogin} what="לדווח על תקלה" />;

  return (
    <View style={styles.flex}>
      <ScrollView
        ref={scrollRef}
        style={styles.flex}
        contentContainerStyle={styles.scroll}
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
            <Text style={styles.tgTxt}>או פנו אלינו בטלגרם ➤</Text>
          </TvFocusable>
        </View>
      </ScrollView>

      <View style={styles.inputRow}>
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
          <Text style={styles.sendTxt}>{sending ? '…' : 'שלח'}</Text>
        </TvFocusable>
      </View>
    </View>
  );
}

// בלי אימייל אין דרך לחסום מי שמתעלל, וזו אותה החלטה בדיוק שהייתה
// בחלונית — לא נוספה כאן מגבלה חדשה.
function LoginGate({onNeedLogin, what}) {
  return (
    <View style={styles.center}>
      <Text style={styles.stateEmoji}>🔒</Text>
      <Text style={styles.emptyTitle}>{`צריך חשבון Google כדי ${what}`}</Text>
      <Text style={styles.emptyDesc}>
        {'הקריאה פתוחה לכולם. הכתיבה דורשת חשבון, כדי שכל ביקורת תהיה של מישהו.'}
      </Text>
      <TvFocusable style={styles.primaryBtn} onPress={onNeedLogin}>
        <Text style={styles.primaryTxt}>להתחברות</Text>
      </TvFocusable>
    </View>
  );
}

const styles = StyleSheet.create(tvStyles({
  root: {flex: 1, backgroundColor: colors.bg},
  flex: {flex: 1},
  scroll: {padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md},

  // row-reverse בכל שורה שיש לה 'התחלה' עברית: המנוע נעול על LTR
  // (ראה i18n/lockLayoutDirection), ולכן הכיוון נקבע כאן מפורשות.
  header: {flexDirection: 'row-reverse', alignItems: 'center',
           paddingHorizontal: spacing.md, paddingTop: IS_TV ? spacing.xl : spacing.xxl,
           paddingBottom: spacing.md},
  backBtn: {width: 40, height: 40, alignItems: 'center', justifyContent: 'center'},
  backTxt: {color: colors.text, fontSize: 30, fontWeight: '700', lineHeight: 32},
  headerMid: {flex: 1, alignItems: 'center'},
  headerTitle: {color: colors.text, fontSize: font.screenTitle, fontWeight: font.weightBold},
  headerSub: {color: colors.textMuted, fontSize: font.caption, marginTop: 2},

  tabs: {flexDirection: 'row-reverse', gap: spacing.sm, paddingHorizontal: spacing.lg,
         paddingBottom: spacing.md},
  tab: {flex: 1, paddingVertical: 10, borderRadius: radius.pill,
        alignItems: 'center', backgroundColor: colors.glass,
        borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  tabOn: {backgroundColor: colors.focusTint, borderColor: colors.primary},
  tabTxt: {color: colors.textSecondary, fontSize: font.label, fontWeight: font.weightMed},
  tabTxtOn: {color: colors.text, fontWeight: font.weightBold},

  center: {flex: 1, alignItems: 'center', justifyContent: 'center',
           padding: spacing.xl, gap: spacing.md},
  stateEmoji: {fontSize: 38},
  stateTxt: {color: colors.textSecondary, fontSize: font.body, textAlign: 'center'},
  retryBtn: {backgroundColor: colors.glass, borderRadius: radius.button,
             paddingHorizontal: spacing.xl, paddingVertical: 10,
             borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  retryTxt: {color: colors.text, fontSize: font.label, fontWeight: font.weightMed},

  sumCard: {flexDirection: 'row-reverse', gap: spacing.lg, alignItems: 'center',
            backgroundColor: colors.surface, borderRadius: radius.card,
            padding: spacing.lg, ...topLight(0.08)},
  sumLeft: {alignItems: 'center', gap: 6, minWidth: 92},
  sumAvg: {color: colors.text, fontSize: 40, fontWeight: '800', lineHeight: 44},
  sumCount: {color: colors.textMuted, fontSize: font.caption},
  sumRight: {flex: 1},

  card: {backgroundColor: colors.surface, borderRadius: radius.card,
         padding: spacing.lg, gap: 6, ...topLight(0.07)},
  cardMine: {borderWidth: StyleSheet.hairlineWidth, borderColor: colors.primary},
  cardTop: {flexDirection: 'row-reverse', alignItems: 'center', gap: spacing.md},
  avatar: {width: 38, height: 38, borderRadius: 19, backgroundColor: colors.surfaceElevated},
  avatarFallback: {alignItems: 'center', justifyContent: 'center'},
  avatarTxt: {color: colors.text, fontSize: font.body, fontWeight: font.weightBold},
  cardName: {color: colors.text, fontSize: font.cardTitle, fontWeight: font.weightMed,
             textAlign: 'right'},
  cardMeta: {flexDirection: 'row-reverse', alignItems: 'center', gap: 6, marginTop: 3},
  cardTime: {color: colors.textMuted, fontSize: font.caption},
  cardTxt: {color: colors.textSecondary, fontSize: font.body, lineHeight: 21,
            textAlign: 'right', marginTop: 4},

  emptyCard: {backgroundColor: colors.surface, borderRadius: radius.card,
              padding: spacing.xxl, alignItems: 'center', gap: 8, ...topLight(0.07)},
  emptyTitle: {color: colors.text, fontSize: font.section, fontWeight: font.weightBold,
               textAlign: 'center'},
  emptyDesc: {color: colors.textSecondary, fontSize: font.body, textAlign: 'center',
              lineHeight: 20, maxWidth: 320},
  noteTxt: {color: colors.textMuted, fontSize: font.caption, textAlign: 'center',
            lineHeight: 18, paddingHorizontal: spacing.md},

  sectionTitle: {color: colors.text, fontSize: font.section, fontWeight: font.weightBold,
                 textAlign: 'right'},
  sectionHint: {color: colors.textSecondary, fontSize: font.label, textAlign: 'right',
                lineHeight: 19},
  pickerWrap: {alignItems: 'center', paddingVertical: spacing.md},
  area: {backgroundColor: colors.surfaceElevated, borderRadius: radius.button,
         color: colors.text, fontSize: font.body, padding: spacing.md,
         minHeight: 110, maxHeight: 200, marginTop: spacing.sm,
         borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
         textAlignVertical: 'top'},
  counter: {color: colors.textMuted, fontSize: font.caption, textAlign: 'left'},
  msg: {color: colors.text, fontSize: font.label, textAlign: 'right', marginTop: 4},
  hintBelow: {color: colors.textMuted, fontSize: font.caption, textAlign: 'center'},

  primaryBtn: {backgroundColor: colors.primary, borderRadius: radius.button,
               paddingVertical: 14, alignItems: 'center', marginTop: spacing.md,
               paddingHorizontal: spacing.xxl},
  primaryBtnOff: {backgroundColor: '#3a1416'},
  primaryTxt: {color: '#fff', fontSize: font.body, fontWeight: font.weightBold},
  dangerBtn: {paddingVertical: 12, alignItems: 'center', marginTop: 4},
  dangerTxt: {color: '#FF6A75', fontSize: font.label, fontWeight: font.weightMed},

  bubbleRow: {flexDirection: 'row'},
  rowRight: {justifyContent: 'flex-end'},
  rowLeft: {justifyContent: 'flex-start'},
  bubble: {maxWidth: '84%', borderRadius: 16, paddingHorizontal: spacing.md,
           paddingVertical: 10},
  bubbleMine: {backgroundColor: colors.primary, borderBottomRightRadius: 4},
  bubbleAdmin: {backgroundColor: colors.surfaceElevated, borderBottomLeftRadius: 4},
  adminName: {color: colors.primaryHi, fontSize: font.caption,
              fontWeight: font.weightBold, marginBottom: 2, textAlign: 'right'},
  bubbleTxt: {color: colors.textSecondary, fontSize: font.body, lineHeight: 20,
              textAlign: 'right'},
  bubbleTxtMine: {color: '#fff'},

  channels: {gap: spacing.sm, marginTop: spacing.lg},
  dcRow: {backgroundColor: '#5865F2', borderRadius: radius.button, paddingVertical: 12,
          alignItems: 'center'},
  dcTxt: {color: '#fff', fontSize: font.body, fontWeight: font.weightBold},
  tgRow: {alignItems: 'center', paddingVertical: 8},
  tgTxt: {color: '#5b9bd5', fontSize: font.label, fontWeight: font.weightMed},

  inputRow: {flexDirection: 'row-reverse', alignItems: 'flex-end', gap: spacing.sm,
             paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, ...topLight(0.07),
             paddingTop: spacing.md},
  input: {flex: 1, backgroundColor: colors.surfaceElevated, borderRadius: radius.button,
          color: colors.text, paddingHorizontal: spacing.md, paddingVertical: 10,
          maxHeight: 110, fontSize: font.body,
          borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border},
  sendBtn: {backgroundColor: colors.primary, borderRadius: radius.button,
            paddingHorizontal: spacing.xl, paddingVertical: 13},
  sendBtnOff: {backgroundColor: '#3a1416'},
  sendTxt: {color: '#fff', fontWeight: font.weightBold, fontSize: font.body},
}));
