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
import {colors, font, IS_TV} from '../theme/tokens';
import {Ico, Flare} from '../theme/metal';

const GLOW = require('../../assets/ui-glow.png');

function Row({icon, label, hint, onPress, danger, last}) {
  return (
    <TvFocusable style={[s.row, last && s.rowLast]} onPress={onPress}>
      <Text style={s.chev}>‹</Text>
      <View style={s.rowTxtWrap}>
        <Text style={[s.rowTxt, danger && s.rowDanger]}>{label}</Text>
        {!!hint && <Text style={s.rowHint}>{hint}</Text>}
      </View>
      <View style={[s.rowIcon, danger && s.rowIconDanger]}>
        <Ico name={icon} size={20} color={danger ? colors.primaryHi : colors.silver} />
      </View>
    </TvFocusable>
  );
}

/** ריבוע גדול לדברים שנכנסים אליהם הכי הרבה. */
function Tile({icon, label, onPress}) {
  return (
    <TvFocusable style={s.tile} onPress={onPress}>
      <View style={s.tileIcon}><Ico name={icon} size={24} color={colors.primaryHi} /></View>
      <Text style={s.tileTxt} numberOfLines={2}>{label}</Text>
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
  contentStyle,
}) {
  return (
    <ScrollView
      contentContainerStyle={[s.body, contentStyle]}
      showsVerticalScrollIndicator={false}>
      {/* הכרטיס העליון: מי אתה. */}
      <View style={[s.card, s.userCard]}>
        <Image source={GLOW} resizeMode="stretch" fadeDuration={0} style={s.userGlow} />
        <Flare style={s.userFlare} />
        {user?.picture ? (
          <Image source={{uri: user.picture}} style={s.avatar} />
        ) : (
          <View style={s.avatarFallback}>
            <Text style={s.avatarLetter}>
              {(user?.given_name || user?.name || '?')[0]}
            </Text>
          </View>
        )}
        <Text style={s.name} numberOfLines={1}>
          {user?.name || user?.given_name || 'אורח'}
        </Text>
        {!!user?.email && (
          <Text style={s.email} numberOfLines={1}>{user.email}</Text>
        )}
      </View>

      <Text style={s.section}>הצפייה שלי</Text>
      {/* מימין לשמאל, באותו סדר כמו שהיה: היסטוריה, מועדפים, הורדות. */}
      <View style={s.tiles}>
        <Tile icon="history" label="היסטוריית צפייה" onPress={() => onPick('history')} />
        <Tile icon="heart" label="המועדפים שלי" onPress={() => onPick('favorites')} />
        <Tile icon="down" label="ההורדות שלי" onPress={() => onPick('downloads')} />
      </View>

      <Text style={s.section}>האפליקציה</Text>
      <View style={s.card}>
        <Row icon="gear" label="הגדרות" onPress={() => onNavigate('Settings')} />
        {/* תמיכה וביקורות — אותו עמוד שהסרגל התחתון מוביל אליו.
            שתי דרכים לאותו מקום הן לא כפילות: מי שמחפש "איפה מדווחים על
            תקלה" מחפש את זה בפרופיל, ומי שרוצה לקרוא דעות נתקל בזה
            בסרגל. */}
        {onSupport ? (
          <Row icon="chat" label="תמיכה וביקורות" hint="דעות המשתמשים, דירוג ודיווח תקלות"
               onPress={onSupport} />
        ) : null}
        {/* מדיניות הפרטיות קיבלה שורה משלה.
            היא הייתה קבורה בתוך "מידע ותנאים" — מסך עם ארבע לשוניות שצריך
            לדעת מראש שהיא שם. זכות של המשתמש לא אמורה לדרוש חיפוש, ולכן
            היא כאן בשמה המלא ונפתחת ישירות על הלשונית הנכונה. */}
        <Row icon="shield" label="מדיניות פרטיות" hint="איזה מידע נשמר ומה נעשה בו"
             onPress={() => onNavigate('Legal', {doc: 'privacy'})} />
        <Row icon="doc" label="תנאי שימוש" onPress={() => onNavigate('Legal', {doc: 'terms'})} />
        <Row icon="copyright" label="זכויות יוצרים והסרת תוכן"
             onPress={() => onNavigate('Legal', {doc: 'copyright'})} />
        <Row icon="community" label="שרת הדיסקורד"
             onPress={() => discordUrl && Linking.openURL(discordUrl).catch(() => {})} last />
      </View>


      {/* פעולות שמוחקות או מנתקות יושבות בנפרד, בסוף, ואחרי אוויר.
          ערבוב שלהן ברשימת הניווט הופך אותן ליעד קל מדי ללחיצה בטעות. */}
      {!!user && (
        <>
          <Text style={s.section}>חשבון</Text>
          <View style={s.card}>
            {historyCount > 0 && (
              <Row icon="trash" label="נקה היסטוריית צפייה" onPress={() => onPick('clearHistory')} danger />
            )}
            <Row icon="exit" label="יציאה מהחשבון" onPress={() => onPick('signOut')} danger last />
          </View>
        </>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create(tvStyles({
  body: {padding: 16, paddingBottom: 40, width: '100%', maxWidth: 640, alignSelf: 'center'},
  section: {color: colors.text, fontSize: font.cardTitle + 1, fontWeight: '800',
            textAlign: 'right', marginTop: 24, marginBottom: 11, marginRight: 6},
  // בטלוויזיה בלי חיתוך: מסגרת הסימון גדלה מעט מעבר לשורה, והצדדים שלה נחתכו.
  card: {backgroundColor: colors.surface, borderRadius: 26,
         overflow: IS_TV ? 'visible' : 'hidden',
         borderWidth: 1, borderColor: colors.hairline},

  userCard: {overflow: 'hidden', alignItems: 'center', paddingTop: 26, paddingBottom: 22, paddingHorizontal: 18},
  userGlow: {position: 'absolute', top: -150, left: '8%', width: '84%', height: 300,
             tintColor: colors.auroraRed, opacity: 0.42},
  userFlare: {position: 'absolute', top: 0, left: '30%', width: '40%', height: 3},
  avatar: {width: 88, height: 88, borderRadius: 44, borderWidth: 2.5, borderColor: colors.primary},
  avatarFallback: {width: 88, height: 88, borderRadius: 44,
                   backgroundColor: colors.surfaceElevated,
                   borderWidth: 2.5, borderColor: colors.primary,
                   alignItems: 'center', justifyContent: 'center'},
  avatarLetter: {color: colors.text, fontSize: 36, fontWeight: '800'},
  name: {color: colors.text, fontSize: 23, fontWeight: '900', marginTop: 13, textAlign: 'center'},
  email: {color: colors.textSecondary, fontSize: 14, marginTop: 3, textAlign: 'center'},

  tiles: {flexDirection: 'row-reverse', gap: 10},
  tile: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10,
         minHeight: 116, paddingVertical: 15, paddingHorizontal: 6,
         backgroundColor: colors.surface, borderRadius: IS_TV ? 12 : 24,
         borderWidth: 1, borderColor: colors.hairline},
  tileIcon: {width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
             backgroundColor: colors.focusTint},
  tileTxt: {color: colors.text, fontSize: 13.5, lineHeight: 18, fontWeight: '700', textAlign: 'center'},

  row: {flexDirection: 'row', alignItems: 'center', gap: 13,
        minHeight: 64, paddingVertical: 10, paddingHorizontal: 15,
        borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border},
  rowLast: {borderBottomWidth: 0},
  rowIcon: {width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
            backgroundColor: colors.surfaceElevated},
  rowIconDanger: {backgroundColor: colors.focusTint},
  rowTxtWrap: {flex: 1, alignItems: 'flex-end'},
  rowTxt: {color: colors.text, fontSize: 15.5, fontWeight: '700', textAlign: 'right'},
  rowHint: {color: colors.textMuted, fontSize: 12.5, marginTop: 1, textAlign: 'right'},
  rowDanger: {color: colors.primaryHi},
  chev: {color: colors.textMuted, fontSize: 22, lineHeight: 24, width: 14, textAlign: 'center'},
}));
