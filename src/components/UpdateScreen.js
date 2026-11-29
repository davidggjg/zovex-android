// ─────────────────────────────────────────────────────────────────────────────
// ZOVEX · מסך "גרסה חדשה".
//
// קודם זה היה כרטיס קטן באמצע מסך אפור: אימוג'י, שתי שורות, וכפתור. זה נראה
// כמו הודעת שגיאה, לא כמו משהו שרוצים ללחוץ עליו. עדכון הוא הרגע שבו המשתמש
// צריך להרגיש שמשהו טוב קורה, ואם המסך לא משדר את זה — הוא לוחץ "אחר כך"
// ונשאר בגרסה ישנה.
//
// המבנה כאן הוא מסך מלא שבנוי בשלוש קומות, והאמצעית היא היחידה שמתכווצת:
//
//   עליונה (קבועה)  — תג, סמל עם טבעות, כותרת, שורת הסבר, גלולות גרסה/גודל
//   אמצעית (גמישה)  — "מה חדש", פס ההתקדמות, ההודעה
//   תחתונה (קבועה)  — הכפתורים
//
// הכפתורים לעולם לא נדחקים מחוץ למסך, כי רק "מה חדש" מוותר על מקום (והוא
// נגלל בפנים). במסך נמוך — טלפון שמוחזק לרוחב — הסמל ואז שורת ההסבר יורדים,
// באותו סדר. זה מה שמחליף "להתפלל שזה ייכנס".
//
// הזרימה היא מכונת מצבים ולא שרשרת if: start → settings → downloading →
// reinstall, ומכל מצב אפשר ליפול ל-retry. הסיבה היא שכל מצב משנה את שני
// הכפתורים גם יחד, ובלי זה נוצר מצב שבו הכפתור הראשי כבר השתנה והשני עוד
// מציג את הטקסט הקודם.
//
// שגיאות: המשתמש מקבל משפט אחד בעברית שאומר מה לעשות, והטקסט הטכני יושב
// מתחת בשורה קטנה. לזרוק "HTTP 404" למי שרק רוצה לצפות בסרט זה לא יושר, זה
// רק מעביר אליו את הבעיה.
// ─────────────────────────────────────────────────────────────────────────────
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Animated,
  AppState,
  Easing,
  Linking,
  Modal,
  NativeModules,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import RNFS from 'react-native-fs';
import AsyncStorage from '@react-native-async-storage/async-storage';
import TvFocusable from './TvFocusable';
import {colors} from '../theme/tokens';
import {tvStyles} from '../theme/tvScale';

const {ApkInstaller} = NativeModules;

/**
 * "מה חדש" כרשימה.
 *
 * השרת מחזיר את התיאור כמחרוזת אחת, ופסקה אחת ארוכה היא בדיוק מה שאנשים
 * מדלגים עליו. חיתוך לשורות קצרות הוא מה שגורם לזה להיקרא — לכן קודם לפי
 * שורות ונקודות-רשימה, ורק אם אין כאלה לפי סוף משפט.
 *
 * נשמר כפונקציה טהורה ומיוצא כדי שאפשר יהיה לבדוק אותו.
 */
export function splitNotes(raw) {
  if (Array.isArray(raw)) {
    return raw.map(x => String(x).trim()).filter(Boolean).slice(0, 6);
  }
  const s = String(raw || '').trim();
  if (!s) return [];
  let parts = s.split(/\s*(?:\r?\n|[•·])\s*/);
  if (parts.length < 2) {
    // ‎. ‎אחרי מספר הוא "1. " או גרסה, לא סוף משפט — ולכן דורשים שלפני
    // הנקודה תהיה אות.
    parts = s.split(/(?<=\p{L}[.!])\s+/u);
  }
  return parts.map(x => x.trim().replace(/^[-–—]\s*/, '')).filter(Boolean).slice(0, 6);
}

