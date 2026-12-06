// ── גוף עמוד הפרופיל ────────────────────────────────────────────────────────
//
// הוצא מ-AccountScreen כדי שאותו עמוד בדיוק יוכל להיות מוצג בשתי דרכים:
// בטלפון כעמוד בתוך מסך הבית, עם סרגל הניווט התחתון קבוע מתחתיו; ובטלוויזיה
// כמסך מלא בערימת הניווט, כי שם אין סרגל תחתון בכלל.
//
// למה זה חשוב: כשהפרופיל היה מסך נפרד בלבד, הכניסה אליו הסתירה את הסרגל
// התחתון והיציאה ממנו דרשה ✕. זה הפך אותו למשהו ש"נפתח מעל" האפליקציה
// במקום לחלק ממנה — וזה בדיוק מה שדווח. הרכיב כאן הוא התצוגה בלבד; מי
// שמציג אותו מחליט אם יש לו כותרת וכפתור סגירה.
//
// הפעולות עצמן נשארות אצל מי שמציג: הן נוגעות ב-state של מסך הבית, וכפילות
// שלהן כאן הייתה יוצרת עותק שני של לוגיקה שכבר קיימת ונבדקה.

import React from 'react';
import {View, Text, Image, StyleSheet, ScrollView, Linking} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import TvFocusable from './TvFocusable';
import {colors, font} from '../theme/tokens';

function Row({label, hint, onPress, danger, last}) {
  return (
    <TvFocusable style={[s.row, last && s.rowLast]} onPress={onPress}>
      <Text style={s.chev}>‹</Text>
      <View style={s.rowTxtWrap}>
        <Text style={[s.rowTxt, danger && s.rowDanger]}>{label}</Text>
        {!!hint && <Text style={s.rowHint}>{hint}</Text>}
      </View>
    </TvFocusable>
  );
}

export default function ProfilePanel({
  user = null,
  historyCount = 0,
  discordUrl = '',
  onPick = () => {},
  onNavigate = () => {},
  onSupport = null,
  isAdmin = false,
  contentStyle,
}) {
  return (
    <ScrollView
      contentContainerStyle={[s.body, contentStyle]}
      showsVerticalScrollIndicator={false}>
      {/* הכרטיס העליון: מי אתה. */}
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
        <Row label="היסטוריית צפייה" onPress={() => onPick('history')} />
        <Row label="המועדפים שלי" onPress={() => onPick('favorites')} />
        <Row label="ההורדות שלי" onPress={() => onPick('downloads')} last />
      </View>

      <Text style={s.section}>האפליקציה</Text>
      <View style={s.card}>
        <Row label="הגדרות" onPress={() => onNavigate('Settings')} />
        {/* תמיכה וביקורות — אותו עמוד שהסרגל התחתון מוביל אליו.
            שתי דרכים לאותו מקום הן לא כפילות: מי שמחפש "איפה מדווחים על
            תקלה" מחפש את זה בפרופיל, ומי שרוצה לקרוא דעות נתקל בזה
            בסרגל. */}
        {onSupport ? (
          <Row label="תמיכה וביקורות" hint="דעות המשתמשים, דירוג ודיווח תקלות"
               onPress={onSupport} />
        ) : null}
        {/* מדיניות הפרטיות קיבלה שורה משלה.
            היא הייתה קבורה בתוך "מידע ותנאים" — מסך עם ארבע לשוניות שצריך
            לדעת מראש שהיא שם. זכות של המשתמש לא אמורה לדרוש חיפוש, ולכן
            היא כאן בשמה המלא ונפתחת ישירות על הלשונית הנכונה. */}
        <Row label="מדיניות פרטיות" hint="איזה מידע נשמר ומה נעשה בו"
             onPress={() => onNavigate('Legal', {doc: 'privacy'})} />
        <Row label="תנאי שימוש" onPress={() => onNavigate('Legal', {doc: 'terms'})} />
        <Row label="זכויות יוצרים והסרת תוכן"
             onPress={() => onNavigate('Legal', {doc: 'copyright'})} />
        <Row label="שרת הדיסקורד"
             onPress={() => discordUrl && Linking.openURL(discordUrl).catch(() => {})} last />
      </View>

      {/* ── ניהול ─────────────────────────────────────────────────────
          מוצג רק למי שהשרת אישר שהוא מנהל (ראה fetchAdminFlag). הדגל
          מגיע מהשרת ולא מרשימה בקוד, ולכן אין כאן שום סוד להדליף — ומי
          שיצליח להציג את השורה בכוח יקבל סירוב מהשרת על כל מחיקה. */}
      {isAdmin ? (
        <>
          <Text style={s.section}>ניהול</Text>
          <View style={s.card}>
            <Row label="ניהול ביקורות" hint="צפייה ומחיקה של ביקורות שפורסמו"
                 onPress={() => onNavigate('AdminReviews')} last />
          </View>
        </>
      ) : null}

      {/* פעולות שמוחקות או מנתקות יושבות בנפרד, בסוף, ואחרי אוויר.
          ערבוב שלהן ברשימת הניווט הופך אותן ליעד קל מדי ללחיצה בטעות. */}
      {!!user && (
        <>
          <Text style={s.section}>חשבון</Text>
          <View style={s.card}>
            {historyCount > 0 && (
              <Row label="נקה היסטוריית צפייה" onPress={() => onPick('clearHistory')} danger />
            )}
            <Row label="יציאה מהחשבון" onPress={() => onPick('signOut')} danger last />
          </View>
        </>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create(tvStyles({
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
  rowTxtWrap: {flex: 1, alignItems: 'flex-end'},
  rowTxt: {color: colors.text, fontSize: 15, fontWeight: '600'},
  rowHint: {color: colors.textMuted, fontSize: 12, marginTop: 2},
  rowDanger: {color: colors.primary},
  chev: {color: colors.textMuted, fontSize: 20, lineHeight: 22},
}));
