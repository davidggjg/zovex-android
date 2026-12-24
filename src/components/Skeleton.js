// ── שלד טעינה ───────────────────────────────────────────────────────────────
//
// הדבר הראשון שכל משתמש רואה היה ספינר מסתובב באמצע מסך שחור, עם המילה
// "טוען...". ספינר אומר דבר אחד בלבד: חכה. הוא לא אומר כמה, הוא לא אומר
// מה בא, והוא זהה בכל אפליקציה בעולם — כולל כאלה שבורות.
//
// שלד אומר משהו אחר לגמרי: **ככה ייראה המסך שלך עוד רגע.** העין כבר
// מתחילה לקרוא את המבנה, וכשהתוכן האמיתי מגיע הוא נוחת לתוך מקום שכבר
// הוכן לו, במקום לקפוץ על מסך ריק. זו הסיבה שאפליקציות טובות עברו לזה —
// זמן ההמתנה לא התקצר, אבל הוא מרגיש קצר יותר, וזה מה שנמדד.
//
// הנצנוץ הוא פס אור שעובר לרוחב, לא הבהוב של שקיפות. הבהוב נראה כמו
// משהו שמנסה למשוך תשומת לב; פס שעובר נראה כמו משטח שמחכה.
//
// ‎useNativeDriver‎ בכל התנועה: בזמן טעינה ה-JS הוא בדיוק מה שעסוק, ושלד
// שנתקע הוא גרוע מספינר.

import React, {useEffect, useRef} from 'react';
import {Animated, Dimensions, Easing, StyleSheet, View} from 'react-native';
import {colors, radius, spacing} from '../theme/tokens';
import {tvStyles} from '../theme/tvScale';

const W = Dimensions.get('window').width;

/** מלבן אחד שמנצנץ. */
export function SkeletonBox({width, height, radius: r = radius.card, style}) {
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(x, {
        toValue: 1, duration: 1400, useNativeDriver: true,
        easing: Easing.inOut(Easing.quad),
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [x]);

  const w = typeof width === 'number' ? width : W;
  return (
    <View style={[{width, height, borderRadius: r}, s.box, style]}>
      <Animated.View
        style={[
          s.shine,
          {width: w * 0.7,
           transform: [{translateX: x.interpolate({
             inputRange: [0, 1], outputRange: [-w, w],
           })}]},
        ]}>
        {SLICES.map((o, i) => (
          <View key={i} style={{flex: 1, backgroundColor: `rgba(255,255,255,${o})`}} />
        ))}
      </Animated.View>
    </View>
  );
}

// ── למה פס האור בנוי מפרוסות ────────────────────────────────────────────
// מלבן שקוף אחד שעובר על המשטח נראה בדיוק כמו מה שהוא: מלבן עם שתי קצוות
// חדות שנוסע. זה נקרא כתקלת ציור, לא כאור. ברינדור של השלד זה היה הדבר
// הראשון שקפץ לעין.
//
// לאור אמיתי אין קצה. בלי ספריית gradient בפרויקט, הדרך לקבל אותו היא
// לחלק את הפס לכמה רצועות עם שקיפות שעולה ויורדת — העין ממזגת אותן
// לכתם רך אחד. שבע מספיקות; יותר מזה כבר לא נראה שונה ורק עולה בציור.
const SLICES = [0, 0.012, 0.028, 0.05, 0.028, 0.012, 0];

/** שורה אופקית של כרטיסים, כמו שורת קטגוריה במסך הבית. */
function SkeletonRow({cardW, cardH, count}) {
  return (
    <View style={s.row}>
      <SkeletonBox width={120} height={16} radius={6} style={s.rowTitle} />
      <View style={s.rowCards}>
        {Array.from({length: count}).map((_, i) => (
          <SkeletonBox key={i} width={cardW} height={cardH} />
        ))}
      </View>
    </View>
  );
}

/**
 * שלד מסך הבית: באנר ושלוש שורות. המידות נגזרות מהמסך, כדי שהשלד יישב
 * באותם מקומות שבהם התוכן האמיתי יישב — אחרת הוא רק רעש בצורת מלבנים.
 */
export default function HomeSkeleton({heroHeight, cardWidth, cardHeight}) {
  const cards = Math.ceil(W / (cardWidth + spacing.sm)) + 1;
  return (
    <View style={s.wrap} pointerEvents="none">
      <SkeletonBox width={W} height={heroHeight} radius={0} style={s.hero} />
      <SkeletonRow cardW={cardWidth} cardH={cardHeight} count={cards} />
      <SkeletonRow cardW={cardWidth} cardH={cardHeight} count={cards} />
      <SkeletonRow cardW={cardWidth} cardH={cardHeight} count={cards} />
    </View>
  );
}

const s = StyleSheet.create(tvStyles({
  wrap: {flex: 1, paddingTop: spacing.lg, paddingHorizontal: spacing.lg,
         gap: spacing.xl},
  hero: {marginHorizontal: -spacing.lg, marginTop: -spacing.lg},
  box: {backgroundColor: colors.surfaceElevated, overflow: 'hidden'},
  // פס האור. רחב, ובנוי מפרוסות כדי שלא יהיו לו קצוות — ראה SLICES.
  shine: {position: 'absolute', top: 0, bottom: 0, left: 0, flexDirection: 'row'},
  row: {gap: spacing.md},
  rowTitle: {marginBottom: 2},
  rowCards: {flexDirection: 'row', gap: spacing.sm},
}));
