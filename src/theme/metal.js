// ── המראה של הלוגו: כסף מוברש, הבזק אדום ושם האפליקציה ──────────────────────
//
// אין כאן ספריית gradient ולא נוספה תלות: כל המעברים הם תמונות PNG קטנות
// שנמתחות. זה גם זול יותר לציור מערימת שכבות View.

import React from 'react';
import {Image, StyleSheet, View} from 'react-native';
import {colors, BTN_R} from './tokens';

const METAL = require('../../assets/ui-metal.png');
const FLARE = require('../../assets/ui-flare.png');
const MARK = require('../../assets/ui-mark.png');
const SHADE = require('../../assets/ui-shade.png');

const LOGO = require('../../assets/ui-logo.webp');
export const G_ICON = require('../../assets/ic-google.png');

/** הלוגו המלא, על רקע שקוף (יחס 4:3). */
export function ZovexLogo({width = 280, style}) {
  return (
    <Image source={LOGO} resizeMode="contain" fadeDuration={0} accessibilityLabel="ZOVEX"
      style={[{width, height: width * 0.75}, style]} />
  );
}

export const ICONS = {
  history: require('../../assets/ic-history.png'),
  heart: require('../../assets/ic-heart.png'),
  gear: require('../../assets/ic-gear.png'),
  shield: require('../../assets/ic-shield.png'),
  doc: require('../../assets/ic-doc.png'),
  copyright: require('../../assets/ic-copyright.png'),
  community: require('../../assets/ic-community.png'),
  trash: require('../../assets/ic-trash.png'),
  chat: require('../../assets/ic-chat.png'),
  film: require('../../assets/ic-film.png'),
  live: require('../../assets/ic-live.png'),
  down: require('../../assets/ic-down.png'),
  person: require('../../assets/ic-person.png'),
  lock: require('../../assets/ic-lock.png'),
  block: require('../../assets/ic-block.png'),
  alert: require('../../assets/ic-alert.png'),
  exit: require('../../assets/ic-exit.png'),
};

/** מילוי כסף לכפתור. ילד ראשון בתוך כפתור עם overflow: 'hidden'. */
export function MetalFill({radius = BTN_R}) {
  return (
    <Image source={METAL} resizeMode="stretch" fadeDuration={0}
      style={[StyleSheet.absoluteFill, s.fill, {borderRadius: radius}]} />
  );
}

/** הבזק האור האדום מעל לשונית פעילה. */
export function Flare({style}) {
  return <Image source={FLARE} resizeMode="stretch" fadeDuration={0} style={[s.flare, style]} />;
}

/** השם "Zovex" בכסף, כמו בלוגו. */
export function ZovexMark({height = 24, style}) {
  return (
    <Image source={MARK} resizeMode="contain" fadeDuration={0}
      accessibilityLabel="ZOVEX"
      style={[{height, width: height * (338 / 121)}, style]} />
  );
}

/** הצללה מלמעלה למטה, כדי שהשם ייקרא מעל כל תמונה. */
export function TopShade({height = 110, color = '#000', opacity = 0.75}) {
  return (
    <Image source={SHADE} resizeMode="stretch" fadeDuration={0}
      style={{position: 'absolute', top: 0, left: 0, right: 0, width: '100%',
              height, opacity, tintColor: color}} />
  );
}

/** סמל קווי בצבע אחד. */
export function Ico({name, size = 22, color = colors.text, style}) {
  return (
    <Image source={ICONS[name]} resizeMode="contain" fadeDuration={0}
      style={[{width: size, height: size, tintColor: color}, style]} />
  );
}

/** משולש הפעלה מצויר, כדי שלא יהפוך לאימוג'י במכשירים מסוימים. */
export function PlayTri({size = 12, color = colors.playRed, style}) {
  return (
    <View style={[{width: 0, height: 0, borderStyle: 'solid',
                   borderTopWidth: size * 0.58, borderBottomWidth: size * 0.58,
                   borderLeftWidth: size, borderTopColor: 'transparent',
                   borderBottomColor: 'transparent', borderLeftColor: color}, style]} />
  );
}

const s = StyleSheet.create({
  fill: {width: '100%', height: '100%'},
  flare: {height: 3, width: '100%'},
});
