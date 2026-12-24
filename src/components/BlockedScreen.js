// ── מסך חסימה ───────────────────────────────────────────────────────────────
//
// אין כאן אף אלמנט שאפשר ללחוץ עליו, וזה לא השמטה אלא הדרישה עצמה.
// באתר הייתה בגרסה הראשונה כפתור התנתקות במסך הזה, והוא הפך את החסימה
// לחסרת ערך: הנחסם מתנתק, נכנס עם מייל אחר, וממשיך לצפות. מאותה סיבה
// אין כאן גם טופס "פנייה לתמיכה" — נחסם שיכול לכתוב דרך האפליקציה עוקף
// את כל הנקודה. הודעת החסימה שמגיעה מהשרת יכולה להגיד איך לפנות.
//
// בטלוויזיה: אין Touchable ואין TvFocusable, ולכן ל-D-pad אין שום יעד
// focus ואי אפשר "להיתקע" על כפתור שלא קיים. הטקסט גדול יותר שם, כי
// קוראים אותו ממרחק של כמה מטרים ולא מ-30 ס"מ.

import React from 'react';
import {View, Text, StyleSheet, StatusBar} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import {ZovexMark, Ico} from '../theme/metal';
import {IS_TV} from '../theme/tokens';

const DEFAULT_MESSAGE = 'הגישה שלך נחסמה';

export default function BlockedScreen({message}) {
  const body = String(message || '').trim() || DEFAULT_MESSAGE;
  return (
    <View style={styles.wrap} pointerEvents="none">
      <StatusBar barStyle="light-content" backgroundColor="#000" />
      <View style={styles.card}>
        <View style={styles.icon}><Ico name="block" size={IS_TV ? 54 : 38} color="#FF3A3C" /></View>
        <ZovexMark height={IS_TV ? 40 : 28} style={styles.brand} />
        <Text style={styles.title}>הגישה נחסמה</Text>
        <Text style={styles.message}>{body}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create(tvStyles({
  wrap: {
    flex: 1,
    backgroundColor: '#0A0A0C',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: IS_TV ? 80 : 26,
  },
  card: {
    width: '100%',
    maxWidth: IS_TV ? 900 : 400,
    alignItems: 'center',
  },
  icon: {
    width: IS_TV ? 110 : 84, height: IS_TV ? 110 : 84, borderRadius: 999,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(224,16,25,0.12)', borderWidth: 1, borderColor: 'rgba(224,16,25,0.45)',
    marginBottom: IS_TV ? 26 : 18,
  },
  brand: {
    marginBottom: IS_TV ? 22 : 14,
  },
  title: {
    color: '#F0F1F4',
    fontSize: IS_TV ? 44 : 26,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: IS_TV ? 20 : 12,
  },
  message: {
    color: '#A9ACB6',
    fontSize: IS_TV ? 26 : 16,
    lineHeight: IS_TV ? 40 : 26,
    textAlign: 'center',
  },
}));
