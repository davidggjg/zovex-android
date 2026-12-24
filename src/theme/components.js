// ── רכיבי UI משותפים של ZOVEX ──────────────────────────────────────────────
//
// נבנים מעל tokens.js ומעל TvFocusable (שלט + מגע). תוספת טהורה: מסך
// מאמץ אותם כשמגיע תורו, ועד אז שום דבר לא משתנה. כל כפתור נגיש בשלט
// (TvFocusable) וגם במגע, עם אזור לחיצה נדיב ו-RTL.

import React from 'react';
import {View, Text, Image, ActivityIndicator, Animated, StyleSheet} from 'react-native';
import TvFocusable from '../components/TvFocusable';
import {colors, spacing, radius, font, IS_TV} from './tokens';
import {MetalFill, Ico} from './metal';

const FADE = require('../../assets/ui-fade.png');
const GLOW = require('../../assets/ui-glow.png');

// ── כפתור ראשי ─────────────────────────────────────────────────────────
export function PrimaryButton({label, onPress, icon, style, hasFocus, disabled}) {
  return (
    <TvFocusable
      style={[s.primary, disabled && s.disabled, style]}
      onPress={onPress}
      hasFocus={hasFocus}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <MetalFill />
      <Text style={s.primaryTxt} numberOfLines={1}>
        {icon ? icon + '  ' : ''}{label}
      </Text>
    </TvFocusable>
  );
}

// ── כפתור משני ─────────────────────────────────────────────────────────
export function SecondaryButton({label, onPress, icon, style, hasFocus, disabled}) {
  return (
    <TvFocusable
      style={[s.secondary, disabled && s.disabled, style]}
      onPress={onPress}
      hasFocus={hasFocus}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <Text style={s.secondaryTxt} numberOfLines={1}>
        {icon ? icon + '  ' : ''}{label}
      </Text>
    </TvFocusable>
  );
}

// ── כותרת מקטע/שורה ─────────────────────────────────────────────────────
// אדום ממוקד: קו דק אדום לצד הכותרת, לא רקע אדום. RTL: הקו בצד ההתחלה.
export function SectionHeader({title, accent = true}) {
  return (
    <View style={s.sectionWrap}>
      {accent ? <View style={s.sectionAccent} /> : null}
      <Text style={s.sectionTxt} numberOfLines={1}>{title}</Text>
    </View>
  );
}

// ── מצב ריק ─────────────────────────────────────────────────────────────
export function EmptyState({emoji = '🎬', title, desc}) {
  return (
    <View style={s.state}>
      <View style={s.stateIcon}><Ico name={emoji === '📡' ? 'live' : 'film'} size={30} color={colors.textSecondary} /></View>
      <Text style={s.stateTitle}>{title}</Text>
      {desc ? <Text style={s.stateDesc}>{desc}</Text> : null}
    </View>
  );
}

// ── מצב טעינה ───────────────────────────────────────────────────────────
export function LoadingState({text = 'טוען…'}) {
  return (
    <View style={s.state}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={[s.stateDesc, {marginTop: spacing.md}]}>{text}</Text>
    </View>
  );
}

// ── מצב שגיאה ───────────────────────────────────────────────────────────
// לא רק צבע: אימוג'י + טקסט + פעולה חוזרת, כדי שהמצב יובן בלי להסתמך על גוון.
export function ErrorState({title = 'משהו השתבש', desc, onRetry, retryLabel = 'נסה שוב'}) {
  return (
    <View style={s.state}>
      <View style={s.stateIcon}><Ico name="alert" size={30} color={colors.primaryHi} /></View>
      <Text style={s.stateTitle}>{title}</Text>
      {desc ? <Text style={s.stateDesc}>{desc}</Text> : null}
      {onRetry ? (
        <PrimaryButton label={retryLabel} onPress={onRetry}
          style={{marginTop: spacing.lg, minWidth: 160}} />
      ) : null}
    </View>
  );
}

// ── גרדיאנט כהה, בלי ספריית gradient ─────────────────────────────────────
// גרדיאנט אמיתי דורש ספרייה נייטיבית (react-native-linear-gradient) שאינה
// ב-package.json, והכלל של החבילה הוא לא להוסיף תלות לפני בדיקה שאי
// אפשר עם מה שכבר קיים. ערימת שכבות שקיפות עולה בהדרגה היא הקירוב
// המקובל בלי תלות, והיא מספיק טובה בתור מסך (scrim) מאחורי טקסט. סטטי
// לגמרי — בלי JS, בלי focus — ולכן חינם לשים בכל מקום, כולל hero.
//
// תמונת PNG אחת (ui-fade) שבה השקיפות עולה כמו t², באותה צורה שהייתה כאן
// קודם בערימת שכבות. בלי תפרים, וציור אחד במקום 48.
export function DarkGradient({style, tint = colors.bg}) {
  return (
    <View style={[StyleSheet.absoluteFill, style]} pointerEvents="none">
      <Image source={FADE} resizeMode="stretch" fadeDuration={0}
        style={[StyleSheet.absoluteFill, {width: '100%', height: '100%', tintColor: tint}]} />
    </View>
  );
}

