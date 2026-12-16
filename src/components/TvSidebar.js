// ── תפריט הצד של הטלוויזיה ──────────────────────────────────────────────
//
// דוד: "קטגוריות כאלה בצד, כאילו תפריט נפתח נסגר, כמו אפליקציות טלוויזיה
// אמיתית".
//
// מה היה קודם: כפתור "≡ קטגוריות" שפותח חלון מסך-מלא מעל הכל. זה עובד,
// אבל זו תבנית של טלפון. בטלוויזיה המסך רחב והאצבע לא קיימת — יש רק
// ארבעה חצים — ולכן הניווט הטבעי הוא רצועה בצד שנכנסים אליה בחץ ויוצאים
// ממנה בחץ, בלי לכסות את התוכן ובלי "לפתוח" ו"לסגור" שום דבר במפורש.
//
// ── איך זה נפתח ונסגר ───────────────────────────────────────────────────
// לא בלחיצה. הרצועה נפתחת כשה-focus נכנס אליה ונסגרת כשהוא יוצא — בדיוק
// כמו בנטפליקס, ב-Disney+ וב-Jellyfin. המשתמש לא לומד שום דבר חדש: הוא
// לוחץ ימינה, התפריט נפתח ומראה שמות; הוא לוחץ שמאלה, הוא חוזר לתוכן
// והתפריט מצטמצם לרצועת אייקונים.
//
// ── למה translateX ולא width ────────────────────────────────────────────
// אנימציה על width רצה על ה-thread של JS (הפריסה מחושבת מחדש בכל פריים),
// וה-thread הזה בטלוויזיה כבר עמוס בסינון קטלוג ובטעינת פוסטרים. עם
// translateX כל האנימציה יושבת על ה-thread של ה-UI ולא נוגעת ב-JS בכלל.
// הרוחב קבוע תמיד; מה שזז זה המיקום.
//
// ── למה הפריטים קיימים גם כשסגור ────────────────────────────────────────
// כי אחרת לא היה למה לתת focus, ולחיצה ימינה מהתוכן לא הייתה מגיעה לשום
// מקום. הם פשוט חתוכים מחוץ למסך. ברגע שהראשון מקבל focus הרצועה נפתחת,
// ולכן המשתמש אף פעם לא מנווט בתוך משהו שהוא לא רואה.

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Animated, Easing, ScrollView, StyleSheet, Text, View} from 'react-native';
import TvFocusable from './TvFocusable';
import {ts, tvStyles} from '../theme/tvScale';
import {colors, font, radius, spacing} from '../theme/tokens';

// ── [SIDEBAR_WAS_NOT_SCALED] ────────────────────────────────────────────
// דווח מהטלוויזיה: "התפריט מימין לא ויזבילי".
//
// זה הרכיב היחיד שקיים *רק* בטלוויזיה — והיחיד שלא עבר דרך ‎tvStyles‎.
// על קופסה שמדווחת 1920dp כל שאר הממשק הוכפל והוא נשאר בגודלו: רצועה
// של 72dp היא 3.75% מרוחב המסך, עם אייקון זעיר בתוכה. לא "מוסתר" —
// פשוט קטן מכדי להיראות כמו תפריט.
//
// ‎ts‎ על הרוחבים (שאינם מוכפלים ב-tvStyles) ו-tvStyles על השאר.
export const RAIL = ts(72);    // מה שנראה כשסגור
export const PANEL = ts(280);  // הרוחב המלא

// אייקון לכל קטגוריה מיוחדת. לשאר — נקודה. כשסגור רואים רק את העמודה
// הזאת, ולכן היא חייבת להספיק כדי לדעת איפה אתה.
const GLYPH = {
  'הכל': '⌂',
  'שידורים חיים': '◉',
  'מועדפים': '♥',
  'היסטוריה': '↺',
  'הורדות': '⤓',
};

function glyphFor(cat) {
  return GLYPH[cat] || '•';
}

function Item({cat, label, active, onPress, onFocusChange}) {
  return (
    <TvFocusable
      style={[s.item, active && s.itemActive]}
      focusStyle={s.itemFocus}
      onFocusChange={onFocusChange}
      onPress={onPress}>
      {/* פס הסימון בקצה הימני: בעברית העין מתחילה מימין, ושם גם הקצה
          שצמוד למסך. כשסגור זה הדבר היחיד שמסמן "אתה כאן". */}
      <View style={[s.mark, active && s.markActive]} />
      <Text style={[s.label, active && s.labelActive]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[s.glyph, active && s.glyphActive]}>{glyphFor(cat)}</Text>
    </TvFocusable>
  );
}

