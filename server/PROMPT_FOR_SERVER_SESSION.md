# פרומט לסשן של השרת

העתק את כל מה שמתחת לקו — זה פרומט שלם ועצמאי, הוא לא צריך גישה
למאגר של האפליקציה.

---

במערכת הזאת רץ שרת FastAPI של ZOVEX (זה שמשרת את `https://zovex.duckdns.org`).
צריך להוסיף לו ראוטר חדש של ביקורות. האפליקציה כבר מדברת עם הנתיבים
האלה; כל עוד הם לא קיימים היא מקבלת 404 ומציגה "מערכת הביקורות עוד לא
זמינה". כלומר שום דבר קיים לא תלוי בזה.

## מה לעשות

1. מצא את התיקייה שבה יושב `main.py` של השרת (זה שמגדיר `app = FastAPI(...)`),
   ואת ה-service שמריץ אותו (systemd או docker).
2. צור שם קובץ בשם `reviews_router.py` עם התוכן המדויק שבסוף ההודעה.
3. הוסף ל-`main.py`, אחרי יצירת `app` ואחרי שאר ה-include_router:
   ```python
   from reviews_router import router as reviews_router
   app.include_router(reviews_router)
   ```
4. הוסף לקובץ הסביבה שממנו ה-service קורא (בדרך כלל `.env`):
   ```
   ZV_ADMIN_EMAILS=0555687549z@gmail.com
   ZV_REVIEWS_DB=/var/lib/zovex/reviews.db
   ```
   ודא שהתיקייה `/var/lib/zovex` קיימת ושייכת למשתמש שמריץ את השרת.
5. הפעל מחדש את ה-service.

## כללי ברזל

- **אסור לגעת** ב-`/feedback/send` וב-`/feedback/mine` ובשום דבר שקשור
  אליהם. דיווחי התקלות מהאפליקציה ממשיכים לעבור דרכם בדיוק כמו היום,
  לאותו יעד. אל תוסיף ניתוב ואל תחליף יעד.
- **אל תוסיף אימות משלך** לראוטר. אימות האפליקציה (zv-auth) מותקן כבר
  כ-middleware גלובלי, והראוטר יורש אותו אוטומטית כי הוא נרשם על אותו
  `app`. זהות המשתמש מגיעה בכותרת `x-user-id` בפורמט `g:<email>` — בדיוק
  מה שפאנל התמיכה שולח היום.
- אל תשנה קוד קיים חוץ משתי השורות ב-`main.py`.

## בדיקה אחרי ההפעלה מחדש

```bash
curl -s https://zovex.duckdns.org/reviews/list | head -c 200
```

התשובה הצפויה היא 401 של אימות האפליקציה (משהו עם `"zv":"reauth"`) —
זה אומר שהנתיב קיים והאימות עובד. אם חוזר `{"detail":"Not Found"}`,
הראוטר לא נרשם. אם חוזר 500, שלח את הלוג של ה-service.

דווח בסוף: מה הנתיב המלא של `main.py`, מה שם ה-service, ומה החזיר ה-curl.

## הקוד — `reviews_router.py`

