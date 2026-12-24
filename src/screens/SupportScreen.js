// ─────────────────────────────────────────────────────────────────────────────
// ZOVEX · תמיכה וביקורות — עטיפת המסך
//
// התוכן עצמו יושב ב-‎components/SupportPanel‎, כי מסך הבית מצייר אותו
// כעמוד מתחת לסרגל התחתון (ראה ההסבר שם: פאנל שנפתח "בפני עצמו" מעלים
// את הניווט, והתמיכה הייתה היחידה שעשתה את זה).
//
// המסך הזה נשאר קיים בערימת הניווט בכוונה: הוא עדיין היעד של כל כניסה
// שאינה מהסרגל התחתון — ‎navigation.navigate('Support')‎ ממקום אחר,
// וקישור חיצוני. הוא מוסיף לפאנל רק כותרת וכפתור חזרה, כי שם אין סרגל
// שיחזיר את המשתמש.
// ─────────────────────────────────────────────────────────────────────────────
import React, {useEffect, useState} from 'react';
import {View, Text, StyleSheet} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import TvFocusable from '../components/TvFocusable';
import SupportPanel from '../components/SupportPanel';
import {AuroraBackdrop} from '../theme/components';
import {colors, font, spacing, IS_TV} from '../theme/tokens';
import {tvStyles} from '../theme/tvScale';

const USER_KEY = 'zovex_google_user';

export default function SupportScreen({navigation, route}) {
  // המשתמש מגיע כפרמטר (אובייקט פשוט, בלי פונקציות), ואם המסך נפתח בדרך
  // אחרת — נקרא מהאחסון. זרימת ההתחברות עצמה יושבת במקום אחד במסך הבית,
  // ושני עותקים שלה הם שני מקומות שיכולים להתפצל.
  const [user, setUser] = useState((route && route.params && route.params.user) || null);
  useEffect(() => {
    if (user) return;
    AsyncStorage.getItem(USER_KEY)
      .then(v => { if (v) setUser(JSON.parse(v)); })
      .catch(() => {});
  }, [user]);

  return (
    <View style={styles.root}>
      <AuroraBackdrop height={360} />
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
      <SupportPanel
        user={user}
        initialTab={(route && route.params && route.params.tab) || 'reviews'}
        onNeedLogin={() => navigation.goBack()}
      />
    </View>
  );
}

const styles = StyleSheet.create(tvStyles({
  root: {flex: 1, backgroundColor: colors.bg},
  // row-reverse: המנוע נעול על LTR (ראה i18n/lockLayoutDirection), ולכן
  // הכיוון נקבע כאן מפורשות ולא מהשפה.
  header: {flexDirection: 'row-reverse', alignItems: 'center',
           paddingHorizontal: spacing.md, paddingTop: IS_TV ? spacing.xl : spacing.xxl,
           paddingBottom: spacing.md},
  backBtn: {width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center'},
  backTxt: {color: colors.text, fontSize: 30, fontWeight: '700', lineHeight: 32},
  headerMid: {flex: 1, alignItems: 'center'},
  headerTitle: {color: colors.text, fontSize: font.screenTitle, fontWeight: font.weightBold},
  headerSub: {color: colors.textMuted, fontSize: font.caption, marginTop: 2},
}));
