// ── [ONE_PLAYER_TWO_ENGINES] המנוע השני, בממשק של הראשון ────────────────
//
// הצופה ביקש "נגן אחד שלא יכול להישבר", במקום שרשרת שבה כל כשל מוריד
// אותו לנגן אחר עם פקדים אחרים ומההתחלה. השרשרת לא נמחקת כאן — היא
// נקטעת: במקום ליפול להמרה בשרת ואחריה למנוע הדפדפן, הנגן מחליף מנוע
// **מתחת לאותם פקדים בדיוק**, מאותה שנייה.
//
// כדי שזה יעבוד בלי לשכתב את NativePlayer, הרכיב הזה מציג את אותו
// ממשק של react-native-video:
//
//     <VlcVideo ref={r} source={{uri, headers}} paused={p}
//               onLoad={} onProgress={} onError={} onEnd={} onBuffer={} />
//     r.current.seek(seconds)
//
// ההבדל היחיד שהוא לא יכול לחקות: ‎textTracks‎/‎audioTracks‎. libVLC מרנדר
// כתוביות משובצות בעצמו (‎attachViews(..., subtitles = true, ...)‎), ולכן
// אין רשימת רצועות להציג — ובדיוק בגלל זה גלאי "אין קול"/"אין תמונה" של
// NativePlayer מדלגים על המנוע הזה.

import React, {forwardRef, useImperativeHandle, useMemo, useRef} from 'react';
import {requireNativeComponent, UIManager} from 'react-native';

const NAME = 'ZvVlcVideo';

// הרכיב קיים רק כשהבנייה כוללת את libVLC. אם לא — ‎available‎ הוא false
// והנגן פשוט לא ישתמש בו, בלי להקריס כלום.
export const VLC_AVAILABLE = (() => {
  try {
    return !!(UIManager.getViewManagerConfig
      ? UIManager.getViewManagerConfig(NAME)
      : UIManager[NAME]);
  } catch (_) {
    return false;
  }
})();

const Native = VLC_AVAILABLE ? requireNativeComponent(NAME) : null;

const VlcVideo = forwardRef(function VlcVideo(
  {source, paused = false, muted = false, rate = 1, resizeMode,
   onLoad, onProgress, onError, onEnd, onBuffer, style, ...rest}, ref) {

  // דילוג נושא חותמת זמן כדי שאותה שנייה פעמיים ברצף תעבוד גם היא.
  const seekRef = useRef(null);
  const [seek, setSeek] = React.useState(null);

  useImperativeHandle(ref, () => ({
    seek: seconds => {
      const t = Number(seconds) || 0;
      seekRef.current = t;
      setSeek({time: t, at: Date.now()});
    },
    // ‎presentFullscreenPlayer‎ וחבריו לא קיימים כאן; הפקדים שלנו ממילא
    // לא קוראים להם — המסך המלא מטופל באוריינטציה של האקטיביטי.
  }), []);

  // ‎startAt‎ נוסע בתוך ה-source: VLC מקבל ‎:start-time‎ בפתיחת המדיה,
  // וזה מדויק יותר מדילוג אחרי הפתיחה (שדורש הורדה של ההתחלה לחינם).
  const src = useMemo(() => {
    if (!source || !source.uri) return null;
    return {
      uri: source.uri,
      headers: source.headers || undefined,
      startAt: Number(source.startAt || 0) || 0,
    };
  }, [source && source.uri, source && source.startAt,
      source && source.headers]);

  if (!Native || !src) return null;

  return (
    <Native
      // בכוונה בלי ‎{...rest}‎: NativePlayer שולח גם props של ExoPlayer
      // בלבד (‎bufferConfig‎, ‎textTracks‎, ‎showNotificationControls‎…),
      // ואין טעם להעביר אותם לרכיב נייטיב שלא מכיר אותם.
      style={style}
      source={src}
      paused={!!paused}
      muted={!!muted}
      rate={Number(rate) || 1}
      seek={seek}
      onVlcLoad={e => {
        const d = e.nativeEvent || {};
        onLoad && onLoad({
          duration: d.duration || 0,
          currentTime: d.currentTime || 0,
          // רשימות ריקות ולא חסרות: NativePlayer בודק ‎.length‎ עליהן,
          // ו-‎undefined‎ היה מפיל אותו.
          audioTracks: [],
          textTracks: [],
          videoTracks: [],
          naturalSize: {},
        });
      }}
      onVlcProgress={e => {
        const d = e.nativeEvent || {};
        onProgress && onProgress({
          currentTime: d.currentTime || 0,
          playableDuration: d.playableDuration || 0,
          seekableDuration: d.seekableDuration || 0,
        });
      }}
      onVlcError={e => onError && onError(e.nativeEvent || {})}
      onVlcEnd={() => onEnd && onEnd()}
      onVlcBuffer={e => onBuffer && onBuffer(e.nativeEvent || {})}
    />
  );
});

export default VlcVideo;
