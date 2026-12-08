#!/usr/bin/env bash
# מסמן רצועת וידאו כ"לא מתנגנת כאן" לפי מה ש-ExoPlayer באמת אומר.
#
# ## התקלה
#
# דווח: "יש דברים שכן שומעים אבל לא רואים את הווידאו" — ועל אותו פריט
# בדיוק, במכשיר אחר, הווידאו נראה מצוין. כלומר זה לא הקובץ אלא המכשיר.
#
# ככה זה קורה: ExoPlayer בוחר רצועות לפי מה שהמכשיר יודע לפענח. כשאין
# מפענח לרצועת הווידאו — HEVC על שבב שאין בו, AV1, 10 ביט, 4K על מפענח
# שמוגבל ל-1080p — הוא פשוט **לא בוחר אותה**, מנגן את הקול וממשיך. אין
# שום ‎onError‎, אין אירוע, אין כלום. כל סולם הנפילה-אחורה שלנו תלוי
# בשגיאה, ולכן אף מדרגה בו לא נדרכת, והצופה מקבל מסך שחור עם קול.
#
# ## למה צריך לגעת בחבילה
#
# ה-JS יכול לזהות את זה — ‎onLoad‎ מחזיר ‎videoTracks‎ — אבל הרשימה הזאת
# מסוננת ב-react-native-video לפי ‎isFormatSupported‎ שלו עצמו, והבדיקה
# הזאת רופפת: היא שואלת רק "יש מפענח ל-mime הזה, והוא תומך בגודל
# ובקצב". פרופיל ורמה (‎High 10‎ למשל) לא נבדקים שם בכלל, ולכן רצועת
# H.264 של 10 ביט נשארת ברשימה — בזמן ש-ExoPlayer עצמו פסל אותה.
#
# ‎MappedTrackInfo.getTrackSupport‎ הוא הפסק של ExoPlayer על אותה רצועה,
# אותו פסק שלפיו הוא בחר או לא בחר: ‎FORMAT_HANDLED‎ (מנגן),
# ‎FORMAT_EXCEEDS_CAPABILITIES‎ (ינגן, אולי יקרטע), או
# ‎FORMAT_UNSUPPORTED_SUBTYPE/TYPE/DRM‎ (לא ינגן). מוסיפים אותו לסינון,
# ואז "‎videoTracks‎ ריק" פירושו בדיוק דבר אחד: אין כאן שום רצועת וידאו
# שהמכשיר הזה יכול להציג.
#
# מה ה-JS עושה עם זה: ‎src/components/NativePlayer.js‎, ב-‎onLoad‎ —
# רצועות קול כן, רצועות וידאו לא → ‎onNoVideo‎, והמסך יורד למסלול ההמרה
# בשרת (‎/vt‎), אותו מסלול שכבר פותר AVI. ראו ‎scripts/test-no-video.js‎.
#
# ## הסקריפט בטוח להיכשל
#
# בלעדיו הסינון נשאר כמו שהיה — רופף, אבל לא שגוי: הוא עדיין מסנן את
# המקרה הנפוץ (אין מפענח ל-mime בכלל), ולכן הזיהוי ב-JS ממשיך לעבוד,
# פחות רחב. אין מצב שבו היעדר הטלאי מייצר זיהוי שגוי. לכן הסקריפט
# מתריע ולא מפיל את הבנייה.
set -euo pipefail

F="node_modules/react-native-video/android/src/main/java/com/brentvatne/exoplayer/ReactExoplayerView.java"
[[ -f "$F" ]] || { echo "❌ לא נמצא $F"; exit 1; }

if grep -q "zovexTrackPlayable" "$F"; then
  echo "✓ כבר מוטלא"
  exit 0
fi

python3 - "$F" <<'PY'
import io, sys
p = sys.argv[1]
s = io.open(p, encoding='utf-8').read()

# ‎groups‎ ו-‎info‎ כבר בהישג יד בלולאה; חסר רק הפסק של ExoPlayer עליה.
old = """        TrackGroupArray groups = info.getTrackGroups(index);
        for (int i = 0; i < groups.length; ++i) {
            TrackGroup group = groups.get(i);

            for (int trackIndex = 0; trackIndex < group.length; trackIndex++) {
                Format format = group.getFormat(trackIndex);
                if (isFormatSupported(format)) {"""
new = """        TrackGroupArray groups = info.getTrackGroups(index);
        for (int i = 0; i < groups.length; ++i) {
            TrackGroup group = groups.get(i);

            for (int trackIndex = 0; trackIndex < group.length; trackIndex++) {
                Format format = group.getFormat(trackIndex);
                if (isFormatSupported(format) && zovexTrackPlayable(info, index, i, trackIndex)) {"""
if old not in s:
    print('SKIP: הלולאה של getVideoTrackInfo השתנתה — הסינון נשאר כמו שהיה')
    sys.exit(0)
s = s.replace(old, new, 1)

helper = """    /**
     * ההחלטה של ExoPlayer עצמו על הרצועה, ולא ניחוש לפי ה-mime בלבד:
     * ‎UNSUPPORTED_SUBTYPE‎ הוא בדיוק מה שמוחזר על פרופיל שהמפענח לא
     * מכיר (H.264 High 10, HEVC Main10 וחבריהם), ועל רצועה כזאת הנגן
     * מנגן קול בלי תמונה — בלי לזרוק שגיאה. ‎EXCEEDS_CAPABILITIES‎
     * דווקא כן מתנגן (אולי בקרטוע), ולכן הוא נשאר ברשימה.
     */
    private boolean zovexTrackPlayable(MappingTrackSelector.MappedTrackInfo info,
                                       int rendererIndex, int groupIndex, int trackIndex) {
        try {
            int support = info.getTrackSupport(rendererIndex, groupIndex, trackIndex);
            return support == C.FORMAT_HANDLED || support == C.FORMAT_EXCEEDS_CAPABILITIES;
        } catch (Exception e) {
            // לא הצלחנו לשאול — לא פוסלים. מסך בלי תמונה גרוע מרצועה
            // שנשארה ברשימה בטעות.
            return true;
        }
    }

    private ArrayList<VideoTrack> getVideoTrackInfo() {"""
s = s.replace("    private ArrayList<VideoTrack> getVideoTrackInfo() {", helper, 1)
io.open(p, 'w', encoding='utf-8').write(s)
print('OK')
PY

if grep -q "zovexTrackPlayable" "$F"; then
  echo "✓ getVideoTrackInfo מסנן עכשיו לפי getTrackSupport"
else
  echo "⚠ הטלאי לא הוחל. הזיהוי ב-JS ממשיך לעבוד, בכיסוי צר יותר."
fi
