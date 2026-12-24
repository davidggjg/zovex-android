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
// לא בלחיצה. התפריט נפתח כשה-focus נכנס אליו ונסגר כשהוא יוצא — כמו
// בנטפליקס וב-Disney+. אין כפתור לפתוח ואין כפתור לסגור.
//
// ── [TV_MENU_ON_THE_LEFT] למה בצד שמאל ─────────────────────────────────
//
// דוד: "הניווט בטלוויזיה להגיע לקטגוריות זה אחד הדברים הכי גרועים שראיתי".
//
// התפריט ישב בקצה הימני, והשורות מתחילות בקצה השמאלי (מנוע הפריסה נעול
// על LTR — ראה i18n/lockLayoutDirection). כלומר הסמן התחיל בפינה הרחוקה
// ביותר מהתפריט, ולחיצה ימינה מצאה תמיד את הכרטיס הבא. עכשיו התפריט
// צמוד למקום שבו השורה מתחילה: מהכרטיס הראשון, לחיצה אחת שמאלה.
//
// מאמצע שורה ארוכה: "אחורה" מביא לכאן בלחיצה אחת ([TV_BACK_OPENS_CATEGORIES]).
//
// ── [FOCUS_IGNORES_TRANSFORMS] למה ‎left‎ שלילי ולא תזוזה החוצה ─────────
//
// חיפוש ה-focus של אנדרואיד (FocusFinder) מחשב לפי מיקום ה**פריסה** ומתעלם
// מ-transform. יעד שמאלה חייב להסתיים לפני שהכרטיס מתחיל. לו הפאנל היה
// פרוס ב-0 ומוזז החוצה ב-translateX, אנדרואיד היה רואה אותו חופף לכרטיס
// הראשון ופוסל אותו — והחץ לא היה עושה כלום. לכן במצב סגור הוא *פרוס*
// מחוץ למסך, ורק הפתיחה היא תזוזה. נעול ב-test-tv-sidebar.
//
// ── למה הפריטים קיימים גם כשסגור ────────────────────────────────────────
// כי אחרת לא היה למה לתת focus. הם שקופים לגמרי, וברגע שאחד מהם מקבל
// focus התפריט נפתח — המשתמש אף פעם לא מנווט במשהו שהוא לא רואה.

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Animated, Easing, ScrollView, StyleSheet, Text, View} from 'react-native';
import TvFocusable from './TvFocusable';
import {ts, tvStyles} from '../theme/tvScale';
import {colors, font, spacing} from '../theme/tokens';

// ── [SIDEBAR_WAS_NOT_SCALED] ────────────────────────────────────────────
// דווח מהטלוויזיה: "התפריט מימין לא ויזבילי".
//
// זה הרכיב היחיד שקיים *רק* בטלוויזיה — והיחיד שלא עבר דרך ‎tvStyles‎.
// על קופסה שמדווחת 1920dp כל שאר הממשק הוכפל והוא נשאר בגודלו: רצועה
// של 72dp היא 3.75% מרוחב המסך, עם אייקון זעיר בתוכה. לא "מוסתר" —
// פשוט קטן מכדי להיראות כמו תפריט.
//
// ‎ts‎ על הרוחבים (שאינם מוכפלים ב-tvStyles) ו-tvStyles על השאר.
export const RAIL = ts(88);    // העמודה שנשארת כשסגור
export const PANEL = ts(300);  // הרוחב המלא

// ── [NO_DOTS] שמות, לא סימנים ───────────────────────────────────────────
// הרצועה הסגורה הראתה טור של "•", אחת לכל קטגוריה: עשרים עיגולים שאף אחד
// מהם לא אומר לאן הוא מוביל. עכשיו כשסגור רואים דבר אחד — איפה אתה
// עומד — וכשפתוח רואים שמות בלבד.
function Item({label, active, onPress, onFocusChange, grabFocus}) {
  const [focused, setFocused] = useState(false);
  return (
    <TvFocusable
      style={[s.item, focused && s.itemFocus]}
      onFocusChange={f => { setFocused(f); onFocusChange(f); }}
      grabFocus={grabFocus}
      onPress={onPress}>
      {/* פס הסימון בקצה הימני: בעברית העין מתחילה מימין. */}
      <View style={[s.mark, active && s.markActive]} />
      <Text style={[s.label, active && s.labelActive, focused && s.labelFocus]}
        numberOfLines={1}>
        {label}
      </Text>
    </TvFocusable>
  );
}

