// ── תופס שגיאות JS לפני שהן הופכות למסך שחור ────────────────────────────────
//
// שגיאה ב-React שלא נתפסת מפרקת את כל עץ הרכיבים: באנדרואיד זה נראה
// כמו מסך שחור או כמו אפליקציה שנסגרה, בלי שום הסבר — ובטלוויזיה אין
// דרך לראות את הלוג. שני דברים קורים כאן:
//
//   1. מוצג מסך שאומר מה קרה, עם כפתור לנסות מחדש, במקום כלום.
//   2. הטקסט נשמר דרך CrashLog, כך שהוא מופיע בהגדרות גם בהפעלה הבאה
//      וניתן לצלם אותו.
//
// זה **לא** תופס קריסה נייטיבית (ExoPlayer, WebView, מפענח וידאו) —
// לאלה יש ה-handler ב-CrashLog.kt. יחד הם מכסים את רוב המקרים.

import React from 'react';
import {View, Text, ScrollView, StyleSheet, NativeModules, Platform} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import {BTN_R} from '../theme/tokens';
import TvFocusable from './TvFocusable';

const {CrashLog} = NativeModules;

export default class CrashBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {err: null, where: ''};
  }

  static getDerivedStateFromError(err) {
    return {err};
  }

  componentDidCatch(err, info) {
    // ── שרשרת הרכיבים על המסך, ולא רק בהגדרות ─────────────────────────
    //
    // ההודעה לבדה ("Text strings must be rendered within a <Text>
    // component") אומרת מה קרה אבל לא **איפה**, ובלי זה מחפשים בכל
    // הקוד. השרשרת אומרת את השם המדויק של הרכיב.
    //
    // היא הייתה שמורה כל הזמן — אבל רק בהגדרות, ולמסך קריסה בעלייה אי
    // אפשר להגיע מהן: האפליקציה לא נפתחת. לכן היא כאן, על המסך, איפה
    // שאפשר לצלם אותה.
    const where = String(info?.componentStack || '')
      .split('\n').map(l => l.trim()).filter(Boolean).slice(0, 8).join('\n');
    this.setState({where});
    try {
      const text =
        'ZOVEX JS error\n' +
        `מתי: ${new Date().toISOString()}\n` +
        `מכשיר: ${Platform.OS} ${Platform.Version}${Platform.isTV ? ' / TV' : ''}\n` +
        '---\n' +
        `${err?.message || err}\n\n` +
        `${err?.stack || ''}\n\n` +
        `${info?.componentStack || ''}`;
      CrashLog?.recordJsError?.(text.slice(0, 8000)).catch(() => {});
    } catch (_) {}
  }

  render() {
    if (!this.state.err) return this.props.children;
    return (
      <View style={s.wrap}>
        <Text style={s.ttl}>משהו נשבר</Text>
        <Text style={s.body} numberOfLines={6}>
          {String(this.state.err?.message || this.state.err)}
        </Text>
        {this.state.where ? (
          <ScrollView style={s.stackBox} contentContainerStyle={{padding: 10}}>
            <Text style={s.stack}>{this.state.where}</Text>
          </ScrollView>
        ) : null}
        <Text style={s.hint}>
          הפרטים נשמרו, ואפשר לראות אותם בהגדרות ← דוח קריסה אחרון.
        </Text>
        <TvFocusable style={s.btn} hasFocus onPress={() => this.setState({err: null, where: ''})}>
          <Text style={s.btnTxt}>נסה שוב</Text>
        </TvFocusable>
      </View>
    );
  }
}

const s = StyleSheet.create(tvStyles({
  wrap: {flex: 1, backgroundColor: '#0A0A0C', alignItems: 'center',
         justifyContent: 'center', paddingHorizontal: 32},
  ttl: {color: '#fff', fontSize: 22, fontWeight: '800', marginBottom: 12},
  body: {color: '#A9ACB6', fontSize: 14, lineHeight: 21, textAlign: 'center',
         marginBottom: 14},
  stackBox: {maxHeight: 190, alignSelf: 'stretch', marginBottom: 14,
             backgroundColor: '#111216', borderRadius: 20},
  stack: {color: '#8d9099', fontSize: 11, lineHeight: 16, textAlign: 'left',
          writingDirection: 'ltr'},
  hint: {color: '#858893', fontSize: 12, textAlign: 'center', marginBottom: 22},
  btn: {backgroundColor: '#C9CCD4', borderRadius: BTN_R, paddingVertical: 12,
        paddingHorizontal: 30},
  btnTxt: {color: '#0C0C0E', fontSize: 15, fontWeight: '800'},
}));
