// ── מעבר בין לשוניות בהחלקה, צמוד לאצבע ─────────────────────────────────────
//
// הדפים יושבים זה לצד זה לפי סדר הסרגל התחתון, והבא נמצא משמאל (עברית):
// אצבע ימינה מביאה את הדף הבא, אצבע שמאלה את הקודם. הדף הנוכחי והשכן זזים
// יחד עם האצבע, ובשחרור ההנפשה נמשכת מאותה נקודה ובאותה מהירות.
//
// הכללים:
//   • מתחילים רק אחרי 10dp, וכשהתנועה לרוחב גדולה פי 1.4 מהאנכית.
//   • תנועה שהתחילה אנכית נשארת גלילה עד שהאצבע עולה.
//   • שורה או באנר שיש להם עוד לאן לזוז מקבלים את התנועה קודם. רק כשהם
//     בקצה שלהם, התנועה עוברת לדפים.
//   • מעבר קורה אחרי חמישית מסך (48 עד 110dp), או בהחלקה קצרה ומהירה.
//   • בדף הראשון ובאחרון יש התנגדות קלה וחזרה למקום.
//
// ── שורות אופקיות באנדרואיד ────────────────────────────────────────────────
// ScrollView אופקי נתפס בצד הנייטיב אחרי ~8dp, ומאותו רגע ה-JS לא רואה את
// האצבע. לכן כשהשורה בקצה תופסים מוקדם (4dp, רק כשהכיוון ברור). אם הנייטיב
// הקדים אותנו בכל זאת, נשארת רשת ביטחון: גרירה שנגמרה בלי שהשורה זזה היא
// גרירה החוצה מהקצה, ואז המעבר קורה בהנפשה רגילה.

import React, {useCallback, useLayoutEffect, useMemo, useRef} from 'react';
import {Animated, Dimensions, Easing, FlatList, PanResponder, ScrollView, View} from 'react-native';

const W = Dimensions.get('window').width;
const START = 10;
const ROW_START = 4;
const EDGE = 32;
const EASE_GO = Easing.bezier(0.25, 0.8, 0.25, 1);
const EASE_BACK = Easing.bezier(0.2, 0.9, 0.3, 1);

/** כמה צריך לגרור כדי שהדף יתחלף. */
export const farEnough = width => Math.min(110, Math.max(48, width * 0.2));

/** ההחלטה בשחרור, כפונקציה טהורה שאפשר לבדוק בלי מכשיר. */
export function shouldGo(dx, vx, width) {
  const a = Math.abs(dx);
  return a > farEnough(width) ||
    (a > 24 && Math.abs(vx) > 0.3 && (vx > 0) === (dx > 0));
}

// מי מתחת לאצבע כרגע: ‎null‎, או אובייקט עם ‎atEnd(dir)‎.
let under = null;
let flick = null;

/** מעבר בהנפשה, כשהנייטיב תפס את האצבע אבל לא היה לו לאן לזוז. */
export const edgeFlick = dir => { if (flick) flick(dir); };

/** רכיב עם מחווה אופקית משלו (הבאנר) מצהיר מתי הוא מוותר עליה. */
export const claimTouch = atEnd => ({
  onStartShouldSetResponderCapture: () => { under = {atEnd}; return false; },
});

