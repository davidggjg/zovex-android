import React, {useEffect, useRef, useState} from 'react';
import {View, StyleSheet} from 'react-native';
import {WebView} from 'react-native-webview';
import {cinemaHtml} from './cinema';
import {WALL_ART, WALL_LOGO} from './cinemaArt';
import INTRO_FONT from './introFont';
import {loadWall} from '../api/wall';

// ── פתיח קולנועי ל-ZOVEX (זהה לאתר) ───────────────────────────────────────────
// מסך קולנוע קעור מלא בתמונות של סרטים וסדרות, הלוגו נוחת באמצע, ו"הבידור
// מתחיל" עולה. כל הציור ב-cinema.js, אותו קובץ כמו באתר. משחק פעם אחת, ואפשר
// לגעת כדי לדלג. שולח 'introDone' בסיום → האפליקציה ממשיכה.
export default function ZovexIntro({onDone}) {
  const done = useRef(false);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone && onDone();
  };
  // רשת ביטחון: אם מסיבה כלשהי ההודעה לא מגיעה, ממשיכים אחרי 7 שניות.
  const timer = useRef(null);
  const [html, setHtml] = useState('');
  useEffect(() => {
    let alive = true;
    timer.current = setTimeout(finish, 7000);
    const show = posters => alive && setHtml(cinemaHtml({
      posters, art: WALL_ART, logo: WALL_LOGO, font: INTRO_FONT,
    }));
    loadWall().then(show, () => show([]));
    return () => { alive = false; clearTimeout(timer.current); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={styles.container}>
      {html ? (
        <WebView
          source={{html}}
          style={styles.web}
          onMessage={e => {
            if (e.nativeEvent.data === 'introDone') {
              clearTimeout(timer.current);
              finish();
            }
          }}
          javaScriptEnabled
          domStorageEnabled={false}
          scrollEnabled={false}
          overScrollMode="never"
          androidLayerType="hardware"
          originWhitelist={['*']}
          setBuiltInZoomControls={false}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {...StyleSheet.absoluteFillObject, backgroundColor: '#050506', zIndex: 999},
  web: {flex: 1, backgroundColor: '#050506'},
});
