#!/usr/bin/env python3
# ── רקע מסך העדכון ─────────────────────────────────────────────────────────
#
# דוד שלח עיצוב של המסך, ובו אווירה אדומה: אור שבוקע מאחורי הסמל, ערפל,
# וסרטי צילום זוהרים שנכנסים משתי פינות נגדיות.
#
# אין בפרויקט ספריית gradient ואין SVG, ושכבות View שקופות נותנות עיגולים
# עם קצה חד — כלומר בדיוק מה שהעיצוב הזה לא. לכן הרקע נצרב פעם אחת לתמונה
# ונטען כנכס, והקוד מצייר מעליו רק את הטקסט והכפתורים.
#
# הסקריפט נשמר בריפו כדי שאפשר יהיה לשחזר את הקובץ, ולא רק להחליף אותו.
#
#     python3 scripts/make-update-bg.py
import math, os, random
from PIL import Image, ImageDraw, ImageFilter

W, H = 1080, 1920
BASE = (8, 4, 8)
RED = (229, 9, 36)
random.seed(7)
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')

img = Image.new('RGB', (W, H), BASE)

def glow(cx, cy, r, color, peak, squash=1.0):
    """הילה רכה: שכבה בגודל רבע, עיגול מטושטש, ואז הגדלה. הטשטוש על
    תמונה קטנה הוא מה שהופך אותו לרך באמת ולא לטבעת."""
    s = 4
    lay = Image.new('L', (W // s, H // s), 0)
    d = ImageDraw.Draw(lay)
    rx, ry = r / s, r / s * squash
    d.ellipse([cx / s - rx, cy / s - ry, cx / s + rx, cy / s + ry], fill=255)
    lay = lay.filter(ImageFilter.GaussianBlur(r / s / 2.2))
    lay = lay.resize((W, H), Image.BILINEAR).point(lambda v: int(v * peak))
    img.paste(Image.new('RGB', (W, H), color), (0, 0), lay)

# האור מאחורי הסמל. הערכים נמוכים בכוונה: ברגע שהזוהר ממלא את הפריים
# הטקסט מאבד ניגודיות, והמסך נראה כמו באנר פרסומת ולא כמו מסך של אפליקציה.
glow(540, 430, 520, (150, 6, 24), 0.30)
glow(540, 430, 250, (255, 45, 65), 0.22)
glow(540, 1820, 520, (110, 5, 20), 0.22)
glow(40, 1250, 360, (80, 4, 14), 0.18)
glow(1040, 760, 340, (80, 4, 14), 0.16)

# קרני אור מאחורי הסמל. מניפה דקה של משולשים, מטושטשת חזק.
rays = Image.new('L', (W, H), 0)
rd = ImageDraw.Draw(rays)
for a in range(-70, 71, 14):
    t = math.radians(a)
    rd.polygon([(540, 330),
                (540 + math.sin(t) * 1500 - 45, 330 + math.cos(t) * 1500),
                (540 + math.sin(t) * 1500 + 45, 330 + math.cos(t) * 1500)], fill=26)
rays = rays.filter(ImageFilter.GaussianBlur(30))
img.paste(Image.new('RGB', (W, H), (255, 60, 70)), (0, 0), rays)

# ערפל: כתמים אקראיים מטושטשים. בלי זה הזוהר נראה כמו שכבת צבע אחידה.
sm = Image.new('L', (W // 4, H // 4), 0)
sd = ImageDraw.Draw(sm)
for _ in range(90):
    x, y = random.randrange(W // 4), random.randrange(H // 4)
    r = random.randrange(12, 70)
    sd.ellipse([x - r, y - r, x + r, y + r], fill=random.randrange(6, 22))
sm = sm.filter(ImageFilter.GaussianBlur(22)).resize((W, H), Image.BILINEAR)
img.paste(Image.new('RGB', (W, H), (190, 20, 40)), (0, 0), sm)


def film(cx, cy, angle, length=1240, w=172):
    """סרט צילום זוהר. נבנה ישר בשכבה משלו, ואז מסובב — ציור בזווית ישירות
    מייצר מדרגות על כל חור."""
    pad = 160
    lay = Image.new('RGBA', (length, w + pad * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    top = pad
    d.rectangle([0, top, length, top + w], fill=(14, 3, 6, 255))
    band = 38                      # גובה שורת החורים
    # קו אדום לאורך שתי השפות — זה מה שעושה את "הזוהר" בעיצוב.
    for yy in (top, top + w - 4):
        d.rectangle([0, yy, length, yy + 4], fill=(255, 40, 60, 255))
    d.rectangle([0, top + band, length, top + band + 3], fill=(150, 10, 26, 255))
    d.rectangle([0, top + w - band - 3, length, top + w - band], fill=(150, 10, 26, 255))
    step = 62
    for x in range(20, length - 20, step):
        for yy in (top + 12, top + w - band + 10):
            d.rounded_rectangle([x, yy, x + 34, yy + band - 24], radius=6,
                                fill=(70, 4, 12, 255))
        # חלון הפריים עצמו, עם מסגרת אדומה דקה.
        d.rectangle([x - 4, top + band + 8, x + step - 16, top + w - band - 8],
                    fill=(26, 5, 10, 255), outline=(120, 10, 24, 255), width=2)
    lay = lay.rotate(angle, expand=True, resample=Image.BICUBIC)

    # הילה: עותק אדום מטושטש מתחת לסרט.
    a = lay.split()[3]
    g = a.filter(ImageFilter.GaussianBlur(26)).point(lambda v: int(v * 0.45))
    gx, gy = cx - lay.width // 2, cy - lay.height // 2
    img.paste(Image.new('RGB', lay.size, (255, 30, 50)), (gx, gy), g)
    img.paste(lay.convert('RGB'), (gx, gy), a)


# שני הקצוות של כל סרט יוצאים מחוץ לפריים. קצה שנגמר באמצע המסך נקרא
# כמו תמונה חתוכה, ולא כמו סרט שעובר מאחורי התוכן.
# הזווית תלולה כדי שהסרט יחתוך את הפינה ויצא מהר. בזווית שטוחה הוא
# חוצה את מרכז המסך ועובר מאחורי הסמל ומאחורי הכותרת.
film(120, 40, -52)       # נכנס משמאל, יוצא למעלה
film(975, 1890, -52)     # נכנס מלמטה, יוצא מימין

# גרעיניות עדינה. היא גם מסתירה את הפסים ש-JPEG מייצר על מעברים כהים.
noise = Image.effect_noise((W, H), 9).convert('L').point(lambda v: max(0, v - 118))
img.paste(Image.new('RGB', (W, H), (255, 220, 220)), (0, 0), noise.point(lambda v: v // 3))

out = os.path.join(ROOT, 'assets', 'update-bg.jpg')
img.save(out, 'JPEG', quality=86, optimize=True, progressive=True)
print(out, os.path.getsize(out) // 1024, 'KB')
