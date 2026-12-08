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
  Image,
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

// הסמל האמיתי של האפליקציה, ולא ריבוע אדום עם משולש מצויר. דוד שלח את
// הקובץ הזה בנפרד ("הנה הבאתי לך את התמונה שתראה"), ומסך שמציג חיקוי של
// הסמל במקום הסמל עצמו מרגיש כמו אתר מתחזה — בדיוק ההיפך ממה שצריך
// להרגיש במסך שמבקש להתקין קובץ.
const LOGO_SRC = require('../../assets/app-logo.png');

// ── הרקע ────────────────────────────────────────────────────────────────
//
// בעיצוב שדוד שלח המסך רחוץ באור אדום, עם ערפל וסרטי צילום זוהרים
// שחוצים שתי פינות. אין כאן ספריית gradient ואין SVG, ושכבות ‎View‎
// שקופות נותנות עיגולים עם קצה חד — כלומר בדיוק ההפך מאור.
//
// לכן האווירה נצרבת לתמונה אחת (‎scripts/make-update-bg.py‎ מייצר אותה
// מחדש), והקוד מצייר מעליה רק טקסט וכפתורים.
const BG_SRC = require('../../assets/update-bg.jpg');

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
        <Image source={BG_SRC} resizeMode="cover" pointerEvents="none" style={styles.bg} />

        <View style={styles.inner}>
          <View style={styles.top}>
            <View style={styles.chip}>
              <Text style={styles.chipBolt}>⚡</Text>
              <Text style={styles.chipTxt}>עדכון לאפליקציה</Text>
            </View>

            {LOGO > 0 && (
              <View style={{width: LOGO, height: LOGO, marginTop: 14, marginBottom: 26}}>
                <Ring size={LOGO} delay={0} />
                <Ring size={LOGO} delay={1200} />
                {/* הבמה: דיסקית מתחת לסמל. בעיצוב היא מה שמפריד בין הסמל
                    לבין הרקע ונותנת לו לעמוד על משהו במקום לרחף. */}
                <View style={[styles.podium, {width: LOGO * 1.5, height: LOGO * 0.34,
                                              left: -LOGO * 0.25, top: LOGO * 0.84}]} />
                <View style={[styles.podiumTop, {width: LOGO * 1.12, height: LOGO * 0.2,
                                                 left: -LOGO * 0.06, top: LOGO * 0.9}]} />
                {/* עטיפה ולא ‎Image‎ עם צל ישירות: ב-Android ‎elevation‎ על
                    תמונה מצייר צל מרובע סביב הפינות המעוגלות. הרקע האטום
                    על העטיפה הוא מה שנותן למערכת מתווה נכון לצל. */}
                <View style={[styles.logo, {width: LOGO, height: LOGO, borderRadius: LOGO * 0.24}]}>
                  <Image source={LOGO_SRC} resizeMode="cover" style={styles.logoImg} />
                </View>
              </View>
            )}

            {/* שתי שורות ולא אחת: השם הוא מה שהעין תופסת ראשון, ובשורה
                אחת הוא נבלע בתוך המשפט. */}
            <Text style={styles.title}>עדכון גרסה חדשה של</Text>
            <Text style={styles.titleBrand}>ZOVEX</Text>
            {!veryShort && (
              <Text style={styles.sub}>
                שדרגנו את האפליקציה. העדכון מתקין מעל הגרסה הקיימת — ההתחברות,
                הרשימה שלך וההיסטוריה נשארים.
              </Text>
            )}

            <View style={styles.pills}>
              {!!info.latest && (
                <View style={styles.pill}>
                  <Text style={styles.pillIcon}>📦</Text>
                  <Text style={styles.pillTxt}>גרסה {ltr(info.latest)}</Text>
                </View>
              )}
              {bytes.total > 0 && (
                <View style={styles.pill}>
                  <Text style={styles.pillIcon}>↓</Text>
                  <Text style={styles.pillTxt}>{ltr(mb(bytes.total) + ' MB')}</Text>
                </View>
              )}
            </View>
          </View>

          <View style={styles.mid}>
            {showNotes && (
              <View style={styles.notes}>
                {/* הכותרת יושבת *על* הקו העליון של המסגרת ולא בתוכה: ככה
                    הקופסה נקראת כקבוצה אחת עם שם, ולא כעוד מלבן עם טקסט. */}
                <View style={styles.notesTab}>
                  <Text style={styles.notesTitle}>מה חדש</Text>
                </View>
                <ScrollView style={{flexGrow: 0}}>
                  {notes.map((n, i) => (
                    <View key={i} style={styles.noteRow}>
                      <View style={styles.noteCheckWrap}>
                        <Text style={styles.noteCheck}>✓</Text>
                      </View>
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
              <View style={styles.primaryRow}>
                {mode === 'start' && <Text style={styles.primaryIcon}>↓</Text>}
                <Text style={styles.primaryTxt}>{primaryLabel}</Text>
              </View>
            </TvFocusable>
            {/* שני קווי שׂער סביב הכפתור המשני. בעיצוב הם מה שמונע מ"אחר
                כך" להיראות כמו טקסט שנשכח מתחת לכפתור: הם הופכים אותו
                לבחירה שנייה מוצהרת. */}
            {!!secondary && !busy && (
              <TvFocusable style={styles.secondary} onPress={secondary.onPress}>
                <View style={styles.secondaryRow}>
                  <View style={styles.hair} />
                  <Text style={styles.secondaryTxt}>{secondary.label}</Text>
                  <View style={styles.hair} />
                </View>
              </TvFocusable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * שקט אחרי "אחר כך" — על אותה גרסה בלבד, ולמשך מה שהשרת ביקש.
 * ברירת המחדל היא 12 שעות; ‎0‎ פירושו לשאול שוב בפתיחה הבאה.
 */
const SNOOZE_KEY = 'zovex_update_later';
export async function isSnoozed(latest, hours = 12) {
  if (!(hours > 0)) return false;
  try {
    const raw = await AsyncStorage.getItem(SNOOZE_KEY);
    const o = raw && JSON.parse(raw);
    return !!(o && o.v === latest && Date.now() - o.at < hours * 3600e3);
  } catch (_) { return false; }
}
export async function snooze(latest) {
  try {
    await AsyncStorage.setItem(SNOOZE_KEY, JSON.stringify({v: latest, at: Date.now()}));
  } catch (_) {}
}

const styles = StyleSheet.create(tvStyles({
  root: {flex: 1, backgroundColor: '#08060C', overflow: 'hidden'},
  bg: {...StyleSheet.absoluteFillObject, width: undefined, height: undefined},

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

  chip: {flexDirection: 'row-reverse', alignItems: 'center', gap: 7, paddingVertical: 6,
         paddingHorizontal: 15, borderRadius: 99,
         backgroundColor: 'rgba(10,4,8,0.72)', borderWidth: 1, borderColor: 'rgba(242,184,75,0.55)'},
  chipBolt: {fontSize: 13},
  chipTxt: {color: colors.text, fontSize: 13.5, fontWeight: '800'},
  ring: {position: 'absolute', borderWidth: 2, borderColor: 'rgba(255,60,80,0.75)'},
  logo: {overflow: 'hidden', backgroundColor: '#140207',
         shadowColor: colors.primary, shadowOpacity: 0.6, shadowRadius: 28,
         shadowOffset: {width: 0, height: 14}, elevation: 14},
  logoImg: {width: '100%', height: '100%'},
  // הבמה: שתי אליפסות שקופות מתחת לסמל, הרחבה והכהה מתחת. הן לא עיטור —
  // בלעדיהן הסמל מרחף על רקע שחור ואין לעין שום דבר להניח אותו עליו.
  podium: {position: 'absolute', borderRadius: 9999, backgroundColor: 'rgba(9,1,4,0.92)',
           borderWidth: 1.5, borderColor: 'rgba(255,45,66,0.45)'},
  podiumTop: {position: 'absolute', borderRadius: 9999, backgroundColor: 'rgba(24,4,11,0.96)',
              borderWidth: 1.5, borderColor: 'rgba(255,70,92,0.75)'},

  // ── פס הצילום ─────────────────────────────────────────────────────
  // ‎opacity‎ נמוך בכוונה: ברגע שהוא נקרא כאובייקט ולא כמרקם, הוא מתחרה
  // על תשומת הלב עם הכפתור — וזה בדיוק מה שאסור במסך הזה.
  strip: {position: 'absolute', width: 420, opacity: 0.5},
  stripTop: {top: 36, left: -120, transform: [{rotate: '-28deg'}]},
  stripBottom: {bottom: 30, right: -130, transform: [{rotate: '-28deg'}]},
  stripBody: {height: 26, backgroundColor: 'rgba(255,255,255,0.045)'},
  holes: {flexDirection: 'row', justifyContent: 'space-between',
          backgroundColor: 'rgba(255,255,255,0.07)', paddingHorizontal: 6, paddingVertical: 3},
  hole: {width: 14, height: 7, borderRadius: 2, backgroundColor: '#08060C'},

  title: {color: colors.text, fontSize: 26, fontWeight: '900', textAlign: 'center'},
  // השם גדול ואדום, בשורה נפרדת ובלי ריווח אותיות ברירת־מחדל: זה המקום
  // היחיד במסך שהעין אמורה לנחות עליו לפני שהיא מחפשת את הכפתור.
  titleBrand: {color: '#FF2238', fontSize: 40, fontWeight: '900', letterSpacing: 2,
               textAlign: 'center', marginTop: -4, writingDirection: 'ltr',
               textShadowColor: 'rgba(255,34,56,0.55)', textShadowRadius: 16,
               textShadowOffset: {width: 0, height: 0}},
  sub: {color: colors.textSecondary, fontSize: 15, lineHeight: 23, textAlign: 'center', maxWidth: 360},
  pills: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center'},
  pill: {flexDirection: 'row-reverse', alignItems: 'center', gap: 7,
         paddingVertical: 6, paddingHorizontal: 14, borderRadius: 99,
         backgroundColor: 'rgba(10,4,8,0.68)', borderWidth: 1.5, borderColor: 'rgba(229,9,36,0.6)'},
  pillIcon: {color: colors.text, fontSize: 13},
  pillTxt: {color: colors.text, fontSize: 14, fontWeight: '700'},

  notes: {width: '100%', marginTop: 16, paddingTop: 22, paddingBottom: 14,
          paddingHorizontal: 14, borderRadius: 18, backgroundColor: 'rgba(10,4,8,0.68)',
          borderWidth: 1.5, borderColor: 'rgba(229,9,36,0.55)'},
  // הכותרת יושבת על הקו עצמו: ‎top‎ שלילי בגובה חצי מהגלולה, ורקע אטום
  // שחותך את הקו מתחתיה.
  notesTab: {position: 'absolute', top: -15, alignSelf: 'center', paddingVertical: 4,
             paddingHorizontal: 26, borderRadius: 99, backgroundColor: '#140207',
             borderWidth: 1.5, borderColor: 'rgba(229,9,36,0.75)'},
  notesTitle: {color: colors.text, fontSize: 15, fontWeight: '900', textAlign: 'center'},
  noteRow: {flexDirection: 'row-reverse', gap: 9, alignItems: 'flex-start', marginBottom: 8},
  noteCheckWrap: {width: 21, height: 21, borderRadius: 99, marginTop: 1,
                  alignItems: 'center', justifyContent: 'center',
                  backgroundColor: 'rgba(229,9,36,0.22)',
                  borderWidth: 1.5, borderColor: 'rgba(255,40,64,0.85)'},
  noteCheck: {color: '#fff', fontSize: 11.5, fontWeight: '900'},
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

  // גלולה ולא מלבן, עם הילה אדומה: בעיצוב זה הדבר היחיד שזוהר, ולכן
  // ברור בלי לקרוא מה הפעולה שהמסך מבקש.
  primary: {minHeight: 58, borderRadius: 99, backgroundColor: colors.primary,
            alignItems: 'center', justifyContent: 'center',
            shadowColor: colors.primary, shadowOpacity: 0.55, shadowRadius: 18,
            shadowOffset: {width: 0, height: 8}, elevation: 10},
  primaryOff: {opacity: 0.55},
  primaryRow: {flexDirection: 'row-reverse', alignItems: 'center', gap: 9},
  primaryIcon: {color: '#fff', fontSize: 20, fontWeight: '900'},
  primaryTxt: {color: '#fff', fontSize: 18, fontWeight: '800'},
  secondary: {minHeight: 46, alignItems: 'center', justifyContent: 'center'},
  secondaryRow: {flexDirection: 'row', alignItems: 'center', gap: 12, width: '100%',
                 justifyContent: 'center'},
  hair: {flex: 1, maxWidth: 90, height: 1, backgroundColor: 'rgba(255,255,255,0.12)'},
  secondaryTxt: {color: colors.textSecondary, fontSize: 15.5},
}));
