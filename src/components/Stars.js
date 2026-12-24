// ─────────────────────────────────────────────────────────────────────────────
// ZOVEX · כוכבי דירוג
//
// הכוכב הוא התו ★ (U+2605) ב-Text, לא אימוג'י ולא תמונה ולא צורה מורכבת
// ממשולשים.
//
// למה לא ⭐: אימוג'י נצבע על ידי גופן האימוג'י של המכשיר. הוא נראה שונה
// בכל אנדרואיד, אי אפשר לצבוע אותו, ואין לו חצי.
//
// למה לא שני משולשים מסובבים: זו התחבולה המקובלת לצייר צורה ב-RN בלי
// SVG, אבל שני משולשים זה שש פינות — כלומר מגן דוד. באפליקציה בעברית זה
// נקרא כסמל, לא כדירוג. כתבתי את זה כך קודם, וזה היה שגוי.
//
// ★ הוא תו טיפוגרפי רגיל: חמש פינות, נצבע כמו טקסט, מתכוונן בגודל
// כגופן, וקיים בכל גופן מערכת באנדרואיד.
//
// חצי כוכב: לממוצע 4.6 חייבת להיות הצגה נכונה, אחרת "4.6" כתוב במספר
// וחמישה כוכבים מלאים מתחתיו — וזה נראה כמו באג. עטיפה ברוחב חלקי עם
// overflow:hidden חותכת כוכב זהוב מעל כוכב אפור.
// ─────────────────────────────────────────────────────────────────────────────
import React from 'react';
import {View, Text, StyleSheet} from 'react-native';
import TvFocusable from './TvFocusable';
import {colors, font} from '../theme/tokens';

const GOLD = colors.primaryHi;   // הכוכבים באדום של הלוגו
const DIM = 'rgba(255,255,255,0.16)';
const GLYPH = '\u2605';

function Star({size, color}) {
  return (
    <Text style={{fontSize: size, lineHeight: size * 1.12, color,
                  includeFontPadding: false}}>
      {GLYPH}
    </Text>
  );
}

// ── תצוגה ───────────────────────────────────────────────────────────────
export function StarRow({value = 0, size = 14, gap = 3}) {
  const v = Math.max(0, Math.min(5, Number(value) || 0));
  return (
    <View style={[s.row, {gap}]}>
      {[1, 2, 3, 4, 5].map(i => {
        const fill = Math.max(0, Math.min(1, v - (i - 1)));
        const w = size * 1.02;   // ★ רחב במעט מגובה הגופן
        return (
          <View key={i} style={{width: w, height: size * 1.12}}>
            <Star size={size} color={DIM} />
            {fill > 0 ? (
              // מנוע הפריסה נעול על LTR (ראה i18n/lockLayoutDirection),
              // ולכן הכוכב הראשון הוא השמאלי והמילוי מתקדם שמאלה-ימינה —
              // כמו בכל מקום שבו מציגים דירוג, גם בעברית.
              <View style={{position: 'absolute', top: 0, left: 0,
                            width: w * fill, height: size * 1.12,
                            overflow: 'hidden'}}>
                <View style={{position: 'absolute', top: 0, left: 0, width: w}}>
                  <Star size={size} color={GOLD} />
                </View>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

// ── בחירה ───────────────────────────────────────────────────────────────
// כל כוכב הוא יעד לחיצה בפני עצמו, עם hitSlop נדיב: כוכב בגודל 30 הוא
// מטרה קטנה לאצבע, ו"לחצתי על 4 ויצא 3" הוא בדיוק סוג התקלה שגורם
// לאנשים לנטוש טופס.
export function StarPicker({value = 0, onChange, size = 34}) {
  return (
    <View style={[s.row, {gap: 8}]}>
      {[1, 2, 3, 4, 5].map(i => (
        <TvFocusable
          key={i}
          onPress={() => onChange && onChange(i)}
          hitSlop={{top: 10, bottom: 10, left: 6, right: 6}}
          accessibilityRole="button"
          accessibilityLabel={`דירוג ${i} מתוך 5`}>
          <Star size={size} color={i <= value ? GOLD : DIM} />
        </TvFocusable>
      ))}
    </View>
  );
}

// ── התפלגות ─────────────────────────────────────────────────────────────
// פסים ולא מספרים. "5 כוכבים — 128" דורש קריאה; פס ארוך מול פס קצר נקרא
// במבט. הפס הארוך ביותר הוא 100%, ולכן ההשוואה היא בין הדירוגים לבין
// עצמם — זה מה שמעניין, ולא אחוז מהסך.
export function Histogram({histogram, count}) {
  const h = histogram || {};
  const max = Math.max(1, ...[1, 2, 3, 4, 5].map(i => Number(h[i]) || 0));
  return (
    <View style={s.hist}>
      {[5, 4, 3, 2, 1].map(i => {
        const n = Number(h[i]) || 0;
        return (
          <View key={i} style={s.histRow}>
            <Text style={s.histNum}>{i}</Text>
            <Star size={10} color={GOLD} />
            <View style={s.histTrack}>
              <View style={[s.histFill, {width: `${(n / max) * 100}%`}]} />
            </View>
            <Text style={s.histCount}>{n}</Text>
          </View>
        );
      })}
      {count ? <Text style={s.histTotal}>{`${count} דירוגים`}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
  hist: {gap: 6, width: '100%'},
  // row-reverse: המנוע ב-LTR, והעין העברית מתחילה מהספרה שבימין.
  histRow: {flexDirection: 'row-reverse', alignItems: 'center', gap: 6},
  histNum: {color: colors.textSecondary, fontSize: font.caption, width: 10,
            textAlign: 'center'},
  histTrack: {flex: 1, height: 6, borderRadius: 3,
              backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden'},
  // ממוקם מפורשות לימין הפס, ולא נשען על כיוון הפריסה: ככה הוא
  // גדל לכיוון שבו קוראים, בלי תלות בהגדרת RTL של המנוע.
  histFill: {position: 'absolute', top: 0, right: 0, height: 6,
             borderRadius: 3, backgroundColor: GOLD},
  histCount: {color: colors.textMuted, fontSize: font.caption, minWidth: 26,
              textAlign: 'left'},
  histTotal: {color: colors.textMuted, fontSize: font.caption, marginTop: 2,
              textAlign: 'right'},
});

export default {StarRow, StarPicker, Histogram};
