// ── מעבר בין עמודים בהחלקת אצבע ─────────────────────────────────────────────
//
// הבקשה הייתה "לאפשר מעבר בין העמודים באמצעות החלקת האצבע מצד אחד לצד השני".
//
// הקושי האמיתי: מסך הבית בנוי משורות שגוללות **לרוחב**. החלקה חופשית בכל
// מקום במסך הייתה גוזלת לשורות האלה את התנועה שלהן — המשתמש מנסה לגלול
// סרטים בשורה ומוצא את עצמו בעמוד אחר. זו לא החלקה "חלקה ונוחה", זו החלקה
// שנלחמת במשתמש.
//
// לכן התנועה נתפסת רק כשהיא **מתחילה בשוליים** של המסך — אזור שאינו שייך
// לשום שורה ואין בו שום דבר אחר לעשות. זו גם התנועה שאנשים כבר מכירים
// מאנדרואיד עצמו ומ-iOS, ולכן אין מה ללמוד.
//
// שלושה תנאים, וכולם נדרשים יחד:
//   1. האצבע התחילה בשוליים.
//   2. היא זזה מספיק כדי שזו תהיה כוונה ולא רעד.
//   3. היא זזה בעיקר לרוחב — אחרת זו גלילה אנכית של העמוד.
//
// התפיסה היא בשלב ה-capture, כלומר לפני שהילד מקבל את התנועה. בלי זה
// השורה שמתחת הייתה בולעת אותה ושום החלקה לא הייתה מגיעה לכאן.

import React, {useMemo} from 'react';
import {Dimensions, PanResponder, View} from 'react-native';

export const EDGE = 32;        // רוחב אזור הפתיחה בכל צד (dp)
export const MIN_MOVE = 16;    // כמה צריך לזוז כדי שזו תהיה כוונה
export const MIN_SWIPE = 56;   // כמה צריך לזוז כדי שהמעבר יקרה

/**
 * האם התנועה הזו היא החלקת-עמוד. פונקציה טהורה, כדי שאפשר יהיה לבדוק
 * אותה בלי מכשיר — זו ההחלטה היחידה כאן שקל לשבור בלי לשים לב.
 */
export function isPageSwipe({x0, dx, dy, width}) {
  const nearEdge = x0 <= EDGE || x0 >= width - EDGE;
  return nearEdge && Math.abs(dx) > MIN_MOVE && Math.abs(dx) > Math.abs(dy) * 2;
}

/** לאן ההחלקה הזו מובילה: 1 קדימה, ‎-1‎ אחורה, 0 לא מספיק. */
export function swipeDirection(dx) {
  if (dx <= -MIN_SWIPE) return 1;    // גרירה שמאלה → העמוד הבא
  if (dx >= MIN_SWIPE) return -1;    // גרירה ימינה → העמוד הקודם
  return 0;
}

export default function EdgeSwipe({onSwipe, enabled = true, style, children}) {
  const responder = useMemo(
    () =>
      PanResponder.create({
        // לא תופסים על נגיעה: לחיצה על כרטיס חייבת להישאר לחיצה.
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponderCapture: (_e, g) =>
          !!enabled &&
          isPageSwipe({
            x0: g.x0, dx: g.dx, dy: g.dy,
            width: Dimensions.get('window').width,
          }),
        onPanResponderRelease: (_e, g) => {
          const d = swipeDirection(g.dx);
          if (d) onSwipe(d);
        },
        onPanResponderTerminationRequest: () => false,
      }),
    [enabled, onSwipe],
  );

  return (
    <View style={style} {...responder.panHandlers}>
      {children}
    </View>
  );
}
