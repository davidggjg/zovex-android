import React, {useEffect, useState} from 'react';
import {View, Text, TouchableOpacity, StyleSheet, ScrollView, StatusBar, NativeModules} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import {LANGS, getLanguage, setLanguage, isRTL, t} from '../i18n';
import TvFocusable from '../components/TvFocusable';
import {rtl} from '../utils/rtl';
import {colors, BTN_R} from '../theme/tokens';
import {MetalFill} from '../theme/metal';
import {AuroraBackdrop} from '../theme/components';
import {APP_VERSION} from '../api/movies';
import {getPictureSize, setPictureSize, PICTURE_SIZES, PICTURE_LABEL,
        PICTURE_DEFAULT} from '../utils/tvPicture';
import {getPlayerDiag, setPlayerDiag} from '../utils/playerDiag';
import {TV_SCALE, TV_W, TV_H, IS_TV} from '../theme/tvScale';
import {IS_TV_EMULATED} from '../theme/isTv';

const {CrashLog, ZvAuth} = NativeModules;

// מסך הגדרות. כרגע שפה בלבד — נבנה כמסך ולא כחלון קופץ כדי שיהיה מקום
// להגדרות נוספות בלי לשנות מבנה.
export default function SettingsScreen({navigation}) {
  const [lang, setLang] = useState(getLanguage());
  // דוח הקריסה האחרונה. דווח שהאפליקציה מקריסה את הטלוויזיה ביציאה
  // וחזרה, ובלי adb אין שום דרך לראות מה קרה. מוצג כאן כדי שאפשר יהיה
  // פשוט לצלם אותו.
  const [crash, setCrash] = useState('');
  useEffect(() => {
    CrashLog?.getLastCrash?.().then(setCrash).catch(() => {});
  }, []);
  // מצב האימות מול השרת. בלי זה "התוכן לא נטען" נראה זהה בין בעיית
  // רשת, סשן שפג, ו-Play Integrity שלא מוגדר — וזה בדיוק מה שאי אפשר
  // לאבחן מרחוק.
  const [zv, setZv] = useState(null);
  // [TV_PICTURE_SIZE] גודל התמונה בנגן. טלוויזיה בלבד; ראה utils/tvPicture.
  const [pic, setPic] = useState(PICTURE_DEFAULT);
  useEffect(() => { getPictureSize().then(setPic); }, []);
  // [PLAYER_DIAG] חלונית אבחון בנגן. ראה utils/playerDiag.
  const [diag, setDiag] = useState(false);
  useEffect(() => { getPlayerDiag().then(setDiag); }, []);
  const refreshZv = React.useCallback(() => {
    ZvAuth?.status?.().then(setZv).catch(() => {});
  }, []);
  useEffect(refreshZv, [refreshZv]);

  // אין יותר הודעת "צריך להפעיל מחדש": החלפת שפה לא נוגעת בכיוון הפריסה,
  // ולכן היא נכנסת לתוקף מיד ובמלואה. ראה lockLayoutDirection ב-i18n.
  const pick = async code => {
    const {changed} = await setLanguage(code);
    if (!changed) return;
    setLang(code);
  };

  // הפריסה נעולה על שמאל-לימין, ולכן בעברית השורה מתהפכת כאן: השם מימין,
  // הסימון משמאל. נקרא בזמן הציור כדי שהחלפת שפה תיכנס לתוקף מיד.
  const he = isRTL();
  const row = [s.row, he && s.rowHe];
  const btn = [s.freeBtn, he && s.freeBtnHe];

  return (
    <View style={s.wrap}>
      <AuroraBackdrop height={320} />
      <StatusBar barStyle="light-content" backgroundColor="#0A0A0C" />
      <View style={s.top}>
        <TvFocusable style={[s.back, s.backOn]} onPress={() => navigation.goBack()} hitSlop={12}>
          <Text style={s.backTxt}>✕</Text>
        </TvFocusable>
        <Text style={s.topTtl}>{t('settings.title')}</Text>
        <View style={s.back} />
      </View>

      <ScrollView contentContainerStyle={s.body}>
        <Text style={s.section}>{t('settings.language')}</Text>
        <View style={s.card}>
          {/* בטלוויזיה TouchableOpacity אינו יעד focus, ולכן מסך ההגדרות
              היה נפתח מתפריט הפרופיל ואי אפשר היה לגעת בכלום — לא להחליף
              שפה ולא לצאת. hasFocus על הראשון מציב את השלט בתוך הרשימה
              ברגע שהמסך נפתח. */}
          {Object.keys(LANGS).map((code, i) => (
            <TvFocusable key={code} hasFocus={i === 0} style={row}
              onPress={() => pick(code)}>
              <Text style={[s.rowTxt, code === lang && s.rowTxtSel]}>{LANGS[code]}</Text>
              <Text style={s.check}>{code === lang ? '✓' : ''}</Text>
            </TvFocusable>
          ))}
        </View>
        <Text style={s.hint}>{t('settings.languageHint')}</Text>

        <Text style={s.section}>{t('settings.about')}</Text>
        <View style={s.card}>
          <View style={row}>
            <Text style={s.rowTxt}>ZOVEX</Text>
            <Text style={s.dim}>{t('settings.version', {v: APP_VERSION})}</Text>
          </View>
          {/* יש מי שמוכר את האפליקציה ואת האתר שלנו. מי ששילם אינו חושד
              בכך מעצמו — מבחינתו הוא קנה מוצר — ולכן ההודעה יושבת כאן,
              במקום שאליו הוא מגיע כשהוא מחפש "מי עומד מאחורי זה", ולא
              רק בכותרת התחתונה שעוברים עליה במהירות. */}
          <View style={s.free}>
            <Text style={s.freeTtl}>{rtl(t('free.title'))}</Text>
            <Text style={s.freeTxt}>{t('free.body')}</Text>
            <Text style={s.freeTxt}>{t('free.paid')}</Text>
            <TvFocusable style={btn}
              onPress={() => navigation.navigate('Home', {openSupport: true})}>
              <MetalFill /><Text style={s.freeBtnTxt}>{t('free.cta')}</Text>
            </TvFocusable>
          </View>
        </View>
        {/* ── מצב האימות ───────────────────────────────────────────────
            היה כאן בלוק אבחון מלא — שם סשן, מצב מפתח, ומחרוזת השגיאה
            הגולמית של Play Integrity באנגלית, חתוכה באמצע השורה. זה
            הוצג לכל משתמש. אבחון הוא כלי שלי, לא תוכן למסך של מישהו
            שרק רצה לראות סרט.
            עכשיו: משפט אחד בעברית, ורק כשיש בעיה. הפרטים הטכניים
            נשארים — אבל במצב הבדיקה בלבד. */}
        {!!zv && !zv.hasSession && (
          <>
            <Text style={s.section}>חיבור</Text>
            <View style={s.card}>
              <Text style={s.connTxt}>
                {zv.blocked
                  ? 'הגישה לחשבון הזה נחסמה.'
                  : 'לא הצלחנו להתחבר לשרת. בדוק את החיבור לאינטרנט ונסה שוב.'}
              </Text>
              {!zv.blocked && (
                <TvFocusable style={btn}
                  onPress={() => { setZv(null); ZvAuth?.handshake?.().finally?.(refreshZv) || refreshZv(); }}>
                  <MetalFill /><Text style={s.freeBtnTxt}>נסה שוב</Text>
                </TvFocusable>
              )}
            </View>
          </>
        )}

        {/* הפרטים הטכניים — במצב הבדיקה בלבד. */}
        {IS_TV_EMULATED && !!zv && (
          <>
            <Text style={s.section}>אבחון · אימות</Text>
            <View style={s.card}>
              <Text style={s.diagTxt} selectable>
                {`session: ${zv.hasSession ? zv.sid + ' · ' + Math.round(zv.expiresInMin) + 'm' : 'none'}\n` +
                 `keyMode: ${zv.keyMode}\n` +
                 `integrity: ${zv.integrity}\n` +
                 `appSecret: ${zv.appSecret}\n` +
                 (zv.lastError ? `error: ${zv.lastError}` : '')}
              </Text>
            </View>
          </>
        )}

        {/* אבחון. מוצג רק כשיש מה להציג, כך שבשגרה המסך לא משתנה. */}
        {!!crash && (
          <>
            <Text style={s.section}>דוח קריסה אחרון</Text>
            <View style={s.card}>
              <Text style={s.crashTxt} selectable>{crash}</Text>
              <TvFocusable style={btn}
                onPress={() => {
                  CrashLog?.clearLastCrash?.().catch(() => {});
                  setCrash('');
                }}>
                <MetalFill /><Text style={s.freeBtnTxt}>נקה את הדוח</Text>
              </TvFocusable>
            </View>
          </>
        )}

        {/* ── [PLAYER_DIAG] אבחון הנגן ────────────────────────────────
            דווח: "זה נפעל אחרי 20 שניות אחרי שכמה נגנים נשברים". שרשרת
            הנפילה-אחורה היא שבע מדרגות, וכל אחת לוקחת זמן אחר ונדרכת
            מסיבה אחרת — בלי לדעת איזו מהן רצה כל תיקון הוא ניחוש.
            החלונית כבר קיימת בנגן; עד עכשיו היא פשוט לא נדלקה בטלפון. */}
        <Text style={s.section}>אבחון הנגן</Text>
        <View style={s.card}>
          <TvFocusable style={row}
            onPress={() => { const v = !diag; setDiag(v); setPlayerDiag(v); }}>
            <Text style={[s.rowTxt, diag && s.rowTxtSel]}>
              הצג פרטי אבחון על הסרט
            </Text>
            <Text style={s.check}>{diag ? '✓' : ''}</Text>
          </TvFocusable>
        </View>
        <Text style={s.hint}>
          מדליק שורות קטנות בפינת הנגן: איזה מסלול מנגן (stream / vt / vh),
          אילו רצועות קול ווידאו נמצאו, קודי שגיאה, ובכמה שניות מההתחלה כל
          דבר קרה. אם סרט נפתח לאט או נשבר — הדליקו, פתחו אותו, וצלמו את
          המסך. בשגרה אפשר להשאיר כבוי.
        </Text>

        {/* ── [TV_PICTURE_SIZE] גודל התמונה בנגן ──────────────────────
            טלוויזיות רבות חותכות 3%–5% משולי התמונה, וכתוביות צרובות
            בתחתית הפריים הן הדבר הראשון שנעלם. זו הגדרה ולא ניחוש:
            כמה כל מסך חותך אי אפשר לדעת מהקוד. 100% = כמו שהיה. */}
        {IS_TV && (
          <>
            <Text style={s.section}>גודל התמונה בנגן</Text>
            <View style={s.card}>
              {PICTURE_SIZES.map(v => (
                <TvFocusable key={String(v)} style={row}
                  onPress={() => { setPic(v); setPictureSize(v); }}>
                  <Text style={[s.rowTxt, v === pic && s.rowTxtSel]}>
                    {PICTURE_LABEL[v]}
                  </Text>
                  <Text style={s.check}>{v === pic ? '✓' : ''}</Text>
                </TvFocusable>
              ))}
            </View>
            <Text style={s.hint}>
              אם הטלוויזיה חותכת את שולי התמונה והכתוביות נעלמות בתחתית —
              בחר 95%. התמונה תישב מעט פנימה, בלי מתיחה ובלי חיתוך.
            </Text>
          </>
        )}

        {/* פרטי התצוגה. זה מה שמאפשר לדעת אם המכשיר מדווח 960dp כמו
            שגוגל מצפה או 1920dp, ולכן באיזה מקדם הפריסה רצה — בדיוק
            השאלה שאי אפשר לענות עליה מרחוק.

            ‎IS_TV‎ ולא ‎IS_TV_EMULATED‎: זה היה מוצג רק על טלפון שמחקה
            טלוויזיה, כלומר בדיוק לא במכשיר שעליו צריך לקרוא את זה.
            בטלוויזיה אמיתית אין adb ואין דרך אחרת לדעת מה המכשיר מדווח. */}
        {IS_TV && (
          <>
            <Text style={s.section}>תצוגה</Text>
            <View style={s.card}>
              <View style={row}>
                <Text style={s.rowTxt}>גודל מסך</Text>
                <Text style={s.dim}>{TV_W}×{TV_H} dp</Text>
              </View>
              <View style={row}>
                <Text style={s.rowTxt}>מקדם התאמה</Text>
                <Text style={s.dim}>×{TV_SCALE.toFixed(2)}</Text>
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create(tvStyles({
  // טקסט טכני: LTR, קטן, ולא נחתך — הוא נקרא רק במצב בדיקה.
  crashTxt: {color: '#c9ccd4', fontSize: 11, lineHeight: 16, padding: 12,
             writingDirection: 'ltr', textAlign: 'left'},
  diagTxt: {color: colors.textSecondary, fontSize: 11, lineHeight: 17, padding: 12,
            writingDirection: 'ltr', textAlign: 'left'},
  // טקסט למשתמש: בגודל קריא, בעברית, עם אוויר.
  connTxt: {color: colors.text, fontSize: 15, lineHeight: 23,
            paddingHorizontal: 14, paddingTop: 14, textAlign: 'right'},
  wrap: {flex: 1, backgroundColor: colors.bg},
  top: {flexDirection: 'row', alignItems: 'center', paddingTop: 14, paddingBottom: 12,
        paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.08)'},
  back: {width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center'},
  backOn: {backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder},
  backTxt: {color: colors.text, fontSize: 15, fontWeight: '700'},
  topTtl: {flex: 1, color: colors.text, fontSize: 19, fontWeight: '900', textAlign: 'center'},
  body: {padding: 16, paddingBottom: 40},
  section: {color: colors.textSecondary, fontSize: 13, marginTop: 14, marginBottom: 8,
            marginHorizontal: 4},
  // בטלוויזיה בלי חיתוך: מסגרת הסימון גדלה מעט מעבר לשורה, והצדדים שלה נחתכו.
  card: {backgroundColor: colors.surfaceElevated, borderRadius: 26,
         overflow: IS_TV ? 'visible' : 'hidden',
         borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  row: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingVertical: 17, paddingHorizontal: 20},
  rowHe: {flexDirection: 'row-reverse'},
  rowTxt: {color: colors.text, fontSize: 16},
  rowTxtSel: {color: colors.primaryHi, fontWeight: '700'},
  check: {color: colors.primaryHi, fontSize: 16, fontWeight: '700'},
  dim: {color: colors.textMuted, fontSize: 14},
  hint: {color: colors.textMuted, fontSize: 12.5, lineHeight: 18, marginTop: 10, marginHorizontal: 4},
  free: {borderTopWidth: StyleSheet.hairlineWidth,
         borderTopColor: 'rgba(255,255,255,0.08)',
         paddingVertical: 17, paddingHorizontal: 20},
  freeTtl: {color: colors.primaryHi, fontSize: 14, fontWeight: '700', marginBottom: 6},
  freeTxt: {color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 4},
  freeBtn: {alignSelf: 'flex-start', marginTop: 8, paddingVertical: 11,
            paddingHorizontal: 20, borderRadius: BTN_R, overflow: 'hidden', backgroundColor: colors.silver},
  freeBtnHe: {alignSelf: 'flex-end'},
  freeBtnTxt: {color: colors.ink, fontSize: 13, fontWeight: '700'},
}));
