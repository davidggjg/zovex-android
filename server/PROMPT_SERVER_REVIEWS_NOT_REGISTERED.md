# לסשן של השרת — הראוטר של הביקורות לא פעיל

העתק מכאן ומטה.

---

מערכת הביקורות עדיין לא עובדת באפליקציה. בדקתי את השרת מבחוץ עכשיו,
והממצא חד: **הראוטר אינו רשום.**

```
$ curl -s -o /dev/null -w "%{http_code} %{content_type}\n" https://zovex.duckdns.org/feedback/mine
401 application/json          ← הנתיב קיים, zv-auth עונה

$ curl -s -o /dev/null -w "%{http_code} %{content_type}\n" https://zovex.duckdns.org/reviews/list
200 text/html                 ← דף האתר, לא הראוטר

$ curl -s https://zovex.duckdns.org/reviews/list | head -c 40
<!doctype html>
<html lang="he">
```

‎/reviews/list‎, ‎/reviews/mine‎ ו-‎/reviews/submit‎ כולם מחזירים 200 עם
ה-HTML של האתר. כלומר הם נופלים ל-catch-all שמגיש את ה-SPA, ולא
מגיעים לראוטר בכלל.

## שים לב: בדיקת ה-curl שהוצעה בהתקנה מטעה כאן

ההוראה הייתה "מצפים ל-401, וזה אומר שזה עובד". בשרת הזה אין 404 —
נתיב לא מוכר מוגש כדף האתר עם 200. לכן מי שמסתכל רק על קוד הסטטוס
רואה "לא 404, מצוין" ומסיק שההתקנה הצליחה.

הבדיקה הנכונה היא **סוג התוכן**:

```bash
curl -s -o /dev/null -w "%{http_code} %{content_type}\n" https://zovex.duckdns.org/reviews/list
```

תקין = `application/json` (עם 401 של zv-auth או עם 200).
לא תקין = `text/html` בכל קוד סטטוס שהוא.

## שלושה דברים לבדוק, לפי הסדר

1. **האם ‎include_router‎ בכלל רץ.** אם היבוא של ‎reviews_router‎ זורק
   חריגה והיא נתפסת ב-try/except איפשהו, השרת עולה בלי הראוטר ובלוג
   יש שורה אחת שקל לפספס. הרץ ביד:
   `python -c "import reviews_router"` מתוך תיקיית ה-app, עם אותו
   interpreter של ה-service.

2. **סדר הרישום.** ב-Starlette הניתוב נבדק לפי סדר ההוספה. אם יש
   ‎app.mount("/", StaticFiles(html=True))‎ או
   ‎@app.get("/{full_path:path}")‎ שמוגדר **לפני**
   ‎app.include_router(reviews_router)‎ — ה-catch-all בולע הכול והראוטר
   לא ייקרא לעולם. ה-include_router חייב לבוא לפניו.

3. **האם ה-service באמת הופעל מחדש** אחרי העריכה, ושהעריכה נעשתה
   בקובץ שה-service טוען (ולא בעותק אחר של הפרויקט).

כדי לאשר שזה אכן הסדר ולא משהו אחר, הדפס את טבלת הניתוב בזמן ריצה:

```python
for r in app.routes:
    print(getattr(r, "path", r), type(r).__name__)
```

אם ‎/reviews/list‎ מופיע שם **אחרי** ה-mount של ‎/‎ — זו הסיבה.

## מה שלא צריך לשנות

אימות: אל תוסיף אימות לראוטר. zv-auth הוא middleware גלובלי והראוטר
יורש אותו. ‎/feedback/send‎ ו-‎/feedback/mine‎ — לא לגעת, דיווחי התקלות
מהאפליקציה עוברים דרכם וממשיכים לעבוד.

## מה קורה באפליקציה בינתיים

האפליקציה מזהה 200 שאינו JSON ומציגה "מערכת הביקורות עוד לא זמינה"
במקום להישבר. ברגע שהנתיב יחזיר JSON היא תתחיל לעבוד מעצמה — בלי
בנייה חדשה ובלי עדכון למשתמשים.