/** מה אומרים למשתמש על תקלה. הטקסט הטכני נשאר בשורת הפרטים. */
export function failText(m) {
  const s = String(m || '');
  if (/HTTP 404/.test(s)) return 'הגרסה החדשה עדיין לא מוכנה בשרת. נסו שוב בעוד כמה דקות.';
  if (/HTTP 40[13]/.test(s)) return 'אין הרשאה להוריד את הקובץ. נסו שוב בעוד רגע.';
  if (/install|provider|Activity/i.test(s)) return 'ההורדה הצליחה, אבל מסך ההתקנה לא נפתח. אפשר להוריד בדפדפן ולהתקין משם.';
  if (/HTTP|download|incomplete|timeout|network|connect|תקין/i.test(s)) return 'ההורדה נכשלה. בדקו את החיבור לאינטרנט ונסו שוב.';
  return 'העדכון לא הצליח. אפשר לנסות שוב, או להוריד בדפדפן.';
}

const mb = n => (Number(n) / 1048576).toFixed(1);
/** מספרים בתוך טקסט עברי מתהפכים; הסימנים האלה נועלים את הכיוון שלהם. */
const ltr = s => '⁦' + s + '⁩';

function Ring({delay, size}) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(a, {
        toValue: 1, duration: 2400, delay, easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [a, delay]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.ring,
        {
          width: size * 1.25, height: size * 1.25,
          borderRadius: size * 0.45,
          top: -size * 0.125, left: -size * 0.125,
          opacity: a.interpolate({inputRange: [0, 1], outputRange: [0.9, 0]}),
          transform: [{scale: a.interpolate({inputRange: [0, 1], outputRange: [0.9, 1.35]})}],
        },
      ]}
    />
  );
}

/**
 * מסך העדכון. מקבל את מה שהשרת אמר ומחזיר onClose כשסוגרים אותו.
 * ההורדה עצמה חיה כאן, כדי שהרכיב שבודק גרסאות יישאר בדיקה בלבד.
 */
