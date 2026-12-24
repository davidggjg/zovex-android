// קיר התמונות הקעור מאחורי מסך הכניסה. ראה cinema.js.
import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {WebView} from 'react-native-webview';
import {cinemaHtml} from './cinema';
import {WALL_ART} from './cinemaArt';
import {loadWall, refreshWall} from '../api/wall';

export default function CinemaWall({movies, center = 0.3}) {
  const web = useRef(null);
  const [html, setHtml] = useState('');
  const had = useRef(0);
  const loaded = useRef(false);
  const waiting = useRef(null);

  useEffect(() => {
    let alive = true;
    loadWall().then(list => {
      if (!alive) return;
      had.current = list.length;
      setHtml(cinemaHtml({mode: 'login', posters: list, art: WALL_ART, center}));
    });
    return () => { alive = false; };
  }, [center]);

  const push = () => {
    if (!loaded.current || !waiting.current || !web.current) return;
    web.current.injectJavaScript(
      `window.zvPosters&&window.zvPosters(${JSON.stringify(waiting.current)});true;`);
    waiting.current = null;
  };

  // בפתיחה הראשונה עוד אין תמונות שמורות: מורידים עכשיו ומחליפים את האיורים.
  const count = movies ? movies.length : 0;
  useEffect(() => {
    if (!html || had.current || !count) return undefined;
    let alive = true;
    refreshWall(movies).then(list => {
      if (!alive || !list.length) return;
      had.current = list.length;
      waiting.current = list;
      push();
    });
    return () => { alive = false; };
  }, [html, count]);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={s.fill} pointerEvents="none">
      {html ? (
        <WebView
          ref={web}
          source={{html}}
          style={s.web}
          onLoadEnd={() => { loaded.current = true; push(); }}
          javaScriptEnabled
          scrollEnabled={false}
          overScrollMode="never"
          androidLayerType="hardware"
          originWhitelist={['*']}
          setBuiltInZoomControls={false}
          focusable={false}
        />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  fill: {...StyleSheet.absoluteFillObject, backgroundColor: '#050506'},
  web: {flex: 1, backgroundColor: '#050506'},
});