// ── זוהר "אורורה" סטטי מאחורי התוכן ─────────────────────────────────────
// רקע שחור שטוח הוא מה שגורם למסך להיראות "בלי טעם". בלי ספריית blur
// (ראה AmbientGlow: אין תלות נייטיבית חדשה) מקרבים זוהר רדיאלי בעיגולים
// קונצנטריים בשקיפות נמוכה — קצוות רכים, אפס JS, אפס אנימציה.
// לא בטלוויזיה: שם כל View נוסף עולה מעבד חלש.
function GlowBlob({size, color, opacity = 0.4, style}) {
  return (
    <Image source={GLOW} resizeMode="stretch" fadeDuration={0}
      style={[{position: 'absolute', width: size, height: size, tintColor: color, opacity}, style]} />
  );
}
export const AuroraBackdrop = React.memo(function AuroraBackdrop({height = 520}) {
  if (IS_TV) return null;
  return (
    <View pointerEvents="none"
      style={{position: 'absolute', top: 0, left: 0, right: 0, height, overflow: 'hidden'}}>
      <GlowBlob size={560} color={colors.auroraRed} opacity={0.34} style={{top: -330, right: -230}} />
      <GlowBlob size={420} color={colors.auroraViolet} opacity={0.3} style={{top: -230, left: -120}} />
      <GlowBlob size={460} color={colors.auroraBlue} opacity={0.22} style={{top: 130, left: -300}} />
    </View>
  );
});

// ── נקודת LIVE פועמת ────────────────────────────────────────────────────
// opacity בלבד עם useNativeDriver — רץ בשרשור הנייטיב, לא נוגע ב-JS.
// בטלוויזיה נקודה סטטית: אנימציה אינסופית שם היא עומס בלי ערך.
export function PulseDot({size = 8, color = colors.primary}) {
  const a = React.useRef(new Animated.Value(1)).current;
  React.useEffect(() => {
    if (IS_TV) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(a, {toValue: 0.25, duration: 700, useNativeDriver: true}),
      Animated.timing(a, {toValue: 1, duration: 700, useNativeDriver: true}),
    ]));
    loop.start();
    return () => loop.stop();
  }, [a]);
  return (
    <Animated.View style={{
      width: size, height: size, borderRadius: size / 2,
      backgroundColor: color, opacity: a,
    }} />
  );
}

// ── Badge — רק כשיש נתון אמיתי (איכות/שנה/סוג) ──────────────────────────
export function Badge({text, tone = 'default'}) {
  if (!text) return null;
  return (
    <View style={[s.badge, tone === 'live' && s.badgeLive]}>
      <Text style={s.badgeTxt} numberOfLines={1}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  gradientCol: {flexDirection: 'column'},
  primary: {
    backgroundColor: colors.silver, borderRadius: radius.button, overflow: 'hidden',
    paddingVertical: 14, paddingHorizontal: spacing.xl,
    alignItems: 'center', justifyContent: 'center', minHeight: 48,
  },
  primaryTxt: {color: colors.ink, fontSize: font.body, fontWeight: font.weightBold},
  secondary: {
    backgroundColor: colors.glass, borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder,
    paddingVertical: 14, paddingHorizontal: spacing.xl,
    alignItems: 'center', justifyContent: 'center', minHeight: 48,
  },
  secondaryTxt: {color: colors.text, fontSize: font.body, fontWeight: font.weightMed},
  disabled: {opacity: 0.45},

  sectionWrap: {flexDirection: 'row', alignItems: 'center',
                gap: spacing.sm, marginBottom: spacing.md},
  sectionAccent: {width: 3, height: font.section, borderRadius: 2,
                  backgroundColor: colors.primary},
  sectionTxt: {color: colors.text, fontSize: font.section,
               fontWeight: font.weightBold, textAlign: 'right'},

  state: {alignItems: 'center', justifyContent: 'center',
          paddingVertical: spacing.xxxl, paddingHorizontal: spacing.xl},
  stateIcon: {width: 68, height: 68, borderRadius: 34, marginBottom: spacing.md,
              alignItems: 'center', justifyContent: 'center',
              backgroundColor: colors.surfaceElevated,
              borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  stateTitle: {color: colors.text, fontSize: font.section,
               fontWeight: font.weightBold, textAlign: 'center'},
  stateDesc: {color: colors.textSecondary, fontSize: font.body,
              textAlign: 'center', marginTop: spacing.xs, lineHeight: 20},

  badge: {backgroundColor: colors.overlay, borderRadius: radius.pill,
          paddingHorizontal: 8, paddingVertical: 2},
  badgeLive: {backgroundColor: colors.primary},
  badgeTxt: {color: '#fff', fontSize: 9, fontWeight: font.weightBold},
});

export default {
  PrimaryButton, SecondaryButton, SectionHeader, DarkGradient,
  AuroraBackdrop, PulseDot,
  EmptyState, LoadingState, ErrorState, Badge,
};