```python
# ─────────────────────────────────────────────────────────────────────────────
# ZOVEX · ראוטר ביקורות ודירוגים  (FastAPI)
#
# מה זה: הצד השרת של מערכת הביקורות שבאפליקציה. האפליקציה כבר קוראת
# לנתיבים האלה (src/api/reviews.js); עד שהקובץ הזה מותקן, היא מקבלת 404
# ומציגה "מערכת הביקורות עוד לא זמינה" — ולא נשברת.
#
# איך מתקינים: ראה server/README_reviews.md לצד הקובץ הזה. בשורה אחת —
# מעתיקים את הקובץ לשרת ליד main.py ומוסיפים שתי שורות:
#
#     from reviews_router import router as reviews_router
#     app.include_router(reviews_router)
#
# ## למה SQLite ולא הקובץ שבו יושב הקטלוג
#
# הקטלוג הוא JSON שנכתב מחדש בכל שמירה בפאנל. ביקורות נכתבות על ידי
# משתמשים, במקביל, בכל רגע — וכתיבה של קובץ שלם מחדש מאבדת כתיבות
# שהגיעו באותו רגע. SQLite נותן טרנזקציות ומפתח ראשי, הוא חלק מפייתון
# עצמו (אין מה להתקין), וטבלה של כמה אלפי ביקורות היא כלום בשבילו.
#
# ## מה מונע ריבוי ביקורות מאותו אדם
#
# ‎user_id‎ הוא המפתח הראשי. שליחה שנייה מאותו חשבון **מעדכנת** את השורה
# הקיימת ולא מוסיפה אחת. זה מה שהופך "עריכה" לחינם, וזה גם מה שמונע ממי
# ששולח עשר פעמים להטות את הממוצע.
#
# ## אימות
#
# אין כאן אימות משל עצמו, בכוונה. הבקשות מהאפליקציה עוברות ממילא דרך
# אימות האפליקציה (zv-auth) שמותקן אצלך כ-middleware גלובלי — אותו אימות
# שבגללו /feedback/mine מחזיר 401 למי שקורא לו מהדפדפן. הראוטר הזה יורש
# אותו אוטומטית מעצם זה שהוא נרשם על אותו app.
#
# זהות המשתמש היא כותרת ‎x-user-id‎ בפורמט ‎g:<email>‎ — בדיוק מה שפאנל
# התמיכה שולח כבר היום.
#
# ## הרשאת מנהל
#
# משתנה סביבה ‎ZV_ADMIN_EMAILS‎, אימיילים מופרדים בפסיק. אין רשימת מנהלים
# בקוד האפליקציה: היא הייתה נקראת מכל APK, והיא לא הייתה מוסיפה אבטחה —
# ההרשאה נבדקת כאן בכל מקרה.
# ─────────────────────────────────────────────────────────────────────────────

from __future__ import annotations

import os
import re
import sqlite3
import time
import uuid
from typing import Optional

from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, Field

router = APIRouter(prefix="/reviews", tags=["reviews"])

DB_PATH = os.environ.get("ZV_REVIEWS_DB", "/var/lib/zovex/reviews.db")
MAX_TEXT = 600

# ── בסיס הנתונים ────────────────────────────────────────────────────────
# חיבור לכל בקשה ולא חיבור גלובלי: FastAPI מריץ בקשות בתהליכונים, וחיבור
# SQLite אחד אינו בטוח לשיתוף ביניהם. פתיחה היא זולה, ו-WAL מאפשר
# לקוראים לקרוא בזמן שמישהו כותב — בלי זה כל כתיבה חוסמת את כל העמוד.

def _connect() -> sqlite3.Connection:
    d = os.path.dirname(DB_PATH)
    if d:
        os.makedirs(d, exist_ok=True)
    con = sqlite3.connect(DB_PATH, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA busy_timeout=5000")
    con.execute(
        """
        CREATE TABLE IF NOT EXISTS reviews (
            user_id   TEXT PRIMARY KEY,
            id        TEXT NOT NULL,
            email     TEXT,
            name      TEXT,
            picture   TEXT,
            rating    INTEGER NOT NULL,
            text      TEXT,
            ts        INTEGER NOT NULL,
            edited_ts INTEGER
        )
        """
    )
    con.execute("CREATE INDEX IF NOT EXISTS reviews_ts ON reviews(ts DESC)")
    return con


# ── זהות ────────────────────────────────────────────────────────────────

def _uid(x_user_id: Optional[str]) -> str:
    uid = (x_user_id or "").strip()
    # ‎g:<email>‎ בלבד. מזהה מכשיר אקראי לא נותן שום דרך לחסום את אותו אדם
    # שוב (התקנה מחדש = מזהה חדש), וזו בדיוק הסיבה שגם בפאנל התמיכה
    # הכתיבה פתוחה רק למחוברים.
    if not uid.startswith("g:") or "@" not in uid:
        raise HTTPException(status_code=403, detail="נדרשת התחברות עם Google")
    if len(uid) > 200:
        raise HTTPException(status_code=403, detail="מזהה לא תקין")
    return uid


def _email(uid: str) -> str:
    return uid[2:].strip().lower()


def _admins() -> set[str]:
    raw = os.environ.get("ZV_ADMIN_EMAILS", "")
    return {e.strip().lower() for e in re.split(r"[,\s;]+", raw) if e.strip()}


def _require_admin(x_user_id: Optional[str]) -> str:
    uid = _uid(x_user_id)
    if _email(uid) not in _admins():
        raise HTTPException(status_code=403, detail="אין הרשאת ניהול")
    return uid


# ── צורת התשובה ─────────────────────────────────────────────────────────

def _public(row: sqlite3.Row) -> dict:
    # בלי אימייל. הוא נשמר (כדי שיהיה את מי לחסום), אבל הוא לא יוצא
    # לציבור: אף אחד לא התכוון לפרסם את האימייל שלו כשהוא כתב ביקורת.
    return {
        "id": row["id"],
        "user_id": row["user_id"],
        "name": row["name"] or "",
        "picture": row["picture"] or "",
        "rating": int(row["rating"]),
        "text": row["text"] or "",
        "ts": int(row["ts"]),
        "edited_ts": int(row["edited_ts"]) if row["edited_ts"] else None,
    }


def _admin_view(row: sqlite3.Row) -> dict:
    d = _public(row)
    d["email"] = row["email"] or ""
    return d


def _summary(con: sqlite3.Connection) -> dict:
    hist = {str(i): 0 for i in range(1, 6)}
    total = 0
    acc = 0
    for r in con.execute("SELECT rating, COUNT(*) n FROM reviews GROUP BY rating"):
        k = max(1, min(5, int(r["rating"])))
        hist[str(k)] = int(r["n"])
        total += int(r["n"])
        acc += k * int(r["n"])
    return {
        "avg": round(acc / total, 2) if total else 0,
        "count": total,
        "histogram": hist,
    }


# ── קריאה ציבורית ───────────────────────────────────────────────────────
# בלי זהות: הקריאה פתוחה לכל מי שעבר את אימות האפליקציה. זו כל הנקודה של
# "עמוד ציבורי אחד".

@router.get("/list")
def list_reviews(limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
    con = _connect()
    try:
        rows = con.execute(
            "SELECT * FROM reviews ORDER BY COALESCE(edited_ts, ts) DESC LIMIT ? OFFSET ?",
            (limit, offset),
        ).fetchall()
        out = _summary(con)
        out["items"] = [_public(r) for r in rows]
        out["total"] = out["count"]
        return out
    finally:
        con.close()


# ── הביקורת שלי ─────────────────────────────────────────────────────────
# מחזיר גם ‎is_admin‎, וזה מה שמאפשר לאפליקציה להציג שורת ניהול בלי
# להחזיק רשימת מנהלים בקוד שלה.

@router.get("/mine")
def my_review(x_user_id: Optional[str] = Header(None, alias="x-user-id")):
    uid = _uid(x_user_id)
    con = _connect()
    try:
        row = con.execute("SELECT * FROM reviews WHERE user_id=?", (uid,)).fetchone()
        return {
            "review": _public(row) if row else None,
            "is_admin": _email(uid) in _admins(),
        }
    finally:
        con.close()


class ReviewIn(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    text: str = ""
    name: str = ""
    picture: str = ""


@router.post("/submit")
def submit(body: ReviewIn, x_user_id: Optional[str] = Header(None, alias="x-user-id")):
    uid = _uid(x_user_id)
    text = (body.text or "").strip()[:MAX_TEXT]
    now = int(time.time() * 1000)
    con = _connect()
    try:
        old = con.execute("SELECT id, ts FROM reviews WHERE user_id=?", (uid,)).fetchone()
        if old:
            # עריכה: שומר את ה-id ואת זמן הפרסום המקורי, ומסמן "נערך".
            # החלפה של ts הייתה מקפיצה ביקורת ישנה לראש הרשימה בכל תיקון
            # פסיק, וזה מה שהופך רשימה ציבורית למשחק.
            con.execute(
                "UPDATE reviews SET rating=?, text=?, name=?, picture=?, edited_ts=? "
                "WHERE user_id=?",
                (int(body.rating), text, (body.name or "")[:80],
                 (body.picture or "")[:500], now, uid),
            )
        else:
            con.execute(
                "INSERT INTO reviews (user_id, id, email, name, picture, rating, text, ts, edited_ts) "
                "VALUES (?,?,?,?,?,?,?,?,NULL)",
                (uid, uuid.uuid4().hex, _email(uid), (body.name or "")[:80],
                 (body.picture or "")[:500], int(body.rating), text, now),
            )
        con.commit()
        row = con.execute("SELECT * FROM reviews WHERE user_id=?", (uid,)).fetchone()
        return {"ok": True, "review": _public(row)}
    finally:
        con.close()


@router.delete("/mine")
def delete_mine(x_user_id: Optional[str] = Header(None, alias="x-user-id")):
    uid = _uid(x_user_id)
    con = _connect()
    try:
        con.execute("DELETE FROM reviews WHERE user_id=?", (uid,))
        con.commit()
        return {"ok": True}
    finally:
        con.close()


# ── ניהול ───────────────────────────────────────────────────────────────

@router.get("/admin/list")
def admin_list(
    limit: int = Query(200, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    x_user_id: Optional[str] = Header(None, alias="x-user-id"),
):
    _require_admin(x_user_id)
    con = _connect()
    try:
        rows = con.execute(
            "SELECT * FROM reviews ORDER BY COALESCE(edited_ts, ts) DESC LIMIT ? OFFSET ?",
            (limit, offset),
        ).fetchall()
        out = _summary(con)
        out["items"] = [_admin_view(r) for r in rows]
        out["total"] = out["count"]
        return out
    finally:
        con.close()


@router.delete("/admin/{review_id}")
def admin_delete(review_id: str, x_user_id: Optional[str] = Header(None, alias="x-user-id")):
    _require_admin(x_user_id)
    con = _connect()
    try:
        cur = con.execute("DELETE FROM reviews WHERE id=?", (review_id,))
        con.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="לא נמצא")
        return {"ok": True}
    finally:
        con.close()
```
