// ── מסך החשבון ──────────────────────────────────────────────────────────────
//
// "שלי" פתח עד כה תפריט קופץ. תפריט הוא לבחירת פעולה מהירה, לא למקום
// שבו אדם מנהל את החשבון שלו — ולכן זה הרגיש כמו קיצור דרך ולא כמו חלק
// מהאפליקציה. באפליקציה רגילה "החשבון שלי" הוא מסך: הוא נכנס להיסטוריית
// הניווט, "אחורה" עובד כצפוי, יש בו מקום לנשום, ואפשר להוסיף לו דברים
// בלי שייגמר הגובה.
//
// הפריטים והפעולות זהים למה שהיה בתפריט — שום התנהגות לא השתנתה, רק
// המקום שבו היא יושבת.

import React from 'react';
import {
  View, Text, Image, StyleSheet, ScrollView, StatusBar, Linking,
} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import TvFocusable from '../components/TvFocusable';
import {colors, font} from '../theme/tokens';

export default function AccountScreen({navigation, route}) {
  const {
    user = null,
    historyCount = 0,
    discordUrl = '',
  } = route.params || {};

  // הפעולות עצמן חיות במסך הבית (הן נוגעות ב-state שלו). המסך הזה
  // מסמן מה נבחר וחוזר, ומסך הבית מבצע — כך אין כאן עותק שני של
  // לוגיקה שכבר קיימת ונבדקה.
  const pick = action => {
    navigation.navigate({name: 'Home', params: {accountAction: action}, merge: true});
  };

  const Row = ({label, onPress, danger, last}) => (
    <TvFocusable
      style={[s.row, last && s.rowLast]}
      onPress={onPress}>
      <Text style={s.chev}>‹</Text>
      <Text style={[s.rowTxt, danger && s.rowDanger]}>{label}</Text>
    </TvFocusable>
  );

  return (
    <View style={s.wrap}>
      <StatusBar barStyle="light-content" backgroundColor={colors.bg} />

      <View style={s.top}>
        <TvFocusable style={s.back} onPress={() => navigation.goBack()} hitSlop={12}>
          <Text style={s.backTxt}>✕</Text>
        </TvFocusable>
        <Text style={s.topTtl}>החשבון שלי</Text>
        <View style={s.back} />
      </View>

      <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
        {/* הכרטיס העליון: מי אתה. בתפריט הקופץ זה היה שלושה אלמנטים
            ממורכזים זה מתחת לזה ששרפו שליש מהגובה הזמין. */}
        <View style={s.card}>
          <View style={s.head}>
            <View style={s.headTxt}>
              <Text style={s.name} numberOfLines={1}>
                {user?.name || user?.given_name || 'אורח'}
              </Text>
              {!!user?.email && (
                <Text style={s.email} numberOfLines={1}>{user.email}</Text>
              )}
            </View>
            {user?.picture ? (
              <Image source={{uri: user.picture}} style={s.avatar} />
            ) : (
              <View style={s.avatarFallback}>
                <Text style={s.avatarLetter}>
                  {(user?.given_name || user?.name || '?')[0]}
                </Text>
              </View>
            )}
          </View>
        </View>

        <Text style={s.section}>הצפייה שלי</Text>
        <View style={s.card}>
          <Row label="היסטוריית צפייה" onPress={() => pick('history')} />
          <Row label="המועדפים שלי" onPress={() => pick('favorites')} />
          <Row label="ההורדות שלי" onPress={() => pick('downloads')} last />
        </View>

        <Text style={s.section}>האפליקציה</Text>
        <View style={s.card}>
          <Row label="הגדרות" onPress={() => navigation.navigate('Settings')} />
          <Row label="מידע ותנאים" onPress={() => navigation.navigate('Legal')} />
          <Row label="שרת הדיסקורד"
            onPress={() => discordUrl && Linking.openURL(discordUrl).catch(() => {})} last />
        </View>

        {/* פעולות שמוחקות או מנתקות יושבות בנפרד, בסוף, ואחרי אוויר.
            ערבוב שלהן ברשימת הניווט הופך אותן ליעד קל מדי ללחיצה בטעות. */}
        {!!user && (
          <>
            <Text style={s.section}>חשבון</Text>
            <View style={s.card}>
              {historyCount > 0 && (
                <Row label="נקה היסטוריית צפייה" onPress={() => pick('clearHistory')} danger />
              )}
              <Row label="יציאה מהחשבון" onPress={() => pick('signOut')} danger last />
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create(tvStyles({
  wrap: {flex: 1, backgroundColor: colors.bg},
  top: {
    flexDirection: 'row', alignItems: 'center',
    paddingTop: 14, paddingBottom: 12, paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.glassBorder,
  },
  back: {width: 40, height: 40, alignItems: 'center', justifyContent: 'center'},
  backTxt: {color: colors.text, fontSize: 22, lineHeight: 24},
  topTtl: {flex: 1, textAlign: 'center', color: colors.text,
           fontSize: font.section, fontWeight: '800'},

  body: {padding: 16, paddingBottom: 40},
  section: {color: colors.textMuted, fontSize: font.caption, fontWeight: '700',
            textAlign: 'right', marginTop: 20, marginBottom: 8, marginRight: 4},
  card: {backgroundColor: colors.surfaceElevated, borderRadius: 14, overflow: 'hidden'},

  head: {flexDirection: 'row-reverse', alignItems: 'center', gap: 12, padding: 16},
  headTxt: {flex: 1, alignItems: 'flex-end'},
  name: {color: colors.text, fontSize: 17, fontWeight: '800'},
  email: {color: colors.textMuted, fontSize: 13, marginTop: 3},
  avatar: {width: 52, height: 52, borderRadius: 26},
  avatarFallback: {width: 52, height: 52, borderRadius: 26,
                   backgroundColor: colors.primary,
                   alignItems: 'center', justifyContent: 'center'},
  avatarLetter: {color: '#fff', fontSize: 22, fontWeight: '800'},

  // ‎row-reverse‎: הטקסט נצמד לימין והשברון לשמאל, באותו מקום בכל שורה.
  row: {flexDirection: 'row-reverse', alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 15, paddingHorizontal: 16,
        borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border},
  rowLast: {borderBottomWidth: 0},
  rowTxt: {color: colors.text, fontSize: 15, fontWeight: '600'},
  rowDanger: {color: colors.primary},
  chev: {color: colors.textMuted, fontSize: 20, lineHeight: 22},
}));
