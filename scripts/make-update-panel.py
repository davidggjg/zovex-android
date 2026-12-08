#!/usr/bin/env python3
# ── לוח העיצוב של מסך העדכון ────────────────────────────────────────────────
#
# דוד ביקש במפורש: "תשימי בדיוק את התמונה הזאת, תמחקי ממנה את הכפתורים,
# ותשימי כפתורים משלך שעובדים". זה בדיוק מה שקורה כאן.
#
# מה נשאר מהתמונה שלו, פיקסל בפיקסל: הרקע, סרטי הצילום, התג העליון,
# הסמל על הבמה עם הטבעות, שתי שורות הכותרת, מסגרות הגלולות עם הסמלים,
# מסגרת "מה חדש" עם הלשונית והקלאפר.
#
# מה נמחק, ולמה דווקא זה:
#   • פסקת ההסבר — בתמונה היא כתובה עם שגיאות ("מתקן מעלה הגסה",
#     "ההתתברות"), ואי אפשר לשלוח אותן למשתמשים.
#   • הטקסט בתוך שתי הגלולות — מספר הגרסה והגודל משתנים בכל עדכון.
#   • שלוש שורות "מה חדש" והוי"ים — הן מגיעות מהשרת ומשתנות, ולפעמים
#     יש שתיים ולפעמים שש.
#   • כל אזור הכפתורים — שם נכנסים כפתורים אמיתיים שאפשר ללחוץ עליהם.
#
# המחיקה היא inpaint ולא "ריבוע שחור": הרקע שם הוא הדרגתי וזוהר, וריבוע
# אטום היה נראה כמו מדבקה.
#
#     python3 scripts/make-update-panel.py
import os
import numpy as np
import cv2
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'design', 'update-design.jpg')

W_SRC, DESIGN_BOT = 1086, 1180      # הגובה שעד אליו העיצוב נשמר
FADE_TOP = 80                        # דעיכה רכה בשפה העליונה
FADE = 240                           # דעיכה לשקוף בתחתית, אל תוך רקע המסך

# כל מה שנמחק, בקואורדינטות של התמונה המקורית.
ERASE = [
    (150, 620, 935, 770),    # פסקת ההסבר
    (288, 788, 497, 847),    # הטקסט בגלולת הגרסה
    (598, 788, 750, 847),    # הטקסט בגלולת הגודל
    (252, 948, 1002, 1145),  # שלוש השורות והוי"ים
]

img = cv2.imread(SRC, cv2.IMREAD_COLOR)
assert img is not None, SRC
assert img.shape[1] == W_SRC, img.shape

mask = np.zeros(img.shape[:2], np.uint8)
for x0, y0, x1, y1 in ERASE:
    mask[y0:y1, x0:x1] = 255
img = cv2.inpaint(img, mask, 7, cv2.INPAINT_TELEA)
# ריכוך קל על אזורי המחיקה בלבד: TELEA משאיר נימים דקים שנראים כמו שריטה.
soft = cv2.GaussianBlur(img, (0, 0), 6)
m3 = cv2.GaussianBlur(mask, (0, 0), 9)[:, :, None] / 255.0
img = (img * (1 - m3) + soft * m3).astype(np.uint8)

full = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
design = full.crop((0, 0, W_SRC, DESIGN_BOT))

H = DESIGN_BOT + FADE
out = Image.new('RGBA', (W_SRC, H), (0, 0, 0, 0))
out.paste(design, (0, 0))

# ── פס הדעיכה ────────────────────────────────────────────────────────────
#
# דעיכה על שחור ריק נראית כמו מלבן כהה שנגמר בקו — בדיוק מה שהיא נועדה
# למנוע. לכן הפס נמתח משורה אחת נקייה של רקע מהתמונה (מתחת לקופסה,
# מעל הכפתור). מתיחה של שורה אחת ממשיכה את הצבע לרוחב בלי שום תפר
# חוזר, מה שהעתקה של רצועה הייתה יוצרת.
row = full.crop((0, 1186, W_SRC, 1187)).resize((W_SRC, FADE), Image.BILINEAR)
out.paste(row, (0, DESIGN_BOT))

# דעיכה: האלפא יורד לאפס בתחתית ובפס העליון, כדי שהלוח יישב על רקע המסך
# בלי שום קו תפר.
a = np.full((H, W_SRC), 255, np.uint8)
for i in range(FADE):
    a[H - FADE + i, :] = int(255 * (1 - i / FADE) ** 1.6)
for i in range(FADE_TOP):
    a[i, :] = int(255 * (i / FADE_TOP) ** 0.6)
out.putalpha(Image.fromarray(a))

dst = os.path.join(ROOT, 'assets', 'update-panel.webp')
out.save(dst, 'WEBP', quality=82, method=6)
print(dst, os.path.getsize(dst) // 1024, 'KB', out.size)
