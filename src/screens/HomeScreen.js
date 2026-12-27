import React, {useEffect, useState, useMemo, useCallback, useRef, memo} from 'react';
import {
  View,
  Text,
  Alert,
  Modal,
  Linking,
  FlatList,
  TextInput,
  TouchableOpacity,
  Image,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  RefreshControl,
  Dimensions,
  Animated,
  Easing,
  AppState,
  Platform,
  BackHandler,
  Share,
  PanResponder,
  NativeModules,
  Keyboard,
} from 'react-native';
import {tvStyles, ts, OVERSCAN_X, OVERSCAN_Y} from '../theme/tvScale';
import {GoogleSignin} from '@react-native-google-signin/google-signin';
import {setCurrentEmail} from '../api/access';
import {setGoogleSub} from '../api/userStore';
import {shareUrlFor} from '../utils/shareLink';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  fetchMovies,
  fetchMoviesFast,
  fetchItemDetail,
  fetchHistory,
  removeFromHistory,
  clearHistory,
  removeProgress,
  fetchTrailerKey,
  fetchFavoriteIds,
  addFavorite,
  removeFavorite,
  clearCache,
  isCatalogStale,
  lastLoadError,
} from '../api/movies';
import {WebView} from 'react-native-webview';
import {catName, genreName, isRTL, pinLeft, pinRight, t} from '../i18n';
import {getUserId} from '../api/userStore';
import {
  getDownloads,
  downloadItem,
  deleteDownload,
  preparePlayback,
  purgeLegacyDownloads,
  finalizePendingDownloads,
  downloadEntryToMovie,
  isItemDownloadable,
  bgDownloads,
  BG_EVENT,
  bgStatus,
  bgProgress,
  cancelDownload,
} from '../api/downloads';
import {useIsFocused} from '@react-navigation/native';
import {verifyPanelCode} from '../api/savedUpload';
import TvFocusable from '../components/TvFocusable';
import {colors, font, elevation, radius, topLight, UI_SCALE, BTN_R} from '../theme/tokens';
import {DarkGradient, EmptyState, AuroraBackdrop, PulseDot} from '../theme/components';
import LiveChannelModal from '../components/LiveChannelModal';
import SupportModal from '../components/SupportModal';
import UpdateDialog from '../components/UpdateDialog';
import {rtl} from '../utils/rtl';
import {signInMessage} from '../utils/signInError';
import ProfilePanel from '../components/ProfilePanel';
import {useSwipePager, SwipePane, RowScroll, RowList, claimTouch} from '../components/SwipePager';
import {MetalFill, Flare, ZovexMark, ZovexLogo, TopShade, Ico, PlayTri, G_ICON} from '../theme/metal';
import CinemaWall from '../components/CinemaWall';
import {refreshWall} from '../api/wall';
import {buildCatalog, pairFor, opensDubbed, dubView, seasonFor, favIdsOf, favouriteItems}
  from '../utils/dubPick';
import TvSidebar, {RAIL as TV_RAIL} from '../components/TvSidebar';
import SupportPanel from '../components/SupportPanel';
import HomeSkeleton from '../components/Skeleton';
import {NAV_HOME, NAV_HOME_ON, NAV_SEARCH, NAV_SEARCH_ON, NAV_HEART, NAV_HEART_ON,
        NAV_USER, NAV_USER_ON} from '../components/navIcons';
import {DISCORD_URL, TELEGRAM_URL} from '../config/links';
import {groupLiveByGenre} from '../utils/liveGenres';

const DOWNLOADS_CATEGORY = 'ההורדות שלי';

// דלי שנים לסינון בדף החיפוש הייעודי (טלפון) — ראה ההסבר המלא ליד
// matchesYearFilter.
const YEAR_FILTERS = [
  {key: 'all', label: 'הכל'},
  {key: '2020', label: '2020+'},
  {key: '2010', label: '2010–2019'},
  {key: '2000', label: '2000–2009'},
  {key: 'old', label: 'לפני 2000'},
];

// בטלוויזיה מודדים לפי המסך ולא לפי החלון: החלון עלול להימסר קטן יותר
// (למשל אחרי חזרה מהנגן), וזה מה שהפך את הרשת ל"מסך של טלפון". המסך תמיד
// מדווח את הרוחב המלא של הטלוויזיה.
// ‎Platform.isTV‎ ולא ‎IS_TV‎: זו שאלה על החומרה. בטלוויזיה אמיתית אין
// סרגלי מערכת ו-'window' מחזיר לפעמים 0; על טלפון במצב בדיקה 'window'
// הוא הנכון, אחרת הפריסה מחושבת על שטח שאינו קיים.
const {width: SW, height: SH} = Dimensions.get(Platform.isTV ? 'screen' : 'window');
// בטלוויזיה המסך רחב וברירת המחדל של 3 עמודות ייצרה אריחים ענקיים שקשה
// לנווט ביניהם. בטלוויזיה עוברים ל-6 עמודות (אריחים קטנים כמו בטלפון,
// מותאמים למרחק צפייה) ובטלפון נשארים 3.
const MAIN_SITE = 'https://zovex.duckdns.org';
import {IS_TV, IS_TV_EMULATED} from '../theme/isTv';
import TvRemote from '../components/TvRemote';
import {sha256hex} from '../utils/sha256';

// ── מצב בדיקת טלוויזיה ───────────────────────────────────────────────────
// הקוד נשמר כ-hash ולא כטקסט. טקסט גלוי בקוד נמצא בשנייה אחת ב-APK
// (‎strings‎ על ה-bundle), ואז זה לא סוד אלא כתובת. hash אינו הופך את זה
// להגנה אמיתית — מי שמפרק את האפליקציה רואה את המנגנון — אבל הוא מונע
// את הדרך הקלה.
// ── [ACTION_ROW_WRAP] רוחב מינימלי לכפתורי המשנה בחלון הסרט ─────────────
//
// דווח, עם צילום מסך: "תראי איך נראה הסרגל, תחשבי איך זה בטלפונים יותר
// קטנים משלי — בכלל לא רואים". בצילום: ♡ | הס… | ↓ הורדה | שתף, ו"הסר
// מהרשימה" נחתך ל"הס…".
//
// הסיבה: כל הכפתורים היו flexGrow:1 + flexBasis:0 **בלי רוחב מינימלי**,
// ולכן ארבעה כפתורים נדחסו תמיד לשורה אחת — גם כשהטקסט לא נכנס. ככל
// שהמסך צר יותר כך הם צרים יותר, בלי גבול תחתון.
//
// ‎actionsRow‎ כבר היה flexWrap:'wrap', אבל flexBasis:0 ביטל אותו:
// כשהבסיס הוא 0 שום דבר לא "גדול מדי" ולכן שום דבר לא עובר שורה.
// רוחב מינימלי הוא מה שמפעיל את הגלישה בפועל.
//
// 78: "הורדה" ו"שתף" נכנסים בנוחות, ו"הסר מהרשימה" נכנס בשתי שורות
// קצרות. ארבעה כפתורים = 4×78 + 3×8 רווח = 336. על מסך 360dp עם שוליים
// של 16 נשארים 328, כלומר הם עוברים לשתי שורות של שניים — וזה בדיוק
// מה שצריך לקרות בטלפון קטן, במקום טקסט חתוך.
const SEC_BTN_MIN = 78;

const DEV_TV_HASH = '35527531dd7ae589e5ce3026ad0e80acc3c34b458f152bc29bee133203159644';
const NUM_COLS = IS_TV ? 6 : 3;
// בטלוויזיה שכבת רקע לוחצת היא יעד focus מיותר; בטלפון היא הדרך לסגור.
const OverlayWrap = IS_TV
  ? ({style, children}) => <View style={style}>{children}</View>
  : TouchableOpacity;
// לכל אריח 5px שוליים מכל צד (10) + לרשת 8px ריפוד מכל צד (16), ובטלוויזיה
// גם האזור הבטוח מ-overscan משני הצדדים:
// SW = N*CARD_W + N*10 + 16 + 2*OVERSCAN_X
//
// ה-overscan **חייב** להיכנס לנוסחה הזו. בלעדיו שש העמודות מחושבות על
// רוחב המסך המלא בעוד שהרשת מרופדת פנימה, כלומר השורה רחבה מהמקום שיש
// לה — האריח השישי נדחף החוצה והרשת נשברת.
//
// ובטלוויזיה גם עמודת התפריט, שיושבת בצד שמאל במקום השוליים של אותו צד.
// קודם היא לא נספרה, ולכן שש עמודות היו רחבות מהמקום שנשאר להן.
const CARD_W = Math.floor(
  (SW - 16 - (IS_TV ? TV_RAIL + OVERSCAN_X : 0) - NUM_COLS * 10) / NUM_COLS);
const CARD_H = Math.floor(CARD_W * 1.48);

// ── למה המידות האלה יושבות כאן ולא בתוך הסגנונות ────────────────────
//
// דוד: "בהמשך צפייה יש באג קטן, זה זז טיפה בצורה לא צפויה".
//
// שתי סיבות, ושתיהן אותו שורש — מקום אחד מחשב מידה ומקום אחר מניח
// מידה אחרת:
//
// 1. ‎getItemLayout‎ של השורות האופקיות הצהיר שכל פריט תופס ‎CARD_W + 10‎,
//    אבל ‎cardShadow‎ מוסיף ‎marginHorizontal: 3‎ בכל צד — כלומר הרוחב
//    האמיתי הוא ‎CARD_W + 6‎. ההפרש הוא 4dp לפריט, והוא **מצטבר**: בפריט
//    העשירי ה-FlatList חושב שהוא 40dp ימינה ממקום הימצאו. מכאן גם
//    ההיעלמות וההופעה בטיימינג לא נכון (removeClippedSubviews עובד לפי
//    אותו חישוב), וגם התזוזה הקטנה כשהרשימה מרנדרת אצווה חדשה.
//    שורת "המשך צפייה" היא זו שבה זה בולט, כי היא היחידה שנבנית מחדש
//    בכל חזרה מהנגן — ‎history‎ משתנה, וה-‎useMemo‎ מחזיר פריטים חדשים.
//
// 2. גובה הכרטיס לא היה קבוע: שם בשורה אחת מול שם בשתיים, ושורת meta
//    שמופיעה רק למי שיש לו שנה או דירוג. גובה שורה אופקית הוא גובה
//    הכרטיס הגבוה **שמחובר כרגע**, ולכן כרטיס גבוה שנגלל פנימה הגביה
//    את השורה ודחף את כל מה שמתחתיה למטה. זה לא נראה כמו שינוי גובה —
//    זה נראה כמו תזוזה.
//
// עכשיו המרווח הוא קבוע אחד שגם הסגנון וגם ‎getItemLayout‎ קוראים, וגוש
// הטקסט של הכרטיס הוא בגובה קבוע.
const CARD_MARGIN = 3;                                // בכל צד של cardShadow
const CARD_STRIDE = CARD_W + 2 * ts(CARD_MARGIN);     // מה שפריט תופס באמת
// ‎ts‎ ולא מספר חשוף: ‎height‎ אינו מוכפל ב-tvStyles (ראה ההסבר שם), ולכן
// גוש בגובה קבוע היה נשאר קטן בטלוויזיה בעוד הגופן שבתוכו הוכפל.
const CARD_TITLE_LH = Math.round(font.cardTitle * 1.26);   // 19 / 21
// ── [TV_TEXT_WAS_CLIPPED] ───────────────────────────────────────────────
// דווח מהטלוויזיה: "בבחירה הכיתוב מטה נעלם".
//
// כאן זה ישב: ‎16‎ חשוף. ‎height‎ אינו מוכפל ב-tvStyles (ראה ההסבר שם),
// ולכן שורת המטא נשארה בגובה 16dp בזמן שהגופן שבתוכה הוכפל — על קופסה
// שמדווחת 1920dp זה טקסט של 22dp בתוך שורה של 16, כלומר שורה שנחתכת
// לגמרי. המקום שהוקצה לה בגוש (‎ts(CARD_META_H)‎) דווקא היה נכון, ולכן
// נשאר שם חור ריק בדיוק בגודל שהטקסט היה צריך.
const CARD_META_H = ts(16);
// גובה השם נקבע לשתי שורות תמיד, ולא רק הגוש כולו: אחרת שורת ה-meta
// הייתה נדבקת לשם בן שורה אחת ויורדת אצל שם בן שתיים, כלומר אותה שורה
// בשני גבהים שונים בתוך אותה שורת כרטיסים.
// ‎+3‎: גובה הגוש מעוגל פעם אחת (‎ts‎) והגופן שבתוכו מעוגל פעם שנייה
// (tvStyles), ובמקדמים לא-שלמים שתי ההתעגלויות לא נופלות באותו כיוון —
// במקדם 1.5 הגוש יצא 71 והטקסט דרש 72, והשורה השנייה של השם נחתכה.
// שלושה פיקסלים הם הפרש שאי אפשר לראות וגם אי אפשר להיחתך בגללו.
const CARD_TITLE_H = ts(5 + CARD_TITLE_LH * 2 + 3);
// ‎CARD_META_H‎ כבר עבר ‎ts‎ בהגדרה שלו; הכפלה שנייה כאן הייתה מרחיקה
// את שורת המטא מהשם בדיוק פי המקדם.
const CARD_TEXT_H = CARD_TITLE_H + CARD_META_H;
// באנר הראשי. בטלפון הפוסטרים לאורך (2:3), ולכן הגובה נגזר מהרוחב. בטלוויזיה
// אותה נוסחה נתנה 1.25 × 1920 = 2400 פיקסלים על מסך שגובהו 1080 — באנר גבוה
// פי שניים מהמסך, וזה מה שחרג. כאן הוא נחסם מול *גובה* המסך: בטלוויזיה 58%,
// כך שנשארת הצצה לשורת האריחים הראשונה מתחתיו, ובטלפון תקרה של 70% כדי שגם
// מסכים צרים לא יאבדו את שאר הדף.
// בטלפון הבאנר הוא כרטיס מעוגל עם שוליים (כמו נטפליקס לנייד), ולכן קצת נמוך
// יותר מרצועה במסך מלא — נשאר מקום להצצה לשורה הראשונה מתחתיו.
const HERO_MARGIN = 0;
// הכרטיס הממוקד בטלוויזיה גדל ב-6%, ושורה אופקית חותכת לפי גובהה. האוויר
// הזה הוא המקום שבו המסגרת הלבנה מצוירת בשלמותה.
const ROW_AIR = IS_TV ? 10 : 0;
const HERO_H = IS_TV
  ? Math.round(SH * 0.58)
  : Math.min(Math.round((SW - HERO_MARGIN * 2) * 1.3), Math.round(SH * 0.62));

// מסך הכניסה: הלוגו יושב במרכז הקיר, 31% מהגובה.
const SIGNIN_Y = 0.31;
const SIGNIN_LOGO = IS_TV ? Math.round(SH * 0.42)
  : Math.round(Math.min(SW * 0.86, SH * 0.44, 460));

const USER_KEY = 'zovex_google_user';
const SEEN_LOGIN_KEY = 'zovex_seen_login';
// כל כמה זמן לשאול את השרת אם התוכן השתנה, בזמן שהמסך פתוח. השאלה עצמה היא
// ~25 בתים (/content/version), והקטלוג נמשך רק כשהמספר זז — כלומר בפועל
// אחרי עריכה בפאנל ולא כל דקה.
// ── למה 180 ולא 60 ────────────────────────────────────────────────────────
// zv-auth מגביל ל-120 משיכות קטלוג לשעה לסשן, ו-‎/content/version‎ נופל
// תחת ‎/content*‎ כמו כל השאר. סקר כל 60 שניות הוא 60 בקשות בשעה —
// **חצי מהתקציב**, רק כדי לשאול "השתנה משהו?", ואפליקציה שנשארת פתוחה
// הייתה נחסמת אחרי שעתיים בלי שאיש נגע בה.
//
// 180 שניות הן 20 בקשות בשעה ומשאירות 100 לכל השאר. המחיר הוא שעריכה
// בפאנל מופיעה תוך שלוש דקות במקום דקה — ובפועל אף אחד לא יושב מול
// המסך ומחכה לזה.
// כמה מהמסך תפוס תמיד בתחתית. היה 132 — באנר פרסומת (50) ועוד סרגל צף
// שריחף מעליו. הבאנר הוסר והסרגל יושב עכשיו על הקצה, ולכן נשאר רק
// גובהו: ריפוד 8+10 + אייקון 24 + תווית ~13 ≈ 56, ועוד אוויר.
const BOTTOM_CHROME = 72;

const CATALOG_POLL_MS = 180 * 1000;

GoogleSignin.configure({
  scopes: ['profile', 'email'],
  offlineAccess: false,
});

// ── Movie Detail Modal ────────────────────────────────────────────────────────