export default function UpdateScreen({info, forced, onClose}) {
  const {height} = useWindowDimensions();
  const short = height < 560;       // טלפון לרוחב
  const veryShort = height < 460;

  const [mode, setMode] = useState('start');   // start|settings|downloading|reinstall|retry
  const [pct, setPct] = useState(0);
  const [bytes, setBytes] = useState({loaded: 0, total: Number(info.size) || 0});
  const [msg, setMsg] = useState(null);        // {text, kind}
  const [detail, setDetail] = useState('');

  const resumeStart = useRef(false);
  const notes = splitNotes(info.notes);
  const busy = mode === 'downloading';
  // כשיש הודעה אין מקום גם ל"מה חדש" — והוא הוויתור הנכון, כי בשלב הזה
  // המשתמש כבר החליט לעדכן.
  const showNotes = notes.length > 0 && !msg && mode === 'start';

  const say = (text, kind) => { setMsg(text ? {text, kind} : null); setDetail(''); };

  const openBrowser = useCallback(() => {
    Linking.openURL(info.url).catch(() => {});
    say('הקובץ יורד בדפדפן. כשההורדה מסתיימת פותחים אותו ולוחצים "התקנה".', 'ok');
  }, [info.url]);

  const fail = useCallback(m => {
    setMode('retry');
    setMsg({text: failText(m), kind: 'bad'});
    setDetail('פרטים: ' + String(m).slice(0, 160));
  }, []);

  const openInstaller = useCallback(async dest => {
    try {
      await ApkInstaller.install(dest);
      setMode('reinstall');
      say('נפתח מסך ההתקנה של אנדרואיד. לוחצים "עדכון" או "התקנה", והאפליקציה תיפתח מחדש בגרסה החדשה.', 'ok');
    } catch (e) {
      fail('install: ' + (e && e.message));
    }
  }, [fail]);

  const dest = `${RNFS.CachesDirectoryPath}/zovex-update.apk`;

  const start = useCallback(async () => {
    if (!ApkInstaller) return openBrowser();
    say('בודקים הרשאות…');
    let allowed = true;
    try { allowed = await ApkInstaller.canInstall(); } catch (_) { allowed = true; }
    if (!allowed) {
      setMode('settings');
      say('פעם אחת בלבד: אנדרואיד מבקש אישור להתקין עדכונים מהאפליקציה. לוחצים "פתיחת ההגדרות", מפעילים "התרה ממקור זה" וחוזרים לכאן — העדכון ימשיך לבד.');
      return;
    }
    setMode('downloading');
    setPct(0);
    say('');
    try {
      if (await RNFS.exists(dest)) await RNFS.unlink(dest).catch(() => {});
      const task = RNFS.downloadFile({
        fromUrl: info.url,
        toFile: dest,
        progressDivider: 1,
        progress: r => {
          const total = r.contentLength > 0 ? r.contentLength : Number(info.size) || 0;
          setBytes({loaded: r.bytesWritten, total});
          if (total > 0) setPct((r.bytesWritten / total) * 100);
        },
      });
      const res = await task.promise;
      if (res.statusCode !== 200) throw new Error('HTTP ' + res.statusCode);
      const st = await RNFS.stat(dest);
      // APK אמיתי שוקל עשרות מגה. קובץ זעיר הוא דף שגיאה שהורד בטעות, ואם
      // נעביר אותו למתקין המשתמש יראה "האפליקציה לא הותקנה" בלי סיבה.
      if (Number(st.size) < 1000000) throw new Error('הקובץ שהתקבל אינו תקין');
      setPct(100);
      say('ההורדה הסתיימה. פותחים את ההתקנה…');
      setTimeout(() => openInstaller(dest), 250);
    } catch (e) {
      fail((e && e.message) || 'download');
    }
  }, [dest, fail, info.size, info.url, openBrowser, openInstaller]);

  // חזרה מההגדרות ממשיכה לבד. בלי זה המשתמש נותן אישור, חוזר, ורואה את אותו
  // מסך בדיוק — ולא ברור לו שמשהו השתנה.
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active' && resumeStart.current) { resumeStart.current = false; start(); }
    });
    return () => sub.remove();
  }, [start]);

  const onPrimary = () => {
    if (mode === 'settings') {
      resumeStart.current = true;
      say('מחכים שתחזרו מההגדרות…');
      ApkInstaller.openInstallSettings().catch(() => {});
      return;
    }
    if (mode === 'reinstall') { openInstaller(dest); return; }
    start();
  };

  const primaryLabel =
    mode === 'settings' ? 'פתיחת ההגדרות'
    : mode === 'reinstall' ? 'לפתוח שוב את ההתקנה'
    : mode === 'retry' ? 'לנסות שוב'
    : mode === 'downloading' ? 'מוריד…'
    : 'עדכון עכשיו';

  const secondary =
    mode === 'retry' ? {label: 'הורדה בדפדפן', onPress: openBrowser}
    : mode === 'reinstall' ? {label: 'סגירה', onPress: () => onClose(false)}
    : forced ? null
    : {label: 'אחר כך', onPress: () => onClose(true)};

  const LOGO = 112 * (veryShort ? 0 : short ? 0.72 : 1);

  return (
    <Modal visible animationType="fade" statusBarTranslucent
           onRequestClose={() => { if (!forced && !busy) onClose(true); }}>
      <View style={styles.root}>
        {/* הילות צבע במקום gradient: שני עיגולים גדולים ורכים מחוץ למסגרת.
            אין ספריית blur בפרויקט, והריכוך נעשה בשכבות שקיפות. */}
        <View pointerEvents="none" style={styles.bg}>
          <View style={[styles.blob, styles.blobRed]} />
          <View style={[styles.blob, styles.blobViolet]} />
        </View>

        <View style={styles.inner}>
          <View style={styles.top}>
            <Text style={styles.chip}>עדכון לאפליקציה</Text>

            {LOGO > 0 && (
              <View style={{width: LOGO, height: LOGO, marginVertical: 18}}>
                <Ring size={LOGO} delay={0} />
                <Ring size={LOGO} delay={1200} />
                <View style={[styles.logo, {width: LOGO, height: LOGO, borderRadius: LOGO * 0.25}]}>
                  <View style={[styles.play, {borderLeftWidth: LOGO * 0.34, borderTopWidth: LOGO * 0.2, borderBottomWidth: LOGO * 0.2}]} />
                </View>
              </View>
            )}

            <Text style={styles.title}>גרסה חדשה של ZOVEX</Text>
            {!veryShort && (
              <Text style={styles.sub}>
                שדרגנו את האפליקציה. העדכון מתקין מעל הגרסה הקיימת — ההתחברות,
                הרשימה שלך וההיסטוריה נשארים.
              </Text>
            )}

            <View style={styles.pills}>
              {!!info.latest && <Text style={styles.pill}>גרסה {ltr(info.latest)}</Text>}
              {bytes.total > 0 && <Text style={styles.pill}>{ltr(mb(bytes.total) + ' MB')}</Text>}
            </View>
          </View>

          <View style={styles.mid}>
            {showNotes && (
              <View style={styles.notes}>
                <Text style={styles.notesTitle}>מה חדש</Text>
                <ScrollView style={{flexGrow: 0}}>
                  {notes.map((n, i) => (
                    <View key={i} style={styles.noteRow}>
                      <Text style={styles.noteCheck}>✓</Text>
                      <Text style={styles.noteTxt}>{n}</Text>
                    </View>
                  ))}
                </ScrollView>
              </View>
            )}

            {busy && (
              <View>
                <View style={styles.track}>
                  <View style={[styles.fill, {width: `${Math.max(2, Math.min(100, pct))}%`}]} />
                </View>
                <View style={styles.pctRow}>
                  <Text style={styles.pctBig}>{Math.round(pct)}%</Text>
                  {bytes.total > 0 && (
                    <Text style={styles.pctSmall}>
                      {ltr(`${mb(bytes.loaded)} / ${mb(bytes.total)} MB`)}
                    </Text>
                  )}
                </View>
              </View>
            )}

            {!!msg && (
              <Text style={[styles.msg, msg.kind === 'bad' && styles.msgBad, msg.kind === 'ok' && styles.msgOk]}>
                {msg.text}
              </Text>
            )}
            {!!detail && <Text style={styles.detail}>{detail}</Text>}
          </View>

          <View style={styles.actions}>
            <TvFocusable
              style={[styles.primary, busy && styles.primaryOff]}
              disabled={busy}
              onPress={onPrimary}>
              <Text style={styles.primaryTxt}>{primaryLabel}</Text>
            </TvFocusable>
            {!!secondary && !busy && (
              <TvFocusable style={styles.secondary} onPress={secondary.onPress}>
                <Text style={styles.secondaryTxt}>{secondary.label}</Text>
              </TvFocusable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** 12 שעות שקט אחרי "אחר כך" — על אותה גרסה בלבד. */
const SNOOZE_KEY = 'zovex_update_later';
export async function isSnoozed(latest) {
  try {
    const raw = await AsyncStorage.getItem(SNOOZE_KEY);
    const o = raw && JSON.parse(raw);
    return !!(o && o.v === latest && Date.now() - o.at < 12 * 3600e3);
  } catch (_) { return false; }
}
export async function snooze(latest) {
  try {
    await AsyncStorage.setItem(SNOOZE_KEY, JSON.stringify({v: latest, at: Date.now()}));
  } catch (_) {}
}

const styles = StyleSheet.create(tvStyles({
  root: {flex: 1, backgroundColor: '#08060C', overflow: 'hidden'},
  bg: {...StyleSheet.absoluteFillObject},
  blob: {position: 'absolute', borderRadius: 9999},
  blobRed: {width: 460, height: 460, top: -150, right: -140, backgroundColor: 'rgba(229,9,36,0.22)'},
  blobViolet: {width: 520, height: 520, bottom: -230, left: -180, backgroundColor: 'rgba(107,44,245,0.18)'},

  inner: {flex: 1, width: '100%', maxWidth: 460, alignSelf: 'center', alignItems: 'center',
          paddingHorizontal: 24, paddingTop: 28, paddingBottom: 18, gap: 12},
  top: {width: '100%', alignItems: 'center', gap: 10},
  // רק האמצע מתכווץ: הכפתורים למטה לא זזים לעולם.
  //
  // flex-start ולא center: במרכוז נוצר חלל ריק בין הגלולות ל"מה חדש"
  // והמסך נראה חצוי לשניים. כאן התוכן ממשיך ישר מתחת לכותרת, והאוויר
  // שנשאר יושב כולו מעל הכפתורים — שם הוא נראה כמו נשימה ולא כמו חור.
  mid: {flex: 1, width: '100%', justifyContent: 'flex-start', gap: 12},
  actions: {width: '100%', gap: 6},

  chip: {color: colors.warning, fontSize: 13, fontWeight: '800', paddingVertical: 5,
         paddingHorizontal: 14, borderRadius: 99, overflow: 'hidden',
         backgroundColor: 'rgba(242,184,75,0.12)', borderWidth: 1, borderColor: 'rgba(242,184,75,0.42)'},
  ring: {position: 'absolute', borderWidth: 1.5, borderColor: 'rgba(242,184,75,0.5)'},
  logo: {backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
         shadowColor: colors.primary, shadowOpacity: 0.55, shadowRadius: 26, shadowOffset: {width: 0, height: 14}, elevation: 14},
  play: {width: 0, height: 0, marginLeft: '12%', borderStyle: 'solid',
         borderLeftColor: '#fff', borderTopColor: 'transparent', borderBottomColor: 'transparent'},

  title: {color: colors.text, fontSize: 27, fontWeight: '900', textAlign: 'center'},
  sub: {color: colors.textSecondary, fontSize: 15, lineHeight: 23, textAlign: 'center', maxWidth: 360},
  pills: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center'},
  pill: {color: colors.textSecondary, fontSize: 13, paddingVertical: 4, paddingHorizontal: 12,
         borderRadius: 99, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.45)',
         borderWidth: 1, borderColor: 'rgba(242,184,75,0.3)'},

  notes: {width: '100%', padding: 14, borderRadius: 16, backgroundColor: 'rgba(20,17,28,0.8)',
          borderWidth: 1, borderColor: 'rgba(229,9,36,0.3)'},
  notesTitle: {color: colors.warning, fontSize: 14, fontWeight: '800', textAlign: 'right', marginBottom: 8},
  noteRow: {flexDirection: 'row-reverse', gap: 9, alignItems: 'flex-start', marginBottom: 7},
  noteCheck: {color: colors.success, fontSize: 15, fontWeight: '900', lineHeight: 21},
  noteTxt: {flex: 1, color: colors.text, fontSize: 14.5, lineHeight: 21, textAlign: 'right'},

  track: {height: 12, borderRadius: 99, backgroundColor: 'rgba(0,0,0,0.6)', overflow: 'hidden',
          borderWidth: 1, borderColor: 'rgba(242,184,75,0.3)'},
  fill: {height: '100%', borderRadius: 99, backgroundColor: colors.primary},
  pctRow: {flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 8},
  pctBig: {color: '#fff', fontSize: 22, fontWeight: '800'},
  pctSmall: {color: colors.textSecondary, fontSize: 13},

  msg: {color: colors.text, fontSize: 15, lineHeight: 23, textAlign: 'center'},
  msgOk: {color: '#9BF3CF'},
  msgBad: {color: '#FFB1BC'},
  detail: {color: colors.textMuted, fontSize: 12, textAlign: 'center', writingDirection: 'ltr'},

  primary: {minHeight: 56, borderRadius: 14, backgroundColor: colors.primary,
            alignItems: 'center', justifyContent: 'center'},
  primaryOff: {opacity: 0.55},
  primaryTxt: {color: '#fff', fontSize: 18, fontWeight: '800'},
  secondary: {minHeight: 46, alignItems: 'center', justifyContent: 'center'},
  secondaryTxt: {color: colors.textSecondary, fontSize: 15.5},
}));
