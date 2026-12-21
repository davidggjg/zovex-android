#!/usr/bin/env python3
# ── השכבות של מסך העדכון, מתוך התמונה של דוד ───────────────────────────────
#
# דוד שלח תמונה של מסך העדכון וביקש "בדיוק כמו בתמונה, בלי לשנות שום
# תזוזה של כפתור או עיצוב של משהו". לכן שום דבר במסך לא מצויר מחדש: כל
# מה שרואים הוא הפיקסלים של design/update-design.jpg, והסקריפט הזה רק
# חותך אותם לשכבות.
#
# למה שכבות ולא תמונה אחת: התמונה היא 3:4 וטלפון הוא בערך 9:20. תמונה
# אחת הייתה נמתחת, נחתכת, או יושבת באמצע מסך שחור. כך —
#
#   update-bg-top / mid / bot   הרקע בלבד: סרטי הצילום בפינות, קרני האור
#                               והעשן, כשכל התוכן נמחק ממנו. העליון
#                               והתחתון נשארים בקנה מידה של התמונה; רק
#                               האמצעי, שהוא עשן כהה, נמתח לגובה המסך.
#   update-content              התג, הסמל על הבמה, הכותרת, הגלולות ומסגרת
#                               "מה חדש" — גוש אחד, בדיוק כמו בתמונה.
#   update-btn                  הכפתור האדום בלי הכיתוב.
#   update-btn-label            הכיתוב המקורי "עדכון עכשיו" + החץ.
#   update-later                "אחר כך" המקורי עם שני הקווים.
#   update-check                עיגול ה-✓ המקורי.
#
# מה נמחק מהתמונה, ולמה דווקא זה — רק מה שמשתנה בכל עדכון:
#   • מספר הגרסה והגודל (הסמלים שבגלולות נשארים)
#   • שלוש שורות "מה חדש" והעיגולים (הקלאפר והמסגרת נשארים)
#   • פסקת ההסבר — בתמונה היא כתובה עם שגיאות כתיב
#   • הכיתוב שעל הכפתור — הוא משתנה לפי המצב (מוריד…, לנסות שוב…)
#
# המחיקה אינה "ריבוע שחור" ואינה inpaint כללי: בתוך גלולה, בתוך המסגרת
# ועל הכפתור הצבע נבנה מחדש כמשטח החלק ביותר שנוגע בפיקסלים שמסביב
# מכל ארבעת הצדדים (משוואת לפלס), כך שההדרגה של הזכוכית ושל האדום
# ממשיכה בדיוק כמו שהיתה — בלי קו ובלי מדרגה.
#
# הקואורדינטות כאן הן ביחידות של התמונה (1086×1448), וזהות לאלה שב-
# src/components/UpdateScreen.js. scripts/test-update-screen.js בודק
# שהן לא נפרדות.
#
#     python3 scripts/make-update-screen.py
import os
import numpy as np
import cv2
from PIL import Image
from scipy.sparse import diags, kron, identity
from scipy.sparse.linalg import factorized

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'design', 'update-design.jpg')
OUT = os.path.join(ROOT, 'assets')

DESIGN_W, DESIGN_H = 1086, 1448
BG_CUT_TOP, BG_CUT_BOT = 520, 1150
CONTENT_BOT = 1250

img = cv2.imread(SRC, cv2.IMREAD_COLOR)
assert img is not None, SRC
img = cv2.cvtColor(img, cv2.COLOR_BGR2RGB).astype(np.float32)
H, W = img.shape[:2]
assert (W, H) == (DESIGN_W, DESIGN_H), (W, H)


# ── כלים ────────────────────────────────────────────────────────────────────
def rect(m, x0, y0, x1, y1, r=0):
    if r <= 0:
        m[y0:y1, x0:x1] = 1
        return
    cv2.rectangle(m, (x0 + r, y0), (x1 - r, y1), 1, -1)
    cv2.rectangle(m, (x0, y0 + r), (x1, y1 - r), 1, -1)
    for cx, cy in ((x0 + r, y0 + r), (x1 - r, y0 + r), (x0 + r, y1 - r), (x1 - r, y1 - r)):
        cv2.circle(m, (cx, cy), r, 1, -1)


def ellipse(m, cx, cy, rx, ry):
    cv2.ellipse(m, (cx, cy), (rx, ry), 0, 0, 360, 1, -1)


def soft(mask, grow, feather):
    """מסכה בינארית → שקיפות: 1 בפנים (אחרי הרחבה), ודעיכה חלקה בשוליים."""
    d = cv2.distanceTransform((mask == 0).astype(np.uint8), cv2.DIST_L2, 5)
    t = np.clip((d - grow) / max(1, feather), 0, 1)
    return (1 - t * t * (3 - 2 * t)).astype(np.float32)