// זמן שנותר בפורמט קריא: "45 שנ׳" / "3:20" / "1:05:00".
function fmtEta(sec) {
  if (sec == null || !isFinite(sec) || sec < 0) return null;
  if (sec < 60) return `${Math.round(sec)} שנ׳`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  const pad = n => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function DownloadControl({item, compact, downloadedIds, downloadingId, downloadProgress, onDownload, onDeleteDownload, onCancelDownload}) {
  if (!item || !isItemDownloadable(item)) return null;
  const id = String(item.id);
  const isThisDownloading = downloadingId === id;
  const isDownloaded = downloadedIds.has(id);

  if (isThisDownloading) {
    const pct = Math.round((downloadProgress?.pct || 0) * 100);
    // שלב "מצפין" חזר, אבל הוא קצר: ההצפנה היא AES-256 בקוד נייטיב, כלומר
    // שניות. הגרסה עם ה-XOR ב-JS לקחה ~30 דקות על קובץ של 1GB, ובדיוק לכן
    // היא הוסרה בזמנו.
    // בשלב ההורדה מוצגות סטטיסטיקות חיות: כמה מתוך כמה, מהירות, וזמן שנותר.
    // הקבצים גדולים (לרוב 1GB+) על קו איטי, ולכן האחוז לבדו יכול להיראות
    // תקוע — ספירת ה-MB והמהירות זזות תוך שנייה.
    // ההצפנה כבר רצה על הקובץ המלא — ביטול כאן פירושו לזרוק הורדה שנגמרה,
    // ולכן אין כאן כפתור. זה חלון של שניות.
    if (downloadProgress?.phase === 'encrypting') {
      return (
        <View style={[mdStyles.dlBtn, compact && mdStyles.dlBtnCompact]}>
          <ActivityIndicator size="small" color={colors.primary} />
          {!compact && <Text style={mdStyles.dlBtnTxt}>מצפין…</Text>}
        </View>
      );
    }
    const mb = downloadProgress?.contentLength
      ? `${Math.round((downloadProgress.bytesWritten || 0) / 1048576)}/${Math.round(downloadProgress.contentLength / 1048576)}MB`
      : null;
    const spd = downloadProgress?.speed > 0
      ? `${(downloadProgress.speed / 1048576).toFixed(1)}MB/s` : null;
    const eta = fmtEta(downloadProgress?.eta);
    const parts = [`מוריד ${pct}%`, mb, spd, eta ? `נותרו ${eta}` : null].filter(Boolean);
    // דוד: "אין ביטול". הצ'יפ עצמו הוא הכפתור — לחיצה עליו עוצרת את
    // ההורדה ומוחקת את מה שירד. ה-✕ שם כדי שזה לא ייראה כמו תווית.
    return (
      <TvFocusable
        style={[mdStyles.dlBtn, compact && mdStyles.dlBtnCompact]}
        activeOpacity={0.8}
        onPress={() => onCancelDownload?.(id)}>
        <ActivityIndicator size="small" color={colors.primary} />
        {compact ? (
          <Text style={[mdStyles.dlBtnTxt, mdStyles.dlCancelTxt]}>✕</Text>
        ) : (
          <>
            <Text style={mdStyles.dlBtnTxt}>{parts.join(' · ')}</Text>
            <Text style={[mdStyles.dlBtnTxt, mdStyles.dlCancelTxt]}>✕</Text>
          </>
        )}
      </TvFocusable>
    );
  }
  if (isDownloaded) {
    return (
      <TvFocusable
        style={[mdStyles.dlBtn, mdStyles.dlBtnDone, compact && mdStyles.dlBtnCompact]}
        activeOpacity={0.8}
        onPress={() => onDeleteDownload(id)}>
        <Text style={[mdStyles.dlBtnTxt, mdStyles.dlBtnDoneTxt]}>{compact ? '✓' : '✓ הורד · הסר'}</Text>
      </TvFocusable>
    );
  }
  return (
    <TvFocusable
      style={[mdStyles.dlBtn, compact && mdStyles.dlBtnCompact]}
      activeOpacity={0.8}
      onPress={() => onDownload(item)}>
      <Ico name="down" size={compact ? 19 : 17} color={colors.primaryHi} />
      {!compact && <Text style={mdStyles.dlBtnTxt}>הורדה</Text>}
    </TvFocusable>
  );
}

// ── מתורגם / מדובב ──────────────────────────────────────────────────────────
//
// הכפתור הימני הוא "מתורגם": השורה היא ‎row‎ במנוע פריסה משמאל לימין, ולכן
// הוא נכתב שני. שני הכפתורים נשארים אותם רכיבים בכל החלפה, וכך בטלוויזיה
// הסמן נשאר על הכפתור שנלחץ.
const DubPicker = memo(function DubPicker({dubbed, onPick, style}) {
  const btn = (label, on, value) => (
    <TvFocusable style={mdStyles.dubCell} activeOpacity={0.8}
      accessibilityRole="button" accessibilityState={{selected: on}} accessibilityLabel={label}
      onPress={() => onPick(value)}>
      <View style={[mdStyles.dubBtn, on && mdStyles.dubBtnOn]}>
        {on && <MetalFill />}
        <Text style={[mdStyles.dubTxt, on && mdStyles.dubTxtOn]}>{label}</Text>
      </View>
    </TvFocusable>
  );
  return (
    <View style={[mdStyles.dubRow, style]}>
      {btn('מדובב', dubbed, true)}
      {btn('מתורגם', !dubbed, false)}
    </View>
  );
});

function MovieDetailModal({
  item: opened, allMovies, pairOf, seriesMap, dubChoice, onClose, onPlayDirect,
  downloadedIds, downloadingId, downloadProgress, onDownload, onDeleteDownload,
  onCancelDownload,
  favIds, onToggleFavorite,
  historyIds, onRemoveFromHistory,
}) {
  // ‎item‎ הוא מה שהדף מציג, ו-‎active‎ הוא מה שמתנגן, יורד ונשמר. בלי גרסה
  // שנייה שניהם הפריט שנפתח, והדף עובד בדיוק כמו קודם.
  //
  // הבחירה נשמרת במסך הבית (‎dubChoice‎) ולא כאן: החלון יורד מהעץ בזמן
  // הניגון, וחזרה מפרק מדובב הייתה מחזירה את הדף ל"מתורגם".
  const pair = pairFor(opened, pairOf);
  const [, redraw] = useState(0);
  const picked = dubChoice.current;
  const dubbed = !!pair && (picked && opened && picked.id === opened.id
    ? picked.dubbed : opensDubbed(opened, pair));
  const pickDub = useCallback(v => {
    dubChoice.current = {id: opened?.id, dubbed: v};
    redraw(n => n + 1);
  }, [opened?.id, dubChoice]);
  const view = useMemo(() => dubView(opened, pair, dubbed, seriesMap, allMovies),
    [opened, pair, dubbed, seriesMap, allMovies]);
  const {page: item, active, tapped: tappedEp, seriesName} = view;
  const isFavorite = favIdsOf(opened, pair).some(id => favIds.has(id));
  const isInHistory = !!active && historyIds.has(String(active.id));

  // ── טריילר ────────────────────────────────────────────────────────────
  // מנוגן במקום הפוסטר כשיש. הפוסטר נשאר ברירת המחדל ולא מוחלף עד שהמפתח
  // חוזר בפועל, כך שפריט בלי טריילר נראה בדיוק כמו קודם ואין הבהוב.
  const [trailerKey, setTrailerKey] = useState(null);
  const [trailerOff, setTrailerOff] = useState(false);   // הצופה סגר אותו
  useEffect(() => {
    let alive = true;
    setTrailerKey(null); setTrailerOff(false);
    if (item?.id && !item.is_live) {
      fetchTrailerKey(item.id).then(k => { if (alive) setTrailerKey(k); });
    }
    return () => { alive = false; };
  }, [item?.id, item?.is_live]);

  // ── פרק מסוים שנלחץ, ולא הסדרה כולה ────────────────────────────────
  //
  // מהמשך צפייה, מההורדות ומהמועדפים מגיע פרק בודד, עם עונה ומספר. עד
  // עכשיו החלון התעלם מזה: הוא נפתח תמיד על העונה הראשונה, וכפתור
  // "הפעל" ניגן את הפרק הראשון שלה. כלומר צפית בעונה 3 פרק 5, לחצת
  // "המשך", וקיבלת עונה 1 פרק 1. גם כפתור ההורדה הוריד את הפרק הראשון.
  // ‎tappedEp‎ מגיע מ-‎dubView‎ למעלה.
  const [selectedSeason, setSelectedSeason] = useState(null);
  // עונה חדשה לכל פריט שנפתח. בלי האיפוס, עונה שנבחרה בחלון הקודם נשארה
  // תקועה גם כשנפתחה סדרה אחרת.
  useEffect(() => {
    setSelectedSeason(tappedEp ? (tappedEp.season_number || 1) : null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened?.id]);
  const [showSeasonPicker, setShowSeasonPicker] = useState(false);
  // מזהה שמתקדם בכל סגירה של הבורר, ומשמש כ-key לכפתור "עונה X ▾".
  //
  // למה key ולא סתם פרופ: הבקשה לקחת focus רצה פעם אחת לכל *תצוגה*
  // (initialFocusDone בצד הנייטיב), אחרת כל רינדור מחדש היה גונב את
  // הסמן. הדרך לבקש אותה שוב היא תצוגה חדשה, כלומר key חדש.
  //
  // בלי זה: ברגע הסגירה הפריט הממוקד בבורר נעלם מהעץ, אנדרואיד מחפש
  // יעד חדש גאומטרית, והסמן נוחת במקום שרירותי בחלון — או בכלום.
  const [pickerClosedCount, setPickerClosedCount] = useState(0);
  // [fix_season_scroll3] גלילה מפורשת אל העונה הממוקדת.
  //
  // דווח שלוש פעמים ברצף, וכל תיקון הוסיף בדיוק עונה אחת: 4 → 5 → 6.
  // זה בדיוק מה שקורה כשמרחיבים את המקום הפנוי במקום לגרום לגלילה
  // לעבוד — הפריט האחרון תמיד נשאר מחוץ להישג, ובסדרה של 10 עונות
  // זה היה נתקע על 9.
  //
  // הגלילה האוטומטית של אנדרואיד אל הילד שמקבל focus לא עבדה כאן, ואין
  // לי מכשיר לאבחן למה. לכן לא מסתמכים עליה: ה-JS גולל בעצמו בכל תזוזת
  // focus. 7 פריטים הם עומס אפסי, ולכן דיווח ה-focus ל-JS מוצדק כאן גם
  // אם הוא נמנע בכוונה בכרטיסי הקטלוג.
  const seasonScrollRef = useRef(null);
  const [seasonItemH, setSeasonItemH] = useState(0);
  const closeSeasonPicker = useCallback(() => {
    setShowSeasonPicker(false);
    setPickerClosedCount(c => c + 1);
  }, []);
  // בורר העונות עבר מ-Modal שני לשכבת View רגילה (ראה ההסבר ליד
  // seasonPickerWrap) — Modal נתן "חזור" אוטומטי בחינם, View לא. בלי
  // זה "חזור" בזמן שהבורר פתוח היה נופל ישר ל-detailItem שבמסך הבית
  // וסוגר את כל חלון הפרטים, לא רק את הבורר. אותו דפוס בדיוק כמו
  // ה-BackHandler שכבר קיים ב-HomeScreen עצמו.
  useEffect(() => {
    const onBack = () => {
      if (showSeasonPicker) { closeSeasonPicker(); return true; }
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
    return () => sub.remove();
  }, [showSeasonPicker, closeSeasonPicker]);
  const [seasonLoading, setSeasonLoading] = useState(false);
  // ה-description לא נשלח ב-/content/lite (זה השדה הכבד). כשפותחים סרט
  // מושכים אותו לפי דרישה מ-/content/item/{id}. אם הפריט כבר מכיל description
  // (למשל מ-cache ישן) — משתמשים בו כמו שהוא.
  //
  // cast נמשך באותה קריאה בדיוק — לא עוד fetch נפרד. הוא גם לא נשלח
  // ב-lite מאותה סיבה (ראה _LITE_DROP בשרת).
  const [fetchedDesc, setFetchedDesc] = useState(null);
  const [fetchedCast, setFetchedCast] = useState(null);
  // [SERIES_KEEPS_ITS_SLUG] רשת ביטחון: גם אם ‎/content/lite‎ יפסיק יום אחד
  // לשלוח ‎custom_slug‎, הרשומה המלאה מ-‎/content/item/{id}‎ מחזיקה אותו.
  const [fetchedSlug, setFetchedSlug] = useState(null);
  useEffect(() => {
    setFetchedDesc(null);
    setFetchedCast(null);
    setFetchedSlug(null);
    if (!item) return;
    // דרוש fetch גם כשיש כבר description אבל אין עדיין cast (תוכן שנוסף
    // לפני התכונה) — ממשיכים רק אם *שניהם* כבר קיימים על הפריט עצמו.
    // לסדרה בלי slug מושכים בכל מקרה: הקישור לשיתוף תלוי בו.
    if (item.description && item.cast &&
        (item.custom_slug || !item.series_name)) return;
    // לסדרה הפריט הוא פסאודו (id "series_..." בלי description); מושכים את
    // התיאור מהפרק הראשון האמיתי. לסרט — לפי ה-id של הפריט עצמו.
    let detailId = item.id;
    if (item.series_name) {
      const first = allMovies.find(m => m.series_name === item.series_name && m.id);
      if (first) detailId = first.id;
    }
    if (!detailId || String(detailId).startsWith('series_')) return;
    let alive = true;
    fetchItemDetail(detailId).then(full => {
      if (!alive || !full) return;
      if (full.description) setFetchedDesc(full.description);
      if (Array.isArray(full.cast) && full.cast.length) setFetchedCast(full.cast);
      if (full.custom_slug) setFetchedSlug(full.custom_slug);
    });
    return () => { alive = false; };
  }, [item, allMovies]);
  const description = item?.description || fetchedDesc || '';
  const cast = (item?.cast && item.cast.length ? item.cast : fetchedCast) || [];

  const episodes = useMemo(() => {
    if (!seriesName) return [];
    return allMovies
      .filter(m => m.series_name === seriesName)
      .sort((a, b) => {
        const sa = a.season_number || 1, sb = b.season_number || 1;
        if (sa !== sb) return sa - sb;
        return (a.episode_number || 0) - (b.episode_number || 0);
      });
  }, [seriesName, allMovies]);

  const seasons = useMemo(
    () => [...new Set(episodes.map(e => e.season_number).filter(Boolean))].sort((a, b) => a - b),
    [episodes],
  );
  const activeSeason = seasonFor(selectedSeason, seasons);

  const visibleEpisodes = useMemo(
    () => (activeSeason ? episodes.filter(e => e.season_number === activeSeason) : episodes),
    [episodes, activeSeason],
  );

  const handleSeasonSelect = useCallback((s) => {
    closeSeasonPicker();
    if (s === activeSeason) return;
    setSeasonLoading(true);
    // ההשהיה כאן הייתה כדי להספיק להראות ספינר, אבל היא נוספה לכל החלפת
    // עונה — ובשלט זה מרגיש כמו אפליקציה תקועה. הרשימה מתחלפת מיד.
    setSelectedSeason(s);
    setSeasonLoading(false);
  }, [activeSeason, closeSeasonPicker]);

  const displayTitle = item ? (view.name || item.title || item.name || '') : '';

  // קישור לשיתוף. ה-slug הוא מה שהאתר משתמש בו (‎/<slug>/watch); בלעדיו
  // נופלים לקישור לפי מזהה, שגם הוא נפתח באתר.
  //
  // חייב להיות *לפני* ה-return המוקדם: קודם הוא ישב אחריו, כלומר מספר
  // ה-hooks השתנה בין רינדור עם פריט לרינדור בלעדיו — הפרה של כללי ה-hooks
  // שמבלבלת את React ומייצרת התנהגות לא צפויה בדיוק במסך הזה.
  const onShare = useCallback(() => {
    if (!active) return;
    // הקישור הוא של הגרסה שנבחרה, ולכן מי שפותח אותו מגיע אליה. ה-slug
    // שנמשך מהשרת שייך לפריט שבדף, ולא מודבק על הגרסה השנייה.
    const base = shareUrlFor(
      !active.custom_slug && fetchedSlug && active === item
        ? {...active, custom_slug: fetchedSlug} : active,
    );
    Share.share({message: `${displayTitle}\n${base}`}).catch(() => {});
  }, [item, active, displayTitle, fetchedSlug]);

  if (!item) return null;
  const firstEp = visibleEpisodes.length > 0 ? visibleEpisodes[0] : null;
  // ── [TRAILER_TAKES_THE_HERO] הטריילר במקום התמונה ────────────────────
  //
  // דוד: "סיכמנו שהטריילר זה יהיה למעלה מעל התמונה", ואחר כך: "להיות
  // במקום התמונה למעלה, ואם לוחצים על איקס הוא נעלם".
  //
  // קודם הוא ישב עמוק בתוך הגוף — מתחת לתמונה **ומתחת** לתיאור — כלומר
  // רק מי שגלל הגיע אליו. עכשיו הוא תופס את מקום תמונת ה-hero, ולחיצה
  // על ה-✕ שעליו מחזירה את התמונה במקומו.
  //
  // הגובה הוא בדיוק הגובה של ‎thumbWrap‎ ולא ‎aspectRatio: 16/9‎: כך שום
  // דבר במסך לא זז כשהטריילר נסגר, וגם נמנעת התקלה שבגללה המסגרת הייתה
  // 40% ברוחב בטלוויזיה — טריילר ברוחב מלא ביחס 16:9 דחף את כפתורי
  // הניגון אל מחוץ לתצוגה, ומנוע ה-focus הגאומטרי לא מצא אותם.
  const showTrailer = !!trailerKey && !trailerOff;

  return (
    // Modal אמיתי ולא View: כשזה היה שכבה רגילה, הכרטיסים שמאחור נשארו
    // focusable — ה-focus בשלט נשאר על הכרטיס, ולחיצה על OK הפעילה שוב את
    // פתיחת הפריט (תרומה → פרטים → תרומה...) במקום לנגן. Modal מוציא את
    // הרקע ממסלול ה-focus, וגם נותן טיפול נכון בכפתור "חזור".
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
    <View style={mdStyles.overlay}>
      {/* רקע לסגירה בלחיצה.
          focusable/accessible=false אינם קישוט: TouchableOpacity ב-RN הוא
          accessible כברירת מחדל, ומשם הוא יוצא focusable באנדרואיד. הרקע
          הזה פרוס על כל המסך והוא הראשון בעץ, ולכן כשחלון ה-Modal נפתח
          אנדרואיד נתן *לו* את ה-focus ההתחלתי. משם גם לא הייתה דרך לזוז:
          חיפוש focus כיווני עובד לפי גאומטריה, וכל שאר הכפתורים נמצאים
          בתוך המלבן שלו — אז שום חץ לא מצא יעד. זה מה שנראה כמו "השלט
          מת": אין סימון על ההפעלה, ואי אפשר להגיע לבורר העונות. */}
      <TouchableOpacity style={StyleSheet.absoluteFillObject} onPress={onClose}
        activeOpacity={1} focusable={false} accessible={false} />
      <View style={mdStyles.sheet}>
        <TvFocusable style={mdStyles.closeBtn} onPress={onClose}>
          <Text style={mdStyles.closeTxt}>✕</Text>
        </TvFocusable>
        <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
          {/* תמונת hero עם gradient מאחורי הכותרת (SCREEN_BY_SCREEN §3) —
              רק כשיש תמונה: בלי גב, אין על מה לשים גרדיאנט, והכותרת חוזרת
              לשבת בראש הגוף הרגיל, בלי להעמיד טקסט על רקע ריק. */}
          {showTrailer ? (
            <View style={mdStyles.trailerHero}>
              {/* WebView הוא רכיב נייטיב שיכול לתפוס את ה-focus ולכלוא את
                  ה-D-pad בתוך עמוד היוטיוב. TvFocusable חוסם focus לילדים
                  (descendantFocusability = FOCUS_BLOCK_DESCENDANTS), ולכן
                  המסגרת היא עצירת focus אחת ומוגדרת במקום מלכודת. */}
              <TvFocusable style={mdStyles.trailerFrame}>
                <WebView
                  style={mdStyles.trailerWeb}
                  // HTML מקומי עם baseUrl ולא טעינת ה-embed ישירות.
                  // WebView שטוען youtube.com/embed בכתובת מגיע בלי origin
                  // תקין, ויוטיוב דוחה את ההטמעה עם "שגיאה 153". עם baseUrl
                  // של הדומיין שלנו יש מקור חוקי וההטמעה מתקבלת.
                  originWhitelist={['*']}
                  source={{
                    baseUrl: 'https://zovex.duckdns.org',
                    html: `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;padding:0;background:#000;height:100%;overflow:hidden}
iframe{border:0;width:100%;height:100%;display:block}</style></head><body>
<iframe src="https://www.youtube.com/embed/${trailerKey}?playsinline=1&rel=0&modestbranding=1&fs=1&enablejsapi=1"
 allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
 allowfullscreen></iframe></body></html>`,
                  }}
                  allowsInlineMediaPlayback
                  allowsFullscreenVideo
                  mediaPlaybackRequiresUserAction={false}
                  javaScriptEnabled
                  domStorageEnabled
                  // נטרול גלילת ההורה: בלי זה ה-ScrollView בולע את הלחיצות
                  // וכלום בתוך הנגן לא מגיב.
                  nestedScrollEnabled
                  scrollEnabled={false}
                  // טריילר שלא נטען לא ישאיר מלבן שחור במקום התמונה:
                  // ‎trailerOff‎ מחזיר את ה-hero הרגיל.
                  onError={() => setTrailerOff(true)}
                  onHttpError={() => setTrailerOff(true)}
                />
              </TvFocusable>
              {/* ✕ ולא "סגור": זה מה שדוד ביקש, וזה גם מה שמופיע על
                  הטריילר עצמו. מימין ולא משמאל — ה-✕ של החלון כולו יושב
                  משמאל למעלה, ושני איקסים באותה פינה הם מלכודת.
                  TvFocusable ולא TouchableOpacity: בשלט אי אפשר היה להגיע
                  לכפתור הזה, כלומר מי שהטריילר הפריע לו נתקע איתו. */}
              <TvFocusable style={mdStyles.trailerX} hitSlop={10}
                onPress={() => setTrailerOff(true)}>
                <Text style={mdStyles.trailerXTxt}>✕</Text>
              </TvFocusable>
            </View>
          ) : item.thumbnail_url ? (
            <View style={mdStyles.thumbWrap}>
              <Image source={{uri: item.thumbnail_url}} style={mdStyles.thumb} />
              <DarkGradient />
              <View style={mdStyles.thumbTitleWrap}>
                {!!item.year && <Text style={mdStyles.year}>{item.year}</Text>}
                <Text style={mdStyles.title}>{displayTitle}</Text>
                {tappedEp ? (
                  <Text style={mdStyles.epHeading}>
                    עונה {tappedEp.season_number || 1} · פרק {tappedEp.episode_number}
                    {tappedEp.episode_title ? `  —  ${tappedEp.episode_title}` : ''}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : (
            <View style={mdStyles.noThumb}>
              <Ico name={item.is_live ? 'live' : 'film'} size={54} color={colors.textMuted} />
            </View>
          )}
          <View style={mdStyles.body}>
            {/* [TRAILER_TAKES_THE_HERO] כשהטריילר תפס את מקום התמונה אין
                יותר גרדיאנט לשים עליו כותרת, ולכן היא חוזרת לראש הגוף —
                בדיוק המסלול שכבר היה קיים לפריט בלי תמונה. */}
            {(!item.thumbnail_url || showTrailer) && (
              <>
                {!!item.year && <Text style={mdStyles.year}>{item.year}</Text>}
                <Text style={mdStyles.title}>{displayTitle}</Text>
                {tappedEp ? (
                  <Text style={mdStyles.epHeading}>
                    עונה {tappedEp.season_number || 1} · פרק {tappedEp.episode_number}
                    {tappedEp.episode_title ? `  —  ${tappedEp.episode_title}` : ''}
                  </Text>
                ) : null}
              </>
            )}
            {!!description && (
              <Text style={mdStyles.desc} numberOfLines={5}>{description}</Text>
            )}

            {pair && !seriesName && (
              <DubPicker dubbed={dubbed} onPick={pickDub} style={mdStyles.dubRowMovie} />
            )}
            <View style={mdStyles.actionsRow}>
              <TvFocusable style={mdStyles.playBtn} activeOpacity={0.8}
                focusNow={IS_TV}
                onPress={() => onPlayDirect(tappedEp || firstEp || active)}>
                <MetalFill />
                <PlayTri size={13} />
                <Text style={mdStyles.playTxt}>
                  {tappedEp ? `פרק ${tappedEp.episode_number}` : 'הפעל'}
                </Text>
              </TvFocusable>
              {onToggleFavorite && (
                <TvFocusable
                  style={[mdStyles.favBtn, isFavorite && mdStyles.favBtnOn]}
                  activeOpacity={0.8}
                  onPress={() => onToggleFavorite(opened, pair)}>
                  <Text style={[mdStyles.favTxt, isFavorite && mdStyles.favTxtOn]}>
                    {isFavorite ? '❤' : '♡'}
                  </Text>
                </TvFocusable>
              )}
              {/* הסרה מ"המשך צפייה" / היסטוריה. מופיע רק כשהפריט שם, ולא
                  לשידור חי (שאינו נשמר בהיסטוריה). הפעולה מסירה מהרשימה
                  בלבד — התוכן נשאר בקטלוג, ואפשר לצפות בו שוב. כאן בתוך
                  חלון הפרטים, שכפתוריו כבר נגישים בשלט, ולא כ-overlay על
                  הכרטיס — שם קינון focusable בטלוויזיה אינו מובטח. */}
              {/* ── למה יש כאן מילים ולא רק אייקון ────────────────────────
                  דווח: "יש סתם כפתור פח, אני יודע שהוא מוחק מההיסטוריה,
                  אבל אנשים צריכים לדעת שהוא מוחק מההיסטוריה — את לא יכולה
                  לשים אייקון של פח וזה ייקח".

                  צודק פעמיים. ראשית, פח לבדו אומר "מחק" ולא "מחק **מה**":
                  בחלון של סרט, לצד כפתור הורדה, הקריאה המתבקשת היא שזה
                  מוחק את הסרט או את ההורדה. שנית, 🗑 הוא אימוג'י — כל
                  מכשיר מצייר אותו בצבע ובגודל שלו, בדיוק הבעיה שכבר
                  תועדה על ה-⏩ בנגן. כאן הוא מצויר בטקסט של האפליקציה.

                  והפעולה עצמה הייתה מיידית, בלי שאלה — מחיקה בלחיצה אחת
                  על כפתור שאי אפשר לדעת מה הוא עושה. */}
              {isInHistory && onRemoveFromHistory && !item.is_live && (
                <TvFocusable
                  style={mdStyles.rmBtn}
                  activeOpacity={0.8}
                  onPress={() => onRemoveFromHistory(active, onClose)}>
                  {/* שתי שורות ולא אחת: "הסר מהרשימה" לא נכנס בשורה
                      אחת בכפתור צר, והוא נחתך ל"הס…". ראה ACTION_ROW_WRAP. */}
                  <Text style={mdStyles.rmTxt} numberOfLines={2}>
                    הסר מהרשימה
                  </Text>
                </TvFocusable>
              )}
              <DownloadControl
                item={tappedEp || firstEp || active}
                downloadedIds={downloadedIds}
                downloadingId={downloadingId}
                downloadProgress={downloadProgress}
                onDownload={onDownload}
                onDeleteDownload={onDeleteDownload}
                onCancelDownload={onCancelDownload}
              />
              {/* שיתוף — מוסתר בטלוויזיה: אין שם למי לשתף ואין מקלדת, והכפתור
                  רק גוזל תחנה בניווט עם השלט. */}
              {!IS_TV && (
                <TvFocusable style={mdStyles.shareBtn} activeOpacity={0.8} onPress={onShare}>
                  <Text style={mdStyles.shareTxt}>שתף</Text>
                </TvFocusable>
              )}
            </View>
            {/* שחקנים — מתחת לכפתור ההפעלה, כמו שביקש דוד. ריק כשאין נתוני
                TMDB (תוכן ישן, או לא זוהה) — מוסתר כליל, לא מציג משבצות
                ריקות. גלילה אופקית פשוטה בטלפון; בטלוויזיה מוצג סטטי
                (בלי focus לשלט) — זה תוכן נלווה, לא פעולה. */}
            {cast.length > 0 && (
              <View style={mdStyles.castSection}>
                <Text style={mdStyles.castHeader}>שחקנים</Text>
                {/* ‎hScroll‎: ScrollView אופקי במיכל אנכי נמתח על השטח
                    הפנוי במקום לתפוס את גובה השורה שלו. ראה LegalScreen. */}
                <ScrollView horizontal style={styles.hScroll}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={mdStyles.castRow}>
                  {cast.map((c, i) => (
                    <View key={i} style={mdStyles.castItem}>
                      {c.photo ? (
                        <Image source={{uri: c.photo}} style={mdStyles.castPhoto} />
                      ) : (
                        <View style={mdStyles.castPhotoEmpty}>
                          <Ico name="person" size={26} color={colors.textMuted} />
                        </View>
                      )}
                      <Text style={mdStyles.castName} numberOfLines={2}>{c.name}</Text>
                    </View>
                  ))}
                </ScrollView>
              </View>
            )}
          </View>
          {(episodes.length > 1 || (pair && !!seriesName)) && (
            <View style={mdStyles.epsSection}>
              {/* עם בורר: כותרת, גרסה, עונה. בלי בורר הסדר נשאר כמו שהיה. */}
              {pair && (
                <>
                  <Text style={[mdStyles.epsHeader, mdStyles.epsHeaderTop]}>
                    פרקים ({visibleEpisodes.length})
                  </Text>
                  <DubPicker dubbed={dubbed} onPick={pickDub} />
                </>
              )}
              {seasons.length > 0 && (
                <View style={[mdStyles.seasonRow, pair && mdStyles.seasonRowDub]}>
                  {seasons.length > 1 ? (
                    <TvFocusable
                      key={'seasonBtn' + pickerClosedCount}
                      focusNow={IS_TV && pickerClosedCount > 0}
                      // [TV_DUB_FOCUS] בטלוויזיה כפתור העונה ברוחב מלא כשיש
                      // בורר מעליו. חיפוש ה-focus הולך לפי מרחק ממרכז למרכז,
                      // וכפתור צר בצד היה מדולג מהפרקים ישר אל הבורר.
                      style={[mdStyles.seasonBtn, pair && IS_TV && mdStyles.seasonBtnWide]}
                      onPress={() => setShowSeasonPicker(true)}
                      activeOpacity={0.8}>
                      <Text style={mdStyles.seasonBtnTxt}>עונה {activeSeason} ▾</Text>
                    </TvFocusable>
                  ) : (
                    // עונה יחידה: תווית, לא כפתור. קודם השורה הוסתרה לגמרי
                    // כשהייתה עונה אחת, ולכן 82 מתוך 179 הסדרות "דילגו על
                    // אריח העונה ישר לפרקים" — מה שנראה כמו תקלה ולא כמו
                    // כוונה. עכשיו העונה תמיד מוצגת, אבל בלי לגזול תחנת
                    // focus בשלט על בחירה שאין בה מה לבחור.
                    <View style={[mdStyles.seasonBtn, mdStyles.seasonBtnStatic]}>
                      <Text style={mdStyles.seasonBtnTxt}>עונה {activeSeason}</Text>
                    </View>
                  )}
                </View>
              )}
              {!pair && <Text style={mdStyles.epsHeader}>פרקים ({visibleEpisodes.length})</Text>}
              {seasonLoading ? (
                <View style={{alignItems: 'center', paddingVertical: 30}}>
                  <ActivityIndicator size="large" color={colors.primary} />
                </View>
              ) : (
                visibleEpisodes.map(ep => (
                  <TvFocusable key={ep.id}
                    style={[mdStyles.epRow, tappedEp && ep.id === tappedEp.id && mdStyles.epRowCurrent]}
                    activeOpacity={0.75} onPress={() => onPlayDirect(ep)}>
                    {ep.thumbnail_url ? (
                      <Image source={{uri: ep.thumbnail_url}} style={mdStyles.epThumb} />
                    ) : (
                      <View style={mdStyles.epThumbEmpty}>
                        <PlayTri size={14} color={colors.textMuted} />
                      </View>
                    )}
                    <View style={mdStyles.epInfo}>
                      <Text style={mdStyles.epNum}>
                        {ep.season_number ? `עונה ${ep.season_number} · ` : ''}פרק {ep.episode_number}
                      </Text>
                      <Text style={mdStyles.epTitle} numberOfLines={2}>
                        {ep.episode_title || ep.title}
                      </Text>
                    </View>
                    <DownloadControl
                      item={ep}
                      compact
                      downloadedIds={downloadedIds}
                      downloadingId={downloadingId}
                      downloadProgress={downloadProgress}
                      onDownload={onDownload}
                      onDeleteDownload={onDeleteDownload}
                      onCancelDownload={onCancelDownload}
                    />
                    <View style={mdStyles.epPlay}><PlayTri size={10} color={colors.primaryHi} style={mdStyles.epPlayIcon} /></View>
                  </TvFocusable>
                ))
              )}
            </View>
          )}
        </ScrollView>
      </View>

      {showSeasonPicker && (
        // [fix_season_picker_nested_modal] זה היה <Modal> שני, מקונן
        // בתוך ה-<Modal> החיצוני של MovieDetailModal עצמו. דווח מהשטח:
        // "מעבר בין עונות לא עובד", ו"השלט קופץ רק בקצוות" — בדיוק
        // התסמין שה-hasFocus למטה כבר ניסה לתקן באוגוסט, ועדיין קורה.
        //
        // התיקון ההוא נכון לעצמו, אבל הוא לא הבעיה: ב-react-native
        // (ReactModalHostView) כל <Modal> פותח חלון Dialog native
        // נפרד, עם FLAG_NOT_FOCUSABLE עד שהוא מוצג (ראה ההסבר המלא ב-
        // TvFocusableViewManager.kt). שני Dialog-ים מוערמים זה על זה
        // — וה-focus הטבעי שעדיין "תקוע" על כפתור "עונה X ▾" שבחלון
        // הראשון לא עובר נכון לחלון השני. CatModal ו-UserMenu הם כל
        // אחד Modal יחיד מתוך המסך הרגיל — לא Modal בתוך Modal — וזו
        // בדיוק הסיבה שרק הבורר הזה נשבר.
        //
        // הפתרון: בלי Modal שני בכלל. View רגיל בתוך אותו חלון —
        // אין שני Dialog-ים, אין race. אותה כיסוי מלא, אותו backdrop
        // ללחיצה-לסגירה, אותו hasFocus — שום דבר בתוך הבורר לא השתנה.
        //
        // המחיר: Modal נתן "חזור" בחינם; View לא. ראה ה-BackHandler
        // שנוסף למעלה, שסוגר רק את הבורר ולא את כל חלון הפרטים.
        <View style={mdStyles.seasonPickerWrap}>
          <TouchableOpacity
            style={mdStyles.seasonPickerOverlay}
            activeOpacity={1}
            // ‎accessible‎ הופך ל-‎focusable‎ באנדרואיד, ולכן הרקע עצמו היה
            // תחנת focus לשלט — מסך שחור בלי שום סימון.
            focusable={false}
            accessible={false}
            onPress={closeSeasonPicker}>
            <View style={mdStyles.seasonPickerBox} onStartShouldSetResponder={() => true}>
              {/* [fix_season_scroll] גלילה, ולא רק רשימה.
                  דווח מבודק: בסדרה "המאה" הניווט הגיע עד עונה 4 ולא המשיך.
                  לתיבה לא היה גובה מרבי ולא הייתה בה גלילה, ולכן סדרה עם
                  הרבה עונות יצרה תיבה גבוהה מהמסך. היא ממורכזת, אז היא
                  גולשת מעבר לקצה: ה-focus כן עבר לעונה הבאה, אבל היא
                  יושבת פיזית מתחת לקצה המסך ואין מה שיגלול אליה.
                  ScrollView של אנדרואיד גולל לבד אל הילד שמקבל focus. */}
              <ScrollView
                ref={seasonScrollRef}
                style={mdStyles.seasonPickerScroll}
                showsVerticalScrollIndicator={false}
                // המיכל עצמו אינו תחנת focus — רק הפריטים שבתוכו.
                focusable={false}
                accessible={false}>
              {seasons.map((s, i) => (
                <TvFocusable
                  key={s}
                  // focusNow ולא hasFocus: הבורר נפתח בתוך חלון הפרטים
                  // שפתוח מזמן, וה-focus יושב על כפתור "עונה X ▾"
                  // שמאחוריו. hasFocus מוותר למחזיק קיים מחוץ לחלון
                  // שנפתח עכשיו — ולכן הבורר הופיע תמיד בלי סימון.
                  //
                  // ה-fallback ל-i === 0 חשוב: אם activeSeason אינו ברשימה
                  // (למשל עונה שנעלמה מהקטלוג) שום פריט לא היה מתאים, והבורר
                  // היה נפתח שוב בלי focus.
                  focusNow={IS_TV && (s === activeSeason ||
                                      (!seasons.includes(activeSeason) && i === 0))}
                  // חוסם יציאה של החצים אל הפקדים שמוסתרים מאחורי השכבה.
                  trapFocus={IS_TV}
                  // הגובה נמדד ולא מקודד: ריפוד וגודל טקסט משתנים בין
                  // מכשירים, וערך קשיח היה מחטיא בדיוק במכשיר שבו זה
                  // נשבר.
                  onLayout={i === 0 ? (e => {
                    const h = e.nativeEvent.layout.height;
                    if (h && h !== seasonItemH) setSeasonItemH(h);
                  }) : undefined}
                  onFocusChange={IS_TV ? (focused => {
                    if (!focused || !seasonItemH) return;
                    // פריט אחד מעל הממוקד, כדי שיישאר הקשר ולא ייראה
                    // כאילו הרשימה מתחילה בו.
                    seasonScrollRef.current?.scrollTo({
                      y: Math.max(0, (i - 1) * seasonItemH),
                      animated: true,
                    });
                  }) : undefined}
                  style={[mdStyles.seasonPickerItem, s === activeSeason && mdStyles.seasonPickerItemActive]}
                  onPress={() => handleSeasonSelect(s)}>
                  <Text style={[mdStyles.seasonPickerTxt, s === activeSeason && mdStyles.seasonPickerTxtActive]}>עונה {s}</Text>
                </TvFocusable>
              ))}
              </ScrollView>
            </View>
          </TouchableOpacity>
        </View>
      )}
    </View>
    </Modal>
  );
}

const mdStyles = StyleSheet.create(tvStyles({
  trailerWeb: {flex: 1, backgroundColor: '#000'},
  // [TRAILER_TAKES_THE_HERO] אותו גובה בדיוק של thumbWrap, ולא
  // aspectRatio: 16/9. שתי סיבות: סגירת הטריילר מחליפה אותו בתמונה בלי
  // ששום דבר במסך יזוז, וטריילר ברוחב מלא ביחס 16:9 היה דוחף את כפתורי
  // הניגון אל מחוץ לתצוגה — בדיוק הסיבה שהמסגרת הייתה 40% בטלוויזיה.
  // הסרטון עצמו מתאים את עצמו בתוך המסגרת.
  trailerHero: {width: '100%', height: 260, backgroundColor: '#000'},
  trailerFrame: {...StyleSheet.absoluteFillObject, backgroundColor: '#000'},
  // מימין למעלה: ה-✕ של חלון הפרטים כולו יושב משמאל, ושני איקסים באותה
  // פינה הם מלכודת — אחד סוגר טריילר ואחד סוגר את כל המסך.
  trailerX: {
    position: 'absolute', top: 12, right: 12, zIndex: 12,
    backgroundColor: 'rgba(10,10,12,0.72)', borderRadius: 21, borderWidth: 1, borderColor: colors.glassBorder,
    width: 42, height: 42, justifyContent: 'center', alignItems: 'center',
  },
  trailerXTxt: {color: '#fff', fontSize: 13, fontWeight: '700'},
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.bg,
    zIndex: 100,
  },
  sheet: {flex: 1, overflow: 'hidden', backgroundColor: colors.bg},
  closeBtn: {
    position: 'absolute', top: 14, left: 14, zIndex: 10,
    backgroundColor: 'rgba(10,10,12,0.72)', borderRadius: 22, borderWidth: 1, borderColor: colors.glassBorder,
    width: 44, height: 44, justifyContent: 'center', alignItems: 'center',
  },
  closeTxt: {color: '#fff', fontSize: 14, fontWeight: '700'},
  // hero עם gradient (SCREEN_BY_SCREEN §3): thumbWrap הוא ה-view הממוקם,
  // thumb ממלא אותו לגמרי, ו-thumbTitleWrap יושב מעליו בתחתית — בדיוק
  // מבנה ה-hero שבמסך הבית, רק עם padding-bottom קטן יותר כי אין כאן
  // שני כפתורים גדולים מתחת לכותרת.
  thumbWrap: {width: '100%', height: IS_TV ? 260 : Math.round(SW * 1.02)},
  thumb: {...StyleSheet.absoluteFillObject, resizeMode: 'cover'},
  thumbTitleWrap: {position: 'absolute', left: 0, right: 0, bottom: 0, padding: 18, paddingBottom: 14},
  noThumb: {width: '100%', height: 200, backgroundColor: colors.surfaceElevated, justifyContent: 'center', alignItems: 'center'},
  body: {padding: 18},
  year: {
    color: 'rgba(255,255,255,0.7)', fontSize: 12.5, fontWeight: '700', textAlign: IS_TV ? 'right' : 'center',
    marginBottom: 2, textShadowColor: 'rgba(0,0,0,0.8)', textShadowOffset: {width: 0, height: 1},
    textShadowRadius: 6,
  },
  title: {
    color: colors.text, fontSize: IS_TV ? 20 : 27, fontWeight: '900', textAlign: IS_TV ? 'right' : 'center', marginBottom: 8,
    textShadowColor: 'rgba(0,0,0,0.8)', textShadowOffset: {width: 0, height: 2}, textShadowRadius: 8,
  },
  epHeading: {
    color: colors.textSecondary, fontSize: 14, fontWeight: '700', textAlign: IS_TV ? 'right' : 'center', marginTop: -4, marginBottom: 8,
    textShadowColor: 'rgba(0,0,0,0.8)', textShadowOffset: {width: 0, height: 1}, textShadowRadius: 6,
  },
  desc: {color: colors.textSecondary, fontSize: 14, lineHeight: 22, textAlign: 'right', marginBottom: 18},
  // טלפון: "הפעל" ברוחב מלא בשורה משלו, ומתחתיו שורת כפתורים משניים
  // **שווים** (כולם flexGrow:1 עם flexBasis:0, אותו גובה) — לא חמישה כפתורים
  // בגדלים שונים בשורה אחת. flexWrap מעביר אותם לשורה השנייה אוטומטית, בלי
  // לשנות את מבנה ה-JSX. בטלוויזיה הכול נשאר שורה אחת בדיוק כמו קודם.
  actionsRow: IS_TV ? {flexDirection: 'row', gap: 10}
                    : {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  playBtn: IS_TV
    ? {flex: 1, flexDirection: 'row-reverse', gap: 9, justifyContent: 'center', overflow: 'hidden',
       backgroundColor: colors.silver, borderRadius: radius.button, paddingVertical: 14, alignItems: 'center'}
    : {flexBasis: '100%', flexDirection: 'row-reverse', gap: 9, justifyContent: 'center', overflow: 'hidden',
       backgroundColor: colors.silver, borderRadius: radius.button, paddingVertical: 15,
       alignItems: 'center', elevation: 8, shadowColor: colors.auroraRed},
  // לב ריק/מלא. רוחב קבוע בטלוויזיה כדי שהמעבר בין ♡ ל-❤ לא יזיז את שאר הכפתורים.
  favBtn: IS_TV
    ? {width: 52, marginRight: 8, borderRadius: radius.button, paddingVertical: 14,
       alignItems: 'center', justifyContent: 'center', backgroundColor: colors.hairline}
    : {flexGrow: 1, flexBasis: 0, minWidth: SEC_BTN_MIN, minHeight: 48, borderRadius: radius.button,
       alignItems: 'center', justifyContent: 'center', backgroundColor: colors.glass,
       borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  favBtnOn: {backgroundColor: colors.focusTint},
  favTxt: {fontSize: 20, color: colors.text},
  favTxtOn: {color: colors.primaryHi},
  rmBtn: IS_TV
    // היה width: 52 — רוחב של אימוג'י בודד. עכשיו יש כאן מילים.
    ? {borderRadius: radius.button, paddingVertical: 14, paddingHorizontal: 18,
       alignItems: 'center',
       justifyContent: 'center', backgroundColor: colors.hairline}
    : {flexGrow: 1, flexBasis: 0, minWidth: SEC_BTN_MIN, minHeight: 48, borderRadius: radius.button,
       paddingHorizontal: 4, alignItems: 'center',
       justifyContent: 'center', backgroundColor: colors.glass,
       borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  rmTxt: {fontSize: 12.5, fontWeight: '700', color: colors.text,
          textAlign: 'center', lineHeight: 15},
  shareBtn: IS_TV
    ? {backgroundColor: colors.surfaceElevated, borderRadius: radius.button, paddingVertical: 14,
       paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center'}
    : {flexGrow: 1, flexBasis: 0, minWidth: SEC_BTN_MIN, minHeight: 48, borderRadius: radius.button,
       alignItems: 'center',
       justifyContent: 'center', backgroundColor: colors.glass,
       borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  shareTxt: {color: colors.text, fontSize: 14, fontWeight: '700'},
  playTxt: {color: colors.ink, fontSize: 16, fontWeight: '800'},
  // ── שחקנים ──
  castSection: {marginTop: 18},
  castHeader: {color: colors.text, fontSize: 15, fontWeight: '800', textAlign: 'right', marginBottom: 10},
  castRow: {flexDirection: 'row', gap: 12, paddingBottom: 4},
  castItem: {width: 68, alignItems: 'center'},
  castPhoto: {width: 60, height: 60, borderRadius: 30, backgroundColor: colors.surfaceElevated},
  castPhotoEmpty: {
    width: 60, height: 60, borderRadius: 30, backgroundColor: colors.surfaceElevated,
    justifyContent: 'center', alignItems: 'center',
  },
  castName: {color: colors.textSecondary, fontSize: 11, fontWeight: '600', textAlign: 'center', marginTop: 6},
  dlBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    backgroundColor: colors.surfaceElevated, borderRadius: radius.button, paddingVertical: 14, paddingHorizontal: 16,
    // טלפון: חולק את שורת הכפתורים המשניים שווה בשווה עם השאר (ראה actionsRow).
    // דחוס עם flexShrink כדי שטקסט התקדמות ארוך ("מוריד 40% · 3MB/s…") לא ידחוף החוצה.
    ...(IS_TV ? {} : {flexGrow: 1.4, flexBasis: 0, minWidth: SEC_BTN_MIN + 12,
                      minHeight: 48, flexShrink: 1,
                      backgroundColor: colors.glass, borderWidth: StyleSheet.hairlineWidth,
                      borderColor: colors.glassBorder}),
  },
  dlBtnCompact: {
    paddingVertical: 6, paddingHorizontal: 8, borderRadius: BTN_R, marginHorizontal: 6, minWidth: 40,
    ...(IS_TV ? {} : {flexGrow: 0, flexBasis: 'auto', minHeight: 40}),
  },
  dlBtnTxt: {color: colors.text, fontSize: 13, fontWeight: '700'},
  // ירוק נשאר פונקציונלי (סטטוס "הורד") ולא הופך לאדום המותג — אדום כאן
  // היה מתפרש כשגיאה/אזהרה, לא כהצלחה.
  dlBtnDone: {backgroundColor: 'rgba(60,191,138,0.14)'},
  dlBtnDoneTxt: {color: colors.success},
  dlCancelTxt: {color: colors.textSecondary, fontSize: 14, fontWeight: '800'},
  epsSection: {paddingHorizontal: 16, paddingBottom: 24},
  seasonRow: {flexDirection: 'row', justifyContent: 'flex-end', paddingTop: 14, paddingBottom: 4, borderTopWidth: 1, borderTopColor: colors.border},
  seasonBtn: {backgroundColor: colors.surfaceElevated, borderRadius: BTN_R, paddingHorizontal: 20, paddingVertical: 11,
              borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  // עונה יחידה — נראית כתווית ולא ככפתור, כדי שלא תזמין לחיצה שלא תעשה כלום
  seasonBtnStatic: {backgroundColor: colors.surfaceElevated, opacity: 0.85},
  seasonBtnWide: {flex: 1, alignItems: 'center'},
  seasonRowDub: {paddingTop: 0, paddingBottom: 12, borderTopWidth: 0},
  // ── מתורגם / מדובב ──
  // בטלוויזיה מסגרת הסימון לבנה והכפתור הנבחר כסוף, ולכן היא מקיפה אותו
  // מבחוץ, על הרקע הכהה. הרווח משאיר מקום להגדלה של הכפתור המסומן.
  dubRow: {flexDirection: 'row', gap: IS_TV ? 24 : 10, marginBottom: 12,
           paddingHorizontal: IS_TV ? 12 : 0},
  dubRowMovie: {marginTop: 2, marginBottom: 14},
  dubCell: {flex: 1, padding: IS_TV ? 8 : 0, borderRadius: radius.button},
  dubBtn: {alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
           paddingVertical: 13, borderRadius: radius.button, backgroundColor: colors.surfaceElevated,
           borderWidth: 1, borderColor: colors.glassBorder},
  dubBtnOn: {backgroundColor: colors.silver, borderColor: colors.silver},
  dubTxt: {color: colors.text, fontSize: 15, fontWeight: '700'},
  dubTxtOn: {color: colors.ink, fontWeight: '800'},
  seasonBtnTxt: {color: colors.text, fontSize: 14, fontWeight: '700'},
  // תופס את מקום ה-Modal שהוסר (ראה fix_season_picker_nested_modal) —
  // כיסוי מלא באותו חלון, לא Dialog נפרד. zIndex מעל sheet (שאין לו
  // אחד, כלומר 0 כברירת מחדל) מבטיח סדר ציור גם בלי תלות בסדר ה-JSX.
  seasonPickerWrap: {...StyleSheet.absoluteFillObject, zIndex: 50},
  seasonPickerOverlay: {flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center'},
  // [fix_season_scroll] maxHeight כדי שהתיבה לא תגלוש מעבר לקצה המסך
  // בסדרה עם הרבה עונות. 70% ולא 100%: צריך להישאר ברור שזו שכבה מעל
  // חלון הפרטים ולא מסך חדש.
  seasonPickerBox: {backgroundColor: colors.surfaceElevated, borderRadius: 26, overflow: 'hidden', minWidth: 200,
                    borderWidth: 1, borderColor: colors.glassBorder},
  // [fix_season_scroll2] הגובה המרבי חייב לשבת על ה-ScrollView עצמו.
  //
  // בגרסה הקודמת הוא ישב על התיבה, ול-ScrollView ניתן flexGrow: 0 בלבד.
  // ב-React Native גלילה עובדת רק כשלרכיב יש גובה *חסום*: בלי כזה הוא
  // נמתח לגובה התוכן, טווח הגלילה יוצא אפס, והתיבה פשוט חותכת אותו.
  // כלומר הוספתי ScrollView שלא גלל.
  //
  // ולמה זה נראה רק בטלוויזיה: React Native מדווח יחידות ולא פיקסלים.
  // טלוויזיה 1080p בצפיפות 2.0 מדווחת גובה 540, וטלפון 844. שבע עונות
  // תופסות כ-392 — נכנס בטלפון, גולש בטלוויזיה בדיוק בשיעור של כעונה
  // אחת. זה בדיוק מה שדווח: באנדרואיד ובאתר מגיעים לעונה 7, בטלוויזיה
  // נעצר ב-5.
  seasonPickerScroll: {maxHeight: Math.round(Dimensions.get('window').height * 0.7)},
  seasonPickerItem: {paddingVertical: 18, paddingHorizontal: 28, alignItems: 'center'},
  seasonPickerItemActive: {backgroundColor: colors.focusTint},
  seasonPickerTxt: {color: colors.textSecondary, fontSize: 16, fontWeight: '600'},
  seasonPickerTxtActive: {color: colors.primaryHi, fontSize: 17, fontWeight: '800'},
  epsHeader: {color: colors.text, fontSize: 15, fontWeight: '800', textAlign: 'right', marginBottom: 10, paddingTop: 10},
  epsHeaderTop: {borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 14},
  epRow: {flexDirection: 'row', alignItems: 'center', padding: 9, marginBottom: 9,
          backgroundColor: colors.surface, borderRadius: 20,
          borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  // הפרק שממנו נפתח החלון. רק הדגשה עדינה של הרקע — הפלטה לא משתנה.
  epRowCurrent: {backgroundColor: colors.focusTint, borderColor: colors.rimHi},
  epThumb: {width: 110, height: 62, borderRadius: radius.sm, resizeMode: 'cover'},
  epThumbEmpty: {width: 110, height: 62, borderRadius: radius.sm, backgroundColor: colors.surfaceElevated, justifyContent: 'center', alignItems: 'center'},
  epInfo: {flex: 1, marginHorizontal: 10},
  epNum: {color: colors.primaryHi, fontSize: 11, fontWeight: '700', textAlign: 'right'},
  epTitle: {color: colors.text, fontSize: 13, fontWeight: '600', textAlign: 'right', marginTop: 3},
  epPlay: {width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
           backgroundColor: colors.focusTint},
  epPlayIcon: {marginLeft: 3},
}));

// ── HeroBanner ────────────────────────────────────────────────────────────────

// פוטר קבוע בתחתית מסך הבית — מקביל לפוטר שבאתר. גלוי גם לאורחים (שאין להם
// תפריט משתמש), כדי שהתנאים והמדיניות יהיו נגישים לכולם, לא רק למחוברים.
function HomeFooter({navigation}) {
  const link = doc => () => navigation.navigate('Legal', {doc});
  const open = url => () => Linking.openURL(url).catch(() => {});
  return (
    <View style={ftStyles.wrap}>
      <View style={ftStyles.row}>
        <TvFocusable onPress={link('about')}><Text style={ftStyles.link}>אודות</Text></TvFocusable>
        <TvFocusable onPress={link('terms')}><Text style={ftStyles.link}>תנאי שימוש</Text></TvFocusable>
        <TvFocusable onPress={link('privacy')}><Text style={ftStyles.link}>פרטיות</Text></TvFocusable>
        <TvFocusable onPress={link('copyright')}><Text style={ftStyles.link}>זכויות יוצרים</Text></TvFocusable>
      </View>
      <View style={ftStyles.row}>
        <TvFocusable onPress={open(DISCORD_URL)}><Text style={[ftStyles.link, {color: colors.textSecondary}]}>דיסקורד</Text></TvFocusable>
        <TvFocusable onPress={open(TELEGRAM_URL)}><Text style={[ftStyles.link, {color: colors.textSecondary}]}>טלגרם</Text></TvFocusable>
      </View>
      {/* מי שקנה את ZOVEX ממישהו לא יחשוד בכך מעצמו — הוא שילם, אז
          מבחינתו זה מוצר בתשלום. לכן זה נאמר בכותרת התחתונה, שנראית
          תמיד ואינה חוסמת כלום, ולא רק בדף משפטי שאיש אינו פותח. */}
      <Text style={ftStyles.note}>{rtl(t('free.footer'))}</Text>
    </View>
  );
}

const ftStyles = StyleSheet.create(tvStyles({
  wrap: {borderTopWidth: 1, borderTopColor: colors.border, marginTop: 20, paddingTop: 18, paddingBottom: IS_TV ? 30 : 24, paddingHorizontal: 16},
  row: {flexDirection: 'row-reverse', flexWrap: 'wrap', justifyContent: 'center', gap: 16, marginBottom: 10},
  link: {color: colors.textSecondary, fontSize: 13},
  note: {color: colors.textMuted, fontSize: 11, textAlign: 'center', marginTop: 4},
}));

// ── FreeBar ───────────────────────────────────────────────────────────────────

// הכותרת התחתונה אומרת את זה, אבל היא נמצאת אחרי כל הקטלוג — כלומר מי
// שנכנס, מצא סרט ולחץ עליו לא הגיע אליה מעולם. מי שקנה את ZOVEX ממישהו
// **אינו מחפש** את ההודעה הזאת: מבחינתו הוא שילם על מוצר תקין, ואין לו
// סיבה לחשוד. לכן זה עולה למעלה, מעל התוכן, במקום שאי אפשר לפספס.
//
// הסרגל יושב מתחת לסרגל העליון ולא גולל איתו, ולכן הוא נראה בכל כניסה
// למסך הבית ובכל מצב — רגיל, קטגוריה, חיפוש ושידורים חיים.
const FREE_BAR_KEY = 'zovex_free_bar_until';
// אותם 30 יום כמו באתר. אפשר לסגור אותו — סרגל שאי אפשר לסגור נקרא
// כרעש ולא כהודעה, והוא חוזר לבד אחרי חודש, כך שגם מי שסגר יראה שוב.
const FREE_BAR_MS = 30 * 24 * 60 * 60 * 1000;

// שני דפים מציגים את הסרגל; סגירה באחד סוגרת גם בשני.
const freeBarOpen = new Set();
const FreeBar = memo(function FreeBar({onSupport}) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(FREE_BAR_KEY)
      // ערך פגום או ריק ⇒ מציגים. ברירת המחדל של הודעה כזאת היא להיראות.
      .then(v => { if (live) setShow(!(Number(v) > Date.now())); })
      .catch(() => { if (live) setShow(true); });
    freeBarOpen.add(setShow);
    return () => { live = false; freeBarOpen.delete(setShow); };
  }, []);

  const dismiss = useCallback(() => {
    freeBarOpen.forEach(fn => fn(false));
    AsyncStorage.setItem(FREE_BAR_KEY, String(Date.now() + FREE_BAR_MS))
      .catch(() => {});
  }, []);

  if (!show) return null;
  return (
    <View style={[fbStyles.wrap, {flexDirection: isRTL() ? 'row-reverse' : 'row'}]}>
      <TvFocusable style={fbStyles.main} onPress={onSupport}>
        <Text style={[fbStyles.txt, {textAlign: isRTL() ? 'right' : 'left'}]}
              numberOfLines={2}>
          <Text style={fbStyles.strong}>{rtl(t('free.title'))}</Text>
          {'  '}
          {t('free.paid')}{' '}
          <Text style={fbStyles.cta}>{t('free.cta')} ›</Text>
        </Text>
      </TvFocusable>
      {/* TvFocusable ולא Pressable: בטלוויזיה סרגל שאי אפשר לסגור מהשלט
          הוא סרגל שנשאר על המסך לנצח. */}
      <TvFocusable style={fbStyles.x} onPress={dismiss}>
        <Text style={fbStyles.xTxt}>✕</Text>
      </TvFocusable>
    </View>
  );
});

const fbStyles = StyleSheet.create(tvStyles({
  wrap: {
    alignItems: 'center',
    backgroundColor: 'rgba(224,16,25,0.09)',
    borderWidth: 1, borderColor: 'rgba(224,16,25,0.32)', borderRadius: 22,
    marginHorizontal: IS_TV ? OVERSCAN_X : 14, marginTop: 8, marginBottom: 10,
    paddingHorizontal: IS_TV ? 6 : 12, paddingVertical: IS_TV ? 4 : 8,
  },
  // בטלוויזיה הריווח בפנים: מסגרת הסימון ישבה על האותיות. גובה הפס זהה.
  main: {flex: 1, paddingVertical: IS_TV ? 6 : 2, paddingHorizontal: IS_TV ? 10 : 4,
         borderRadius: IS_TV ? 14 : 0},
  txt: {color: colors.text, fontSize: 12, lineHeight: 17},
  strong: {color: colors.primaryHi, fontWeight: '900'},
  cta: {color: colors.text, fontWeight: '800', textDecorationLine: 'underline'},
  x: {paddingHorizontal: 8, paddingVertical: 4},
  xTxt: {color: colors.textSecondary, fontSize: 14, fontWeight: '700'},
}));

// memo: הבאנר מחזיק טיימר ואנימציה משלו, ובלי memo הוא צויר מחדש בכל רינדור
// של מסך הבית — כלומר בכל לחיצה, בכל מעבר focus ובכל שינוי חיפוש.
// [HERO_FIRST] בטלוויזיה הסמן מתחיל על "צפה" בבאנר. קודם הוא התחיל על
// הכרטיס הראשון שמתחתיו, הרשימה נגללה אליו, והבאנר נפתח חתוך באמצע.
let heroFocusedOnce = false;
const HeroBanner = memo(function HeroBanner({movies, onPlay, onInfo, grabFocus = 0, onTopFocus}) {
  const [takeFocus] = useState(() => IS_TV && !heroFocusedOnce);
  useEffect(() => { heroFocusedOnce = true; }, []);
  const topFocus = IS_TV && onTopFocus ? f => { if (f) onTopFocus(); } : undefined;
  const heroMovies = useMemo(() => {
    // Sort by created_date first (newest first) - movies.json isn't
    // guaranteed to be in any particular order (different tools that write
    // to it append vs. prepend differently), so relying on raw array
    // position here means genuinely new content can end up buried and
    // never surface in the banner at all. Missing dates sort last.
    const sorted = [...movies].sort((a, b) => {
      const da = a.created_date ? new Date(a.created_date).getTime() : 0;
      const db = b.created_date ? new Date(b.created_date).getTime() : 0;
      return db - da;
    });
    const seen = {};
    const result = sorted.filter(m => {
      if (m.series_name) { if (seen[m.series_name]) return false; seen[m.series_name] = true; }
      return true;
    }).slice(0, 6);
    return result;
  }, [movies]);

  const [index, setIndex] = useState(0);
  const fadeAnim = useRef(new Animated.Value(1)).current;

  // מעבר אחיד בין קרוסלה אוטומטית להחלקה ידנית — שתיהן קוראות לזה, כדי
  // שלא תהיינה שתי אנימציות מעבר שונות תלוי מי הפעיל את המעבר.
  const goToIndex = useCallback(next => {
    Animated.timing(fadeAnim, {toValue: 0, duration: 400, useNativeDriver: true}).start(() => {
      setIndex(next);
      Animated.timing(fadeAnim, {toValue: 1, duration: 400, useNativeDriver: true}).start();
    });
  }, [fadeAnim]);

  // הטיימר מתאפס בכל שינוי index — גם כשהוא עצמו גרם לשינוי, וגם כשההחלקה
  // הידנית למטה גרמה לו. בלי התלות ב-index (setInterval חופשי במקום) החלקה
  // ידנית הייתה "מתחרה" עם הסיבוב האוטומטי שיכול לירות רגע אחרי.
  useEffect(() => {
    if (heroMovies.length < 2) return;
    const t = setTimeout(() => goToIndex((index + 1) % heroMovies.length), 8000);
    return () => clearTimeout(t);
  }, [heroMovies.length, index, goToIndex]);

  // החלקה באצבע — PanResponder מהליבה של RN, בלי ספריית מחוות נוספת.
  // קורא ל-release בלבד, לא עוקב חי אחרי האצבע: כך אין אנימציית-גרירה
  // שנייה שמתחרה עם ה-fade שכבר קיים ב-goToIndex. הסף על dx (לא dy) +
  // דרישה ש-dx יהיה דומיננטי משמעותית מבטיחה שגלילה אנכית של הרשימה
  // שעוטפת את הבאנר לא נחטפת, וש-TvFocusable (לחיצה בלי תזוזה) עובר חופשי.
  // בפריט הראשון החלקה ימינה כבר לא מדפדפת בבאנר אלא עוברת ללשונית הבאה.
  const heroEdge = useMemo(
    () => claimTouch(dir => heroMovies.length < 2 || (dir > 0 && index === 0)),
    [heroMovies.length, index]);
  const panResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5 &&
      heroMovies.length > 1 && !(!IS_TV && g.dx > 0 && index === 0),
    onPanResponderRelease: (_, g) => {
      if (heroMovies.length < 2) return;
      const threshold = Math.min(80, SW * 0.15);
      if (g.dx <= -threshold) goToIndex((index + 1) % heroMovies.length);
      else if (g.dx >= threshold) goToIndex((index - 1 + heroMovies.length) % heroMovies.length);
    },
  }), [heroMovies.length, index, goToIndex]);

  if (heroMovies.length === 0) return null;
  const movie = heroMovies[index % heroMovies.length];

  return (
    <View {...heroEdge}>
    <Animated.View style={[styles.hero, {opacity: fadeAnim}]} {...panResponder.panHandlers}>
      {(movie.backdrop_url || movie.thumbnail_url) ? (
        <View style={styles.heroBg}>
          {movie.backdrop_url ? (
            // תמונה רוחבית אמיתית (TMDB backdrop, לא פוסטר) — שכבת cover
            // אחת ונקייה. זה בדיוק מה שהיה חסר וגרם למראה ה"מדבקה": פוסטר
            // צר שנדחס לתוך מסגרת רחבה (ראה ה-fallback למטה). ההסבר המלא
            // ב-add_movie_entry/TMDB_IMG_BACKDROP בשרת.
            <Image
              source={{uri: movie.backdrop_url}}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
            />
          ) : (
            <>
              {/* נפילה חזרה: תוכן ישן/בלי tmdb_id, עדיין רק עם פוסטר צר.
                  שתי שכבות של אותה תמונה, וזה מכוון.
                  המסגרת בגובה קבוע, ולכן contain לבדו מצייר תמונת פוסטר (צרה
                  וגבוהה) קטנה במרכז בעוד תמונה רוחבית ממלאת את הרוחב — כלומר
                  האריח נראה בגודל אחר לכל פריט בקרוסלה. השכבה המטושטשת ב-cover
                  ממלאת תמיד את המסגרת, וה-contain מעליה מציג את התמונה בשלמותה
                  בלי חיתוך. כך הגודל קבוע והתוכן עדיין שלם. */}
              {!IS_TV ? (
                // בטלפון המסגרת כמעט ביחס של פוסטר, ולכן הוא ממלא אותה בעצמו.
                <Image source={{uri: movie.thumbnail_url}}
                  style={StyleSheet.absoluteFill} resizeMode="cover" />
              ) : (<>
              <Image
                source={{uri: movie.thumbnail_url}}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
                blurRadius={14}
              />
              <Image
                source={{uri: movie.thumbnail_url}}
                style={StyleSheet.absoluteFill}
                resizeMode="contain"
              />
              </>)}
            </>
          )}
          <DarkGradient />
          <View style={styles.heroContent}>
            {!!movie.year && <Text style={styles.heroYear}>{movie.year}</Text>}
            <Text style={styles.heroTitle} numberOfLines={2}>{movie.series_name || movie.title}</Text>
            {!!movie.description && <Text style={styles.heroDesc} numberOfLines={2}>{movie.description}</Text>}
            <View style={styles.heroBtns}>
              <TvFocusable style={styles.heroBtnPlay} activeOpacity={0.8} onPress={() => onPlay(movie)}
                focusNow={takeFocus} hasFocus={IS_TV && !takeFocus} grabFocus={grabFocus} onFocusChange={topFocus}>
                <MetalFill />
                <PlayTri size={12} />
                <Text style={styles.heroBtnPlayText}>צפה</Text>
              </TvFocusable>
              <TvFocusable style={styles.heroBtnInfo} activeOpacity={0.8} onPress={() => onInfo(movie)}
                onFocusChange={topFocus}>
                <Text style={styles.heroBtnInfoText}>מידע נוסף</Text>
              </TvFocusable>
            </View>
          </View>
        </View>
      ) : (
        <View style={[styles.heroBg, {backgroundColor: '#111'}]}>
          <View style={styles.heroContent}>
            <Text style={styles.heroTitle}>{movie.series_name || movie.title}</Text>
            <View style={styles.heroBtns}>
              <TvFocusable style={styles.heroBtnPlay} activeOpacity={0.8} onPress={() => onPlay(movie)}
                focusNow={takeFocus} hasFocus={IS_TV && !takeFocus} grabFocus={grabFocus} onFocusChange={topFocus}>
                <MetalFill />
                <PlayTri size={12} />
                <Text style={styles.heroBtnPlayText}>צפה</Text>
              </TvFocusable>
            </View>
          </View>
        </View>
      )}
      {/* [NO_HERO_DOTS_ON_TV] בטלפון נוגעים בנקודה. בשלט כל אחת מהן הייתה
          תחנת focus בלי מסגרת — הסמן נעלם לשש לחיצות — והבאנר ממילא
          מתחלף לבדו. */}
      {!IS_TV && heroMovies.length > 1 && (
        <View style={styles.heroDots}>
          {heroMovies.map((_, i) => (
            <TouchableOpacity key={i} onPress={() => goToIndex(i)}
              hitSlop={{top: 10, bottom: 10, left: 6, right: 6}}>
              <View style={[styles.heroDot, i === index && styles.heroDotActive]} />
            </TouchableOpacity>
          ))}
        </View>
      )}
    </Animated.View>
    </View>
  );
});

// ── helpers ───────────────────────────────────────────────────────────────────

// קטגוריית הסדרה נקבעת לפי *רוב* הפרקים ולא לפי הפרק הראשון שנתקלים בו.
// בקטלוג יש 11 סדרות שבהן פרק בודד מסווג אחרת מכל השאר — למשל 149 פרקים
// של "דרגון בול לעברית" תחת "סדרות" ועוד 4 תחת "אנימה". כשהקטגוריה נלקחה
// מהפרק הראשון (סדר שרירותי), אותה סדרה הופיעה בשתי שורות שונות במסך
// הבית. עכשיו היא נוחתת בשורה אחת בלבד, זו של הרוב.
//
// זה מתקן את התצוגה, לא את הנתונים: הדרך לנקות באמת היא הכפתור «קבע
// קטגוריה לכל הסדרה» שבפאנל.
function buildSeriesMap(movies) {
  const counts = {};      // שם סדרה → {קטגוריה: מספר פרקים}
  const best = {};        // שם סדרה → פרק לדוגמה עם תמונה/תיאור
  movies.forEach(m => {
    const n = m.series_name;
    if (!n) return;
    if (m.category) {
      (counts[n] = counts[n] || {})[m.category] = (counts[n]?.[m.category] || 0) + 1;
    }
    // מעדיפים פרק שיש לו תמונה ותיאור — הראשון לא תמיד מחזיק אותם.
    const cur = best[n];
    const score = (m.thumbnail_url ? 2 : 0) + (m.description ? 1 : 0);
    const curScore = cur ? (cur.thumbnail_url ? 2 : 0) + (cur.description ? 1 : 0) : -1;
    if (score > curScore) best[n] = m;
  });

  const map = {};
  Object.keys(best).forEach(n => {
    const m = best[n];
    const c = counts[n] || {};
    const dominant = Object.keys(c).sort((a, b) => c[b] - c[a])[0] || m.category;
    map[n] = {
      id: 'series_' + n,
      isSeries: true,
      series_name: n,
      name: n,
      title: n,
      thumbnail_url: m.thumbnail_url,
      // כל הפרקים של אותה סדרה חולקים backdrop_url/cast/year — ה-meta
      // ברמת הסדרה נמשך פעם אחת ב-_series_tmdb (ראה השרת), לא לכל פרק.
      backdrop_url: m.backdrop_url,
      cast: m.cast,
      year: m.year,
      description: m.description,
      category: dominant,
      // ── [SERIES_KEEPS_ITS_SLUG] ──────────────────────────────────────
      // דוד השווה שני קישורים לאותה סדרה:
      //
      //     באתר        /TheFlowerGirl
      //     באפליקציה  /%D7%A0%D7%A2%D7%A8%D7%AA-%D7%94%D7%A4%D7%A8%D7%97%D7%99%D7%9D
      //
      // השני הוא ‎/נערת-הפרחים‎ מקודד. שניהם נפתחים, אבל השני
      // מכוער — והסיבה היא כאן. שורת הסדרה בקטלוג אינה פריט
      // אמיתי אלא פריט פסאודו שנבנה כאן מפרק לדוגמה, והוא העתיק
      // עשרה שדות ולא את ‎custom_slug‎. ‎shareUrlFor‎ מחפש אותו, לא מוצא,
      // ונופל לשם הסדרה בעברית — שהוא מה שרואים מקודד בכתובת.
      // האתר מחזיק את הרשומה המלאה, ולכן אצלו ה-slug קיים.
      custom_slug: m.custom_slug,
    };
  });
  return map;
}

// ── MovieCard ─────────────────────────────────────────────────────────────────

const MovieCard = memo(function MovieCard({item, onPress, hasTVPreferredFocus = false, grabFocus = 0, showProgress = false}) {
  // בטלוויזיה חובה שיהיה סימון ברור לאן ה-focus הגיע — אחרת נראה כאילו השלט
  // "לא עובד". הסימון הזה מצויר עכשיו כולו בצד הנייטיב, ב-TvFocusableView.
  //
  // מה שהיה כאן: useState + onFocusChange, כלומר רינדור מחדש של הכרטיס על
  // כל תזוזת חץ — ובעצם **שני** כרטיסים בכל לחיצה, זה שאיבד וזה שקיבל.
  // זה הרכיב שמצויר יותר מכל אחר באפליקציה, ובטלוויזיה חלשה זה בדיוק מה
  // שהצטבר עד ש"השלט לא הגיב". הפסק דין ויזואלית זהה, בלי שום JS בדרך.
  if (!item || typeof item !== 'object') return null;
  const isLive = !!item.is_live;
  const displayTitle = String(item.name || item.title || '');
  if (!displayTitle) return null;
  const epLabel = (!item.isSeries && item.series_name && item.episode_number)
    ? `עונה ${item.season_number || 1} · פרק ${item.episode_number}` : '';
  const borderColor = isLive ? colors.rimHi : colors.glassBorder;
  const borderWidth = isLive ? 1 : StyleSheet.hairlineWidth;
  // פס "המשך צפייה" (מהתמונות שדוד הביא). רק כשיש שני המספרים ממש —
  // אין פה ברירת מחדל ל-0%, כי קו אדום בקצה כל כרטיס שאין לו נתון
  // אמיתי הוא בדיוק סוג המצג-שווא שהמפרט אוסר ("אל תמציא נתון").
  // ── דירוג על הכרטיס ────────────────────────────────────────────────
  // דוד העביר בקשה: "שיהיה דירוג מבחוץ, 5.3 עם כוכב".
  //
  // הדירוג **נקרא מהנתון ולא מומצא**. השרת מושך meta מ-TMDB (ראה
  // ‎_series_tmdb‎), והשדה עשוי להגיע באחד משלושה שמות מקובלים; מי
  // שאין לו דירוג פשוט לא מקבל תג. כלומר ברגע שהשרת יתחיל לשלוח את
  // השדה, הוא יופיע מעצמו — בלי בנייה חדשה ובלי עדכון למשתמשים.
  const rawRate = item.vote_average != null ? item.vote_average
    : item.rating != null ? item.rating
    : item.imdb_rating;
  const rate = Number(rawRate);
  const rateTxt = Number.isFinite(rate) && rate > 0 ? rate.toFixed(1) : '';

  // סוג הפריט ושנה, בשורה אחת. שידור חי ופרק בודד כבר נושאים תווית
  // משלהם על התמונה, ולכן להם אין מה להוסיף כאן.
  const kind = isLive ? '' : item.isSeries ? 'סדרה' : epLabel ? '' : 'סרט';
  const metaTxt = [kind, item.year ? String(item.year) : '']
    .filter(Boolean).join('  ·  ');

  const dur = Number(item.duration) || 0;
  const pos = Number(item.position) || 0;
  const progressPct = (showProgress && dur > 0 && pos > 0)
    ? Math.max(2, Math.min(100, (pos / dur) * 100)) : null;
  return (
    // עומק: צל על עטיפה חיצונית, רדיוס+חיתוך על הפנימית. על אותה תצוגה
    // Android מחתך את צל ה-elevation אם overflow:hidden יושב על אותו
    // view — לכן שתי שכבות ולא אחת. בטלוויזיה elevation() מחזיר {} (ראה
    // theme/tokens), כך שהעטיפה כאן חסרת עלות — אפס שינוי להתנהגות
    // המכוונת שתועדה למעלה.
    <View style={[styles.cardShadow, isLive && styles.cardShadowLive, {width: CARD_W}]}>
      <TvFocusable
        style={styles.card}
        onPress={() => onPress(item)}
        hasFocus={hasTVPreferredFocus}
        grabFocus={grabFocus}>
        <View style={[styles.cardImg, {height: CARD_H, borderColor, borderWidth}]}>
          {item.thumbnail_url ? (
            // [tv_perf] ‎resizeMethod="resize"‎ — נמדד: הפוסטרים הם 500x750
            // ומוצגים ברוחב ~320px בטלוויזיה. בלי זה אנדרואיד מפענח את
            // המקור במלואו, כלומר 1.5MB של bitmap לכרטיס; עם זה הפענוח
            // עצמו יורד לגודל התצוגה — פחות מחצי. עם עשרות כרטיסים
            // מחוברים בו-זמנית זה ההבדל בין לחץ זיכרון לבין שקט.
            <Image source={{uri: item.thumbnail_url}} style={isLive ? styles.cardImgLive : styles.cardImgInner} resizeMode={isLive ? 'contain' : 'cover'} resizeMethod="resize" fadeDuration={200} />
          ) : (
            <View style={styles.noThumb}><Ico name={isLive ? 'live' : 'film'} size={34} color={colors.textMuted} /></View>
          )}
          {/* ── למה אין כאן יותר תג "סדרה" ────────────────────────────
              דוד: "שיהיה כתוב על כל אחד מהם סרט או סדרה רק למטה, לא גם
              על התמונה". התג על הפוסטר והשורה מתחתיו אמרו את אותו דבר
              פעמיים, והאחד מהם כיסה את התמונה.
              ‎LIVE‎ נשאר: הוא לא סוג הפריט אלא מצב — "זה משודר עכשיו" —
              והוא משנה מה קורה בלחיצה. */}
          {isLive && <View style={[styles.badge, styles.liveBadge]}><View style={styles.liveDot} /><Text style={styles.badgeText}>LIVE</Text></View>}
          {/* פרק בודד — בהורדות, בהמשך צפייה ובמועדפים. השם שלו הוא שם הסדרה,
              ולכן בלי השורה הזו עשרה פרקים שהורדו נראו כעשרה כרטיסים זהים.
              מונח על התמונה ולא מתחת לשם, כדי שגובה הכרטיס לא ישתנה והשורה
              לא תצא עקומה. */}
          {epLabel ? <View style={styles.epBadge}><Text style={styles.epBadgeText} numberOfLines={1}>{epLabel}</Text></View> : null}
          {progressPct != null && (
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, {width: `${progressPct}%`}]} />
            </View>
          )}
        </View>
        {/* ── גובה קבוע ──────────────────────────────────────────────
            שם בשורה אחת ושם בשתיים נתנו שני גבהים, ושורת ה-meta הופיעה
            רק לחלק מהפריטים. בשורה אופקית זה מתרגם לתזוזה אנכית של כל
            מה שמתחתיה בכל פעם שכרטיס גבוה נגלל פנימה. ראה CARD_TEXT_H. */}
        <View style={styles.cardText}>
          <Text style={styles.cardTitle} numberOfLines={2}>{displayTitle}</Text>
        {/* ── מה זה, וכמה זה טוב ──────────────────────────────────────
            הבקשה הייתה שיהיה רשום על כל פריט אם הוא סרט או סדרה, ושיהיה
            דירוג "מבחוץ". הניסיון הראשון היה תג על הפוסטר — וזה הפך כל
            כרטיס ברשת לכרטיס עם מדבקה, כלומר רעש שהעין מפסיקה לראות
            (דוד: "החיפוש נראה לי לא יפה"). שורה אחת קטנה מתחת לשם אומרת
            את אותו דבר בלי לגעת בתמונה, ויש בה מקום גם לשנה.
            הדירוג נקרא מהנתון ולא מומצא: בלי שדה — אין כוכב. */}
          <View style={styles.cardMetaRow}>
            {rateTxt ? <Text style={styles.cardRate}>{`★ ${rateTxt}`}</Text> : null}
            {metaTxt ? (
              <Text style={styles.cardMetaTxt} numberOfLines={1}>{metaTxt}</Text>
            ) : null}
          </View>
        </View>
      </TvFocusable>
    </View>
  );
});

// ── NetflixRow ────────────────────────────────────────────────────────────────

// הכותרת נקייה מסימנים; הערך עצמו (מפתח השורה והתרגום) לא משתנה.
const plainTitle = s => String(s || '').replace(/^[^0-9A-Za-z\u0590-\u05FF]+/, '');

const NetflixRow = memo(function NetflixRow({title, items, onPress, isLiveRow, showProgress = false, firstRow = false, grabFocus = 0}) {
  if (!items || items.length === 0) return null;
  // ── מתי מותר ליישר את התוכן ───────────────────────────────────────────
  //
  // ב-1.0.101 נוסף ל**כל** השורות ‎flexGrow: 1‎ עם ‎justifyContent:
  // 'flex-end'‎, כדי ש"המשך צפייה" (שורה קצרה) תפסיק לקפוץ. כתבתי שם
  // ש"בשורה מלאה לשניהם אין שום השפעה". זה היה לא נכון, ודוד ראה את
  // התוצאה: שורה עם כרטיס אחד והמון ריק מימינו.
  //
  // מה שקורה בשורה שגולשת מהמסך: המקום הפנוי הוא **שלילי**, ו-Yoga
  // מיישר לפי הסוף — כלומר דוחף את הכרטיסים הראשונים אל מחוץ למיכל.
  // הם נחתכים, ורוחב התוכן נשאר רוחב המסך, ולכן אי אפשר אפילו לגלול
  // אליהם. הרשימה נראית ריקה.
  //
  // לכן היישור מופעל רק כששורה שלמה באמת נכנסת למסך — בדיוק המקרה
  // שבשבילו הוא נכתב, והמקרה היחיד שבו יש מקום פנוי חיובי ליישר בתוכו.
  // בלי עמודת התפריט בחשבון, שורה של שישה נחשבה "נכנסת" כשלא נכנסה,
  // והכרטיס הראשון שלה נדחף אל מתחת לתפריט.
  const fits = items.length * CARD_STRIDE
    <= SW - 20 - (IS_TV ? TV_RAIL + OVERSCAN_X : 0);
  return (
    <View style={styles.rowWrap}>
      <View style={styles.rowHeader}>
        {isLiveRow && <View style={styles.liveIconWrap}><PulseDot size={9} /></View>}
        <Text style={styles.rowTitle}>{plainTitle(title)}</Text>
      </View>
      <RowList
        data={items}
        scrollEnabled={!fits}
        keyExtractor={item => String(item.id)}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={fits ? styles.rowListFit : styles.rowList}
        // ── למה הערכים שונים בטלוויזיה ──────────────────────────────────
        //
        // דווח: "הסמן לא רץ את כל הדרך בגלילה ימינה, מגיע רק למה שמופיע
        // על המסך". זה לא באג של הסימון אלא של מה שקיים: אנדרואיד מזיז
        // focus רק בין תצוגות **מחוברות**, ו-removeClippedSubviews מנתק
        // מהעץ הנייטיבי כל מה שמחוץ למסך. כשאין יעד מימין, ה-focus נשאר
        // במקום, ולכן גם הגלילה לא קורית — בטלוויזיה הגלילה נגררת אחרי
        // ה-focus, אין אצבע שתגרור אותה.
        //
        // בטלפון זה לא מזיק והחיסכון בזיכרון אמיתי, ולכן ההתנהגות שם לא
        // משתנה בכלל. בטלוויזיה מוותרים על הניתוק ומחזיקים חלון רחב יותר,
        // כך שתמיד יש כרטיס אחד לפחות מעבר לקצה שאפשר לעבור אליו — ומשם
        // ה-ScrollView גולל אליו והרשימה מרנדרת את הבא.
        //
        // ── ולמה הערכים חזרו למטה ────────────────────────────────────────
        //
        // הדבר שתיקן את הבאג הוא removeClippedSubviews בלבד. את החלון
        // הרחבתי "ליתר ביטחון", וזאת הייתה טעות שעלתה ביוקר: windowSize=11
        // הוא חמישה מסכים לכל צד, ועל מסך עם שש עמודות ועשר שורות זה מאות
        // כרטיסים מחוברים בבת אחת, כל אחד עם תמונה. מזה הגיע "אחרי העדכון
        // הכל נתקע".
        //
        // מה שבאמת דרוש ל-focus הוא יעד אחד מעבר לקצה. windowSize=3 נותן
        // מסך שלם לכל צד — יותר מדי ולא פחות מדי — וזה גם הערך שהיה כאן
        // לפני כל הסיפור.
        initialNumToRender={IS_TV ? 7 : 5}
        maxToRenderPerBatch={IS_TV ? 4 : 5}
        updateCellsBatchingPeriod={IS_TV ? 30 : 50}
        windowSize={3}
        removeClippedSubviews={!IS_TV}
        // כל הכרטיסים ברוחב זהה, ולכן אפשר לומר ל-FlatList איפה כל אחד
        // יושב במקום שימדוד. חוסך מדידה אסינכרונית בכל אצווה, וזה בדיוק
        // העומס שמתחרה עם מקשי השלט על אותו thread.
        // ‎CARD_STRIDE‎ ולא מספר שנכתב כאן ביד: זה חייב להיות אותו רוחב
        // שהכרטיס תופס בפועל, אחרת הסטייה מצטברת לכל אורך השורה.
        getItemLayout={(d, i) => ({length: CARD_STRIDE,
                                   offset: CARD_STRIDE * i, index: i})}
        renderItem={({item, index}) => (
          <MovieCard item={item} onPress={onPress}
            hasTVPreferredFocus={IS_TV && firstRow && index === 0}
            grabFocus={firstRow && index === 0 ? grabFocus : 0}
            showProgress={showProgress} />
        )}
      />
    </View>
  );
});

// ── main component ────────────────────────────────────────────────────────────

export default function HomeScreen({navigation, route}) {
  const [movies, setMovies] = useState([]);
  const [history, setHistory] = useState([]);
  // קבוצת מזהים ולא מערך: הלב על כל כרטיס נבדק בכל ציור, ו-Set נותן בדיקה
  // בזמן קבוע במקום סריקה של כל הרשימה לכל פריט.
  const [favIds, setFavIds] = useState(() => new Set());

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('הכל');
  const [detailItem, setDetailItem] = useState(null);
  const [liveChannel, setLiveChannel] = useState(null);   // דף הערוץ החי הפתוח
  // ── [TV_BACK_OPENS_CATEGORIES] ───────────────────────────────────────
  // ‎tvMenuOpen‎ = הסמן נמצא ברצועת הקטגוריות. ‎tvMenuGrab‎ = מונה; כל
  // העלאה שלו מושכת את ה-focus לרצועה. מונה ולא בוליאני כי הפעולה
  // חוזרת — ראה grabFocusNow בצד הנייטיב.
  const [tvMenuOpen, setTvMenuOpen] = useState(false);
  const [tvMenuGrab, setTvMenuGrab] = useState(0);
  // [PICK_GOES_TO_CONTENT] בחירת קטגוריה מעבירה את הסמן לכרטיס הראשון
  // שלה, והתפריט נסגר מעצמו. קודם הסמן נשאר בתפריט והיה צריך עוד לצאת.
  // המספר חי רק כל עוד התפריט פתוח: אחרת כל הרכבה מחדש של הכרטיס הראשון
  // בגלילה הייתה גונבת את הסמן.
  const [tvPick, setTvPick] = useState(0);
  const tvPickSeq = useRef(0);
  const tvListRef = useRef(null);
  const goToTvContent = useCallback(() => {
    // הרשת משותפת לכל הקטגוריות, ובלי זה הקטגוריה החדשה נפתחת באמצע.
    tvListRef.current?.scrollToOffset({offset: 0, animated: false});
    tvPickSeq.current += 1;
    setTvPick(tvPickSeq.current);
  }, []);
  const onTvMenuOpen = useCallback(o => {
    setTvMenuOpen(o);
    if (!o) setTvPick(0);
  }, []);
  // חיפוש בטלוויזיה: המרובע נעצר על העטיפה, ולחיצה מרכזית מרימה את החסימה
  // ומעבירה focus לתיבה — כך המקלדת נפתחת דרך RN, שאמין יותר מפתיחה ידנית.
  const searchRef = useRef(null);
  // שדה החיפוש של דף החיפוש בטלפון — ראה ההסבר ליד autoFocus שם.
  const phoneSearchRef = useRef(null);
  const [searchTyping, setSearchTyping] = useState(false);
  // דף חיפוש ייעודי לטלפון בלבד (ראה showSearchScreen למטה, ליד PhoneSearchScreen).
  // בטלוויזיה הסרגל העליון נשאר כפי שהיה.
  const [showSearchScreen, setShowSearchScreen] = useState(false);
  // עמוד הפרופיל (טלפון בלבד). ראה openAccount.
  const [showProfile, setShowProfile] = useState(false);
  // ‎closeSearchScreen‎ מוגדר הרבה אחרי openAccount בקובץ הזה; ref שומר
  // הפניה אליו בלי להזיז את אחד מהם ובלי להעתיק את גוף הסגירה פעמיים.
  const closeSearchScreenRef = useRef(null);
  // אותה סיבה בדיוק כמו closeSearchScreenRef, ראה שם: goPage מוגדר לפני
  // ה-return המוקדם (אחרת סדר ההוקים משתנה), אבל clearSearch מוגדר הרבה
  // אחריו. ‎const‎ במצב TDZ אינו "עדיין לא מוגדר" אלא **זריקה**, ומערך
  // התלויות נקרא בכל רינדור — ולכן ‎[..., clearSearch]‎ שם הפיל את מסך
  // הבית מיד עם העלייה. ref נקרא רק כשלוחצים, וזה אחרי שהכול אותחל.
  const clearSearchRef = useRef(null);
  // סינון "חיפוש חכם" בדף החיפוש הייעודי — ז'אנר ושנה, בנוסף לטקסט.
  // 'הכל'/'all' הם ברירת המחדל: בלי סינון, בדיוק כמו היום.
  const [searchFilterCat, setSearchFilterCat] = useState('הכל');
  const [searchFilterYear, setSearchFilterYear] = useState('all');
  useEffect(() => {
    if (searchTyping) {
      const t = setTimeout(() => searchRef.current?.focus(), 50);
      return () => clearTimeout(t);
    }
  }, [searchTyping]);
  const [user, setUser] = useState(null);

  // החלפת מועדף. מוגדר כאן ולא למעלה כי הוא תלוי ב-user, ובקובץ הזה user
  // מוגדר רק בשורה הזו — שימוש בו קודם היה נופל על TDZ.
  // עדכון אופטימי: הלב מתמלא מיד ומתבטל רק אם השרת נכשל. בלי זה הלב "נתקע"
  // עד שהרשת עונה, וזה מרגיש שבור בחיבור איטי.
  //
  // סרט עם גרסה מדובבת הוא כרטיס אחד, ולכן לב אחד: הסרה מורידה את כל מה
  // שנשמר מהזוג (מי ששמר פעם את המדובב), והוספה שומרת את המקור.
  const toggleFavorite = useCallback(async (item, pair) => {
    const uid = user?.id;
    if (!uid || !item?.id) return;
    const saved = favIdsOf(item, pair).filter(id => favIds.has(id));
    const had = saved.length > 0;
    const target = pair && !item.series_name ? pair.sub : item;
    const flip = (id, add) => setFavIds(prev => {
      const next = new Set(prev);
      if (add) next.add(id); else next.delete(id);
      return next;
    });
    await Promise.all((had ? saved : [String(target.id)]).map(async id => {
      flip(id, !had);
      const ok = had ? await removeFavorite(id, uid) : await addFavorite(target, uid);
      if (!ok) flip(id, had);      // החזרה למצב הקודם
    }));
  }, [favIds, user]);

  // הסרת פריט בודד מ"המשך צפייה"/היסטוריה. אותה תבנית כמו המועדפים:
  // מורידים מהמסך מיד, ואם השרת נכשל — מחזירים את הפריט ומודיעים, במקום
  // להעמיד פנים שנמחק. גם מנקים את ה-progress כדי שלא יישאר מיקום שמור
  // (best-effort; ההצלחה נקבעת לפי הסרה מההיסטוריה עצמה).
  const handleRemoveFromHistory = useCallback(async (item, after) => {
    const uid = user?.id;
    const id = item?.media_id != null ? String(item.media_id)
             : item?.id != null ? String(item.id) : '';
    if (!uid || !id) return;
    // ── שאלה לפני מחיקה ────────────────────────────────────────────────
    // "ניקוי היסטוריה" (הכול) כבר שאל, ופריט בודד לא שאל — דווקא הפעולה
    // שמגיעים אליה בטעות, מכפתור בחלון של סרט. עכשיו שתיהן שואלות, ושתיהן
    // אומרות במפורש שהתוכן נשאר בקטלוג.
    Alert.alert(
      'הסרה מהרשימה',
      `להסיר את "${item?.title || 'הפריט'}" מ"המשך צפייה" ומההיסטוריה?\n` +
      'התוכן עצמו יישאר בקטלוג ואפשר לצפות בו שוב.',
      [{text: 'ביטול', style: 'cancel'},
       {text: 'הסר', style: 'destructive', onPress: async () => {
          after && after();
          let prev;
          setHistory(cur => {
            prev = cur; return cur.filter(h => String(h.media_id) !== id);
          });
          removeProgress(id, uid);       // best-effort, לא חוסם
          const ok = await removeFromHistory(id, uid);
          if (!ok && prev) {
            setHistory(prev);            // החזרה למצב הקודם
            Alert.alert('ההסרה נכשלה', 'לא הצלחנו להסיר את הפריט. נסה שוב.');
          }
       }}]);
  }, [user]);

  const handleClearHistory = useCallback(() => {
    const uid = user?.id;
    if (!uid) return;
    Alert.alert('ניקוי היסטוריה',
      'להסיר את כל פריטי ההיסטוריה? התוכן עצמו יישאר בקטלוג.',
      [{text: 'ביטול', style: 'cancel'},
       {text: 'נקה', style: 'destructive', onPress: async () => {
          let prev;
          setHistory(cur => { prev = cur; return []; });
          const ok = await clearHistory(uid);
          if (!ok && prev) {
            setHistory(prev);
            Alert.alert('הניקוי נכשל', 'לא הצלחנו לנקות את ההיסטוריה. נסה שוב.');
          }
       }}]);
  }, [user]);
  const [showSignIn, setShowSignIn] = useState(false);
  const [showCatModal, setShowCatModal] = useState(false);
    // סימון focus לפקדי הסרגל העליון בטלוויזיה (בטלפון נשאר תמיד false)
  // ארבעת מצבי ה-focus של פקדי הסרגל הוסרו. הם ישבו ב-state של מסך הבית
  // כולו, ולכן כל תזוזת חץ אל כפתור בסרגל או ממנו רינדרה מחדש את **כל**
  // המסך — כל השורות, כל הכרטיסים. הטבעת הלבנה מצוירת עכשיו בנייטיב,
  // ב-TvFocusableView, ולכן אין למי לספר על זה.
  const [showDonation, setShowDonation] = useState(false);
  // אישור יציאה — בטלוויזיה בלבד. ראה את המטפל ב-hardwareBackPress.
  const [showExit, setShowExit] = useState(false);
  // ── המקלדת מסתירה את הסרגל התחתון ─────────────────────────────────
  // דווח: פותחים חיפוש, המקלדת עולה, והסרגל הצף נשאר תלוי מעליה
  // באמצע המסך. זה קורה כי הוא ממוקם מוחלט ב-bottom:56 — אנדרואיד
  // דוחף אותו מעל המקלדת, והוא נראה כמו רכיב שהשתחרר מהמקום שלו.
  //
  // אין לו תפקיד בזמן הקלדה ממילא: המשתמש בתוך פעולה אחת, ולא מנווט.
  // אותו נימוק חל על באנר הפרסומת שמתחתיו.
  const [keyboardUp, setKeyboardUp] = useState(false);
  useEffect(() => {
    // ב-Android ‎keyboardDidShow/Hide‎ הם האירועים שנורים בפועל;
    // ‎keyboardWillShow‎ קיים ב-iOS בלבד ולא היה נורה כאן כלל.
    const a = Keyboard.addListener('keyboardDidShow', () => setKeyboardUp(true));
    const b = Keyboard.addListener('keyboardDidHide', () => setKeyboardUp(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  // סיבת כשל האימות, אם יש. נבדק רק כשהקטלוג ריק, כדי לא להריץ כלום
  // בשגרה.
  const [zvFail, setZvFail] = useState('');
  const donationCallback = useRef(null);
  const [showSupport, setShowSupport] = useState(false);
  // עמוד התמיכה בטלפון. קודם זה היה מסך בערימת הניווט, והוא נפתח מעל
  // הכול — כלומר הסרגל התחתון נעלם, והתמיכה הייתה הלשונית היחידה שבה
  // פתאום אין ניווט. עכשיו הוא עמוד, בדיוק כמו הפרופיל.
  const [showSupportPage, setShowSupportPage] = useState(false);
  const searchAnim = useRef(new Animated.Value(0)).current;
  const [downloads, setDownloads] = useState([]);
  const [downloadingId, setDownloadingId] = useState(null);
  const [downloadProgress, setDownloadProgress] = useState(null);
  const [preparingPlaybackId, setPreparingPlaybackId] = useState(null);

  const startSignIn = useCallback(async () => {
    try {
      await GoogleSignin.hasPlayServices();
      const result = await GoogleSignin.signIn();
      // v11: { type: 'success', data: { user, idToken } } | { type: 'cancelled' }
      if (!result) return;
      if (result.type === 'cancelled') return;
      // Flatten both v10 and v11 shapes
      const u = result?.data?.user ?? result?.user ?? result;
      if (!u?.email) {
        Alert.alert('Google Sign-In', `תוצאה לא צפויה:\n${JSON.stringify(result).slice(0, 200)}`);
        return;
      }
      const info = {
        id: String(u.id || u.userId || ''),
        name: u.name || u.displayName || '',
        email: u.email || '',
        given_name: u.givenName || u.familyName || '',
        picture: u.photo || u.photoUrl || '',
      };
      setUser(info);
      // מדווחים ל-App כדי שבדיקת החסימה תרוץ מיד. בלי זה מי שנחסם היה
      // נכנס לחשבון וממשיך לצפות עד ההפעלה הבאה.
      setCurrentEmail(info.email);
      // ה-sub של גוגל הוא המזהה המשותף עם האתר. בלעדיו מסכים שקוראים
      // ל-getUserId() היו שומרים תחת מזהה מקומי אחר — ראה api/userStore.
      setGoogleSub(info.id);
      setShowSignIn(false);
      await AsyncStorage.setItem(USER_KEY, JSON.stringify(info)).catch(() => {});
      await AsyncStorage.setItem(SEEN_LOGIN_KEY, '1').catch(() => {});
    } catch (e) {
      const msg = signInMessage(e);
      if (msg) Alert.alert('הכניסה לא הצליחה', msg);
    }
  }, []);

  // Load saved user; auto-show sign-in for first-time users
  useEffect(() => {
    Promise.all([
      AsyncStorage.getItem(USER_KEY),
      AsyncStorage.getItem(SEEN_LOGIN_KEY),
    ]).then(([saved, seen]) => {
      if (saved) {
        const info = JSON.parse(saved);
        setUser(info);
        setCurrentEmail(info?.email || null);
        setGoogleSub(info?.id || null);
        return;
      }
      if (!seen) setShowSignIn(true);
    }).catch(() => { setShowSignIn(true); });
  }, []);

  const signOut = useCallback(async () => {
    setUser(null);
    setCurrentEmail(null);
    setGoogleSub(null);
    setHistory([]);
    await AsyncStorage.removeItem(USER_KEY).catch(() => {});
    try { await GoogleSignin.signOut(); } catch {}
  }, []);


  // ── Data loading ──
  // טעינה דו-שלבית: קודם fetchMoviesFast() מביא רק את 800 החדשים (payload קטן,
  // ציור מיידי), המשתמש רואה תוכן מיד; ואז ברקע fetchMovies() משלים את כל
  // הקטלוג. אם כבר יש cache חם — הולכים ישר למלא בלי הבהוב.
  const _hydratedRef = useRef(false);

  // ── למה פעם נטען חלק מהקטלוג ופעם כולו  [FULL_CATALOG_RETRIES] ──
  //
  // דוד: "פעם אחת רק חלק מהקטלוג נטען ופעם אחת כולו".
  //
  // זה בדיוק מה שקורה כששלב 2 נכשל. שלב 1 מביא 800 פריטים
  // ומצייר אותם מיד; שלב 2 מוריד כ-18MB של קטלוג מלא. אם ההורדה
  // הזו נפלת באמצע — רשת שנופלת, מעבר בין סלולר ל-Wi-Fi, שרת
  // איטי — ‎fetchMovies‎ מחזירה רשימה ריקה, התנאי כאן שומר על 800
  // הפריטים שכבר מוצגים (נכון — עדיף ממסך ריק) — **וזה הסוף**.
  //
  // למה זה נשאר כך: ‎syncIfChanged‎, שרץ כל דקה, שואלת את ‎isCatalogStale‎,
  // והיא מחזירה ‎false‎ כשאין גרסה שמורה — ואחרי כשל אין גרסה
  // שמורה. כלומר הדבר היחיד שתיקן קטלוג חלקי היה יציאה מהאפליקציה
  // וחזרה אליה. מי שנשאר במסך ראה קטלוג חלקי בלי גבול.
  //
  // עכשיו שלב 2 מנסה שוב בעצמו, והסקר של כל דקה משלים את מה
  // שחסר כל עוד לא הושלם. שתי נסיונות בלבד בכל סבב, כדי שלא
  // להוריד 18MB שוב ושוב על חבילת גלישה; כשאין רשת בכלל הבקשה
  // נכשלת מיד ולא עולה כלום.
  const FULL_TRIES = 2;
  const FULL_RETRY_MS = 5000;
  const fullTimer = useRef(null);
  const hydratingRef = useRef(false);

  const hydrateFull = useCallback(async () => {
    if (hydratingRef.current) return;      // כבר בדרך — אין טעם בשתיים
    hydratingRef.current = true;
    try {
      for (let i = 0; i < FULL_TRIES; i++) {
        const full = await fetchMovies();
        if (full && full.length) {
          setMovies(full);
          _hydratedRef.current = true;
          return;
        }
        if (i + 1 >= FULL_TRIES) return;
        await new Promise(r => {
          fullTimer.current = setTimeout(r, FULL_RETRY_MS * (i + 1));
        });
      }
    } catch {} finally { hydratingRef.current = false; }
  }, []);                                  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => {
    if (fullTimer.current) clearTimeout(fullTimer.current);
  }, []);

  const load = useCallback(async (refresh = false, loggedInUser = null) => {
    if (refresh) { clearCache(); _hydratedRef.current = false; setRefreshing(true); }
    const histP = loggedInUser ? fetchHistory(loggedInUser.id) : Promise.resolve([]);
    const favP = loggedInUser ? fetchFavoriteIds(loggedInUser.id)
                              : Promise.resolve(new Set());
    try {
      if (!_hydratedRef.current) {
        // שלב 1 — ציור מהיר
        const fast = await fetchMoviesFast();
        if (fast && fast.length) setMovies(fast);
        setLoading(false);
        // שלב 2 — קטלוג מלא ברקע, עם נסיון חוזר אם הוא נכשל
        hydrateFull();
      } else {
        const full = await fetchMovies();
        if (full && full.length) setMovies(full);
      }
      const hist = await histP;
      setHistory(hist);
      setFavIds(await favP);
    } catch {}
    setLoading(false);
    setRefreshing(false);
  }, []);

  // ‎user‎ הוא אובייקט, ומזהה האובייקט משתנה בכל קריאה מהאחסון — ולכן תלות
  // בו גררה טעינה נוספת של הקטלוג בכל פעם שהמשתמש נטען מחדש, גם כשמדובר
  // באותו אדם בדיוק. התלות היא במזהה עצמו, שהוא מחרוזת.
  const uid = user?.id || null;
  useEffect(() => { load(false, user); }, [load, uid]);   // eslint-disable-line react-hooks/exhaustive-deps

  // The app process often stays alive in the background for a long time on
  // Android, and nothing was refetching movies.json in that case - once
  // loaded, new content (like a newly-added live channel) would never show
  // up until the user happened to pull-to-refresh or force-kill the app.
  // fetchMovies() already has its own 5-minute in-memory cache, so calling
  // load() here on every foreground return is cheap when data isn't stale
  // and just refreshes it in the background when it is.
  //
  // אבל שתי הדרכים האלה מגיבות רק לחזרה מהרקע. מחיקה בפאנל בזמן שהאפליקציה
  // *פתוחה על המסך* לא הגיעה לצופה בכלל — לא "בדיליי", אלא בלי גבול, כי אין
  // שום דבר שמושך מחדש. וגם בחזרה מהרקע, מטמון של חמש דקות עוד יכול להחזיר
  // את הרשימה הישנה.
  //
  // לכן: שואלים את מונה גרסת התוכן (~25 בתים) — בחזרה מהרקע וגם כל דקה בזמן
  // שהמסך פתוח — ומושכים קטלוג מחדש רק כשהמספר זז. אם הנקודה עוד לא קיימת
  // בשרת, isCatalogStale מחזירה false וההתנהגות זהה לקודם.
  // בכוונה לא load(true): הוא מאפס את _hydratedRef ולכן חוזר למסלול הדו-שלבי,
  // שמציב קודם 800 פריטים בלבד — כלומר הרשימה מתכווצת מול העיניים של מי
  // שגולל כרגע — וגם מדליק את חיווי הריענון בלי שביקשו. כאן מחליפים את
  // הקטלוג במקום, בלי הבהוב.
  const syncIfChanged = useCallback(async () => {
    try {
      if (!(await isCatalogStale())) return;
      clearCache();
      const full = await fetchMovies();
      if (full && full.length) setMovies(full);
    } catch {}
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') { load(false, user); syncIfChanged(); }
    });
    return () => sub.remove();
  }, [load, uid, syncIfChanged]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const id = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      // קטלוג חלקי: שלב 2 עדיין לא הצליח, ולכן גם אין גרסת
      // תוכן שמורה — ‎syncIfChanged‎ לא יכולה לתקן את זה בעצמה
      // (ראה ‎[FULL_CATALOG_RETRIES]‎). משלימים קודם את מה שחסר.
      if (!_hydratedRef.current) { hydrateFull(); return; }
      syncIfChanged();
    }, CATALOG_POLL_MS);
    return () => clearInterval(id);
  }, [syncIfChanged, hydrateFull]);

  // רק כשאין תוכן: אומרים למה. במצב תקין זה לא רץ.
  //
  // קודם נבדק כאן רק האימות, ולכן כשהסשן היה תקין והמשיכה עצמה נכשלה
  // המסך נשאר ריק בלי מילה — וזה בדיוק המצב שדווח. שתי הסיבות נבדקות
  // עכשיו, לפי הסדר: קודם אימות, ואם הוא תקין — הכשל האחרון של המשיכה.
  useEffect(() => {
    if (movies.length > 0) { setZvFail(''); return; }
    const net = () => {
      const e = lastLoadError();
      setZvFail(e ? `לא הצלחנו למשוך את הקטלוג\n(${e})` : '');
    };
    const mod = NativeModules.ZvAuth?.status;
    if (!mod) { net(); return; }
    mod().then(st => {
      if (!st || st.hasSession) { net(); return; }
      const why = st.blocked ? 'הגישה נחסמה'
        : (st.lastError || 'לא הצלחנו לאמת את האפליקציה מול השרת');
      setZvFail(`${why}\n(${st.keyMode || '?'} · Integrity: ${st.integrity || '—'})`);
    }).catch(net);
  }, [movies.length]);

  const refreshDownloads = useCallback(() => {
    getDownloads().then(setDownloads).catch(() => {});
  }, []);
  useEffect(() => {
    // מנקה הורדות מדורות קודמים (XOR ישן, או וידאו שנשמר גלוי) לפני
    // שמציגים את הרשימה, כדי שלא יוצג "הורד" על קובץ שאי אפשר לנגן
    // ושאין סיבה שיישאר על המכשיר. ראה purgeLegacyDownloads.
    // ובאותה הזדמנות: הורדה שהשירות סיים בזמן שהאפליקציה הייתה סגורה
    // מחכה כקובץ ‎.done.json‎ ליד הווידאו המוצפן, ונכנסת לרשימה כאן.
    purgeLegacyDownloads()
      .catch(() => {})
      .then(() => finalizePendingDownloads().catch(() => {}))
      .then(refreshDownloads);
  }, [refreshDownloads]);

  // ── הורדה שרצה בשירות ברקע ─────────────────────────────────────────────
  //
  // ההורדה עצמה חיה בשירות חזית נייטיבי, לא כאן, ולכן היא ממשיכה כשיוצאים
  // מהאפליקציה — וגם כשהמערכת הורגת את התהליך. מה שהיה חסר הוא שהמסך
  // יזהה הורדה שכבר רצה כשחוזרים אליו, במקום להציג כפתור "הורדה" כאילו
  // כלום לא קורה (וזו בדיוק הסיבה שההורדה *נראתה* מתבטלת ביציאה).
  useEffect(() => {
    if (!bgDownloads) return undefined;
    const sub = bgDownloads.addListener(BG_EVENT, st => {
      if (!st || st.phase === 'idle') {
        setDownloadingId(null);
        setDownloadProgress(null);
        finalizePendingDownloads().catch(() => {}).then(refreshDownloads);
        return;
      }
      setDownloadingId(String(st.id));
      setDownloadProgress(bgProgress(st));
    });
    bgStatus().then(st => {
      if (!st || !st.id || st.phase === 'idle') return;
      setDownloadingId(String(st.id));
      setDownloadProgress(bgProgress(st));
    }).catch(() => {});
    return () => sub.remove();
  }, [refreshDownloads]);
  const downloadedIds = useMemo(() => new Set(downloads.map(d => d.id)), [downloads]);

  // חזרה מהנגן: לסרט בודד סוגרים את חלון הפרטים (אין לאן לחזור, וההשארה
  // גורמת להבהוב). לסדרה *משאירים אותו פתוח* — הצופה סיים פרק ורוצה לבחור
  // את הבא, וסגירה זרקה אותו למסך הבית ואילצה אותו לחפש את הסדרה מחדש.
  useEffect(() => {
    const unsub = navigation.addListener('focus', () => {
      setDetailItem(cur => (cur && cur.series_name ? cur : null));
      syncIfChanged();
    });
    return unsub;
  }, [navigation, syncIfChanged]);

  // [DUB_PAIRS] ‎shown‎ היא הרשימה לתצוגה (כרטיס אחד לזוג), ו-‎movies‎ נשארת
  // המלאה: היסטוריה, קישורים, פרקים וניגון מחפשים לפי מזהה, וגרסה מדובבת
  // שהוסתרה מהרשת חייבת להימצא שם.
  const {movies: shown, pairOf} = useMemo(() => buildCatalog(movies), [movies]);
  const seriesMap = useMemo(() => buildSeriesMap(movies), [movies]);

  const liveChannels = useMemo(() => movies.filter(m => m.is_live), [movies]);

  const allCategories = useMemo(() => {
    const cats = [...new Set(shown.filter(m => !m.is_live).map(m => m.category).filter(Boolean))];
    const tabs = ['הכל'];
    if (liveChannels.length > 0) tabs.push('שידורים חיים');
    tabs.push(...cats);
    tabs.push(DOWNLOADS_CATEGORY);
    tabs.push('מועדפים');
    tabs.push('היסטוריה');
    return tabs;
  }, [shown, liveChannels]);

  // נרמול חיפוש — זהה לזה שבאתר. חיפוש תת-מחרוזת פשוט על הכותרת בלבד החמיץ
  // כמעט הכל: ניקוד, גרשיים, שם באנגלית, וכל חיפוש של יותר ממילה אחת שלא
  // מופיעה כרצף מדויק ("דרגון סופר" לא מצא "דרגון בול סופר").
  const norm = s => (s == null ? '' : String(s)).toLowerCase()
    .replace(/[\u0591-\u05C7]/g, '')                        // ניקוד עברי
    .replace(/["'`\u05F3\u05F4\u2018\u2019\u201C\u201D]/g, '')  // גרשיים
    .replace(/\s+/g, ' ').trim();
  // החיפוש רץ על השאילתה המושהית ולא על כל הקשה. בלי זה כל אות גררה סינון
  // של כל הקטלוג (כ-11,700 פריטים) על ה-thread של ה-JS, וההקלדה נתקעה.
  const [query, setQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQuery(search), 180);
    return () => clearTimeout(t);
  }, [search]);

  // מפתח חיפוש מנורמל, פעם אחת לכל קטלוג. קודם norm() רץ מחדש על ארבעה
  // שדות של כל פריט בכל הקשה — כלומר מיליוני פעולות regex לכל אות.
  const searchHay = useMemo(() => {
    const map = new Map();
    shown.forEach(m => {
      if (m && m.id != null) {
        // ‎_dub‎: שם הגרסה המדובבת, כדי ש"מדובב" ימצא את הכרטיס המאוחד.
        map.set(m.id, norm([m.title, m.name, m.series_name, m.en_title, m.original_title, m._dub]
          .filter(Boolean).join(' ')));
      }
    });
    return map;
  }, [shown]);

  const qTokens = useMemo(
    () => norm(query).split(' ').filter(Boolean), [query]);

  const matchItem = useCallback(m => {
    if (!qTokens.length) return true;
    if (!m) return false;
    const hay = searchHay.get(m.id)
      ?? norm([m.title, m.name, m.series_name, m.en_title, m.original_title, m._dub]
        .filter(Boolean).join(' '));
    return qTokens.every(t => hay.includes(t));      // כל מילה, בכל סדר
  }, [qTokens, searchHay]);

  const getItemsForCategory = useCallback(cat => {
    if (cat === 'שידורים חיים') {
      if (!Array.isArray(liveChannels)) return [];
      return liveChannels
        .filter(ch => {
          if (!ch) return false;
          return matchItem(ch);
        });
    }
    if (cat === 'מועדפים') {
      return favouriteItems(movies, shown, pairOf, favIds);
    }
    if (cat === 'היסטוריה') {
      if (!Array.isArray(history) || !Array.isArray(movies)) return [];
      return history.map(h => h && movies.find(m => m && m.id === h.media_id)).filter(Boolean);
    }
    if (cat === DOWNLOADS_CATEGORY) {
      if (!Array.isArray(downloads)) return [];
      return downloads.map(d => {
        try {
          return d ? downloadEntryToMovie(d) : null;
        } catch {
          return null;
        }
      }).filter(Boolean);
    }
    const seen = {};
    const result = [];
    // שידורים חיים יושבים ברשימה נפרדת, והלולאה למטה מדלגת עליהם (m.is_live).
    // לכן חיפוש בקטגוריית "הכל" לא החזיר אף ערוץ — הם היו מגיעים רק כשבוחרים
    // במפורש את קטגוריית השידורים החיים. בחיפוש מצרפים אותם לתוצאות.
    if (cat === 'הכל' && qTokens.length && Array.isArray(liveChannels)) {
      liveChannels.forEach(ch => {
        if (ch && matchItem(ch)) result.push({...ch, is_live: true});
      });
    }
    shown.forEach(m => {
      if (!m || m.is_live) return;
      const title = m.title || '';
      const seriesName = m.series_name || '';
      const hit = matchItem(m);
      // הקטגוריה שנבדקת לפרק היא זו של *הסדרה* (קטגוריית הרוב) ולא של הפרק
      // עצמו. בלי זה פרק בודד שסווג אחרת גורר את כל הסדרה לשורה נוספת —
      // וזה בדיוק מה שהופיע במסך הבית: אותה סדרה גם ב"סדרות" וגם ב"אנימה".
      const effCat = seriesName && seriesMap && seriesMap[seriesName]
        ? seriesMap[seriesName].category : m.category;
      if (!hit || (cat !== 'הכל' && effCat !== cat)) return;
      if (seriesName) {
        if (!seen[seriesName] && seriesMap && seriesMap[seriesName]) {
          seen[seriesName] = true;
          const seriesItem = seriesMap[seriesName];
          if (seriesItem && seriesItem.id && seriesItem.name) {
            result.push({...seriesItem});
          }
        }
      } else {
        if (m.id && m.title) {
          result.push({...m, isSeries: false});
        }
      }
    });
    return result;
  }, [movies, shown, pairOf, liveChannels, history, favIds, seriesMap, matchItem, qTokens, downloads]);

  const netflixRows = useMemo(() => {
    // בזמן חיפוש המסך מציג רשת תוצאות, לא את השורות האלה. בלי היציאה
    // המוקדמת הן חושבו מחדש בכל הקשה — עשרות קטגוריות × כל הקטלוג — בלי
    // שאף אחד רואה אותן.
    if (qTokens.length) return [];
    const rows = [];
    // /api/history כבר מצרף position/duration לכל שורה (ראה fix_history_resume
    // בשרת) — אבל movies.find מחזיר את פריט ה**קטלוג** הנקי, בלי השדות האלה.
    // בלעדי המיזוג כאן פס ההתקדמות תמיד null, כי שום מקום אחר לא מחזיק את
    // שני המספרים יחד. עותק חדש ולא מוטציה על movies[i] — אותו פריט קטלוג
    // מוצג גם בשורות אחרות (למשל "הכל"), בלי פס התקדמות שם.
    const histItems = history.map(h => {
      const m = movies.find(x => x.id === h.media_id);
      return m ? {...m, position: h.position, duration: h.duration} : null;
    }).filter(Boolean);
    // ── "המשך צפייה" ראשון ────────────────────────────────────────────
    // מחקר על אפליקציות סטרימינג מצביע על גלילה מיותרת כדי למצוא את
    // השורה הזו כאחת התסכולים הנפוצים. היא הייתה שנייה, אחרי השידורים
    // החיים — כלומר מי שפתח את האפליקציה כדי להמשיך פרק נדרש לעבור את
    // הבאנר הראשי **ועוד** שורה שלמה.
    // זו הכוונה הנפוצה ביותר בפתיחת האפליקציה, ולכן היא ראשונה.
    if (histItems.length > 0)
      rows.push({title: t('home.continueWatching'), items: histItems, showProgress: true});
    if (liveChannels.length > 0)
      rows.push({title: t('common.live'), isLiveRow: true, items: liveChannels});
    const favItems = favouriteItems(movies, shown, pairOf, favIds);
    if (favItems.length > 0) rows.push({title: t('home.myFavorites'), items: favItems});
    allCategories
      .filter(c => c !== 'הכל' && c !== 'שידורים חיים' && c !== 'היסטוריה'
                && c !== 'מועדפים' && c !== DOWNLOADS_CATEGORY)
      .forEach(cat => {
        const items = getItemsForCategory(cat);
        // הכותרת מתורגמת לתצוגה; cat עצמו נשאר בעברית כי הוא גם המפתח
        // שלפיו מסננים.
        if (items.length > 0) rows.push({title: catName(cat), items});
      });
    return rows;
  }, [liveChannels, history, movies, shown, pairOf, favIds, allCategories, getItemsForCategory, qTokens]);

  // ── שידורים חיים: שורה לכל ז'אנר, כמו באתר ────────────────────────────
  // עד עכשיו כל 103 הערוצים נשפכו לרשת אחת ארוכה, ולמצוא בה ערוץ מסוים היה
  // גלילה עיוורת. אין שדה ז'אנר בנתונים, אז הוא נגזר מהשם (ראה
  // utils/liveGenres.js — אותם כללים בדיוק שבאתר).
  //
  // getItemsForCategory ולא liveChannels הגולמי: הוא כבר מסנן לפי החיפוש,
  // ולכן הקלדה בתיבה מצמצמת גם כאן, שורה-שורה, במקום להראות הכל.
  const liveGenreRows = useMemo(() => {
    if (category !== 'שידורים חיים') return [];
    return groupLiveByGenre(getItemsForCategory('שידורים חיים'))
      // g.title הוא גם מפתח הקיבוץ — מתרגמים רק לתצוגה.
      .map(g => ({title: genreName(g.title), items: g.items, isLiveRow: true}));
  }, [category, getItemsForCategory]);

  // כפתור "חזור" בשלט. בלי זה כל לחיצה הגיעה ישר לניווט, ומכיוון שמסך הבית
  // הוא השורש — האפליקציה נסגרה ("הוא מנתק אותי מהאפליקציה"). חלון פרטי הסרט
  // הוא View רגיל ולא Modal, ולכן הוא גם לא נסגר מעצמו. כאן סוגרים שכבה אחת
  // בכל לחיצה, ורק כשאין מה לסגור נותנים לאנדרואיד לצאת כרגיל.
  // המאזין הזה רשום כל עוד מסך הבית *מותקן*, לא רק כשהוא מוצג — ומסך הבית
  // נשאר מותקן מתחת לנגן ולמסך הסדרה. לכן לחיצה על "חזור" בתוך פרק הגיעה
  // לכאן, לא מצאה שכבה לסגור, והציגה את שאלת היציאה מהאפליקציה במקום לחזור
  // אחורה; הלחיצה הבאה רק סגרה את השאלה, ומכאן ההרגשה ש"לא מגיב". כשהמסך
  // אינו במוקד מחזירים false, וההחלטה עוברת לניווט שיודע לחזור אחורה.
  const isFocused = useIsFocused();
  useEffect(() => {
    const onBack = () => {
      if (!isFocused) return false;
      if (showExit) { setShowExit(false); return true; }
      if (liveChannel) { setLiveChannel(null); return true; }
      if (showDonation) { setShowDonation(false); donationCallback.current = null; return true; }
      if (detailItem) { setDetailItem(null); return true; }
      // דף החיפוש הייעודי (טלפון בלבד) הוא View רגיל ולא Modal — בכוונה,
      // כדי שלא ייווצר שוב Modal-בתוך-Modal כשפותחים פריט מתוך תוצאות
      // החיפוש (ראה ההסבר ליד seasonPickerWrap). בלי שורה זו "אחורה" היה
      // מדלג ישר על הדף הזה אל ניקוי החיפוש/שינוי הקטגוריה.
      if (showSearchScreen) {
        setShowSearchScreen(false); clearSearch();
        setSearchFilterCat('הכל'); setSearchFilterYear('all');
        return true;
      }
      // הפרופיל הוא עמוד ולא חלון, ולכן "אחורה" מחזיר ממנו הביתה —
      // בדיוק כמו שהיה קורה אילו הוא היה מסך בערימת הניווט.
      if (showProfile) { setShowProfile(false); return true; }
      // אותו היגיון בדיוק: עמוד ולא חלון, ולכן "אחורה" מחזיר הביתה.
      if (showSupportPage) { setShowSupportPage(false); return true; }
      if (showCatModal) { setShowCatModal(false); return true; }
      if (showSupport) { setShowSupport(false); return true; }
      // [tv_keyboard] יציאה ממצב הקלדה קודמת לניקוי החיפוש.
      // זהו הצעד שמחליף את ה-onBlur שהיה מכבה את מצב ההקלדה מעצמו (ראה
      // ההסבר ליד searchTyping): כל עוד המקלדת פתוחה, "אחורה" סוגר אותה,
      // ורק לחיצה נוספת מנקה את מה שהוקלד.
      if (searchTyping) { setSearchTyping(false); return true; }
      if (search) { clearSearch(); return true; }
      // ── [TV_BACK_OPENS_CATEGORIES] אחורה = תפריט הקטגוריות ───────────
      //
      // זו הדרך להגיע לקטגוריות מאמצע שורה ארוכה. מתחילת השורה מספיק חץ
      // שמאלה ([TV_MENU_ON_THE_LEFT]), אבל מהכרטיס העשירי היעד
      // הקרוב שמאלה הוא תמיד הכרטיס הקודם ולא התפריט (ההסבר המלא
      // ב-TvSidebar). "אחורה" קיים על כל שלט וזו הדרך המקובלת בכל
      // אפליקציית טלוויזיה.
      //
      // מה שירד כאן בטלוויזיה הוא איפוס הקטגוריה ל"הכל". הוא לא נעלם —
      // "הכל" הוא הפריט הראשון בתפריט שנפתח עכשיו, כלומר לחיצה אחת
      // משם — ובמקומו יש עכשיו תפריט שרואים בו איפה עומדים. איפוס שקט
      // של הקטגוריה הוא ממילא לא מה שמצפים מ"אחורה".
      //
      // כשהסמן כבר ברצועה, "אחורה" הוא שאלת היציאה כמו קודם: אחרת
      // הלחיצה השנייה לא עושה כלום ונראית כמו שלט תקוע. אנדרואיד סוגר
      // את האפליקציה בלחיצה אחת בלי אזהרה, ולכן שואלים קודם.
      if (IS_TV) {
        if (!tvMenuOpen) { setTvMenuGrab(v => v + 1); return true; }
        setShowExit(true);
        return true;
      }
      if (category !== 'הכל') { setCategory('הכל'); return true; }
      // אין יותר מה לסגור — בטלפון זו התנהגות ה"אחורה" הרגילה שמשתמשים
      // מצפים לה, ולכן מחזירים את ההחלטה לאנדרואיד.
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
    return () => sub.remove();
  }, [isFocused, showDonation, detailItem, liveChannel, showCatModal, showSupport, search, searchTyping, category, showExit, showSearchScreen, showProfile, showSupportPage, tvMenuOpen]);

  // יציב, כי FreeBar עטוף ב-memo: פונקציה חדשה בכל רינדור הייתה מבטלת
  // את ה-memo ומצייר את הסרגל מחדש בכל לחיצה ובכל שינוי חיפוש.
  // ── "פרופיל" הוא עמוד, לא תפריט ───────────────────────────────────
  // תפריט קופץ הוא לבחירת פעולה מהירה, לא למקום שבו מנהלים חשבון.
  // כמסך הוא נכנס להיסטוריית הניווט ("אחורה" עובד כצפוי), יש בו מקום
  // לנשום, ואפשר להוסיף לו דברים בלי שייגמר הגובה.
  // בטלפון: עמוד בתוך מסך הבית, כדי שסרגל הניווט התחתון יישאר מוצג
  // ושלא יידרש ✕ כדי לצאת — פרופיל הוא לשונית, לא חלון שנפתח מעל.
  // בטלוויזיה: מסך מלא כמקודם, כי שם אין סרגל תחתון בכלל.
  const openAccount = useCallback(() => {
    if (IS_TV) {
      navigation.navigate('Account', {
        user, historyCount: history.length, discordUrl: DISCORD_URL,
      });
      return;
    }
    closeSearchScreenRef.current?.();
    setShowProfile(true);
  }, [navigation, user, history.length]);

  // ── תמיכה: עמוד בטלפון, חלונית בטלוויזיה ──────────────────────────
  //
  // בטלפון זה עמוד מלא (screens/SupportScreen) — שם יש ביקורות, דירוג
  // ודיווח תקלה, ושלושת אלה לא נכנסים לחלונית שעולה מלמטה.
  //
  // בטלוויזיה החלונית נשארת כפי שהיא. שם אין מקלדת אמיתית, הניווט
  // בחצים, והחומרה חלשה — והחלפת מה שעובד שם במסך חדש עם שלוש לשוניות
  // ושני שדות טקסט היא סיכון בלי תמורה. אותו יעד בשרת בשני המקרים.
  const openSupport = useCallback(() => {
    // בטלוויזיה נשארת החלונית: אין שם מקלדת אמיתית, הניווט בחצים,
    // והחלפת מסך שלם על קופסה חלשה היא בדיוק מה שמייצר מסך שחור.
    if (IS_TV) { setShowSupport(true); return; }
    closeSearchScreenRef.current?.();
    setShowProfile(false);
    setShowSupportPage(true);
  }, []);

  const showDonationModal = useCallback(cb => {
    donationCallback.current = cb;
    setShowDonation(true);
  }, []);

  const handleDonationContinue = useCallback(() => {
    setShowDonation(false);
    const cb = donationCallback.current;
    donationCallback.current = null;
    cb?.();
  }, []);

  // ── [X_MEANS_STAY] ה-✕ סוגר, ולא ממשיך ──────────────────────────────
  //
  // דוד: "אמרו לי, אמור במקום להיכנס להישאר איפה שאתה — למה
  // איקס בכל זאת מכניס אותך לדף".
  //
  // כי ה-✕ קרא ל-‎handleDonationContinue‎, כלומר לאותה פונקציה בדיוק
  // של "המשך לצפייה". שני כפתורים שנראים הפוכים ועושים אותו דבר.
  //
  // ב-✕ אין שום דו-משמעות — הוא סוגר את מה שנפתח ומשאיר אותך במקום.
  // זו גם בדיוק מה ש"אחורה" עושה כאן (‎onRequestClose‎), ולכן עד עכשיו
  // שתי הדרכים לסגור את אותו חלון נתנו שתי תוצאות שונות.
  //
  // "המשך לצפייה" לא נגע: מי שלא רוצה לתרום ממשיך דרכו, ובשלט
  // ה-focus ממשיך לנחות עליו כדי שאף אחד לא ייתקע בחלון.
  const cancelDonation = useCallback(() => {
    setShowDonation(false);
    donationCallback.current = null;
  }, []);

  // Downloaded items are a flat "what you have offline" list (unlike the
  // online catalog's detail modal, they don't need a series/episode picker -
  // that would let you tap into episodes that were never actually
  // downloaded). Decrypt straight to a temp file and play immediately.
  const playDownloadedItem = useCallback(async item => {
    const id = item.__downloadId;
    setPreparingPlaybackId(id);
    try {
      const {uri, cleanup} = await preparePlayback(id);
      navigation.navigate('Player', {
        movie: {...item, video_url: uri, video_id: uri, type: 'direct'},
        startTime: 0,
        userId: user?.id || null,
        onLeaveCleanup: cleanup,
      });
    } catch (e) {
      Alert.alert('שגיאה', e?.message || 'לא ניתן להפעיל את ההורדה');
    } finally {
      setPreparingPlaybackId(null);
    }
  }, [navigation, user]);

  const handleDownloadItem = useCallback(async item => {
    if (downloadingId) {
      Alert.alert('הורדה', 'הורדה אחרת כבר מתבצעת - המתן שתסתיים ונסה שוב.');
      return;
    }
    const id = String(item.id);
    setDownloadingId(id);
    setDownloadProgress({phase: 'downloading', pct: 0});
    try {
      await downloadItem(item, p => setDownloadProgress(p));
      refreshDownloads();
    } catch (e) {
      // ביטול הוא לא שגיאה. המשתמש לחץ על ✕ או על כפתור ההתראה, והוא
      // יודע מצוין מה קרה — התראה שמודיעה לו על זה היא רק מעצבנת.
      if (e?.unplayableContainer) {
        // [DL_CANT_PLAY_AVI] זו לא תקלה אלא מגבלה ידועה, וההודעה כבר
        // מסבירה אותה. כותרת "שגיאה" הייתה שולחת את הצופה לנסות שוב.
        Alert.alert('אי אפשר להוריד את הסרט הזה', e.message);
      } else if (!e?.cancelled) {
        Alert.alert('שגיאת הורדה', e?.message || 'לא ניתן להוריד את התוכן הזה');
      }
    } finally {
      setDownloadingId(null);
      setDownloadProgress(null);
    }
  }, [downloadingId, refreshDownloads]);

  /**
   * ביטול הורדה. ההורדה חיה בשירות, ולכן גם הביטול עובר דרכו — אותו
   * מסלול בדיוק שכפתור "ביטול" שבהתראה מפעיל. המסך לא מנקה את המצב כאן
   * אלא מחכה לאירוע ‎idle‎ מהשירות, כדי שלא יציג "אין הורדה" על הורדה
   * שבפועל עוד נסגרת.
   */
  const handleCancelDownload = useCallback(() => {
    Alert.alert('ביטול הורדה', 'לעצור את ההורדה ולמחוק את מה שירד?', [
      {text: 'להמשיך להוריד', style: 'cancel'},
      {
        text: 'בטל הורדה',
        style: 'destructive',
        onPress: () => { cancelDownload().catch(() => {}); },
      },
    ]);
  }, []);

  const handleDeleteDownload = useCallback(async id => {
    await deleteDownload(id);
    refreshDownloads();
  }, [refreshDownloads]);

  const handleItemPress = useCallback(item => {
    if (item.__isDownload) { playDownloadedItem(item); return; }
    showDonationModal(() => {
      // ערוץ חי נפתח לדף שלו — תמונה, מה משודר עכשיו, ולוח השידורים — ולא
      // ישר לנגן. קפיצה ישירה לשידור לא נותנת שום דרך לדעת מה רואים.
      if (item.is_live) setLiveChannel(item);
      else setDetailItem(item);
    });
  }, [showDonationModal, playDownloadedItem]);

  const playLiveChannel = useCallback(ch => {
    setLiveChannel(null);
    navigation.navigate('Player', {
      movie: {
        ...ch,
        is_live: true,
        type: ch.type || 'direct',
        video_url: ch.video_url || ch.url || '',
        title: ch.title || ch.name || 'שידור חי',
      },
      userId: user?.id || null,
    });
  }, [navigation, user]);

  // הגרסה שנבחרה בדף הפתוח. נמחקת כשהדף נסגר, ולכן פתיחה חדשה מתחילה
  // מ"מתורגם", או מהגרסה שנפתחה בפועל. ref: שינוי בה מצייר רק את הדף.
  const dubChoice = useRef(null);
  useEffect(() => { if (!detailItem) dubChoice.current = null; }, [detailItem]);
  const historyIds = useMemo(
    () => new Set(user?.id ? history.map(h => String(h?.media_id)) : []), [history, user]);

  // Deep link support: zovex://<slug> or https://davidggjg.github.io/zovex/<slug>
  // land here with the slug in route.params.deepPath (see linking config in
  // App.js). Once the movie list has loaded, look it up and open it directly -
  // same as tapping the card would. Only acts once per app open.
  const deepLinkHandled = useRef(false);
  useEffect(() => {
    const slug = route?.params?.deepPath;
    if (!slug || deepLinkHandled.current || movies.length === 0) return;
    deepLinkHandled.current = true;
    const cleanSlug = slug.replace(/^\/+|\/+$/g, '');
    if (!cleanSlug) return;
    const liveMatch = movies.find(m => m.is_live && m.custom_slug === cleanSlug);
    if (liveMatch) { handleItemPress(liveMatch); return; }
    const movieMatch = movies.find(m => !m.is_live && !m.series_name && m.custom_slug === cleanSlug);
    if (movieMatch) { handleItemPress(movieMatch); return; }
    const epMatch = movies.find(m => m.series_name && m.custom_slug === cleanSlug);
    if (epMatch) { handleItemPress(seriesMap[epMatch.series_name]); return; }
  }, [route?.params?.deepPath, movies, seriesMap, handleItemPress]);

  // מסך ההגדרות שולח לכאן openSupport אחרי שהמשתמש קרא שהאפליקציה
  // חינמית ורוצה לומר שגבו ממנו כסף. הפרמטר מנוקה מיד אחרי השימוש,
  // אחרת חזרה למסך הבית הייתה פותחת את התמיכה שוב ושוב.
  useEffect(() => {
    if (!route?.params?.openSupport) return;
    // אותו שער בדיוק כמו הלשונית בסרגל: בטלפון עמוד, בטלוויזיה חלונית.
    // קודם זה פתח כאן חלונית גם בטלפון, כלומר שתי חוויות שונות לאותה
    // פעולה, לפי הדרך שבה הגעת אליה.
    openSupport();
    navigation.setParams({openSupport: undefined});
  }, [route?.params?.openSupport, navigation, openSupport]);

  // ── החלקה בין העמודים ────────────────────────────────────────────────
  // אותם עמודים ובאותו סדר כמו בסרגל התחתון, משמאל לימין. "חיפוש" ו"תמיכה"
  // אינם כאן בכוונה: הראשון פותח מקלדת והשני חלון, ושניהם אינם מקום שמחליקים
  // אליו בטעות ונתקעים בו.
  //
  // מוגדר כאן, לפני ה-return המוקדם של מסך הכניסה, ולא ליד הסרגל שאליו הוא
  // שייך בתוכן: hook שיושב אחרי return מוקדם משנה את סדר ההוקים בין רינדורים
  // ומפיל את המסך. השומר בבנייה תפס בדיוק את זה.
  // סדר ההחלקה הוא סדר הסרגל, מימין לשמאל: בית → מועדפים → פרופיל →
  // תמיכה. התמיכה נכנסה לשרשרת כשהיא הפכה מעמוד-בערימת-ניווט לעמוד
  // רגיל: עכשיו יש לה לשונית פעילה בסרגל ו"אחורה" שמחזיר ממנה, כלומר
  // היא ניתנת לביטול בדיוק כמו הפרופיל. החיפוש נשאר מחוץ לשרשרת — הוא
  // שכבה עם סגירה משלו.
  //
  // ── חמישה עמודים, בדיוק כמו בסרגל ──────────────────────────────────
  // דוד: "שיהיה אפשר לעבור עם האצבע בין פאנל לפאנל... בכל חמשת
  // הפאנלים". החיפוש והתמיכה היו מחוץ לשרשרת, ולכן האצבע עצרה בשלושה
  // עמודים בזמן שהסרגל מראה חמישה — כלומר שני מסלולים שונים לאותו
  // ניווט. עכשיו הסדר כאן זהה לסדר בסרגל, מימין לשמאל.
  const PAGES = ['home', 'search', 'favorites', 'profile', 'support'];
  // כל דף נשאר טעון ליד שכנו, והמעבר צמוד לאצבע. ראה SwipePager.
  // הסדר כאן הוא סדר הבדיקה ולא סדר העמודים: החיפוש הוא שכבה שיכולה
  // להיות פתוחה מעל כל קטגוריה, ולכן הוא נבדק לפני הקטגוריה.
  const pageAt = useCallback(() => (
    showSupportPage ? 4 : showProfile ? 3 : showSearchScreen ? 1
      : category === 'מועדפים' ? 2 : 0
  ), [showSupportPage, showProfile, showSearchScreen, category]);

  const page = pageAt();
  // מה שנסגר בסוף ההחלקה ולא בתחילתה, כדי שהדף היוצא לא ישתנה מול העיניים.
  const afterSwipe = useRef(null);
  const goPage = useCallback(dir => {
    const next = PAGES[pageAt() + dir];
    if (!next) return;
    if (next !== 'search' && showSearchScreen) {
      setShowSearchScreen(false);
      afterSwipe.current = () => {
        clearSearchRef.current?.();
        setSearchFilterCat('הכל'); setSearchFilterYear('all');
      };
    }
    if (next === 'support') { setShowProfile(false); setShowSupportPage(true); return; }
    setShowSupportPage(false);
    if (next === 'profile') {
      if (!user) { startSignIn(); return; }
      setShowProfile(true); return;
    }
    setShowProfile(false);
    // בהחלקה לחיפוש המקלדת לא קופצת; היא נפתחת בלחיצה על הלשונית או על השדה.
    if (next === 'search') { setShowSearchScreen(true); return; }
    setCategory(c => (next === 'favorites' ? 'מועדפים' : c === 'מועדפים' ? 'הכל' : c));
  }, [pageAt, user, startSignIn, showSearchScreen]);   // eslint-disable-line react-hooks/exhaustive-deps

  const pager = useSwipePager({
    page, count: PAGES.length,
    enabled: !IS_TV && !detailItem && !liveChannel && !showCatModal &&
             !showSupport && !showDonation && !showExit && !preparingPlaybackId,
    canGo: i => PAGES[i] !== 'profile' || !!user,
    onGo: goPage,
    onSettled: () => { const fn = afterSwipe.current; afterSwipe.current = null; fn?.(); },
    capture: showSupportPage,
  });

  // תמונות הפתיח: פעם ביום, אחרי שהבית כבר מוצג ונטען.
  const wallReady = !IS_TV && !loading && movies.length > 0;
  useEffect(() => {
    if (!wallReady) return undefined;
    const timer = setTimeout(() => { refreshWall(movies); }, 6000);
    return () => clearTimeout(timer);
  }, [wallReady]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ── בניית הדפים ברקע ─────────────────────────────────────────────────────
  // כל דף נבנה פעם אחת אחרי שהבית כבר מוצג, אחד בכל פעם, ונשאר. כך בזמן
  // ההחלקה אין מה לטעון. התמיכה נבנית רק כשמתקרבים אליה, כי היא פונה לשרת.
  const [built, setBuilt] = useState({0: true});
  useEffect(() => {
    if (IS_TV || loading || showSignIn) return undefined;
    const next = [page, 1, 2, 3, ...(page >= 2 ? [4] : [])].find(i => !built[i]);
    if (next === undefined) return undefined;
    const timer = setTimeout(() => setBuilt(b => ({...b, [next]: true})), 350);
    return () => clearTimeout(timer);
  }, [page, built, loading, showSignIn]);
  const has = i => !IS_TV && (!!built[i] || i === page);

  // יוצאים מהחיפוש — המקלדת יורדת, כמו כשהדף היה נסגר.
  const wasSearch = useRef(false);
  useEffect(() => {
    if (wasSearch.current && !showSearchScreen) Keyboard.dismiss();
    wasSearch.current = showSearchScreen;
  }, [showSearchScreen]);

  // ── פעולות שחוזרות ממסך החשבון ────────────────────────────────────
  // המסך עצמו רק מסמן מה נבחר; הביצוע נשאר כאן, שם ה-state חי ושם
  // הפעולות האלה כבר קיימות ונבדקו. כך אין עותק שני של אותה לוגיקה.
  // הפרמטר מנוקה מיד, אחרת חזרה למסך הבית הייתה מריצה אותו שוב.
  //
  // בטלפון הפרופיל הוא עמוד כאן ולא מסך נפרד, ולכן הוא קורא לפונקציה
  // הזו ישירות; בטלוויזיה הוא עדיין מסך, ולכן הוא חוזר דרך הפרמטר.
  // שתי הדרכים מגיעות לאותו קוד בדיוק.
  const runAccountAction = useCallback(a => {
    if (a === 'history') { setCategory('היסטוריה'); clearSearch(); }
    else if (a === 'favorites') { setCategory('מועדפים'); clearSearch(); }
    else if (a === 'downloads') { setCategory(DOWNLOADS_CATEGORY); clearSearch(); }
    else if (a === 'clearHistory') { handleClearHistory(); return; }
    else if (a === 'signOut') { signOut(); return; }
    // בחירה שמשנה את מה שמוצג בבית — סוגרת את הפרופיל, אחרת המשתמש היה
    // לוחץ "ההורדות שלי" ונשאר מול אותו עמוד בלי שקרה כלום.
    setShowProfile(false);
    // ‎clearSearch‎ איננו כאן בכוונה: הוא מוגדר בהמשך הקובץ, ו-const לפני
    // ההגדרה זורק — מערך התלויות נקרא בכל רינדור, ולכן זה היה מפיל את
    // המסך. בגוף הפונקציה הקריאה בטוחה (היא קורית אחרי האתחול), והוא
    // יציב ממילא (useCallback עם מערך ריק). scripts/check-tdz.js אוכף.
  }, [handleClearHistory, signOut]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const a = route?.params?.accountAction;
    if (!a) return;
    navigation.setParams({accountAction: undefined});
    runAccountAction(a);
  }, [route?.params?.accountAction, navigation, runAccountAction]);

  const handlePlayDirect = useCallback(item => {
    const userId = user?.id || null;
    if (item.is_live) {
      navigation.navigate('Player', {
        movie: {
          ...item,
          is_live: true,
          type: item.type || 'direct',
          video_url: item.video_url || item.url || '',
          title: item.title || item.name || 'שידור חי',
        },
        userId,
      });
    } else {
      // רשימת הפרקים של הסדרה, בסדר צפייה ובכל העונות, כדי שהנגן יידע מה
      // "הפרק הבא". הנגן מציג את כרטיס הפרק הבא ועובר אליו לבד רק כשהוא
      // מקבל אותה — ורק מסך הסדרה הישן העביר אותה. מכאן, שהוא הדרך שבה
      // חלון הפרטים מנגן, היא לא עברה: פרק נגמר ולא היה לא כפתור ולא מעבר.
      // בכל העונות, כך שעונה 1 פרק אחרון ממשיך לעונה 2 פרק 1.
      const eps = item.series_name && Array.isArray(movies)
        ? movies
            .filter(m => m && !m.is_live && m.series_name === item.series_name)
            .sort((a, b) => ((a.season_number || 1) - (b.season_number || 1))
                         || ((a.episode_number || 0) - (b.episode_number || 0)))
        : null;
      navigation.navigate('Player', {
        movie: item, startTime: 0, userId,
        seriesEpisodes: eps && eps.length > 1 ? eps : null,
      });
    }
  }, [navigation, user, movies]);

  const handleHeroPlay = useCallback(movie => {
    const d = movie.series_name ? {...seriesMap[movie.series_name], thumbnail_url: movie.thumbnail_url, description: movie.description} : movie;
    showDonationModal(() => setDetailItem(d));
  }, [seriesMap, showDonationModal]);

  const handleHeroInfo = useCallback(movie => {
    const d = movie.series_name ? {...seriesMap[movie.series_name], thumbnail_url: movie.thumbnail_url, description: movie.description} : movie;
    showDonationModal(() => setDetailItem(d));
  }, [seriesMap, showDonationModal]);

  // כניסה נסתרת לפאנל ההעלאה: מקלידים את קוד הגישה בשדה החיפוש.
  // הקוד עצמו *אינו* כאן אלא בשרת. APK הוא קובץ ZIP, ו-`strings` מוציא ממנו
  // כל מחרוזת בשניות — קוד ששמור באפליקציה שקול לקוד פומבי, וזה לא מספיק
  // לפאנל שדוחף קבצים לחשבון הטלגרם הפרטי.
  // נשלח לשרת רק מה שנראה כמו מועמד (מילה אחת, 12 תווים ומעלה) ורק אחרי
  // שההקלדה נחה, כדי לא לשלוח בקשה על כל תו שמקלידים בחיפוש רגיל.
  const codeTimer = useRef(null);
  useEffect(() => () => clearTimeout(codeTimer.current), []);

  const tryPanelCode = useCallback(v => {
    clearTimeout(codeTimer.current);
    const c = (v || '').trim();
    if (c.length < 12 || /\s/.test(c)) return;
    codeTimer.current = setTimeout(async () => {
      try {
        const d = await verifyPanelCode(c);
        if (!d || !d.ok) return;
        clearSearch();
        // maxSize מגיע מהשרת לפי סוג חשבון הטלגרם (2GB רגיל, 4GB Premium),
        // כדי שהפאנל יוכל לומר מראש שקובץ גדול מדי במקום להעלות אותו לחינם.
        navigation.navigate('SavedUpload', {
          code: c, account: d.account,
          maxSize: d.max_size || 0, freeDisk: d.free_disk || 0,
          // השרת מחזיר ready ו-reason מאז ומתמיד, ואנחנו התעלמנו מהם:
          // הפאנל נפתח כרגיל, המשתמש בחר קובץ וחיכה, ורק אז קיבל 503.
          // עכשיו המסך אומר את זה לפני הבחירה. reason חדש בשרת, ולכן
          // ברירת המחדל היא ready — שרת ישן אינו נחסם.
          ready: d.ready !== false, reason: d.reason || '',
        });
      } catch (_) {
        // קוד שגוי — בשקט ובכוונה. הודעת שגיאה הייתה מסגירה שיש כאן פאנל.
      }
    }, 700);
  }, [navigation]);

  // [tv_perf] בטלוויזיה תיבת החיפוש אינה מבוקרת (ראה ההסבר ליד ה-TextInput),
  // ולכן ניקוי מ-JS חייב לנקות גם את הטקסט הנייטיב — אחרת ה-state מתרוקן
  // והאות נשארת על המסך.
  const clearSearch = useCallback(() => {
    setSearch('');
    if (IS_TV) searchRef.current?.clear();
  }, []);
  clearSearchRef.current = clearSearch;

  // מצב בדיקה: מדליק את מסלול הטלוויזיה על הטלפון ומפעיל מחדש. ההפעלה
  // מחדש אינה פשרה אלא חלק מהמנגנון — IS_TV נקרא בזמן טעינת המודולים
  // (StyleSheet, מספר העמודות, גובה הבאנר), ודגל שמשתנה אחרי זה לא היה
  // משנה מהם דבר.
  const tryDevTvCode = useCallback(v => {
    const c = (v || '').trim();
    if (c.length < 20) return false;
    if (sha256hex(c) !== DEV_TV_HASH) return false;
    clearSearch();
    Alert.alert(
      IS_TV_EMULATED ? 'מצב טלוויזיה — כיבוי' : 'מצב טלוויזיה — הפעלה',
      IS_TV_EMULATED
        ? 'האפליקציה תחזור להתנהגות טלפון רגילה ותופעל מחדש.'
        : 'האפליקציה תתנהג כמו טלוויזיה, עם שלט על המסך, ותופעל מחדש.',
      [
        {text: 'ביטול', style: 'cancel'},
        {
          text: 'אישור',
          onPress: async () => {
            try {
              await NativeModules.DevTv?.setTvEmulation?.(!IS_TV_EMULATED);
              await NativeModules.DevTv?.restart?.();
            } catch (_) {}
          },
        },
      ],
    );
    return true;
  }, [clearSearch]);

  const handleSearchChange = useCallback(v => {
    setSearch(v);
    if (!v) setCategory('הכל');
    // קודם המקומי: אחרת הקוד הזה היה נשלח גם לשרת כניסיון קוד פאנל.
    if (tryDevTvCode(v)) return;
    tryPanelCode(v);
  }, [tryPanelCode, tryDevTvCode]);

  const onSearchFocus = useCallback(() => {
    Animated.timing(searchAnim, {toValue: 1, duration: 220, useNativeDriver: false}).start();
  }, [searchAnim]);

  const onSearchBlur = useCallback(() => {
    Animated.timing(searchAnim, {toValue: 0, duration: 220, useNativeDriver: false}).start();
  }, [searchAnim]);

  const searchBorderColor = searchAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['rgba(255,255,255,0.08)', colors.primary],
  });

  // אלמנטים יציבים ל-FlatList. כשהם נכתבים inline הם נוצרים מחדש בכל רינדור,
  // והרשימה מחשיבה אותם כשונים ומציירת מחדש את הכותרת, התחתית והשורות
  // הגלויות — בכל לחיצה ובכל תזוזת focus בשלט.
  // בטלפון הבאנר ברוחב מלא, ומתחתיו הסרגל ושורת הקטגוריות. בטלוויזיה כמו קודם.
  const showHero = useCallback(
    () => tvListRef.current?.scrollToOffset({offset: 0, animated: true}), []);
  const heroHeader = useMemo(
    () => (IS_TV
      ? <HeroBanner movies={shown} onPlay={handleHeroPlay} onInfo={handleHeroInfo}
          grabFocus={tvPick} onTopFocus={showHero} />
      : (
        <View>
          {movies.length === 0 && <View style={styles.heroGap} />}
          <HeroBanner movies={shown} onPlay={handleHeroPlay} onInfo={handleHeroInfo} />
          {/* השם מעל הבאנר, עם הצללה שמחזיקה אותו קריא על כל תמונה. */}
          <View style={styles.topBarFloat} pointerEvents="none">
            <TopShade height={96} />
            <View style={styles.topBar}>
              <ZovexMark height={Math.round(27 * UI_SCALE)} />
            </View>
          </View>
          <FreeBar onSupport={openSupport} />
          <View style={styles.catsRow}>
            <TvFocusable onPress={() => setShowCatModal(true)} style={styles.catsModalBtn}>
              <Text style={styles.catsModalBtnTxt}>≡  קטגוריות</Text>
            </TvFocusable>
          </View>
        </View>
      )),
    [movies.length, shown, handleHeroPlay, handleHeroInfo, openSupport, tvPick, showHero],
  );
  const homeFooter = useMemo(() => <HomeFooter navigation={navigation} />, [navigation]);
  // כשיש באנר מעל השורות הוא מקבל את הסמן; בשידורים החיים אין באנר.
  const heroLeads = IS_TV && category === 'הכל' && shown.length > 0;
  const renderNetflixRow = useCallback(
    ({item: row, index}) => (
      <NetflixRow title={row.title} items={row.items} isLiveRow={row.isLiveRow}
                  showProgress={row.showProgress}
                  onPress={handleItemPress} firstRow={index === 0 && !heroLeads}
                  grabFocus={index === 0 && !heroLeads ? tvPick : 0} />
    ),
    [handleItemPress, tvPick, heroLeads],
  );
  const renderGridItem = useCallback(
    ({item, index}) => (
      <MovieCard item={item} onPress={handleItemPress}
        // [tv_perf] לא מבקשים focus התחלתי בזמן הקלדה. רשימת התוצאות
        // מתחלפת בכל אות, הכרטיס הראשון הוא תצוגה חדשה, ובקשת focus
        // ממנו לוקחת את הסמן מתיבת החיפוש וסוגרת את המקלדת. הצד הנייטיב
        // חוסם את זה בכל מקרה; כאן זה נאמר במפורש גם ב-JS.
        hasTVPreferredFocus={IS_TV && index === 0 && !searchTyping}
        grabFocus={index === 0 ? tvPick : 0} />
    ),
    [handleItemPress, searchTyping, tvPick],
  );

  // ── מצב התצוגה ו-gridItems ──────────────────────────────────────────────
  //
  // כאן, ו**לפני** היציאות המוקדמות שמתחת, כי ‎gridItems‎ הוא ‎useMemo‎.
  //
  // הבאג שזה תיקן, ושאני גרמתי לו: קודם זה היה חישוב רגיל אחרי
  // ‎if (loading) return‎, וזה חוקי לגמרי. ברגע שהפכתי אותו ל-‎useMemo‎ הוא
  // הפך להוק שרץ **רק כשהטעינה נגמרה** — כלומר מספר ההוקים השתנה בין
  // רינדור לרינדור, React זרק "Rendered more hooks than during the
  // previous render", והאפליקציה נתקעה על מסך שחור לפני שהפתיח בכלל רץ.
  //
  // הכלל: הוק לעולם לא אחרי ‎return‎ מוקדם.
  //
  // בטלפון דף הבית והמועדפים הם שני דפים נפרדים, והקלדה בחיפוש לא נוגעת בהם.
  const homeCat = !IS_TV && category === 'מועדפים' ? 'הכל' : category;
  const isNetflixMode = homeCat === 'הכל' && (!IS_TV || !query);
  // השידורים החיים מוצגים בשורות ז'אנר ולא ברשת — ולכן גם הם לא צריכים
  // gridItems. בלי התנאי הזה הרשימה הייתה מחושבת ונזרקת בכל רינדור.
  const isLiveMode = homeCat === 'שידורים חיים';
  // [tv_perf] ‎useMemo‎ ולא חישוב בגוף הרינדור.
  //
  // נמדד על הקטלוג האמיתי (18,078 פריטים): סריקה אחת של הרשימה עם בניית
  // האובייקטים לוקחת 3.3ms במכונת פיתוח, כלומר כ-26ms בקופסת טלוויזיה.
  // בגוף הרינדור זה נגבה **בכל** רינדור מחדש — כל הקלדה, כל פתיחת מודאל,
  // כל אנימציה — גם כשהקטגוריה והחיפוש לא השתנו כלל.
  //
  // ‎getItemsForCategory‎ הוא ‎useCallback‎ שתלוי ב-movies, favIds, history,
  // downloads, qTokens, seriesMap ו-liveChannels, ולכן הזהות שלו היא כבר
  // מפתח שלם: כשמשהו מהם משתנה החישוב חוזר, וכשלא — לא.
  const gridItems = useMemo(
    () => (isNetflixMode || isLiveMode ? [] : getItemsForCategory(homeCat)),
    [isNetflixMode, isLiveMode, homeCat, getItemsForCategory]);
  const favReady = !IS_TV && (!!built[2] || category === 'מועדפים');
  const favItems = useMemo(() => (favReady ? getItemsForCategory('מועדפים') : []),
    [favReady, getItemsForCategory]);
  // כל עוד יש טקסט בחיפוש, דף הבית שומר את מה שהציג לפניו.
  const kept = useRef({rows: [], live: [], grid: []});
  if (IS_TV || !qTokens.length) {
    kept.current = {rows: netflixRows, live: liveGenreRows, grid: gridItems};
  }

  // צ'יפים לסינון ז'אנר בדף החיפוש — תת-קבוצה של allCategories, בלי
  // הטאבים שהם לא באמת "ז'אנר" (מועדפים/היסטוריה/הורדות הן רשימות
  // אישיות של המשתמש, לא סיווג תוכן; "הכל" מיוצג ע"י הצ'יפ הראשון שלנו).
  const searchGenreOptions = useMemo(
    () => allCategories.filter(c =>
      c !== 'הכל' && c !== DOWNLOADS_CATEGORY && c !== 'מועדפים' && c !== 'היסטוריה'),
    [allCategories]);

  // דלי שנים פשוטים ולא טווח חופשי: רוב התוכן הישן בקטלוג כלל לא הגיע
  // דרך TMDB (נבדק על המדגם החי — כ-2/3 מהפריטים בלי year כלל), ובורר
  // שנה מדויקת היה מרגיש "שבור" לרוב הקטלוג. 'all' לא מסנן כלום — פריט
  // בלי year עדיין מופיע ב"הכל", רק לא בדלי שנה ספציפי.
  const matchesYearFilter = useCallback(item => {
    if (searchFilterYear === 'all') return true;
    const y = parseInt(item?.year, 10);
    if (!y) return false;
    if (searchFilterYear === '2020') return y >= 2020;
    if (searchFilterYear === '2010') return y >= 2010 && y <= 2019;
    if (searchFilterYear === '2000') return y >= 2000 && y <= 2009;
    if (searchFilterYear === 'old') return y < 2000;
    return true;
  }, [searchFilterYear]);

  // דף החיפוש הייעודי (טלפון): ברירת המחדל "הכל"/"all" מחפשת בלי קשר
  // לקטגוריה שנבחרה במסך הבית מתחתיו — "חיפוש נקי" ולא המשך חיפוש-תוך-
  // קטגוריה. צ'יפי הז'אנר/שנה מצמצמים מעל זה, לא מחליפים את הטקסט.
  // חסם ל-showSearchScreen כדי לא לחשב את זה בכל הקשה כשהדף סגור.
  const searchScreenItems = useMemo(() => {
    if (IS_TV || !(showSearchScreen || built[1])) return [];
    const base = getItemsForCategory(searchFilterCat);
    return searchFilterYear === 'all' ? base : base.filter(matchesYearFilter);
  }, [showSearchScreen, built, getItemsForCategory, searchFilterCat, searchFilterYear, matchesYearFilter]);

  // ── First-launch sign-in screen ──
  if (!loading && showSignIn) {
    return (
      <View style={styles.signInScreen}>
        {/* הקיר הוא WebView, ולכן לא בטלוויזיה (מעבד חלש). שם רקע רגיל. */}
        {IS_TV ? <AuroraBackdrop /> : <CinemaWall movies={movies} center={SIGNIN_Y} />}
        <View style={styles.signInTop} pointerEvents="none">
          <ZovexLogo width={SIGNIN_LOGO} />
        </View>
        <View style={styles.signInBox}>
        <Text style={styles.signInTitle}>ברוכים הבאים</Text>
        <Text style={styles.signInSub}>כניסה לחשבון לחוויה מלאה</Text>
        {/* focus התחלתי: בלעדיו הלחיצה הראשונה בשלט לא פוגעת בכלום, והמשתמש
            נאלץ ללחוץ קודם חץ למטה כדי ש"יתפוס" — בדיוק מה שדווח ("לוחץ
            בפעם הראשונה, הוא לא מגיב"). */}
        <TvFocusable style={styles.googleBtn} onPress={startSignIn} activeOpacity={0.8}
          hasFocus={IS_TV}>
          <MetalFill />
          <Image source={G_ICON} style={styles.googleIcon} />
          <Text style={styles.googleBtnText}>כניסה עם Google</Text>
        </TvFocusable>
        <TvFocusable
          style={styles.skipBtn}
          onPress={async () => {
            await AsyncStorage.setItem(SEEN_LOGIN_KEY, '1').catch(() => {});
            setShowSignIn(false);
          }}>
          <Text style={styles.skipBtnText}>המשך ללא כניסה</Text>
        </TvFocusable>
        {/* מדיניות Google Play מחייבת קישור נגיש לתנאים ולפרטיות במסך הכניסה,
            והמסך הזה מוצג עוד לפני שיש תפריט משתמש — אחרת אורח לא מגיע לתנאים כלל. */}
        <Text style={styles.signInLegal}>
          בכניסה או בהמשך אתה מסכים ל
          <Text style={styles.signInLegalLink}
                onPress={() => navigation.navigate('Legal', {doc: 'terms'})}>תנאי השימוש</Text>{' '}
          ול
          <Text style={styles.signInLegalLink}
                onPress={() => navigation.navigate('Legal', {doc: 'privacy'})}>מדיניות הפרטיות</Text>
        </Text>
        </View>
      </View>
    );
  }

  if (loading) {
    return (
      // שלד ולא ספינר: ראה ההסבר ב-Skeleton.js. בטלוויזיה נשאר הספינר —
      // שם אין גלילה של העין על מבנה, ושלד מנצנץ על עשרות מלבנים הוא
      // עבודה מיותרת לחומרה חלשה.
      IS_TV ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>טוען...</Text>
        </View>
      ) : (
        <View style={styles.container}>
          <AuroraBackdrop />
          <HomeSkeleton heroHeight={HERO_H} cardWidth={CARD_W} cardHeight={CARD_H} />
        </View>
      )
    );
  }

  // משותף לטלוויזיה (שורה שטוחה בסרגל) ולטלפון (מקובץ עם כפתור החיפוש,
  // ראה למטה) — בלי שינוי בהתנהגות, רק מקום אחד להגדיר אותו.
  const UserAvatarBtn = user ? (
    <TvFocusable
      onPress={openAccount}
      style={styles.userBtn}>
      {user.picture ? (
        <Image source={{uri: user.picture}} style={styles.userAvatar} />
      ) : (
        <View style={styles.userAvatarFallback}>
          <Text style={{color: '#fff', fontSize: 13, fontWeight: '700'}}>
            {(user.given_name || user.name || '?')[0]}
          </Text>
        </View>
      )}
    </TvFocusable>
  ) : (
    <TvFocusable
      onPress={startSignIn}
      style={styles.signInBtn}>
      <Text style={styles.signInTxt}>כניסה</Text>
    </TvFocusable>
  );

  const TopBar = (
    <View style={styles.topBar}>
      <ZovexMark height={Math.round((IS_TV ? 30 : 27) * UI_SCALE)} />

      {IS_TV ? (
        <>
          {/* תיבת הטקסט עצמה לא מקבלת focus מה-D-pad (אחרת השלט נתקע בתוכה);
              במקום זה המרובע נעצר על העטיפה, ולחיצה מרכזית מעבירה את
              ה-focus פנימה ופותחת את המקלדת. */}
          <TvFocusable
            style={styles.searchTvWrap}
            allowChildFocus={searchTyping}
            onPress={() => setSearchTyping(true)}>
            <Animated.View style={[styles.searchWrapper, {borderColor: searchBorderColor}]}>
              <TextInput
                ref={searchRef}
                style={styles.searchInput}
                placeholder="חיפוש..."
                placeholderTextColor="rgba(255,255,255,0.3)"
                // [tv_perf] בטלוויזיה **לא מבוקרת**.
                //
                // ‎value={search}‎ אומר: בכל תו, RN מחזיר את הטקסט הנייטיב למה
                // ש-JS מחזיק. כשה-thread של JS עסוק — ובטלוויזיה הוא עסוק,
                // כי כל הקלדה מפעילה סינון של הקטלוג ורינדור מחדש — הערך
                // שחוזר הוא הערך הישן, והאות שהוקלדה בינתיים נמחקת.
                // דווח מהשטח: "רק אות אחת".
                //
                // עם ‎defaultValue‎ הטקסט הנייטיב הוא מקור האמת בזמן הקלדה,
                // ו-JS רק מאזין. ניקוי מ-JS עובר דרך ‎clearSearch‎, שקורא
                // ל-‎clear()‎ על התיבה עצמה.
                defaultValue=""
                onChangeText={handleSearchChange}
                onFocus={onSearchFocus}
                // [tv_keyboard] מצב ההקלדה **אינו** נכבה כאן.
                //
                // דווח: "מקליד מילה אחת ואז צריך לסגור את המקלדת ולפתוח מחדש".
                // זו הייתה השורה. המקלדת של אנדרואיד TV היא חלון נפרד שלוקח
                // את ה-focus, ולכן היא מפיקה onBlur על התיבה תוך כדי הקלדה.
                // כיבוי מצב ההקלדה שם מחזיר descendantFocusability ל-
                // FOCUS_BLOCK_DESCENDANTS, ואנדרואיד **מנקה focus מילד ממוקד**
                // ברגע שחוסמים — כלומר התיבה איבדה focus, ה-IME נסגר, והדרך
                // היחידה חזרה הייתה לחיצה מרכזית נוספת. בדיוק מה שדווח.
                //
                // היציאה ממצב הקלדה נעשית עכשיו רק לפי כוונה מפורשת של
                // המשתמש: "אישור" במקלדת, או "אחורה" (ראה מטפל ה-Back).
                onBlur={() => { onSearchBlur && onSearchBlur(); }}
                onSubmitEditing={() => setSearchTyping(false)}
                returnKeyType="search"
                blurOnSubmit
                textAlign="right"
              />
            </Animated.View>
          </TvFocusable>

          {/* כפתור התמיכה יושב כאן ולא כבועה צפה.
              הבועה היא View ממוקם מוחלט מעל הרשת, ומנוע ה-focus של אנדרואיד
              בוחר את היעד הבא גאומטרית — הרשת בולעת כל לחיצה על ה-D-pad
              והכפתור לא נבחר לעולם. דוד: "לא הצלחתי להגיע אליו בשום צורה".
              כתבתי שם בהערה שהוא "נשאר נגיש בניווט", וזו הייתה הנחה שלי שלא
              נבדקה. בסרגל העליון הוא חלק מהזרימה: חץ למעלה מהשורה הראשונה
              מגיע לכאן, וימינה/שמאלה עובר בין חיפוש, תמיכה ומשתמש. */}
          <TvFocusable
            onPress={() => setShowSupport(true)}
            style={styles.tvSupportBtn}>
            <Text style={styles.tvSupportTxt}>➤ {t('home.support')}</Text>
          </TvFocusable>

          {/* בלי חשבון אין מסך פרופיל, וזו הייתה הדרך היחידה להגדרות —
              כולל גודל המסך, שדווקא בטלוויזיה צריך. */}
          {!user && (
            <TvFocusable onPress={() => navigation.navigate('Settings')} style={styles.tvSupportBtn}>
              <Text style={styles.tvSupportTxt}>{t('common.settings')}</Text>
            </TvFocusable>
          )}
          {UserAvatarBtn}
        </>
      ) : (
        // ── בטלפון: כלום כאן ─────────────────────────────────────────
        // היו כאן כפתור חיפוש ואווטאר — **שניהם קיימים כבר בסרגל
        // התחתון**, כלשוניות "חיפוש" ו"שלי". כלומר לאותה פעולה היו שני
        // מקומות, בשני קצוות של המסך, בלי שום הבדל ביניהם.
        //
        // זה מה שגורם למשתמש לא לדעת איפה הוא: שתי מערכות ניווט
        // מתחרות על אותו תפקיד. הסרגל התחתון מנצח כי הוא תמיד שם,
        // הוא מראה מה פעיל, והאצבע מגיעה אליו.
        //
        // בטלוויזיה אין סרגל תחתון (הוא ‎!IS_TV‎), ולכן שם הכול נשאר
        // בסרגל העליון כמו שהיה — זה הניווט היחיד שיש לשלט.
        null
      )}
    </View>
  );

  // ── סרגל ניווט צף תחתון ──────────────────────────────────────────────
  //
  // דוד הביא צילומים מ-Netflix וביקש את זה בדיוק — עם הבדל אחד מכוון:
  // אצלנו השם נשאר מתחת לכל כרטיס. "הבעיה של נטפליקס לא רושם את השמות,
  // אנחנו כן צריכים" — ה-cardTitle לא נגע בכלל.
  //
  // טלפון/טאבלט בלבד. בטלוויזיה אין "מגע" לסרגל צף לנגוע בו, והניווט
  // כבר קיים ועובד דרך TopBar + השלט — בדיוק כמו שהבועה הצפה של
  // טלגרם כבר מוגבלת לטלפון, באותו נימוק.
  //
  // כל כפתור קורא לפעולה שכבר קיימת ונבדקה במקום אחר במסך הזה — "בית"
  // ו"מועדפים" הם אותה קריאה בדיוק כמו ב-CatModal, "חיפוש" ממקד את
  // אותה תיבת טקסט שב-TopBar, ו"שלי" הוא בדיוק מה שכפתור האווטאר למעלה
  // כבר עושה. שום לוגיקת ניווט חדשה לא נוספה כאן.
  // הלשונית הפעילה נגזרת ממה שפתוח בפועל, לא רק מהקטגוריה: כשדף החיפוש
  // פתוח (הוא שכבה מעל הבית) הפעילה היא "חיפוש", וכשתפריט המשתמש פתוח —
  // "שלי". לפני התיקון נשארה "בית" מודגשת גם בתוך החיפוש, ויציאה הייתה
  // רק ב-✕ למעלה.
  const isSearchActive = showSearchScreen && !showSupportPage;
  // בטלפון הפרופיל הוא עמוד כאן, ולכן יש לו מצב "פעיל" אמיתי. בטלוויזיה
  // הוא עדיין מסך נפרד, ושם אין בכלל סרגל תחתון.
  const isMineActive = showProfile;
  const isSupportActive = showSupportPage;
  const isHomeActive = category === 'הכל' && !search && !showSearchScreen &&
                       !showProfile && !showSupportPage;
  const isFavActive = category === 'מועדפים' && !showSearchScreen &&
                      !showProfile && !showSupportPage;
  // סוגר את דף החיפוש ומאפס אותו — אותה סגירה בדיוק כמו כפתור ה-✕ שבדף.
  const closeSearchScreen = () => {
    if (!showSearchScreen) return;
    setShowSearchScreen(false); clearSearch();
    setSearchFilterCat('הכל'); setSearchFilterYear('all');
  };
  closeSearchScreenRef.current = closeSearchScreen;

  // ‎!keyboardUp‎: ראה ההערה ליד המאזין. הסרגל יורד עם המקלדת וחוזר איתה.
  const BottomNav = !IS_TV && !keyboardUp && (
    // סרגל שטוח ברוחב מלא עם קו עליון דק — כמו נטפליקס. הגרסה הקודמת
    // (גלולה צפה + צל elevation 14 + זוהר על האייקון הפעיל) היא מה שנראה
    // "תלת מימד". פעיל = אייקון מלא ולבן; לא פעיל = קו דק באפור.
    <View style={styles.bottomNavWrap} pointerEvents="box-none">
      <View style={styles.bottomNav}>
        {/* ── סדר הלשוניות ──────────────────────────────────────────────
            מבוקש, מימין לשמאל: בית, חיפוש, מועדפים, פרופיל, תמיכה.
            מנוע הפריסה נעול כאן על LTR בכוונה (ראה i18n/lockLayoutDirection:
            forceRTL הפך בעבר את כל המסך ולא רק את הטקסט), ולכן **הילד
            הראשון הוא השמאלי** — והסדר בקוד הוא ההפוך מהסדר שרואים.
            scripts/test-reviews.js נועל את זה. */}
        {/* ── תמיכה ───────────────────────────────────────────────────────
            הייתה בועה כחולה צפה ב-bottom:136 — כלומר באמצע אזור התוכן.
            בצילומים היא יושבת על פוסטרים ועל תגי LIVE ומסתירה אותם, היא
            בצבע של טלגרם ולא של האפליקציה, והיא שכבה רביעית בערימה
            שכוללת כבר תוכן, באנר וסרגל.
            מקומה הטבעי הוא כאן: פעולה קבועה במקום צפוי, שלא מכסה כלום. */}
        <TvFocusable
          style={[styles.bottomNavItem, isSupportActive && styles.bottomNavItemActive]}
          onPress={openSupport}>
          {isSupportActive && <Flare style={styles.bottomNavFlare} />}
          <Ico name="chat" size={24} color={isSupportActive ? colors.primaryHi : colors.textMuted} />
          <Text style={[styles.bottomNavLabel, isSupportActive && styles.bottomNavLabelActive]}>
            תמיכה
          </Text>
        </TvFocusable>
        {/* ── פרופיל ──────────────────────────────────────────────────────
            הסדר בסרגל נקבע לפי בקשה: מימין לשמאל — בית, חיפוש, מועדפים,
            פרופיל, תמיכה. בעברית העין מתחילה מימין, ולכן "בית" הוא
            הראשון שנקרא, והפעולות האישיות (פרופיל, תמיכה) יושבות בקצה
            שאליו מגיעים אחרון. השם הוא "פרופיל" ולא "שלי": "שלי" לא אומר
            מה יש שם. */}
        <TvFocusable style={[styles.bottomNavItem, isMineActive && styles.bottomNavItemActive]}
          onPress={() => { setShowSupportPage(false);
                           return user ? openAccount() : startSignIn(); }}>
          {isMineActive && <Flare style={styles.bottomNavFlare} />}
          {user && user.picture ? (
            <Image source={{uri: user.picture}} style={styles.bottomNavAvatar} />
          ) : (
            <Image source={NAV_USER}
              style={[styles.bottomNavIcon, isMineActive && styles.bottomNavIconActive]} />
          )}
          <Text style={[styles.bottomNavLabel, isMineActive && styles.bottomNavLabelActive]}>פרופיל</Text>
        </TvFocusable>
        <TvFocusable style={[styles.bottomNavItem, isFavActive && styles.bottomNavItemActive]}
          onPress={() => { closeSearchScreen(); setShowProfile(false);
                           setShowSupportPage(false);
                           setCategory('מועדפים'); clearSearch(); }}>
          {isFavActive && <Flare style={styles.bottomNavFlare} />}
          <Image source={isFavActive ? NAV_HEART_ON : NAV_HEART}
            style={[styles.bottomNavIcon, isFavActive && styles.bottomNavIconActive]} />
          <Text style={[styles.bottomNavLabel, isFavActive && styles.bottomNavLabelActive]}>מועדפים</Text>
        </TvFocusable>
        <TvFocusable style={[styles.bottomNavItem, isSearchActive && styles.bottomNavItemActive]}
          onPress={() => { setShowProfile(false); setShowSupportPage(false);
                           setShowSearchScreen(true);
                           setTimeout(() => phoneSearchRef.current?.focus(), 60); }}>
          {isSearchActive && <Flare style={styles.bottomNavFlare} />}
          <Image source={NAV_SEARCH}
            style={[styles.bottomNavIcon, isSearchActive && styles.bottomNavIconActive]} />
          <Text style={[styles.bottomNavLabel, isSearchActive && styles.bottomNavLabelActive]}>חיפוש</Text>
        </TvFocusable>
        <TvFocusable style={[styles.bottomNavItem, isHomeActive && styles.bottomNavItemActive]}
          onPress={() => { closeSearchScreen(); setShowProfile(false);
                           setShowSupportPage(false);
                           setCategory('הכל'); clearSearch(); }}>
          {isHomeActive && <Flare style={styles.bottomNavFlare} />}
          <Image source={isHomeActive ? NAV_HOME_ON : NAV_HOME}
            style={[styles.bottomNavIcon, isHomeActive && styles.bottomNavIconActive]} />
          <Text style={[styles.bottomNavLabel, isHomeActive && styles.bottomNavLabelActive]}>בית</Text>
        </TvFocusable>
      </View>
    </View>
  );

  // ── קטגוריות שהן לשונית בסרגל אינן מקבלות גם צ'יפ ─────────────────
  // "מועדפים" הוא גם קטגוריה וגם לשונית. בחירה בלשונית הדליקה אותה
  // בסרגל **וגם** ציירה צ'יפ אדום עם ✕ למעלה — שני סימונים לאותו מצב,
  // בשני קצוות של המסך, וה-✕ עושה בדיוק מה שלחיצה על "בית" עושה.
  // הצ'יפ נשאר למה שהוא באמת: סינון תוכן שאין לו לשונית משלו.
  const NAV_CATEGORIES = ['מועדפים'];
  const catsButton = category => (
    <View style={styles.catsRow}>
      {category !== 'הכל' && !NAV_CATEGORIES.includes(category) && (
        <TvFocusable
          onPress={() => { setCategory('הכל'); clearSearch(); }}
          style={styles.activeCatChip}>
          <Text style={styles.activeCatChipTxt}>✕  {category}</Text>
        </TvFocusable>
      )}
      <TvFocusable
        onPress={() => setShowCatModal(true)}
        style={styles.catsModalBtn}>
        <Text style={styles.catsModalBtnTxt}>≡  קטגוריות</Text>
      </TvFocusable>
    </View>
  );

  // ── Netflix-style category overlay ──
  const CatModal = (
    <Modal
      visible={showCatModal}
      transparent
      animationType="fade"
      onRequestClose={() => setShowCatModal(false)}>
      <View style={styles.catOverlay}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.catScrollContent}>
          {allCategories.map(c => (
            <TvFocusable
              key={c}
              onPress={() => { setCategory(c); clearSearch(); setShowCatModal(false); }}
              style={styles.catOverlayItem}
              activeOpacity={0.65}>
              <Text style={[styles.catOverlayText, category === c && styles.catOverlayTextActive]}>
                {catName(c)}
              </Text>
            </TvFocusable>
          ))}
        </ScrollView>
        <TvFocusable style={styles.catCloseBtn} onPress={() => setShowCatModal(false)} activeOpacity={0.85}>
          <MetalFill />
          <Text style={styles.catCloseTxt}>✕</Text>
        </TvFocusable>
      </View>
    </Modal>
  );

  // ── User menu modal ──

  // ── דף חיפוש ייעודי (טלפון בלבד) ─────────────────────────────────────────
  //
  // דוד: "תוסיפי בטלפון... אין סרגל חיפוש למעלה שלוחצים על החיפוש זה מעביר
  // כאילו לדף מיוחד לחיפוש ... ככה החיפוש יותר טוב יותר יפה". בטלוויזיה
  // שום דבר לא השתנה — הסרגל העליון נשאר כפי שהיה.
  //
  // View רגיל ולא Modal, בכוונה: לחיצה על תוצאה פותחת את MovieDetailModal,
  // שהוא Modal אמיתי. אם הדף הזה היה גם Modal, זה היה בדיוק אותו מחלקת
  // באג שתוקנה עכשיו בבורר העונות — שני חלונות Dialog מוערמים זה על זה
  // (ראה ההסבר המלא ליד seasonPickerWrap). כ-View, חלון ה-Dialog היחיד
  // שנפתח הוא זה של MovieDetailModal עצמו, ודף החיפוש פשוט ממשיך להתקיים
  // מתחתיו — כך שסגירת הפרטים מחזירה בדיוק לתוצאות החיפוש כפי שהיו.
  // ── עמוד הפרופיל (טלפון) ─────────────────────────────────────────────
  // מצויר **לפני** BottomNav בעץ, ולכן הסרגל נשאר מעליו ונראה כל הזמן.
  // אין כאן ✕: היציאה היא לחיצה על לשונית אחרת, או "אחורה" — בדיוק כמו
  // בכל עמוד אחר. מרווח תחתון בגובה הסרגל, כדי שהשורה האחרונה לא תיחתך.
  const ProfilePage = has(3) && (
    <SwipePane pos={pager.pos} index={3} active={page === 3} style={styles.profilePage}>
      <AuroraBackdrop height={300} />
      <View style={styles.profileHeader}>
        <Text style={styles.profileTitle}>פרופיל</Text>
      </View>
      <ProfilePanel
        user={user}
        historyCount={history.length}
        discordUrl={DISCORD_URL}
        onPick={runAccountAction}
        onNavigate={(screen, params) => navigation.navigate(screen, params)}
        onSupport={openSupport}
        contentStyle={styles.profileBody}
      />
    </SwipePane>
  );

  const SupportPage = has(4) && (
    <SwipePane pos={pager.pos} index={4} active={page === 4} style={styles.profilePage}>
      <AuroraBackdrop height={300} />
      <View style={styles.supportHeader}>
        <Text style={styles.profileTitle}>תמיכה וביקורות</Text>
        <Text style={styles.supportSub}>מה חושבים על ZOVEX, ואיך לדווח על תקלה</Text>
      </View>
      {/* ‎bottomInset‎: הסרגל יורד עם המקלדת (ראה BottomNav), ולכן גם
          הריפוד שמפנה לו מקום. בלי זה נפער חלל ריק מעל המקלדת בדיוק
          בזמן הכתיבה. */}
      <SupportPanel
        user={user}
        onNeedLogin={startSignIn}
        bottomInset={keyboardUp ? 0 : BOTTOM_CHROME}
        active={page === 4}
      />
    </SwipePane>
  );

  // ── העיצוב של דף החיפוש ─────────────────────────────────────────────
  // דוד: "החיפוש נראה לי לא יפה".
  //
  // מה היה: מסך שחור שטוח, מלבן עם מסגרת אדומה מלאה סביב שדה הטקסט,
  // ושתי שורות של צ'יפים זהים בלי שום היררכיה ביניהם. האדום הוא צבע
  // ההדגשה של האפליקציה — כשהוא מצייר מסגרת שלמה סביב תיבה שעוד לא
  // נגעו בה, הוא מאבד את המשמעות שלו, וכל מה שנשאר זה "מלבן אדום".
  //
  // מה עכשיו: אותו זוהר של שאר המסכים מאחורי החלק העליון, קפסולת
  // זכוכית אחת עם זכוכית מגדלת בקצה הימני (שם העין מתחילה בעברית),
  // האדום נשמר **רק** לצ'יפ שנבחר, ושורת מניין תוצאות שמסיימת את
  // אזור הסינון בקו דק. ההתנהגות לא נגעה: אותו ‎handleSearchChange‎,
  // אותם צ'יפים, אותה רשת ואותו ‎clearSearch‎.
  const PhoneSearchScreen = has(1) && (
    <SwipePane pos={pager.pos} index={1} active={page === 1} style={styles.searchScreen}>
      <AuroraBackdrop height={300} />
      <View style={styles.searchScreenHeader}>
        <View style={styles.searchScreenInputWrap}>
          <Image source={NAV_SEARCH} style={styles.searchGlyph} />
          {/* המיקוד ניתן בלחיצה על הלשונית ולא בהחלקה, כדי שהמקלדת לא תקפוץ. */}
          <TextInput
            ref={phoneSearchRef}
            style={styles.searchScreenInput}
            placeholder="מה בא לך לצפות בו?"
            placeholderTextColor="rgba(255,255,255,0.35)"
            value={search}
            onChangeText={handleSearchChange}
            returnKeyType="search"
            textAlign="right"
          />
        </View>
        <TvFocusable
          style={styles.searchScreenCloseBtn}
          hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
          accessibilityRole="button"
          accessibilityLabel="סגור חיפוש"
          onPress={() => {
            setShowSearchScreen(false); clearSearch();
            setSearchFilterCat('הכל'); setSearchFilterYear('all');
          }}>
          <Text style={styles.searchScreenCloseTxt}>✕</Text>
        </TvFocusable>
      </View>

      {/* חיפוש חכם יותר: ז'אנר ושנה, מצטרפים לטקסט ולא מחליפים אותו.
          דוד: "שאפשר לחפש לפי ז'אנרים שנת יציאה... חיפוש חכם יותר". */}
      <View style={styles.searchFilters}>
        <RowScroll style={styles.hScroll}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          <TvFocusable
            style={[styles.filterChip, searchFilterCat === 'הכל' && styles.filterChipActive]}
            onPress={() => setSearchFilterCat('הכל')}>
            {searchFilterCat === 'הכל' && <MetalFill />}
            <Text style={[styles.filterChipTxt, searchFilterCat === 'הכל' && styles.filterChipTxtActive]}>
              הכל
            </Text>
          </TvFocusable>
          {searchGenreOptions.map(c => (
            <TvFocusable key={c}
              style={[styles.filterChip, searchFilterCat === c && styles.filterChipActive]}
              onPress={() => setSearchFilterCat(c)}>
              {searchFilterCat === c && <MetalFill />}
              <Text style={[styles.filterChipTxt, searchFilterCat === c && styles.filterChipTxtActive]}>
                {catName(c)}
              </Text>
            </TvFocusable>
          ))}
        </RowScroll>
        <RowScroll style={styles.hScroll}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          {YEAR_FILTERS.map(f => (
            <TvFocusable key={f.key}
              style={[styles.filterChip, searchFilterYear === f.key && styles.filterChipActive]}
              onPress={() => setSearchFilterYear(f.key)}>
              {searchFilterYear === f.key && <MetalFill />}
              <Text style={[styles.filterChipTxt, searchFilterYear === f.key && styles.filterChipTxtActive]}>
                {f.label}
              </Text>
            </TvFocusable>
          ))}
        </RowScroll>
      </View>

      {/* מניין תוצאות: שורה אחת שאומרת למשתמש שהסינון שלו עשה משהו.
          בלי זה צ'יפ שמחזיר שתי תוצאות ורשת חצי ריקה נראים כמו תקלה.
          מוצג רק כשיש חיפוש או סינון — אחרת זה סתם מספר הקטלוג. */}
      {qTokens.length || searchFilterCat !== 'הכל' || searchFilterYear !== 'all' ? (
        <View style={styles.searchMetaRow}>
          <Text style={styles.searchMetaTxt}>
            {`${searchScreenItems.length} תוצאות`}
          </Text>
        </View>
      ) : null}

      <FlatList
        key={`phone-search-${NUM_COLS}`}
        data={Array.isArray(searchScreenItems) ? searchScreenItems.filter(item => item && item.id) : []}
        keyExtractor={item => String(item?.id || '')}
        numColumns={NUM_COLS}
        columnWrapperStyle={IS_TV ? styles.gridRow : undefined}
        contentContainerStyle={styles.grid}
        keyboardShouldPersistTaps="handled"
        renderItem={renderGridItem}
        ListEmptyComponent={
          // "אין תוצאות" מוצג גם כשהריק נגרם רק מצ'יפ ז'אנר/שנה בלי טקסט
          // בכלל — לא רק כש-qTokens לא ריק. בלי זה "התחילו להקליד" הוצג
          // גם כשהמשתמש כבר בחר סינון ופשוט לא היו תוצאות.
          qTokens.length || searchFilterCat !== 'הכל' || searchFilterYear !== 'all' ? (
            <View style={styles.emptySearchWrap}>
              {/* פס אדום קצר במקום אימוג'י. אימוג'י כאייקון ממשק נראה
                  ילדותי ומשתנה בין מכשירים; הפס הוא אותו סימן שמופיע
                  בכל מצב ריק באפליקציה. */}
              <View style={styles.searchRule} />
              <Text style={styles.searchEmptyTitle}>לא נמצאו תוצאות</Text>
              <Text style={styles.searchEmptyTxt}>
                {search
                  ? `לא מצאנו כלום בשביל "${search}". נסו מילה אחרת או בדקו את האיות.`
                  : 'לא מצאנו כלום עם הסינון הזה. נסו ז\'אנר או שנה אחרים.'}
              </Text>
              <TvFocusable style={styles.emptyClearBtn} onPress={() => {
                clearSearch(); setSearchFilterCat('הכל'); setSearchFilterYear('all');
              }}>
                <Text style={styles.emptyClearTxt}>נקה חיפוש</Text>
              </TvFocusable>
            </View>
          ) : (
            <View style={styles.emptySearchWrap}>
              <View style={styles.searchRule} />
              <Text style={styles.searchEmptyTitle}>חפשו סרטים, סדרות וערוצים</Text>
              <Text style={styles.searchEmptyTxt}>
                התחילו להקליד, או בחרו ז'אנר ושנה
              </Text>
            </View>
          )
        }
      />
    </SwipePane>
  );

  // גוף הדף: בית (כל קטגוריה) ומועדפים. אותן רשימות בדיוק, פעם אחת בקוד.
  const mainBody = (cat, items, rowsMode) => (
    <>
      {rowsMode && !isLiveMode && !IS_TV ? null : (
        <>
          {TopBar}
          {/* מעל התוכן ומחוץ לרשימה, ולכן נראה תמיד. */}
          <FreeBar onSupport={openSupport} />
          {/* בטלוויזיה הרצועה בצד מחליפה את כפתור הקטגוריות. */}
          {!IS_TV && catsButton(cat)}
        </>
      )}
      {rowsMode ? (
        // A plain ScrollView mounted every category row (and its images) at
        // once, even ones far below the fold - with dozens of categories
        // that's a lot of images fetched on every app open. A vertical
        // FlatList only mounts rows near the viewport, same idea as the
        // existing per-row virtualization below.
        //
        // מפתח נפרד לכל מצב: שתי הרשימות מחזיקות שורות שונות לגמרי, ובלי
        // זה ה-FlatList היה משמר מיחזור תאים ומיקום גלילה מהמצב הקודם.
        <FlatList
          ref={IS_TV ? tvListRef : undefined}
          key={isLiveMode ? 'live-genre-rows' : 'netflix-rows'}
          data={isLiveMode ? kept.current.live : kept.current.rows}
          keyExtractor={row => row.title}
          renderItem={renderNetflixRow}
          // בדף השידורים החיים אין באנר גיבור ואין תחתית — נכנסים אליו כדי
          // למצוא ערוץ, וכל פיקסל שלמעלה דוחף את השורות מתחת לקיפול.
          ListHeaderComponent={isLiveMode ? null : heroHeader}
          ListFooterComponent={isLiveMode ? null : homeFooter}
          // ── למה הריפוד הזה כאן ולא ב-footer ──────────────────────────
          // התחתית תופסת כ-120dp קבועים: באנר הפרסומת (50) וסרגל הניווט
          // הצף שמעליו. עד כה הפיצוי על זה הגיע מה-footer — ובמצב
          // שידורים חיים אין footer כלל, ולכן **השורה האחרונה של
          // הערוצים יושבת מתחת לסרגל** ואי אפשר להגיע אליה. זה נראה
          // בסרטון מהשטח.
          //
          // ריפוד על הרשימה עצמה חל תמיד, בלי תלות בשאלה אם יש תחתית.
          contentContainerStyle={styles.rowsListContent}
          ListEmptyComponent={
            <View>
              {/* EmptyState ולא שורת טקסט חשופה: באפליקציה כבר קיים רכיב
                  למצב ריק (אייקון, כותרת, הסבר), וחלק מהמסכים פשוט לא
                  השתמשו בו — ולכן אותו מצב נראה שונה לגמרי לפי המסך שבו
                  נתקלת בו. */}
              <EmptyState
                emoji={isLiveMode ? '📡' : '🎬'}
                title={isLiveMode ? 'לא נמצאו ערוצים' : 'אין תוכן זמין'}
                desc={isLiveMode ? 'נסו שוב בעוד רגע' : 'משכו למטה כדי לרענן'}
              />
              {/* כשהריק נגרם מכשל אימות — להגיד את זה.
                  דווח מקופסת TV ישנה: "אין תוכן", בלי שום רמז למה. הסיבה
                  האמיתית הייתה שלחיצת היד נכשלה במכשיר עצמו, ואי אפשר היה
                  לדעת את זה בלי גישה פיזית. מוצג כאן ולא נשלח לשרת, כי
                  ‎/feedback/send‎ עצמו מוגן באותו אימות — כלומר הוא נכשל
                  בדיוק במכשירים שצריך לאבחן. */}
              {!!zvFail && <Text style={styles.emptyWhy}>{zvFail}</Text>}
            </View>
          }
          showsVerticalScrollIndicator={false}
          // אותו נימוק בדיוק כמו בשורה האופקית: מה שמנותק מהעץ אינו יעד
          // focus, ולכן החץ למטה לא מוצא לאן לרדת. כאן שומרים על חלון
          // צנוע — כל שורה היא רשימה בפני עצמה, והטלוויזיה חלשה.
          removeClippedSubviews={!IS_TV}
          // כל שורה כאן היא רשימה שלמה בפני עצמה, ולכן כל מסך נוסף בחלון
          // מכפיל את מספר הכרטיסים המחוברים. windowSize=3 הוא שורה-שתיים
          // מעבר לקצה — די והותר כדי שלחץ למטה יהיה לאן לרדת.
          initialNumToRender={IS_TV ? 3 : 3}
          maxToRenderPerBatch={2}
          updateCellsBatchingPeriod={IS_TV ? 30 : 50}
          windowSize={IS_TV ? 3 : 5}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => load(true, user)} tintColor={colors.primary} />
          }
        />
      ) : (
        <FlatList
            ref={IS_TV ? tvListRef : undefined}
            key={`search-grid-${NUM_COLS}`}
            data={Array.isArray(items) ? items.filter(item => item && item.id) : []}
            keyExtractor={item => String(item?.id || '')}
            numColumns={NUM_COLS}
            columnWrapperStyle={IS_TV ? styles.gridRow : undefined}
            contentContainerStyle={styles.grid}
            initialNumToRender={IS_TV ? 12 : 9}
            maxToRenderPerBatch={IS_TV ? 6 : 9}
            updateCellsBatchingPeriod={IS_TV ? 30 : 50}
            windowSize={IS_TV ? 3 : 5}
            removeClippedSubviews={!IS_TV}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => load(true, user)} tintColor={colors.primary} />
            }
            renderItem={renderGridItem}
            ListEmptyComponent={
              cat === 'היסטוריה' ? (
                <View style={styles.historyEmpty}>
                  <Text style={styles.historyEmptyTitle}>עדיין לא צפית בשום דבר</Text>
                  <Text style={styles.historyEmptyDesc}>ההיסטוריה שלך תופיע כאן</Text>
                </View>
              ) : cat === 'מועדפים' && !qTokens.length ? (
                <View style={styles.historyEmpty}>
                  <Text style={styles.historyEmptyTitle}>עדיין אין לך מועדפים</Text>
                  <Text style={styles.historyEmptyDesc}>{t('home.favoritesEmpty')}</Text>
                </View>
              ) : cat === DOWNLOADS_CATEGORY ? (
                <View style={styles.historyEmpty}>
                  <Text style={styles.historyEmptyTitle}>עדיין לא הורדת שום דבר</Text>
                  <Text style={styles.historyEmptyDesc}>הורידו סרטים וסדרות ממסך הפרטים כדי לצפות גם בלי אינטרנט</Text>
                </View>
              ) : IS_TV && qTokens.length ? (
                // SCREEN_BY_SCREEN §5: "הסבר קצר ואפשרות לשנות חיפוש" —
                // לא רק "לא נמצאו תוצאות". clearSearch היא אותה פונקציה
                // שכפתור ה-✕ בתיבת החיפוש כבר קורא לה.
                <View style={styles.emptySearchWrap}>
                  {/* אותו מצב ריק כמו בדף החיפוש — פס במקום אימוג'י. */}
                  <View style={styles.searchRule} />
                  <Text style={styles.searchEmptyTitle}>לא נמצאו תוצאות</Text>
                  <Text style={styles.searchEmptyTxt}>
                    {`לא מצאנו כלום בשביל "${search}". נסו מילה אחרת או בדקו את האיות.`}
                  </Text>
                  <TvFocusable style={styles.emptyClearBtn} onPress={clearSearch}>
                    <Text style={styles.emptyClearTxt}>נקה חיפוש</Text>
                  </TvFocusable>
                </View>
              ) : (
                <View style={styles.emptySearchWrap}>
                  <View style={styles.searchRule} />
                  {/* כאן אף אחד לא חיפש: זו קטגוריה ריקה. */}
                  <Text style={styles.searchEmptyTitle}>אין כאן תוכן כרגע</Text>
                  <Text style={styles.searchEmptyTxt}>בחרו קטגוריה אחרת</Text>
                </View>
              )
            }
          />
      )}
    </>
  );

  return (
    <View style={styles.container}>
      {IS_TV ? (
        <>
          <AuroraBackdrop />
          {mainBody(homeCat, kept.current.grid, isNetflixMode || isLiveMode)}
        </>
      ) : (
        // המחווה עוטפת רק את הדפים, לא את החלונות שנפתחים מעליהם.
        <View style={styles.pages} {...pager.panHandlers}>
          <SwipePane pos={pager.pos} index={0} active={page === 0} style={styles.pageBase}>
            <AuroraBackdrop />
            {mainBody(homeCat, kept.current.grid, isNetflixMode || isLiveMode)}
          </SwipePane>
          {PhoneSearchScreen}
          {has(2) && (
            <SwipePane pos={pager.pos} index={2} active={page === 2} style={styles.pageBase}>
              <AuroraBackdrop height={300} />
              {mainBody('מועדפים', favItems, false)}
            </SwipePane>
          )}
          {ProfilePage}
          {SupportPage}
        </View>
      )}

      {liveChannel && (
        <LiveChannelModal
          channel={liveChannel}
          onPlay={playLiveChannel}
          onClose={() => setLiveChannel(null)}
        />
      )}

      {/* isFocused ולא רק detailItem: זהו Modal אמיתי, ובאנדרואיד Modal נפתח
          בחלון נפרד מעל הכל — כולל מעל מסך הנגן. הפריט נשאר פתוח בכוונה
          כשעוברים לנגן (כדי שהצופה יחזור לבחור את הפרק הבא), אבל אחרי מעבר
          דרך החלון הצף סדר החלונות התהפך והוא צף מעל הסרט: הצופה עשה "מסך
          מלא" מהחלון הצף וקיבל את דף הפרטים, ורק לחיצה על ✕ חשפה את הנגן
          שהיה שם כל הזמן.
          כאן רק *מפסיקים לצייר* אותו כשהמסך אינו הפעיל — ה-state נשמר,
          ולכן ההתנהגות של "לחזור ולבחור פרק הבא" נשארת בדיוק כשהייתה. */}
      {/* ── תפריט הצד (טלוויזיה) ───────────────────────────────────────
          נפתח כשה-focus נכנס אליו ונסגר כשהוא יוצא. הבחירה היא בדיוק
          אותה בחירה שהחלון עשה: קטגוריה + ניקוי חיפוש. */}
      {IS_TV && (
        <TvSidebar
          categories={allCategories}
          current={category}
          catName={catName}
          grab={tvMenuGrab}
          onOpenChange={onTvMenuOpen}
          onPick={c => { setCategory(c); clearSearchRef.current?.(); goToTvContent(); }}
        />
      )}

      {detailItem && isFocused && (
        <MovieDetailModal
          item={detailItem}
          allMovies={movies}
          pairOf={pairOf}
          seriesMap={seriesMap}
          dubChoice={dubChoice}
          onClose={() => setDetailItem(null)}
          onPlayDirect={handlePlayDirect}
          downloadedIds={downloadedIds}
          downloadingId={downloadingId}
          downloadProgress={downloadProgress}
          onDownload={handleDownloadItem}
          onDeleteDownload={handleDeleteDownload}
          onCancelDownload={handleCancelDownload}
          favIds={favIds}
          onToggleFavorite={user?.id ? toggleFavorite : null}
          historyIds={historyIds}
          onRemoveFromHistory={user?.id ? handleRemoveFromHistory : null}
        />
      )}

      {preparingPlaybackId && (
        <View style={styles.prepOverlay}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.prepTxt}>מכין לצפייה...</Text>
        </View>
      )}

      {CatModal}


      {/* ── עמוד התמיכה (טלפון) ────────────────────────────────────────
          מצויר לפני BottomNav בעץ ועם zIndex נמוך משלו, ולכן הסרגל נשאר
          מעליו ונראה כל הזמן — בדיוק כמו בעמוד הפרופיל. זו כל הבקשה:
          הכניסה לתמיכה היא כמו שאר הלשוניות, ולא מסך שבולע את הניווט. */}

      {/* ‎IS_TV‎ בנפרד: בטלוויזיה אין סרגל תחתון ממילא, והמקלדת שם היא
          חלון מערכת — הסתרת הבאנר הייתה רק מקפיצה את הפריסה. */}
      {BottomNav}

      {/* בועת התמיכה הצפה הוסרה — היא עברה לסרגל התחתון. ראה ההערה שם:
          היא כיסתה פוסטרים ותגי LIVE, והתחתית כבר נשאה שלוש שכבות. */}

      <SupportModal
        visible={showSupport}
        onClose={() => setShowSupport(false)}
        user={user}
        onLoginWithGoogle={startSignIn}
      />

      <UpdateDialog active={isFocused && !liveChannel} />

      <Modal
        visible={showDonation}
        transparent
        animationType="fade"
        onRequestClose={cancelDonation}>
        <View style={styles.donOverlay}>
          <View style={styles.donCard}>
            {/* X לסגירה — נגיש גם בשלט וגם באצבע, כדי שתמיד תהיה יציאה ברורה.
                והוא סוגר בלבד — ראה ‎[X_MEANS_STAY]‎. */}
            <TvFocusable style={styles.donClose} onPress={cancelDonation}>
              <Text style={styles.donCloseTxt}>✕</Text>
            </TvFocusable>
            <ZovexMark height={34} style={styles.donEmoji} />
            <Text style={styles.donTitle}>עזרו לנו לשפר את האפליקציה</Text>
            <Text style={styles.donBody}>
              {rtl('ZOVEX פועל ללא מטרות רווח ובהתנדבות מלאה.\nתרומה קטנה תעזור לנו לשפר את איכות האפליקציה,\nלשדרג את הנגנים ולהוסיף עוד תכנים כיפיים לצפייה')}
            </Text>
            <TvFocusable
              style={styles.donBitBtn}
              activeOpacity={0.85}
              onPress={() => Linking.openURL('https://www.bitpay.co.il/app/me/F062649F-7124-4CDF-88DD-A1FEA14185EB').catch(() => {})}>
              <Text style={styles.donBitTxt}>תרום בביט</Text>
            </TvFocusable>
            <TvFocusable
              style={styles.donContinueBtn}
              activeOpacity={0.85}
              /* בטלוויזיה ה-focus מתחיל דווקא כאן ולא על כפתור התרומה: בשלט
                 אין "לחיצה מחוץ לחלון", ולכן אם ה-focus נוחת על התרומה המשתמש
                 נתקע ולא מצליח לצאת מהחלון בכלל. */
              // focusNow ולא hasFocus: החלון נפתח מעל כרטיס ממוקד, ובקשה
              // רגילה ויתרה לפעמים ל-✕ — ואז אישור סגר במקום להמשיך.
              focusNow={IS_TV}
              onPress={handleDonationContinue}>
              <MetalFill />
              <Text style={styles.donContinueTxt}>המשך לצפייה</Text>
            </TvFocusable>
          </View>
        </View>
      </Modal>

      {/* אישור יציאה. בשלט אין "לחיצה מחוץ לחלון", ולכן ה-focus חייב להתחיל
          על "לא" — הכפתור הבטוח — ושתי האפשרויות חייבות להיות נגישות. */}
      <Modal
        visible={showExit}
        transparent
        animationType="fade"
        onRequestClose={() => setShowExit(false)}>
        <View style={styles.donOverlay}>
          <View style={styles.exitCard}>
            <View style={styles.donIcon}><Ico name="exit" size={26} color={colors.text} /></View>
            <Text style={styles.donTitle}>לצאת מ-ZOVEX?</Text>
            <View style={styles.exitRow}>
              <TvFocusable
                style={styles.exitNoBtn}
                activeOpacity={0.85}
                focusNow={IS_TV}
                onPress={() => setShowExit(false)}>
                <MetalFill />
                <Text style={styles.exitNoTxt}>לא, להישאר</Text>
              </TvFocusable>
              <TvFocusable
                style={styles.exitYesBtn}
                activeOpacity={0.85}
                onPress={() => { setShowExit(false); BackHandler.exitApp(); }}>
                <Text style={styles.exitYesTxt}>כן, לצאת</Text>
              </TvFocusable>
            </View>
          </View>
        </View>
      </Modal>

      {/* אחרון בעץ בכוונה — כך הוא מצויר מעל כל שאר התוכן (כולל
          BottomNav והבועה הצפה) בלי תלות ב-zIndex. ראה ההסבר המלא ליד
          PhoneSearchScreen. */}
      {/* שלט הבדיקה. אחרון מכולם, כדי שיהיה מעל הכול, ורק במצב הבדיקה —
          על מכשיר של משתמש הוא לא קיים בעץ בכלל. */}
      {IS_TV_EMULATED && <TvRemote />}
    </View>
  );
}