export default function TvSidebar({categories, current, catName, onPick,
                                   grab = 0, onOpenChange}) {
  const [open, setOpen] = useState(false);
  const slide = useRef(new Animated.Value(1)).current;  // 1 = סגור
  const inside = useRef(0);
  const timer = useRef(null);
  const openRef = useRef(false);
  openRef.current = open;

  useEffect(() => {
    Animated.timing(slide, {
      toValue: open ? 0 : 1,
      duration: open ? 180 : 140,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [open, slide]);

  useEffect(() => () => clearTimeout(timer.current), []);

  // [TV_BACK_OPENS_CATEGORIES] המסך צריך לדעת אם הסמן כאן, כדי ש"אחורה"
  // השנייה תשאל על יציאה במקום להביא שוב לאותו מקום שכבר עומדים בו.
  useEffect(() => { if (onOpenChange) onOpenChange(open); }, [open, onOpenChange]);

  // ── למה השהיה בסגירה ────────────────────────────────────────────────
  // מעבר בין שני פריטים ברצועה הוא blur על האחד ו-focus על השני, ושני
  // האירועים לא מגיעים באותו רגע. בלי ההשהיה התפריט היה נסגר ונפתח בכל
  // תזוזת חץ בתוכו.
  const list = useMemo(
    () => (Array.isArray(categories) ? categories : []),
    [categories],
  );

  // [TV_BACK_OPENS_CATEGORIES] הסמן נוחת על הקטגוריה **הנוכחית**, לא על
  // הראשונה: מי שלוחץ "אחורה" רוצה לראות איפה הוא עומד ומשם לזוז. אם
  // מסיבה כלשהי אין התאמה, הפריט הראשון — עדיף סמן במקום לא מדויק על
  // שלט שלא מגיב.
  const grabCat = useMemo(() => {
    if (!list.length) return null;
    return list.includes(current) ? current : list[0];
  }, [list, current]);

  // מי צריך לקבל את הסמן עכשיו. ‎seq‎ עולה בכל בקשה, ו-‎cat‎ נקבע ברגע
  // הבקשה ולא מתעדכן אחריה: אחרת בחירת קטגוריה הייתה הופכת את הפריט שלה
  // ליעד חדש, והתפריט היה חוטף בחזרה את הסמן שעבר לתוכן.
  const [target, setTarget] = useState({cat: null, seq: 0});
  const aim = useCallback(cat => setTarget(p => ({cat, seq: p.seq + 1})), []);
  const grabCatRef = useRef(grabCat);
  grabCatRef.current = grabCat;
  useEffect(() => { if (grab > 0) aim(grabCatRef.current); }, [grab, aim]);

  const onItemFocus = useCallback((cat, f) => {
    inside.current = Math.max(0, inside.current + (f ? 1 : -1));
    clearTimeout(timer.current);
    if (inside.current > 0) {
      // נכנסו בחץ: אנדרואיד נוחת על הפריט שבגובה הכרטיס, כלומר על
      // קטגוריה מקרית. מעבירים לזו שהצופה נמצא בה, כדי שכל כניסה לתפריט
      // תתחיל מאותו מקום צפוי.
      if (f && !openRef.current && cat !== grabCatRef.current) aim(grabCatRef.current);
      openRef.current = true;
      setOpen(true);
      return;
    }
    timer.current = setTimeout(() => setOpen(false), 140);
  }, [aim]);

  const x = slide.interpolate({
    inputRange: [0, 1],
    outputRange: [PANEL - RAIL, 0],
  });
  const shown = slide.interpolate({inputRange: [0, 1], outputRange: [1, 0]});

  return (
    <>
    {/* מעמעם את התוכן כשהתפריט פתוח, כדי שיהיה ברור איפה הסמן. */}
    <Animated.View pointerEvents="none" style={[s.scrim, {opacity: shown}]} />

    {/* מה שרואים כשסגור: סימן תפריט אחד, ומתחתיו איפה אתה עומד. */}
    <Animated.View pointerEvents="none" style={[s.handle, {opacity: slide}]}>
      <View style={s.bar} />
      <View style={s.bar} />
      <View style={s.bar} />
      <Text style={s.handleTxt} numberOfLines={2}>
        {!current || current === 'הכל' ? 'קטגוריות'
          : (catName ? catName(current) : current)}
      </Text>
    </Animated.View>

    <Animated.View
      style={[s.wrap, {opacity: shown, transform: [{translateX: x}]}]}
      pointerEvents="box-none">
      <Text style={s.title} numberOfLines={1}>קטגוריות</Text>

      <ScrollView
        style={s.scroll}
        contentContainerStyle={s.scrollBody}
        showsVerticalScrollIndicator={false}>
        {list.map(c => (
          <Item
            key={c}
            label={catName ? catName(c) : c}
            active={c === current}
            grabFocus={c === target.cat ? target.seq : 0}
            onFocusChange={f => onItemFocus(c, f)}
            onPress={() => { onPick(c); }}
          />
        ))}
      </ScrollView>

      {/* בטלוויזיה אין "לחיצה מחוץ לתפריט", ובלי המשפט הזה היציאה היא
          ניחוש. */}
      <Text style={s.hint} numberOfLines={1}>חץ ימינה לחזרה לתוכן</Text>
    </Animated.View>
    </>
  );
}

const s = StyleSheet.create(tvStyles({
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.6)',
    zIndex: 29,
  },
  handle: {
    position: 'absolute',
    top: 0, bottom: 0, left: 0,
    width: RAIL,
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: spacing.md,
    zIndex: 28,
  },
  bar: {
    width: ts(24), height: ts(3),
    borderRadius: 2,
    marginBottom: 5,
    backgroundColor: colors.text,
  },
  handleTxt: {
    marginTop: 5,
    color: colors.textSecondary,
    fontSize: font.caption,
    fontWeight: font.weightMed,
    textAlign: 'center',
  },
  wrap: {
    position: 'absolute',
    // [FOCUS_IGNORES_TRANSFORMS] פרוס מחוץ למסך; הפתיחה היא התזוזה.
    top: 0, bottom: 0, left: RAIL - PANEL,
    width: PANEL,
    paddingTop: spacing.xxxl,
    paddingBottom: spacing.xxl,
    backgroundColor: colors.surface,
    zIndex: 30,
  },
  title: {
    color: colors.text,
    fontSize: font.section,
    fontWeight: font.weightBold,
    textAlign: 'right',
    paddingRight: spacing.xxl,
    paddingBottom: spacing.md,
  },
  scroll: {flex: 1},
  scrollBody: {paddingVertical: spacing.sm, paddingBottom: spacing.xl},

  item: {
    // ‎row-reverse‎: מנוע הפריסה נעול על LTR (ראה i18n/lockLayoutDirection),
    // ולכן זה מה שמביא את פס הסימון לקצה הימני.
    flexDirection: 'row-reverse',
    alignItems: 'center',
    // ‎ts‎: ‎height‎ אינו ברשימת המאפיינים ש-tvStyles מכפיל (ראה שם).
    height: ts(50),
    marginLeft: spacing.xxl,
    marginRight: spacing.lg,
    marginBottom: 4,
    paddingHorizontal: spacing.md,
    // 10: בדיוק הרדיוס של מסגרת ה-focus שמצוירת בנייטיב.
    borderRadius: 10,
  },
  itemFocus: {backgroundColor: colors.silver},
  mark: {
    width: ts(4), height: ts(20),
    borderRadius: 2,
    backgroundColor: 'transparent',
    marginLeft: spacing.md,
  },
  markActive: {backgroundColor: colors.primary},
  label: {
    flex: 1,
    textAlign: 'right',
    color: colors.textSecondary,
    fontSize: font.body,
    fontWeight: font.weightMed,
  },
  labelActive: {color: colors.text, fontWeight: font.weightBold},
  labelFocus: {color: colors.ink, fontWeight: font.weightBold},
  hint: {
    color: colors.textMuted,
    fontSize: font.caption,
    textAlign: 'right',
    paddingTop: spacing.sm,
    paddingRight: spacing.xxl,
  },
}));