export default function TvSidebar({categories, current, catName, onPick}) {
  const [open, setOpen] = useState(false);
  const slide = useRef(new Animated.Value(1)).current;  // 1 = סגור
  const inside = useRef(0);
  const timer = useRef(null);

  useEffect(() => {
    Animated.timing(slide, {
      toValue: open ? 0 : 1,
      duration: open ? 180 : 140,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [open, slide]);

  useEffect(() => () => clearTimeout(timer.current), []);

  // ── למה השהיה בסגירה ────────────────────────────────────────────────
  // מעבר בין שני פריטים ברצועה הוא blur על האחד ו-focus על השני, ושני
  // האירועים לא מגיעים באותו רגע. בלי ההשהיה התפריט היה נסגר ונפתח בכל
  // תזוזת חץ בתוכו.
  const onItemFocus = useCallback(f => {
    inside.current = Math.max(0, inside.current + (f ? 1 : -1));
    clearTimeout(timer.current);
    if (inside.current > 0) { setOpen(true); return; }
    timer.current = setTimeout(() => setOpen(false), 140);
  }, []);

  const list = useMemo(
    () => (Array.isArray(categories) ? categories : []),
    [categories],
  );

  const x = slide.interpolate({
    inputRange: [0, 1],
    outputRange: [0, PANEL - RAIL],
  });

  return (
    <Animated.View
      style={[s.wrap, {transform: [{translateX: x}]}]}
      pointerEvents="box-none">
      {/* שלוש שכבות במקום מעבר צבע: אין כאן ספריית gradient, ושלושה
          משטחים שקופים עושים את אותו רושם בעלות של שלושה Views. */}
      <View style={s.bgFar} />
      <View style={s.bgNear} />
      <View style={s.edge} />

      <Text style={s.title} numberOfLines={1}>קטגוריות</Text>

      <ScrollView
        style={s.scroll}
        contentContainerStyle={s.scrollBody}
        showsVerticalScrollIndicator={false}>
        {list.map(c => (
          <Item
            key={c}
            cat={c}
            label={catName ? catName(c) : c}
            active={c === current}
            onFocusChange={onItemFocus}
            onPress={() => { onPick(c); }}
          />
        ))}
      </ScrollView>

      {/* רמז קטן בתחתית, רק כשפתוח: החץ שמאלה הוא היציאה. בטלוויזיה אין
          "לחיצה מחוץ לתפריט", ובלי המשפט הזה היציאה היא ניחוש. */}
      <Text style={s.hint} numberOfLines={1}>◀ חזרה לתוכן</Text>
    </Animated.View>
  );
}

const s = StyleSheet.create(tvStyles({
  wrap: {
    position: 'absolute',
    top: 0, bottom: 0, right: 0,
    width: PANEL,
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
    zIndex: 30,
  },
  bgFar: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.bg,
    opacity: 0.86,
  },
  bgNear: {
    position: 'absolute',
    top: 0, bottom: 0, right: 0, width: RAIL + ts(24),
    backgroundColor: colors.surface,
    opacity: 0.96,
  },
  // קו דק בקצה השמאלי של הרצועה — ההפרדה בין התפריט לתוכן.
  edge: {
    position: 'absolute',
    top: 0, bottom: 0, left: 0, width: Math.max(1, ts(1)),
    backgroundColor: colors.glassBorder,
  },
  title: {
    color: colors.textMuted,
    fontSize: font.caption,
    fontWeight: font.weightBold,
    textAlign: 'right',
    paddingRight: spacing.lg,
    paddingBottom: spacing.sm,
  },
  scroll: {flex: 1},
  scrollBody: {paddingBottom: spacing.xl},

  item: {
    // ‎row-reverse‎: מנוע הפריסה נעול על LTR (ראה i18n/lockLayoutDirection),
    // ולכן זה מה שמביא את האייקון ואת פס הסימון לקצה הימני.
    flexDirection: 'row-reverse',
    alignItems: 'center',
    // ‎ts‎: ‎height‎ אינו ברשימת המאפיינים ש-tvStyles מכפיל (ראה שם),
    // ולכן שורה בגובה קבוע הייתה נשארת 52dp בזמן שהטקסט שבתוכה הוכפל.
    height: ts(52),
    paddingRight: spacing.sm,
    paddingLeft: spacing.lg,
    marginBottom: 2,
    borderTopLeftRadius: radius.pill,
    borderBottomLeftRadius: radius.pill,
  },
  itemActive: {backgroundColor: colors.focusTint},
  itemFocus: {backgroundColor: colors.glassActive},
  mark: {
    width: ts(3), height: ts(22),
    borderRadius: 2,
    backgroundColor: 'transparent',
    marginLeft: spacing.sm,
  },
  markActive: {backgroundColor: colors.primaryHi},
  glyph: {
    width: ts(34),
    textAlign: 'center',
    color: colors.textMuted,
    fontSize: font.section,
  },
  glyphActive: {color: colors.primaryHi},
  label: {
    flex: 1,
    textAlign: 'right',
    color: colors.textSecondary,
    fontSize: font.body,
    fontWeight: font.weightMed,
    paddingRight: spacing.sm,
  },
  labelActive: {color: colors.text, fontWeight: font.weightBold},
  hint: {
    color: colors.textMuted,
    fontSize: font.caption,
    textAlign: 'right',
    paddingRight: spacing.lg,
  },
}));
