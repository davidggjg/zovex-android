import React, {useRef, useState} from 'react';
import {Animated, Easing, Pressable, requireNativeComponent} from 'react-native';

// תחליף ישיר ל-TouchableOpacity שעובד גם עם שלט של טלוויזיה.
//
// למה זה נחוץ: React Native הליבה (להבדיל מהפורק react-native-tvos) לא תומך
// ב-onFocus/onBlur על Touchable/Pressable — הפרופס נבלעים בשקט. אנדרואיד כן
// מזיז focus בין רכיבים focusable לבד, אבל בלי אירוע ל-JS אי אפשר לצייר שום
// סימון, ולמשתמש זה נראה כאילו השלט מת.
//
// בטלוויזיה: רכיב נייטיב focusable שמדווח focus ומזהה את מקש האישור, ומקבל
// הדגשה אוטומטית. בטלפון: TouchableOpacity רגיל, בלי שינוי התנהגות.
import {IS_TV} from '../theme/isTv';
export {IS_TV};

// ‎IS_TV‎ ולא ‎Platform.isTV‎: במצב הבדיקה על טלפון צריך את אותו רכיב
// נייטיב, אחרת אין למה לתת focus ולשלט שעל המסך אין על מה לפעול.
// ה-ViewManager רשום תמיד (ראה PipPackage), ולכן זה עובד גם בטלפון.
const NativeTvFocusable = IS_TV ? requireNativeComponent('TvFocusable') : null;

export default function TvFocusable({
  style,
  focusStyle,
  onPress,
  onFocusChange,
  hasFocus = false,
  // שכבה שנפתחה בתוך חלון שכבר פתוח — ראה requestFocusTakeover בצד
  // הנייטיב. hasFocus פירושו "התחל כאן" ומוותר למחזיק קיים; focusNow
  // פירושו "קח", וזה מה שבורר שהמשתמש פתח עכשיו צריך.
  focusNow = false,
  // [TV_BACK_OPENS_CATEGORIES] מונה: כל ערך חדש לוקח את ה-focus לכאן.
  // ‎hasFocus‎ ו-‎focusNow‎ שתיהן חד-פעמיות לכל תצוגה (ראה
  // ‎initialFocusDone‎ בצד הנייטיב), ולכן אף אחת מהן לא יכולה לשרת
  // פעולה שהמשתמש חוזר עליה — כמו "אחורה" שמחזיר לתפריט הקטגוריות.
  grabFocus = 0,
  // חוסם יציאה של החצים מקבוצת האחים — חובה בכל שכבה מודאלית, כי
  // חיפוש ה-focus של אנדרואיד גאומטרי ולא מתחשב ב-zIndex.
  trapFocus = false,
  focusChildOnSelect = false,
  allowChildFocus = false,
  // עמעום האפשרות שאינה ממוקדת, בקבוצת בחירה.
  //
  // דווח: "כשיש אפשרות בחירה... קל להבין על איזה אופציה עומדים" — הבקשה
  // הייתה להדגיש את הבחירה ולהחליש את השנייה. הצבעים נשארים בדיוק כפי
  // שהם; מה שמשתנה הוא רק העוצמה, וזה בדיוק ההבדל שמבקשים.
  //
  // opt-in ולא ברירת מחדל: על מסך הבית ממוקד פריט אחד בכל רגע, ועמעום
  // גורף היה מכהה את כל הקטלוג.
  dimUnfocused = false,
  disabled = false,
  activeOpacity = 0.8,
  // ברירת מחדל: כל דבר שנוגעים בו מגיב. כיבוי הוא למקרים שבהם כיווץ
  // שגוי — למשל שכבה בגודל מסך מלא, שאין לה "גוף" להילחץ.
  pressScale = true,
  children,
  ...rest
}) {
  const [focused, setFocused] = useState(false);

  // ── מתי בכלל צריך לערב את JS בתזוזת focus ────────────────────────────
  //
  // דווח: "לוקח לשלט המון זמן להגיב, צריך הרבה לחיצות עד שהוא זז". כל
  // תזוזת חץ היא שתי תזוזות focus, וכל אחת שלחה אירוע ל-JS → setState →
  // רינדור מחדש → עדכון תצוגה בחזרה לנייטיב. ארבע חציות גשר ושני רינדורים
  // של React על כל לחיצה, בזמן שהרשימה ממילא מרנדרת אצווה — וכך הלחיצות
  // הצטברו מאחור.
  //
  // הסימון (מסגרת לבנה, הרמה, עמעום) מצויר בצד הנייטיב ממילא, מיד עם
  // תזוזת החץ. לכן כשאין למסך שימוש אמיתי בידיעה הזאת — והמקרה הזה הוא
  // כל כרטיס וכל כפתור בסרגל — לא מדווחים בכלל, ו-JS לא מעורב בניווט.
  const needsJs = !!(focusStyle || onFocusChange);

  if (IS_TV && NativeTvFocusable) {
    return (
      <NativeTvFocusable
        style={[style, needsJs && focused && focusStyle]}
        hasFocus={hasFocus}
        focusNow={focusNow}
        grabFocus={grabFocus}
        trapFocus={trapFocus}
        reportFocus={needsJs}
        dimUnfocused={dimUnfocused}
        focusChildOnSelect={focusChildOnSelect}
        allowChildFocus={allowChildFocus}
        onFocusChange={needsJs ? (e => {
          const f = !!(e && e.nativeEvent && e.nativeEvent.focused);
          if (focusStyle) setFocused(f);
          if (onFocusChange) onFocusChange(f);
        }) : undefined}
        onSelect={() => { if (!disabled && onPress) onPress(); }}>
        {children}
      </NativeTvFocusable>
    );
  }

  return (
    <PressFeedback
      style={style}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={activeOpacity}
      pressScale={pressScale}
      {...rest}>
      {children}
    </PressFeedback>
  );
}