export function useSwipePager({page, count, enabled, canGo, onGo, onSettled, capture}) {
  const pos = useRef(new Animated.Value(page)).current;
  const live = useRef({});
  live.current = {page, count, enabled, canGo, onGo, onSettled, capture};
  const st = useRef({dead: false, base: 0, at: page, to: null, on: false}).current;

  // לחיצה על לשונית: מעבר מיידי, כמו שהיה. מעבר שבאמצע הנפשה לא נוגעים בו.
  useLayoutEffect(() => {
    if (st.to === page) return;
    st.to = null;
    st.at = page;
    pos.setValue(page);
    if (live.current.onSettled) live.current.onSettled();
  }, [page, pos, st]);

  const api = useMemo(() => {
    const has = i => i >= 0 && i < live.current.count;

    const run = (to, ms, easing, done) => {
      Animated.timing(pos, {toValue: to, duration: ms, easing, useNativeDriver: true})
        .start(({finished}) => {
          if (!finished) return;
          st.at = to;
          st.to = null;
          if (done) done();
          if (live.current.onSettled) live.current.onSettled();
        });
    };

    const go = (dir, dx, vx) => {
      const {page: from, canGo: ok, onGo: fire} = live.current;
      const to = from + dir;
      if (!has(to) || (ok && !ok(to))) {
        run(from, 200, EASE_BACK, has(to) ? () => fire(dir) : null);
        return;
      }
      const left = Math.max(0, W - Math.abs(dx));
      const ms = Math.round(Math.max(150, Math.min(300, left / Math.max(Math.abs(vx), 1.5))));
      st.to = to;
      run(to, ms, EASE_GO);
      fire(dir);
    };

    const follow = d => {
      const p = live.current.page;
      const dir = d > 0 ? 1 : -1;
      const v = d && !has(p + dir) ? dir * Math.min(48, Math.abs(d) * 0.18) : d;
      pos.setValue(p + v / W);
    };

    const wants = (g, start) => {
      if (!live.current.enabled || st.dead || g.numberActiveTouches > 1) return false;
      const ax = Math.abs(g.dx);
      const ay = Math.abs(g.dy);
      if (ay > 10 && ay >= ax) { st.dead = true; return false; }
      if (ax < start || ax < ay * (start < START ? 1.8 : 1.4)) return false;
      const dir = g.dx > 0 ? 1 : -1;
      return !under || under.atEnd(dir);
    };

    const pan = PanResponder.create({
      onStartShouldSetPanResponderCapture: () => {
        under = null;
        st.dead = false;
        return false;
      },
      onMoveShouldSetPanResponderCapture: (_e, g) => {
        if (under && wants(g, ROW_START)) return true;
        // דף התמיכה מכוסה כולו בדפדוף פנימי; משולי המסך תמיד אפשר לצאת.
        return !!live.current.capture && live.current.enabled && g.dx < -START &&
          g.x0 >= W - EDGE && Math.abs(g.dx) > Math.abs(g.dy) * 2;
      },
      onMoveShouldSetPanResponder: (_e, g) => wants(g, START),
      onPanResponderGrant: () => {
        st.on = true;
        st.base = 0;
        // נתפס באמצע הנפשה: ממשיכים מהמקום שבו הדף נמצא.
        pos.stopAnimation(v => { st.base = (v - live.current.page) * W; st.to = null; });
      },
      onPanResponderMove: (_e, g) => follow(st.base + g.dx),
      onPanResponderRelease: (_e, g) => {
        st.on = false;
        const d = st.base + g.dx;
        if (d && shouldGo(d, g.vx, W)) go(d > 0 ? 1 : -1, d, g.vx);
        else run(live.current.page, 200, EASE_BACK);
      },
      onPanResponderTerminate: () => {
        st.on = false;
        run(live.current.page, 200, EASE_BACK);
      },
      onPanResponderTerminationRequest: () => false,
    });

    flick = dir => {
      if (st.on || st.to !== null || !live.current.enabled) return;
      if (has(live.current.page + dir)) go(dir, 0, 0);
    };
    return pan.panHandlers;
  }, [pos, st]);

  return {panHandlers: api, pos};
}

/** דף אחד. נשאר טעון גם כשהוא מחוץ למסך, ולכן המעבר מיידי והגלילה נשמרת. */
export function SwipePane({pos, index, active, style, children}) {
  const translateX = useMemo(() => pos.interpolate({
    inputRange: [index - 1, index, index + 1],
    outputRange: [-W, 0, W],
    extrapolate: 'clamp',
  }), [pos, index]);
  return (
    <Animated.View
      pointerEvents={active ? 'auto' : 'none'}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      style={[pane, style, {transform: [{translateX}]}]}>
      {children}
    </Animated.View>
  );
}
const pane = {position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, overflow: 'hidden'};

/** מעקב אחרי שורה אופקית: האם נשאר לה לאן לזוז בכיוון של האצבע. */
export function useRowEdge(props) {
  const p = useRef(props);
  p.current = props;
  const m = useRef({x: 0, content: 0, width: 0, from: 0, begun: false}).current;
  const atEnd = useCallback(dir => {
    const max = Math.max(0, m.content - m.width);
    return dir > 0 ? m.x <= 2 : m.x >= max - 2;
  }, [m]);
  return useMemo(() => ({
    wrap: claimTouch(atEnd),
    scroll: {
      scrollEventThrottle: 16,
      onLayout: e => {
        m.width = e.nativeEvent.layout.width;
        if (p.current.onLayout) p.current.onLayout(e);
      },
      onContentSizeChange: (w, h) => {
        m.content = w;
        if (p.current.onContentSizeChange) p.current.onContentSizeChange(w, h);
      },
      onScroll: e => {
        m.x = e.nativeEvent.contentOffset.x;
        if (typeof p.current.onScroll === 'function') p.current.onScroll(e);
      },
      onScrollBeginDrag: e => {
        m.from = m.x = e.nativeEvent.contentOffset.x;
        m.begun = true;
        if (p.current.onScrollBeginDrag) p.current.onScrollBeginDrag(e);
      },
      onScrollEndDrag: e => {
        const n = e.nativeEvent;
        if (m.begun && flick && Math.abs(n.contentOffset.x - m.from) < 2 &&
            Math.abs((n.velocity && n.velocity.x) || 0) > 0.25) {
          const r = atEnd(1);
          const l = atEnd(-1);
          if (r !== l) flick(r ? 1 : -1);
        }
        m.begun = false;
        if (p.current.onScrollEndDrag) p.current.onScrollEndDrag(e);
      },
    },
  }), [m, atEnd]);
}

/** ScrollView / FlatList אופקיים שיודעים להעביר את התנועה לדפים בקצה. */
export function RowScroll(props) {
  const edge = useRowEdge(props);
  return <View style={rowWrap} {...edge.wrap}><ScrollView horizontal {...props} {...edge.scroll} /></View>;
}
export function RowList(props) {
  const edge = useRowEdge(props);
  return <View style={rowWrap} {...edge.wrap}><FlatList horizontal {...props} {...edge.scroll} /></View>;
}
const rowWrap = {flexGrow: 0, flexShrink: 0};
