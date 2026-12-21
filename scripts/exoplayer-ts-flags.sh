#!/usr/bin/env bash
# נותן ל-ExoPlayer את שני הדגלים שמאפשרים לו לפתוח זרמי MPEG-TS של ספקי
# IPTV. בלעדיהם הוא נתקע במצב "טוען" לנצח, בלי שגיאה ובלי תמונה.
#
# ## התסמין
#
# ערוץ חי מתוך פאנל Xtream: ספינר, "מתחבר לערוץ…", ואחרי 25 שניות
# ההודעה "המקור לא עובד (לא התחיל) — עובר למקור הבא". כלומר הנגן לא
# דיווח ולו התקדמות אחת: ‎onProgress‎ לא זז, ‎onError‎ לא נורה. הוא לא
# נכשל — הוא פשוט לא מתחיל.
#
# ## הסיבה — מתועדת אצל גוגל, לא ניחוש
#
# מדריך פתרון התקלות הרשמי של Media3 אומר את זה במפורש:
#
#   "ExoPlayer will appear to be stuck in the buffering state when asked
#    to play an MPEG-TS file that lacks AUDs or IDR keyframes. If you need
#    to play such files, you can do so using FLAG_DETECT_ACCESS_UNITS and
#    FLAG_ALLOW_NON_IDR_KEYFRAMES respectively."
#
#   https://developer.android.com/media/media3/exoplayer/troubleshooting
#
# ושני התנאים האלה הם ברירת המחדל בעולם ה-IPTV:
#
#   • **בלי IDR keyframe** — מצטרפים לזרם חי באמצע GOP. פריים המפתח
#     האחרון כבר עבר, ועד שיגיע הבא ExoPlayer מסרב להתחיל. בערוץ עם
#     GOP ארוך זה יכול להיות עשרות שניות, כלומר יותר מכל שומר-זמן
#     שיש לנו.
#   • **בלי AUD** (access unit delimiters) — הרבה מקודדים של ספקים
#     לא פולטים אותם, ואז ExoPlayer לא יודע איפה נגמר פריים ומתחיל
#     הבא, ומחכה לסימן שלא יגיע.
#
# זה מסביר למה VLC ו-Next Player מנגנים את אותה כתובת בלי בעיה: הם
# מפרקים את ה-TS בכוח, בלי לדרוש את שני הסימנים האלה.
#
# ## המחיר
#
# התיעוד מזהיר: ‎FLAG_ALLOW_NON_IDR_KEYFRAMES‎ עלול לגרום לעיוות חזותי
# זמני בתחילת הניגון ומיד אחרי קפיצה — כלומר חצי שנייה של ריבועים עד
# שמגיע פריים מפתח אמיתי. זה המחיר, והוא זול לעומת ערוץ שלא נפתח.
#
# ## למה טלאי ולא הגדרה
#
# react-native-video 6.4.5 בונה ‎ProgressiveMediaSource.Factory(dataSource)‎
# בלי להעביר ‎ExtractorsFactory‎, ולכן מקבל את ברירת המחדל ואין דרך
# להשפיע עליה מ-JS. הקונסטרוקטור עם שני הארגומנטים קיים
# (ProgressiveMediaSource.java:102 ב-media3 1.3.1), וכך גם
# ‎DefaultExtractorsFactory.setTsExtractorFlags‎ (שורה 325).
#
# ערכי הדגלים אומתו מול המקור של media3 1.3.1 ולא מהזיכרון:
# DefaultTsPayloadReaderFactory.java — FLAG_ALLOW_NON_IDR_KEYFRAMES = 1,
# FLAG_DETECT_ACCESS_UNITS = 1 << 3. הסכום הוא 9.
#
# אם הקוד של החבילה השתנה — מזהיר ולא מפיל את הבנייה, כמו שאר הטלאים.
set -euo pipefail

F="node_modules/react-native-video/android/src/main/java/com/brentvatne/exoplayer/ReactExoplayerView.java"
[[ -f "$F" ]] || { echo "::warning::לא נמצא $F — טלאי דגלי ה-TS לא הוחל"; exit 0; }

if grep -q "ZOVEX_TS_FLAGS" "$F"; then
  echo "✓ כבר מתוקן (דגלי TS)"
  exit 0
fi

python3 - "$F" <<'PY'
import re, sys
p = sys.argv[1]
s = open(p, encoding='utf-8').read()

# שתי הבנִיות של ProgressiveMediaSource שמקבלות כתובת רשת או קובץ.
# ה-asset (קובץ בתוך ה-APK) לא נוגע בזה ונשאר כפי שהוא.
targets = [
    ('mediaSourceFactory = new ProgressiveMediaSource.Factory(\n'
     '                            mediaDataSourceFactory\n'
     '                    );',
     'mediaSourceFactory = new ProgressiveMediaSource.Factory(\n'
     '                            mediaDataSourceFactory, zovexExtractors()\n'
     '                    );'),
    ('mediaSourceFactory = new ProgressiveMediaSource.Factory(\n'
     '                            RNVSimpleCache.INSTANCE.getCacheFactory(buildHttpDataSourceFactory(true))\n'
     '                    );',
     'mediaSourceFactory = new ProgressiveMediaSource.Factory(\n'
     '                            RNVSimpleCache.INSTANCE.getCacheFactory(buildHttpDataSourceFactory(true)),\n'
     '                            zovexExtractors()\n'
     '                    );'),
]
for old, new in targets:
    n = s.count(old)
    if n != 1:
        print("::warning::נמצאו %d התאמות לאחת מהבניות - טלאי דגלי ה-TS לא הוחל" % n)
        sys.exit(0)
    s = s.replace(old, new, 1)

# המתודה עצמה, מיד לפני buildMediaSource.
anchor = '    private MediaSource buildMediaSource('
if s.count(anchor) != 1:
    print("::warning::buildMediaSource לא נמצאה פעם אחת - טלאי דגלי ה-TS לא הוחל")
    sys.exit(0)
helper = '''    // ZOVEX_TS_FLAGS — ראה scripts/exoplayer-ts-flags.sh להסבר מלא.
    // FLAG_ALLOW_NON_IDR_KEYFRAMES (1) | FLAG_DETECT_ACCESS_UNITS (1<<3) = 9.
    private static androidx.media3.extractor.ExtractorsFactory zovexExtractors() {
        return new androidx.media3.extractor.DefaultExtractorsFactory()
                .setTsExtractorFlags(
                        androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
                                .FLAG_ALLOW_NON_IDR_KEYFRAMES
                      | androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
                                .FLAG_DETECT_ACCESS_UNITS);
    }

'''
s = s.replace(anchor, helper + anchor, 1)
open(p, 'w', encoding='utf-8').write(s)
PY

grep -q "ZOVEX_TS_FLAGS" "$F" || { echo "::warning::ההחלפה לא נתפסה"; exit 0; }
echo "✓ TS: ALLOW_NON_IDR_KEYFRAMES + DETECT_ACCESS_UNITS"