def pushpull(rgb, known):
    """ממלא חורים מהסביבה, בפירמידה — חלק, בלי כתמים ובלי קווים."""
    w = known.astype(np.float32)
    pyr = [(rgb * w[..., None], w)]
    while min(pyr[-1][1].shape) > 2:
        c, ww = pyr[-1]
        h, wd = ww.shape
        size = (max(1, wd // 2), max(1, h // 2))
        pyr.append((cv2.resize(c, size, interpolation=cv2.INTER_AREA),
                    cv2.resize(ww, size, interpolation=cv2.INTER_AREA)))
    c, ww = pyr[-1]
    cur = c / np.maximum(ww, 1e-6)[..., None]
    for c, ww in reversed(pyr[:-1]):
        h, wd = ww.shape
        up = cv2.GaussianBlur(cv2.resize(cur, (wd, h), interpolation=cv2.INTER_LINEAR), (0, 0), 1.2)
        a = np.clip(ww * 4, 0, 1)[..., None]
        cur = (c / np.maximum(ww, 1e-6)[..., None]) * a + up * (1 - a)
    return cur


def harmonic(rgb, x0, x1, y0, y1):
    """ממלא את המלבן [x0,x1)×[y0,y1) בפתרון של משוואת לפלס: המשטח החלק
    ביותר שנוגע בדיוק בפיקסלים שמסביב מכל ארבעת הצדדים. כך ההדרגה של
    הזכוכית בתוך המסגרת, או של האדום על הכפתור, ממשיכה בלי שום קו או
    מדרגה — גם כשהיא משתנה גם לרוחב וגם לגובה."""
    out = rgb.copy()
    h, w = y1 - y0, x1 - x0
    # השפה: ממוצע של 3 פיקסלים החוצה, מרוכך לאורכה — שרעש JPEG לא יחדור
    def edge(a, axis_len):
        return cv2.GaussianBlur(a[None], (0, 0), sigmaX=1.5, sigmaY=0.01)[0] if axis_len > 4 else a
    top = edge(rgb[y0 - 3:y0, x0:x1].mean(axis=0), w)
    bot = edge(rgb[y1:y1 + 3, x0:x1].mean(axis=0), w)
    lef = edge(rgb[y0:y1, x0 - 3:x0].mean(axis=1), h)
    rig = edge(rgb[y0:y1, x1:x1 + 3].mean(axis=1), h)
    T = lambda n: diags([-np.ones(n - 1), 2 * np.ones(n), -np.ones(n - 1)], [-1, 0, 1])
    A = (kron(identity(h), T(w)) + kron(T(h), identity(w))).tocsc()
    solve = factorized(A)
    for c in range(3):
        b = np.zeros((h, w), np.float64)
        b[0, :] += top[:, c]
        b[-1, :] += bot[:, c]
        b[:, 0] += lef[:, c]
        b[:, -1] += rig[:, c]
        out[y0:y1, x0:x1, c] = solve(b.ravel()).reshape(h, w)
    return out


def save(name, rgb, alpha=None, quality=92):
    im = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), 'RGB')
    if alpha is not None:
        im.putalpha(Image.fromarray(np.clip(alpha * 255, 0, 255).astype(np.uint8), 'L'))
    im.save(os.path.join(OUT, name), 'WEBP', quality=quality, method=6)
    print('  ' + name, im.size)


# ── 1. מה בתמונה הוא תוכן ───────────────────────────────────────────────────
fg = np.zeros((H, W), np.uint8)
rect(fg, 352, 16, 734, 94, 39)            # התג "עדכון לאפליקציה"
rect(fg, 362, 92, 727, 424, 70)           # הסמל
ellipse(fg, 543, 268, 322, 92)            # הטבעות הזוהרות
ellipse(fg, 544, 425, 338, 62)            # הבמה
rect(fg, 236, 486, 850, 622, 20)          # הכותרת + ZOVEX
rect(fg, 70, 538, 1016, 598, 20)          # קווי האור לצד הכותרת
rect(fg, 150, 626, 936, 760, 20)          # פסקת ההסבר
rect(fg, 266, 772, 820, 856, 36)          # שתי הגלולות
rect(fg, 64, 866, 1024, 1170, 40)         # מסגרת "מה חדש" עם הלשונית

btn = np.zeros((H, W), np.uint8)
rect(btn, 160, 1208, 927, 1320, 56)       # הכפתור
later = np.zeros((H, W), np.uint8)
rect(later, 262, 1350, 812, 1396, 10)     # "אחר כך"

print('make-update-screen:')

