// ── מסך החשבון (טלוויזיה) ───────────────────────────────────────────────────
//
// בטלפון הפרופיל הוא עמוד בתוך מסך הבית, עם סרגל הניווט התחתון קבוע מתחתיו
// — ראה ProfilePanel. בטלוויזיה אין סרגל תחתון בכלל, ולכן שם הוא נשאר מסך
// מלא בערימת הניווט, עם כותרת וכפתור חזרה.
//
// התוכן זהה בשתי הדרכים כי הוא אותו רכיב; מה שמשתנה הוא רק המסגרת.

import React from 'react';
import {View, Text, StyleSheet, StatusBar} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import TvFocusable from '../components/TvFocusable';
import ProfilePanel from '../components/ProfilePanel';
import {colors, font} from '../theme/tokens';

export default function AccountScreen({navigation, route}) {
  const {user = null, historyCount = 0, discordUrl = ''} = route.params || {};

  // הפעולות עצמן חיות במסך הבית (הן נוגעות ב-state שלו). המסך הזה
  // מסמן מה נבחר וחוזר, ומסך הבית מבצע.
  const pick = action =>
    navigation.navigate({name: 'Home', params: {accountAction: action}, merge: true});

  return (
    <View style={s.wrap}>
      <StatusBar barStyle="light-content" backgroundColor={colors.bg} />
      <View style={s.top}>
        <TvFocusable style={[s.back, s.backOn]} onPress={() => navigation.goBack()} hitSlop={12}>
          <Text style={s.backTxt}>✕</Text>
        </TvFocusable>
        <Text style={s.topTtl}>פרופיל</Text>
        <View style={s.back} />
      </View>
      <ProfilePanel
        user={user}
        historyCount={historyCount}
        discordUrl={discordUrl}
        onPick={pick}
        onNavigate={(screen, params) => navigation.navigate(screen, params)}
      />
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
  back: {width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center'},
  backOn: {backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder},
  backTxt: {color: colors.text, fontSize: 15, fontWeight: '700'},
  topTtl: {flex: 1, textAlign: 'center', color: colors.text,
           fontSize: font.section, fontWeight: '800'},
}));