// ── תגובה ללחיצה ────────────────────────────────────────────────────────────
//
// קודם זה היה TouchableOpacity: האלמנט דהה ל-80% וזהו. דהייה לבדה היא
// התגובה שאפליקציות נתנו ב-2015, והיא מה שגורם לממשק להרגיש "שטוח" בלי
// שאפשר לנקוב בסיבה — כי אין בה שום תחושה של חומר. אצבע שנוגעת במשהו
// אמיתי לוחצת אותו פנימה.
//
// לכן: כיווץ קטן פלוס דהייה, יחד. הכיווץ הוא 3% — מספיק כדי שהעין תקלוט
// שהאובייקט הגיב, קטן מספיק כדי שטקסט לא יזוז ושזה לא ייראה כמו צעצוע.
//
// למה **לחיצה** מהירה והחזרה היא קפיץ: ללחיצה אין "אמצע" — האצבע נגעה,
// והתגובה צריכה להיות מיידית (90ms, timing). לשחרור יש: היד עוזבת
// והאובייקט חוזר למקומו, וקפיץ קל הוא מה שגורם לזה להרגיש פיזי ולא
// מכני. זה ההבדל בין "נראה טוב" ל"מרגיש טוב".
//
// ‎useNativeDriver‎: הכול רץ ב-UI thread, ולכן התגובה לא מחכה ל-JS גם
// כשהוא עסוק בגלילת קטלוג. זה בדיוק הרגע שבו לחיצה הרגישה איטית.
//
// Animated.Pressable ולא עטיפה חיצונית: ה-transform יושב על אותו צומת
// שנשא את הסגנון קודם, ולכן הפריסה זהה לחלוטין למה שהייתה.
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

function PressFeedback({
  style, onPress, disabled, activeOpacity = 0.8, pressScale = true, children, ...rest
}) {
  const a = useRef(new Animated.Value(0)).current;   // 0 = במנוחה, 1 = לחוץ

  const to = (v, spring) =>
    (spring
      ? Animated.spring(a, {toValue: v, useNativeDriver: true,
                            speed: 20, bounciness: 6})
      : Animated.timing(a, {toValue: v, duration: 90, useNativeDriver: true,
                            easing: Easing.out(Easing.quad)})
    ).start();

  const animated = pressScale && !disabled
    ? {
        opacity: a.interpolate({inputRange: [0, 1], outputRange: [1, activeOpacity]}),
        transform: [{scale: a.interpolate({inputRange: [0, 1], outputRange: [1, 0.97]})}],
      }
    : null;

  return (
    <AnimatedPressable
      style={[style, animated]}
      onPress={onPress}
      disabled={disabled}
      onPressIn={() => to(1, false)}
      onPressOut={() => to(0, true)}
      {...rest}>
      {children}
    </AnimatedPressable>
  );
}

// אין כאן יותר סגנונות focus. המסגרת הלבנה, ההרמה מעל השכנים והעמעום
// מצוירים כולם בצד הנייטיב ב-TvFocusableView, ברגע שהחץ זז ובלי מעבר
// דרך JS. מה שהיה כאן — ring ו-dim — היה בדיוק מה שחייב סבב React על כל
// לחיצה. הפלטה לא השתנתה: הרקע שהוסר ישב מאחורי תמונת הפוסטר ממילא.
