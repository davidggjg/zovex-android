// ─────────────────────────────────────────────────────────────────────────────
// ZOVEX · ניהול ביקורות (מנהל)
//
// נגיש מתוך פאנל הניהול הקיים, מאחורי אותם קודים שהיו. חשוב להבין מה
// הנעילה הזאת היא ומה היא לא: היא נוחות, לא הרשאה. הקודים יושבים בקוד
// הלקוח (AdminEntryScreen), וכל מי שמחזיק את ה-APK יכול לקרוא אותם.
//
// לכן המחיקה כאן **לא** נשענת עליה. כל פעולה שולחת ‎x-user-id‎, והשרת
// בודק אותו מול רשימת אימיילי המנהלים שלו ומסרב לכל אחד אחר. זאת
// ההרשאה; המסך הזה הוא רק הידיים.
//
// זה גם מה שמממש את "גישה באמצעות אימייל המנהל": מי שמחובר באפליקציה
// עם אימייל מנהל יכול למחוק, גם בלי לעבור כאן — והשרת הוא שמחליט.
// ─────────────────────────────────────────────────────────────────────────────
import React, {useCallback, useEffect, useState} from 'react';
import {
  View, Text, ScrollView, Image, ActivityIndicator, StyleSheet, Alert,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import TvFocusable from '../components/TvFocusable';
import {StarRow, Histogram} from '../components/Stars';
import {colors, font, radius, spacing, topLight} from '../theme/tokens';
import {tvStyles} from '../theme/tvScale';
import {
  reviewUserId, adminListReviews, adminDeleteReview, statusText, timeAgo,
  emptySummary,
} from '../api/reviews';

const USER_KEY = 'zovex_google_user';

export default function AdminReviewsScreen({navigation}) {
  const [uid, setUid] = useState(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState('loading');
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState(emptySummary());
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    AsyncStorage.getItem(USER_KEY)
      .then(v => setUid(reviewUserId(v ? JSON.parse(v) : null)))
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const load = useCallback(async () => {
    if (!ready) return;
    setState('loading');
    const r = await adminListReviews({userId: uid});
    setItems(r.items);
    setSummary(r.summary);
    setState(r.status === 'ok' ? 'ok' : r.status);
  }, [ready, uid]);
  useEffect(() => { load(); }, [load]);

  const remove = useCallback(r => {
    const who = r.name || r.user_id || '';
    Alert.alert('למחוק את הביקורת?', `${who}\n\n${String(r.text || '').slice(0, 140)}`, [
      {text: 'ביטול', style: 'cancel'},
      {text: 'מחק', style: 'destructive', onPress: async () => {
        setBusy(r.id);
        const res = await adminDeleteReview({id: r.id, userId: uid});
        setBusy(null);
        if (res.status === 'ok') {
          // הסרה מקומית ולא טעינה מחדש של הרשימה: המחיקה הצליחה בשרת,
          // והרשימה יכולה להיות מאות שורות.
          setItems(list => list.filter(x => x.id !== r.id));
        } else {
          Alert.alert('לא נמחק', statusText(res.status));
        }
      }},
    ]);
  }, [uid]);

  return (
    <View style={s.root}>
      <View style={s.header}>
        <TvFocusable style={s.backBtn} onPress={() => navigation.goBack()}
          hitSlop={{top: 12, bottom: 12, left: 12, right: 12}}>
          <Text style={s.backTxt}>›</Text>
        </TvFocusable>
        <Text style={s.title}>ניהול ביקורות</Text>
        <View style={s.backBtn} />
      </View>

      {state === 'loading' ? (
        <View style={s.center}><ActivityIndicator color={colors.primary} /></View>
      ) : state !== 'ok' ? (
        <View style={s.center}>
          <Text style={s.emoji}>{state === 'denied' ? '🔑' : '📡'}</Text>
          <Text style={s.stateTxt}>
            {state === 'denied'
              ? 'החשבון המחובר באפליקציה אינו מנהל. התחברו עם אימייל המנהל ונסו שוב.'
              : statusText(state)}
          </Text>
          <TvFocusable style={s.retryBtn} onPress={load}>
            <Text style={s.retryTxt}>נסה שוב</Text>
          </TvFocusable>
        </View>
      ) : (
        <ScrollView contentContainerStyle={s.scroll}>
          <View style={s.sumCard}>
            <View style={s.sumLeft}>
              <Text style={s.sumAvg}>{summary.avg ? summary.avg.toFixed(1) : '—'}</Text>
              <StarRow value={summary.avg} size={14} />
              <Text style={s.sumCount}>{`${summary.count} דירוגים`}</Text>
            </View>
            <View style={s.flex}><Histogram histogram={summary.histogram} /></View>
          </View>
          <Text style={s.countLine}>{`${items.length} ביקורות פורסמו`}</Text>

          {items.map(r => (
            <View key={String(r.id)} style={s.card}>
              <View style={s.cardTop}>
                {r.picture ? <Image source={{uri: r.picture}} style={s.avatar} /> : null}
                <View style={s.flex}>
                  <Text style={s.name} numberOfLines={1}>{r.name || 'ללא שם'}</Text>
                  {/* האימייל מוצג למנהל בלבד, וזו כל הסיבה שהוא נשמר:
                      בלעדיו אין את מי לחסום כשמישהו מתעלל. */}
                  <Text style={s.who} numberOfLines={1}>{r.email || r.user_id || ''}</Text>
                  <View style={s.meta}>
                    <StarRow value={Number(r.rating) || 0} size={11} />
                    <Text style={s.time}>{timeAgo(r.ts)}</Text>
                  </View>
                </View>
              </View>
              {r.text ? <Text style={s.txt}>{r.text}</Text> : null}
              <TvFocusable style={s.delBtn} onPress={() => remove(r)} disabled={busy === r.id}>
                <Text style={s.delTxt}>{busy === r.id ? 'מוחק…' : 'מחיקה'}</Text>
              </TvFocusable>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create(tvStyles({
  root: {flex: 1, backgroundColor: colors.bg},
  flex: {flex: 1},
  header: {flexDirection: 'row-reverse', alignItems: 'center', paddingTop: spacing.xxl,
           paddingHorizontal: spacing.md, paddingBottom: spacing.md},
  backBtn: {width: 40, height: 40, alignItems: 'center', justifyContent: 'center'},
  backTxt: {color: colors.text, fontSize: 30, fontWeight: '700', lineHeight: 32},
  title: {flex: 1, textAlign: 'center', color: colors.text,
          fontSize: font.screenTitle, fontWeight: font.weightBold},
  scroll: {padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl},
  center: {flex: 1, alignItems: 'center', justifyContent: 'center',
           padding: spacing.xl, gap: spacing.md},
  emoji: {fontSize: 36},
  stateTxt: {color: colors.textSecondary, fontSize: font.body, textAlign: 'center',
             lineHeight: 21, maxWidth: 320},
  retryBtn: {backgroundColor: colors.glass, borderRadius: radius.button,
             paddingHorizontal: spacing.xl, paddingVertical: 10},
  retryTxt: {color: colors.text, fontSize: font.label, fontWeight: font.weightMed},
  sumCard: {flexDirection: 'row-reverse', gap: spacing.lg, alignItems: 'center',
            backgroundColor: colors.surface, borderRadius: radius.card,
            padding: spacing.lg, ...topLight(0.08)},
  sumLeft: {alignItems: 'center', gap: 5, minWidth: 86},
  sumAvg: {color: colors.text, fontSize: 36, fontWeight: '800', lineHeight: 40},
  sumCount: {color: colors.textMuted, fontSize: font.caption},
  countLine: {color: colors.textMuted, fontSize: font.caption, textAlign: 'right'},
  card: {backgroundColor: colors.surface, borderRadius: radius.card,
         padding: spacing.lg, gap: 6, ...topLight(0.07)},
  cardTop: {flexDirection: 'row-reverse', gap: spacing.md, alignItems: 'center'},
  avatar: {width: 36, height: 36, borderRadius: 18,
           backgroundColor: colors.surfaceElevated},
  name: {color: colors.text, fontSize: font.cardTitle, fontWeight: font.weightMed,
         textAlign: 'right'},
  who: {color: colors.textMuted, fontSize: font.caption, textAlign: 'right'},
  meta: {flexDirection: 'row-reverse', alignItems: 'center', gap: 6, marginTop: 3},
  time: {color: colors.textMuted, fontSize: font.caption},
  txt: {color: colors.textSecondary, fontSize: font.body, lineHeight: 21,
        textAlign: 'right'},
  delBtn: {alignSelf: 'flex-end', backgroundColor: 'rgba(255,106,117,0.12)',
           borderRadius: radius.button, paddingHorizontal: spacing.lg,
           paddingVertical: 8, marginTop: 4},
  delTxt: {color: '#FF6A75', fontSize: font.label, fontWeight: font.weightMed},
}));