# ── 2. הרקע: התמונה כשכל התוכן נמחק ממנה ────────────────────────────────────
hole = np.maximum.reduce([fg, btn, later])
hole = (soft(hole, 26, 1) > 0.5).astype(np.uint8)        # כולל הזוהר סביב
plate = pushpull(img, 1 - hole)
# ככל שעמוק יותר בתוך החור — קרוב יותר לשחור של מרכז התמונה. בלי זה
# האור האדום של הסמל "נמרח" לתוך הרקע ומשאיר הילה במקום ריק.
deep = soft(hole, 0, 140)
plate = plate * (1 - 0.72 * deep[..., None])
edge = soft(hole, 0, 40)[..., None]
plate = img * (1 - edge) + (plate * 0.6) * edge
plate = cv2.GaussianBlur(plate, (0, 0), 3) * edge + plate * (1 - edge)
# האמצע נמתח במסך ארוך — מטשטשים אותו, כדי שלא רעש ולא פרט דק יהפכו
# לפסים אנכיים. המעבר לשני הקצוות הדרגתי.
ys = np.arange(H, dtype=np.float32)
ramp = np.clip(np.minimum((ys - BG_CUT_TOP) / 60.0, (BG_CUT_BOT - ys) / 60.0), 0, 1)
ramp[(ys < BG_CUT_TOP) | (ys >= BG_CUT_BOT)] = 0
blur = cv2.GaussianBlur(plate, (0, 0), sigmaX=10, sigmaY=16)
plate = plate * (1 - ramp[:, None, None]) + blur * ramp[:, None, None]
save('update-bg-top.webp', plate[:BG_CUT_TOP], quality=90)
save('update-bg-mid.webp', plate[BG_CUT_TOP:BG_CUT_BOT], quality=90)
save('update-bg-bot.webp', plate[BG_CUT_BOT:], quality=90)

# ── 3. התוכן, עם חורים רק במה שמשתנה ────────────────────────────────────────
content = img.copy()
content = harmonic(content, 158, 928, 630, 758)      # פסקת ההסבר
content = harmonic(content, 297, 478, 790, 840)      # טקסט הגרסה (הקובייה נשארת)
content = harmonic(content, 606, 744, 790, 840)      # טקסט הגודל (החץ נשאר)
content = harmonic(content, 279, 997, 957, 1137)     # שורות "מה חדש" + עיגולים

ca = soft(fg, 14, 64)
# סרט הצילום שבפינה שייך לרקע — הוא נשאר בפינת המסך, לא נע עם התוכן
corner = np.zeros((H, W), np.uint8)
cv2.fillPoly(corner, [np.array([[0, 0], [350, 0], [350, 60], [230, 150], [0, 300]])], 1)
ca = ca * (1 - soft(corner, 0, 40)) * (1 - soft(btn, 10, 22))
save('update-content.webp', content[:CONTENT_BOT], ca[:CONTENT_BOT])

# ── 4. הכפתור, הכיתוב, "אחר כך", ה-✓ ────────────────────────────────────────
b = harmonic(img, 398, 774, 1236, 1298)
ba = soft(btn, 10, 22)
save('update-btn.webp', b[1186:1342, 136:951], ba[1186:1342, 136:951])

lm = np.zeros((H, W), np.uint8)
rect(lm, 400, 1238, 772, 1296)
la = soft(lm, 0, 6)
save('update-btn-label.webp', img[1232:1302, 392:780], la[1232:1302, 392:780])

# "אחר כך": הקווים והאותיות אפורים, והזוהר שמתחתם אדום טהור (G≈B≈0).
# לכן ערוצי הירוק/כחול הם הכיסוי של הקווים, והזוהר האדום נשאר בחוץ —
# אחרת הוא מופיע כמלבן אדמדם מעל הרקע.
crop = img[1340:1406, 250:824]
cov = np.minimum(crop[..., 1], crop[..., 2])
ta = np.clip((cov - 8) / 200, 0, 1) * soft(later, 0, 10)[1340:1406, 250:824]
grey = np.clip(cov / np.maximum(ta, 1e-3), 0, 255)
col = np.repeat(grey[..., None], 3, axis=2)
col[..., 0] = np.clip(col[..., 0] * 1.04, 0, 255)
save('update-later.webp', col, ta)

# הטבעת בשיאה ברדיוס 19–20 ודועכת עד 24; מעבר לזה זה כבר רקע המסגרת,
# שבשורה השלישית אדמדם יותר — ולכן הקטע נחתך צמוד לטבעת.
cm = np.zeros((H, W), np.uint8)
cv2.circle(cm, (962, 986), 23, 1, -1)
cka = soft(cm, 0, 4)
save('update-check.webp', img[952:1020, 928:996], cka[952:1020, 928:996])