const styles = StyleSheet.create(tvStyles({
  container: {flex: 1, backgroundColor: colors.bg},
  pages: {flex: 1, overflow: 'hidden'},
  pageBase: {backgroundColor: colors.bg},
  heroGap: {height: 64},
  topBarFloat: {position: 'absolute', top: 0, left: 0, right: 0},
  exitCard: {
    backgroundColor: colors.surface, borderRadius: 30, paddingVertical: 28,
    borderWidth: 1, borderColor: colors.rimHi,
    paddingHorizontal: 26, width: '86%', maxWidth: 460, alignItems: 'center',
  },
  exitRow: {flexDirection: 'row-reverse', gap: 12, marginTop: 22},
  exitNoBtn: {
    backgroundColor: colors.silver, borderRadius: radius.button, overflow: 'hidden',
    paddingVertical: 14, paddingHorizontal: 26,
  },
  exitNoTxt: {color: colors.ink, fontSize: 16, fontWeight: '800'},
  exitYesBtn: {
    backgroundColor: colors.glass, borderRadius: radius.button,
    borderWidth: 1, borderColor: colors.glassBorder,
    paddingVertical: 14, paddingHorizontal: 26,
  },
  exitYesTxt: {color: colors.text, fontSize: 16, fontWeight: '700'},
  center: {flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.bg},
  loadingText: {color: colors.textSecondary, marginTop: 12, fontSize: 14},

  // ── First-launch sign-in screen ──
  signInScreen: {
    flex: 1, backgroundColor: '#050506',
    ...(IS_TV ? {justifyContent: 'center', alignItems: 'center'} : {justifyContent: 'flex-end'}),
  },
  signInTop: IS_TV ? {marginBottom: 6} : {
    position: 'absolute', left: 0, right: 0, alignItems: 'center',
    top: Math.max(8, Math.round(SH * SIGNIN_Y - SIGNIN_LOGO * 0.375)),
  },
  signInBox: {width: '100%', maxWidth: 480, alignSelf: 'center', alignItems: 'center',
              paddingHorizontal: 26, paddingBottom: IS_TV ? 0 : Math.round(Math.max(18, SH * 0.045))},
  signInTitle: {color: colors.text, fontSize: Math.round(32 * UI_SCALE), fontWeight: '900', marginBottom: 6},
  signInSub: {color: colors.textSecondary, fontSize: 16, marginBottom: IS_TV ? 22 : 28, textAlign: 'center'},
  googleBtn: {
    width: '100%', maxWidth: 420, backgroundColor: colors.silver, borderRadius: radius.button, overflow: 'hidden',
    flexDirection: 'row-reverse', gap: 11, justifyContent: 'center',
    paddingVertical: 17, alignItems: 'center', marginBottom: 8,
    elevation: 8, shadowColor: colors.auroraRed,
  },
  googleIcon: {width: 21, height: 21},
  googleBtnText: {color: colors.ink, fontSize: 16, fontWeight: '800'},
  skipBtn: {width: '100%', maxWidth: 420, paddingVertical: 15, alignItems: 'center'},
  skipBtnText: {color: colors.text, fontSize: 15, fontWeight: '600'},
  signInLegal: {color: colors.textMuted, fontSize: 12, textAlign: 'center', marginTop: 12, paddingHorizontal: 12, lineHeight: 19},
  signInLegalLink: {color: colors.text, fontWeight: '700', textDecorationLine: 'underline'},

  // ── Top bar ──
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: IS_TV ? 'space-between' : 'flex-end',
    paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8,
    // אותו ריפוד כמו לתוכן: אחרת הלוגו יושב מתחת לתפריט הצד.
    paddingRight: IS_TV ? OVERSCAN_X : 16,
    paddingLeft: IS_TV ? 16 + TV_RAIL : 16,
  },
  appTitle: {color: colors.primary, fontSize: Math.round(24 * UI_SCALE), fontWeight: '900',
             letterSpacing: Math.round(7 * UI_SCALE), flexShrink: 1,
             textShadowColor: colors.glowRed, textShadowOffset: {width: 0, height: 0}, textShadowRadius: 14},
  // כפתור התמיכה בטלוויזיה — יושב בסרגל העליון, שם ה-D-pad מגיע אליו.
  tvSupportBtn: {
    backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder,
    borderRadius: BTN_R, paddingHorizontal: 16, paddingVertical: 8,
    marginHorizontal: 8,
  },
  tvSupportTxt: {color: colors.text, fontSize: 13, fontWeight: '700'},
  signInBtn: {
    backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder,
    borderRadius: BTN_R, paddingHorizontal: 16, paddingVertical: 8,
  },
  signInTxt: {color: '#fff', fontSize: 13, fontWeight: '700'},
  userBtn: {padding: 2},
  userAvatar: {width: 34, height: 34, borderRadius: 17},
  userAvatarFallback: {
    width: 34, height: 34, borderRadius: 17, backgroundColor: colors.primary,
    justifyContent: 'center', alignItems: 'center',
  },

  // ── HeroBanner ──
  // טלפון: כרטיס מעוגל + שוליים + קו זכוכית דק + זוהר אדום עדין מתחתיו.
  // טלוויזיה: נשאר רצועה במסך מלא כמו קודם (בלי שינוי).
  hero: IS_TV
    ? {width: '100%', height: HERO_H, backgroundColor: colors.bg}
    : {
        marginBottom: 6, height: HERO_H, overflow: 'hidden', backgroundColor: colors.bg,
      },
  heroBg: {width: '100%', height: HERO_H, justifyContent: 'flex-end'},
  heroContent: {padding: 18, paddingBottom: IS_TV ? 40 : 34},
  heroYear: {
    color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '700', textAlign: IS_TV ? 'right' : 'center',
    marginBottom: 4, textShadowColor: 'rgba(0,0,0,0.7)', textShadowOffset: {width: 0, height: 1},
    textShadowRadius: 4,
  },
  heroTitle: {
    color: colors.text, fontSize: font.hero, fontWeight: '900', textAlign: IS_TV ? 'right' : 'center',
    textShadowColor: 'rgba(0,0,0,0.8)', textShadowOffset: {width: 0, height: 2},
    textShadowRadius: 8, marginBottom: 6,
  },
  heroDesc: {
    color: 'rgba(255,255,255,0.82)', fontSize: font.body, textAlign: IS_TV ? 'right' : 'center',
    lineHeight: 20, marginBottom: 14,
    textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: {width: 0, height: 1}, textShadowRadius: 4,
  },
  heroBtns: {flexDirection: IS_TV ? 'row' : 'row-reverse', justifyContent: IS_TV ? 'flex-end' : 'center', gap: 10},
  // לבן מכוון, לא token: הכפתור יושב על תמונה לא ידועה מראש (כל פוסטר),
  // ולבן אטום על שחור הוא מה ששומר ניגודיות קריאה בוודאות בכל תמונה.
  // אדום המותג נשאר ממוקד בכפתורים שיושבים על משטח קבוע (לא על תמונה) —
  // ראה playBtn בחלון הפרטים.
  heroBtnPlay: {backgroundColor: colors.silver, overflow: 'hidden', flexDirection: 'row-reverse', gap: 9,
                alignItems: 'center', justifyContent: 'center', ...(IS_TV ? {} : {flex: 1, maxWidth: 200}),
                paddingVertical: 14, paddingHorizontal: Math.round(24 * UI_SCALE), borderRadius: radius.button,
                elevation: 8, shadowColor: colors.auroraRed},
  heroBtnPlayText: {color: colors.ink, fontSize: Math.round(16 * UI_SCALE), fontWeight: '800'},
  // זכוכית: משטח כהה + קו דק, קריא על כל פוסטר.
  heroBtnInfo: {
    backgroundColor: 'rgba(17,18,22,0.72)', alignItems: 'center', justifyContent: 'center',
    ...(IS_TV ? {} : {flex: 1, maxWidth: 200}),
    paddingVertical: 14, paddingHorizontal: Math.round(18 * UI_SCALE),
    borderRadius: radius.button, borderWidth: 1, borderColor: colors.glassBorder,
  },
  heroBtnInfoText: {color: colors.text, fontSize: Math.round(16 * UI_SCALE), fontWeight: '700'},
  heroDots: {position: 'absolute', bottom: 12, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 6},
  heroDot: {width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.35)'},
  heroDotActive: {backgroundColor: colors.primaryHi, width: 22},

  // ── Top bar search ──
  // העטיפה יורשת את ה-flex של תיבת החיפוש כדי שהסרגל העליון יישאר בדיוק
  // כפי שהיה; היא רק מוסיפה שכבה שאפשר לנווט אליה בשלט.
  searchTvWrap: {flex: 1, borderRadius: BTN_R},
  searchWrapper: {
    flex: 1, marginHorizontal: 10, borderRadius: BTN_R, borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.06)', overflow: 'hidden',
  },
  searchInput: {
    color: '#fff', fontSize: 14, paddingHorizontal: 14, paddingVertical: 8,
  },

  // כפתור החיפוש בטלפון (מחליף את תיבת הטקסט) מקובץ עם האווטאר בקצה הסרגל.
  topBarRightGroup: {flexDirection: 'row', alignItems: 'center', gap: 10},
  searchIconBtn: {width: 34, height: 34, justifyContent: 'center', alignItems: 'center'},
  topIcon: {width: 24, height: 24, tintColor: colors.text},

  // ── דף חיפוש ייעודי (טלפון) ──
  // כיסוי מלא, לא Modal — ראה ההסבר המלא ליד PhoneSearchScreen.
  searchScreen: {backgroundColor: colors.bg},
  // zIndex נמוך מזה של הסרגל (999), ולכן הסרגל נשאר מעליו — וזו כל
  // הנקודה: הפרופיל הוא עמוד מתחת לניווט, לא חלון שמכסה אותו.
  profilePage: {backgroundColor: colors.bg},
  profileHeader: {paddingHorizontal: 20, paddingTop: 18, paddingBottom: 6},
  profileTitle: {color: colors.text, fontSize: 28, fontWeight: '900', textAlign: 'right'},
  profileBody: {paddingBottom: 96},
  supportHeader: {paddingHorizontal: 20, paddingTop: 18, paddingBottom: 10},
  supportSub: {color: colors.textMuted, fontSize: font.caption, textAlign: 'right',
               marginTop: 2},
  // ‎row-reverse‎: מנוע הפריסה נעול על LTR (ראה i18n/lockLayoutDirection),
  // ולכן זה מה שמביא את השדה לקצה הימני ואת הסגירה לשמאלי.
  searchScreenHeader: {
    flexDirection: 'row-reverse', alignItems: 'center', gap: 8,
    paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10,
  },
  searchScreenCloseBtn: {
    width: 48, height: 48, borderRadius: 24, justifyContent: 'center', alignItems: 'center',
    backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder,
  },
  searchScreenCloseTxt: {color: colors.text, fontSize: 16, fontWeight: '700'},
  // קפסולה ולא מלבן, וגבול זכוכית ולא אדום: האדום באפליקציה אומר
  // "זה נבחר", ומסגרת אדומה סביב תיבה ריקה שוחקת אותו.
  searchScreenInputWrap: {
    flex: 1, height: 52, flexDirection: 'row-reverse', alignItems: 'center',
    paddingHorizontal: 18,
    borderRadius: radius.pill, borderWidth: 1, borderColor: colors.glassBorder,
    backgroundColor: colors.glass,
  },
  searchGlyph: {width: 19, height: 19, tintColor: colors.textSecondary, marginLeft: 10},
  searchScreenInput: {
    flex: 1, color: colors.text, fontSize: font.body, paddingVertical: 0,
  },
  // ── צ'יפי סינון (ז'אנר/שנה)) בדף החיפוש ──
  searchFilters: {paddingBottom: 2},
  // כל ScrollView אופקי במיכל אנכי חייב את זה — ראה LegalScreen.
  hScroll: {flexGrow: 0, flexShrink: 0},
  filterRow: {flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 5},
  // צ'יפ שלא נבחר הוא קו בלבד; הנבחר הוא היחיד שמתמלא. שתי שורות של
  // כפתורים ממולאים נראו כמו שתי שורות של "לחץ עליי", ובלי להבדיל ביניהם
  // גם לא היה אפשר לדעת מה כבר נבחר.
  filterChip: {
    paddingHorizontal: 17, paddingVertical: 9, borderRadius: radius.pill, overflow: 'hidden',
    backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.border,
  },
  filterChipActive: {backgroundColor: colors.silver, borderColor: colors.silver},
  filterChipTxt: {color: colors.textSecondary, fontSize: 13, fontWeight: '700'},
  filterChipTxtActive: {color: colors.ink},
  // קו דק שמסיים את אזור הסינון, ומפריד אותו מהרשת.
  searchMetaRow: {
    paddingHorizontal: 18, paddingTop: 8, paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  searchMetaTxt: {color: colors.textMuted, fontSize: 12, fontWeight: '700',
                  textAlign: 'right'},
  searchRule: {width: 44, height: 3, borderRadius: 2,
               backgroundColor: colors.primary, marginBottom: 14},
  searchEmptyTitle: {color: colors.text, fontSize: 18, fontWeight: '800',
                     textAlign: 'center'},
  searchEmptyTxt: {color: colors.textMuted, fontSize: 13, lineHeight: 19,
                   textAlign: 'center', marginTop: 6, maxWidth: 300},

  // ── Category button row ──
  catsRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end',
    paddingHorizontal: 14, paddingBottom: 6, gap: 8,
  },
  activeCatChip: {
    backgroundColor: colors.focusTint, borderWidth: 1, borderColor: colors.rimHi,
    borderRadius: BTN_R, paddingHorizontal: 15, paddingVertical: 10,
  },
  activeCatChipTxt: {color: colors.primaryHi, fontSize: 13, fontWeight: '700'},
  catsModalBtn: {
    backgroundColor: colors.glass, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder,
    borderRadius: radius.pill, paddingHorizontal: Math.round(18 * UI_SCALE), paddingVertical: 11,
  },
  catsModalBtnTxt: {color: colors.text, fontSize: Math.round(14 * UI_SCALE), fontWeight: '700'},


  // ── Netflix-style category overlay ──
  catOverlay: {
    flex: 1, backgroundColor: 'rgba(8,8,10,0.96)',
    alignItems: 'center',
  },
  catScrollContent: {
    alignItems: 'center', paddingTop: 60, paddingBottom: 120, width: SW,
  },
  catOverlayItem: {
    paddingVertical: 14, paddingHorizontal: 40, width: SW, alignItems: 'center',
  },
  catOverlayText: {
    color: colors.textSecondary, fontSize: 21, fontWeight: '600', textAlign: 'center',
  },
  catOverlayTextActive: {
    color: colors.text, fontSize: 26, fontWeight: '900',
    textShadowColor: colors.glowRed, textShadowOffset: {width: 0, height: 0}, textShadowRadius: 16,
  },
  catCloseBtn: {
    position: 'absolute', bottom: 40,
    width: 58, height: 58, borderRadius: 29,
    backgroundColor: colors.silver, overflow: 'hidden',
    justifyContent: 'center', alignItems: 'center',
  },
  catCloseTxt: {color: colors.ink, fontSize: 22, fontWeight: '700'},


  // ── Netflix rows ──
  // BOTTOM_CHROME: באנר (50) + הסרגל הצף (bottom:56 וגובהו ~62) + אוויר.
  // מרוכז כאן כדי שלא יתפזרו מספרי קסם שמתיישנים בנפרד.
  rowsListContent: {paddingBottom: IS_TV ? 24 : BOTTOM_CHROME,
                    paddingLeft: IS_TV ? TV_RAIL : 0},
  rowWrap: {marginBottom: 24 - ROW_AIR},
  // ‎+OVERSCAN_X‎: טלוויזיות רבות חותכות את שולי התמונה. גוגל מנחה
  // להשאיר 48dp בצדדים ו-27dp למעלה/למטה לכל מה שחייב להיראות.
  // הרקע והבאנר נשארים במסך מלא בכוונה — רק התוכן נכנס פנימה.
  rowHeader: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 + OVERSCAN_X, marginBottom: IS_TV ? 0 : 10, justifyContent: 'flex-end'},
  // מבטא אדום קטן ליד כותרת השורה — אותה שפה כמו הפס האדום שמסמן שידור חי,
  // רק כאן קבוע. באתר זה מגיע מ-gradient על הטקסט; כאן, בלי ליצור תלות
  // חדשה, פס צר ומעוגל נותן אפקט דומה בעלות אפסית.
  liveIconWrap: {marginRight: 8, justifyContent: 'center'},
  rowTitle: {color: colors.text, fontSize: font.section + 1, fontWeight: '800', textAlign: 'right', letterSpacing: 0.2},
  // ── למה flexGrow כאן ────────────────────────────────────────────
  //
  // דוד שלח סרטון של "המשך צפייה": שני כרטיסים שקופצים בין צד ימין
  // לצד שמאל של השורה, בלי שנגעו בהם. מדידה על הסרטון פריים-פריים
  // מראה בדיוק שני מצבים — תוכן צמוד ימין ותוכן צמוד שמאל — ומעבר
  // חד ביניהם, בלי שום תנועה באמצע.
  //
  // הסיבה: שורה עם שני כרטיסים (≈240dp) צרה מהמסך (≈390dp), ולכן
  // ל-ScrollView יש 150dp של אוויר, והיישור של התוכן בתוך האוויר הזה
  // נקבע בשכבה הנייטיבית — שם כיוון הפריסה של המכשיר הוא עברית, כלומר
  // RTL. בכל פעם שהרשימה נבנית מחדש (וזו בדיוק "המשך צפייה": כל חזרה
  // מהנגן משנה את ההיסטוריה), התוכן נמדד שוב ולרגע הוא יושב בקצה השני.
  // שורה מלאה לא סובלת מזה כי אין בה אוויר לקפוץ בתוכו.
  //
  // ‎flexGrow: 1‎ נותן למיכל התוכן את רוחב המסך גם כשיש בו שני כרטיסים,
  // כלומר אין יותר אוויר ואין מה ליישר; ‎justifyContent: 'flex-end'‎
  // משאיר את הכרטיסים בצד שבו הם נראים היום.
  //
  // ‎rowListFit‎ בלבד, ולא ברירת המחדל: בשורה שגולשת מהמסך היישור הזה
  // דוחף את הכרטיסים הראשונים אל מחוץ למיכל (ראו ההערה ב-NetflixRow).
  // בשמאל אין צורך ב-OVERSCAN: עמודת התפריט כבר מרחיקה מהקצה.
  rowList: {paddingLeft: 10, paddingRight: 10 + OVERSCAN_X, paddingVertical: ROW_AIR},
  rowListFit: {paddingLeft: 10, paddingRight: 10 + OVERSCAN_X, paddingVertical: ROW_AIR, flexGrow: 1,
               justifyContent: 'flex-end'},

  // ── Card ──
  // 14 ולא 10: אותו רדיוס עיגול שכבר כויל באתר (.zv-card__art), כדי
  // שהאפליקציה תרגיש כמו המשך של אותו עיצוב ולא כמו גרסה ישנה יותר.
  // עומק (DESIGN_SYSTEM_HE: "שכבות/צללים עדינים, לא מסגרות"). ה-margin
  // עבר לעטיפה כי היא העוטפת החיצונית עכשיו — ה-FlatList מודד לפי
  // CARD_W+10 במילא (getItemLayout), כך שזה לא זז.
  cardShadow: {marginHorizontal: CARD_MARGIN},
  // כרטיס שידור חי זוהר באדום (elevation + shadowColor צבעוני, אנדרואיד 9+).
  // בטלוויזיה לא: שם הסימון מצויר בנייטיב והצל רק מכביד.
  cardShadowLive: {},
  // הריווח מלמטה: בלעדיו מסגרת הסימון עברה על שורת השנה וחתכה אותה.
  card: IS_TV ? {borderRadius: radius.card, overflow: 'hidden', paddingBottom: 6} : {},
  // פס "המשך צפייה" על התמונה (לא מתחתיה) — cardImg כבר חותך
  // (overflow:hidden), אז flush לקצה התחתון נשאר בתוך הרדיוס המעוגל.
  progressTrack: {position: 'absolute', left: 0, right: 0, bottom: 0, height: 3,
                  backgroundColor: 'rgba(255,255,255,0.25)'},
  progressFill: {height: '100%', backgroundColor: colors.primary},
  // cardFocused ו-tvFocusRing הוסרו: ההדגשה כולה מצוירת בנייטיב, מיד עם
  // תזוזת החץ. ה-elevation עבר ל-translationZ שם, וה-shadow* שהיה כאן הוא
  // iOS בלבד ומעולם לא צויר באנדרואיד.
  cardImg: {width: '100%', borderRadius: radius.card, overflow: 'hidden', backgroundColor: colors.surfaceElevated},
  cardImgInner: {width: '100%', height: '100%', resizeMode: 'cover'},
  cardImgLive: {width: '100%', height: '100%', resizeMode: 'contain', padding: 8},
  noThumb: {width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center', backgroundColor: colors.surfaceElevated},
  thumbEmoji: {fontSize: 28},
  // גוש הטקסט של הכרטיס בגובה קבוע — ראה CARD_TEXT_H.
  cardText: {height: CARD_TEXT_H, overflow: 'hidden'},
  cardTitle: {color: colors.text, fontSize: font.cardTitle, lineHeight: CARD_TITLE_LH,
              fontWeight: '700', paddingTop: 5, paddingHorizontal: IS_TV ? 8 : 2, textAlign: 'right',
              height: CARD_TITLE_H, textAlignVertical: 'top'},
  badge: {position: 'absolute', top: 8, right: 8, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.glass, borderRadius: radius.pill,
          paddingHorizontal: 8, paddingVertical: 3,
          borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder},
  liveDot: {width: 5, height: 5, borderRadius: 3, backgroundColor: '#fff'},
  liveBadge: {backgroundColor: colors.primary, borderColor: colors.primaryHi},
  badgeText: {color: '#fff', fontSize: 10, fontWeight: '800'},
  // ‎row-reverse‎: המנוע נעול על LTR, וההתחלה העברית היא בימין.
  // תמיד מצויר, גם כשאין מה לכתוב בו: שורה שמופיעה רק לחלק מהפריטים
  // היא בדיוק מה שמשנה את גובה השורה באמצע גלילה.
  cardMetaRow: {flexDirection: 'row-reverse', alignItems: 'center', gap: 6,
                height: CARD_META_H, paddingHorizontal: IS_TV ? 8 : 2},
  cardMetaTxt: {color: colors.textMuted, fontSize: 11, fontWeight: '600',
                textAlign: 'right'},
  cardRate: {color: colors.primaryHi, fontSize: 11, fontWeight: '800'},
  epBadge: {position: 'absolute', bottom: 6, left: 6, right: 6, alignItems: 'center',
            backgroundColor: 'rgba(0,0,0,0.72)', borderRadius: BTN_R, paddingVertical: 3},
  epBadgeText: {color: '#fff', fontSize: 10, fontWeight: '800'},

  // ── Grid ──
  // paddingBottom מחושב מהסרגל התחתון ולא מספר שנבחר בעין. הסרגל צף
  // (position:absolute) ולכן הוא לא תופס מקום בפריסה, והרשימה גוללת
  // *מתחתיו* — כך שהשורה האחרונה הגיעה לסוף הגלילה והשמות נשארו מוסתרים
  // מאחוריו. 20 פיקסלים לא כיסו אפילו את המרווח מהקצה.
  //
  // הסרגל יושב ב-bottom:56, וגובהו padding 6 + 7 + אייקון 24 + תווית ~16
  // + 7 + 6 ≈ 66. יחד ~122, ועוד אוויר כדי שהשם האחרון לא ייצמד לסרגל.
  // בטלוויזיה אין סרגל (BottomNav הוא ‎!IS_TV‎) ולכן שם לא השתנה כלום.
  // בטלוויזיה הכרטיס הממוקד גדל, ובלי אוויר השורה הבאה כיסתה את תחתית
  // המסגרת שלו ואת השנה.
  gridRow: {marginBottom: 14},
  grid: {paddingHorizontal: 8 + OVERSCAN_X, paddingTop: 4 + OVERSCAN_Y,
         paddingBottom: IS_TV ? 20 + OVERSCAN_Y : BOTTOM_CHROME,
         // רוחב הרצועה הסגורה. ראה TvSidebar.
         paddingLeft: IS_TV ? TV_RAIL + 8 : 8},
  empty: {color: colors.textSecondary, textAlign: 'center', marginTop: 60, fontSize: font.body},
  emptyWhy: {color: colors.textMuted, textAlign: 'center', marginTop: 10,
             fontSize: font.caption, lineHeight: 20, paddingHorizontal: 24},
  emptySearchWrap: {marginTop: 44, alignItems: 'center', paddingHorizontal: 24},
  emptyClearBtn: {marginTop: 16, paddingVertical: 10, paddingHorizontal: 20,
                  borderRadius: radius.pill, backgroundColor: colors.hairline},
  emptyClearTxt: {color: colors.text, fontSize: 14, fontWeight: '700'},
  historyEmpty: {alignItems: 'center', marginTop: 80, paddingHorizontal: 30},
  historyEmptyTitle: {color: colors.text, fontSize: font.section, fontWeight: font.weightMed, marginBottom: 8},
  historyEmptyDesc: {color: colors.textMuted, fontSize: font.caption, textAlign: 'center'},

  // ── Offline-download playback prep overlay ──
  prepOverlay: {
    ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(8,8,10,0.88)',
    justifyContent: 'center', alignItems: 'center', zIndex: 500,
  },
  prepTxt: {color: '#ccc', fontSize: 14, marginTop: 12},

  // ── סרגל התחתית ─────────────────────────────────────────────────────
  // React Native mirrors absolute left/right positioning when the device
  // locale is RTL (unlike CSS on the web, where "left" always means the
  // physical left edge). Pick the side explicitly so this always ends up
  // in the bottom-left corner of the screen, regardless of RTL state.
  // סרגל ניווט צף — רק טלפון/טאבלט. bottom:58 משאיר 8 פיקסלים מעל
  // באנר הפרסומת (height:50 ב-AdBanner).
  // קפסולת זכוכית צפה (כמו בנטפליקס לנייד): שוליים מהצדדים, פינות מעוגלות
  // לגמרי, קו דק, וגלולה מסביב לפריט הפעיל. אותו מבנה ואותן פעולות כמו קודם —
  // רק הציור השתנה. bottom:56 = 50 (באנר פרסומת) + 6 מרווח.
  // ── מחובר לתחתית, לא צף באוויר ──────────────────────────────────────
  // היה גלולה צפה עם שוליים מכל הצדדים ב-bottom:56 (מעל באנר שכבר לא
  // קיים). גלולה שמרחפת באמצע שום מקום היא מה שגרם לתחושה שהסרגל
  // "לא שייך למסך": היא לא נוגעת בכלום, התוכן נראה מתחתיה, והיא זזה
  // עם המקלדת.
  //
  // עכשיו הוא יושב על הקצה התחתון לרוחב מלא, עם קו דק מעליו שמפריד
  // אותו מהתוכן. זה גם מה שנטפליקס, יוטיוב וכל אפליקציה אחרת עושות —
  // שורת הניווט היא הרצפה של המסך, לא עצם שמרחף מעליו.
  bottomNavWrap: {
    position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 999,
  },
  bottomNav: {
    flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center',
    backgroundColor: 'rgba(17,18,22,0.985)',
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingTop: 9, paddingBottom: 10, paddingHorizontal: 6,
    ...topLight(0.14),
  },
  // ── הפריט הפעיל ────────────────────────────────────────────────────
  // קודם הסימון היחיד היה "אייקון לבן מול אייקון אפור". זה עובד, אבל
  // צריך להסתכל כדי לראות את זה, ומבט חטוף לא מספיק כדי לדעת איפה אתה.
  //
  // עכשיו יש גלולה אדומה עדינה מאחורי הפריט הפעיל. צבע הוא מה שהעין
  // קולטת לפני צורה, ולכן זה נקרא במבט אחד. הגלולה שקופה ברובה כדי
  // שהיא תסמן ולא תצעק — סרגל ניווט הוא לא המקום שאליו רוצים למשוך
  // את העין, אלא המקום שבו רוצים שתמצא את עצמך מיד.
  bottomNavItem: {flex: 1, alignItems: 'center', justifyContent: 'center',
                  paddingVertical: 6, marginHorizontal: 2},
  bottomNavItemActive: {},
  bottomNavIcon: {width: 24, height: 24, tintColor: colors.textMuted},
  bottomNavIconActive: {tintColor: colors.primaryHi},
  bottomNavFlare: {position: 'absolute', top: -9, left: '12%', width: '76%', height: 3},
  bottomNavLabel: {color: colors.textMuted, fontSize: Math.round(11 * UI_SCALE), fontWeight: '600', marginTop: 3},
  bottomNavLabelActive: {color: colors.text, fontWeight: '800'},
  bottomNavAvatar: {width: 24, height: 24, borderRadius: 12},

  // ── Donation modal ──
  donOverlay: {flex: 1, backgroundColor: 'rgba(4,4,6,0.86)', justifyContent: 'center', alignItems: 'center', padding: 20},
  donClose: {
    position: 'absolute', top: 14, right: 14, zIndex: 10,
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.glassBorder,
    alignItems: 'center', justifyContent: 'center',
  },
  donCloseTxt: {color: '#fff', fontSize: 16, fontWeight: '700', lineHeight: 18},
  donCard: {backgroundColor: colors.surface, borderRadius: 32, padding: 26, paddingTop: 34, width: '100%', maxWidth: 460, alignItems: 'center', borderWidth: 1, borderColor: colors.rimHi},
  donEmoji: {marginBottom: 16},
  donIcon: {width: 60, height: 60, borderRadius: 30, marginBottom: 14, alignItems: 'center', justifyContent: 'center',
            backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.glassBorder},
  donTitle: {fontSize: 20, fontWeight: '900', color: '#fff', textAlign: 'center', marginBottom: 10},
  donBody: {fontSize: 14, color: colors.textSecondary, textAlign: 'center', lineHeight: 24, marginBottom: 20},
  donBitBtn: {width: '100%', backgroundColor: colors.surfaceElevated, borderRadius: radius.button, paddingVertical: 15, alignItems: 'center', marginBottom: 10, borderWidth: 1, borderColor: colors.glassBorder},
  donBitTxt: {color: '#fff', fontSize: 16, fontWeight: '700'},
  donContinueBtn: {width: '100%', backgroundColor: colors.silver, overflow: 'hidden', borderRadius: radius.button, paddingVertical: 15, alignItems: 'center'},
  donContinueTxt: {color: colors.ink, fontSize: 16, fontWeight: '800'},
}));
