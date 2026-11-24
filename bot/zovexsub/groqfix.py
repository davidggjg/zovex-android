"""בדיקה אחרונה לפני כל קובץ: שורות שהעברית בהן נשברה — מתקן Groq.

למה Groq ולא ג'ימיני: האותיות הזרות ששרדו לקבצים הגיעו בדיוק כשהמכסה
של ג'ימיני נגמרה בסוף העבודה — שלב התיקון לא מצא מפתח פנוי ונכשל תוך
שנייה (נמדד אצל המשתמש). Groq הוא שירות נפרד עם מכסה משלו, ולכן הוא
מתקן גם כשג'ימיני תקוע.

הבדיקה עצמה אינה מודל: cleanup.clean מזהה כל שורה עם אותיות ערביות,
סיניות, יפניות, קיריליות וכו' — ורק השורות האלה נשלחות. תיקון מתקבל רק
אם הוא עברית נקייה; אחרת השורה נשארת כמו שהייתה.
"""
from __future__ import annotations

import json
import logging

from . import cleanup, config

log = logging.getLogger(__name__)

URL = "https://api.groq.com/openai/v1/chat/completions"

SYSTEM = """אתה מגיה כתוביות בעברית. בכל שורה שאתה מקבל השתרבבו מילים או
אותיות משפה אחרת — ערבית, סינית, יפנית, רוסית או אנגלית. לכל שורה מצורף
גם המשפט המקורי שממנו היא תורגמה.

החזר את השורה בעברית תקנית וטבעית בלבד, באותה משמעות ובאותו אורך בערך.
אל תוסיף הסברים. שמות של אנשים ומקומות כתוב באותיות עבריות.
החזר JSON בלבד: {"lines": [{"i": <מספר>, "he": "<השורה המתוקנת>"}]}"""


def available() -> bool:
    return bool(config.GROQ_API_KEYS) and config.GROQ_FIX


def _accept(text: str) -> bool:
    """תיקון מתקבל רק כשהוא עברית נקייה."""
    text = (text or "").strip()
    return (bool(text) and bool(cleanup.HEBREW.search(text))
            and not cleanup.has_foreign(text))


async def fix(items: list[tuple[int, str, str]]) -> dict[int, str]:
    """items: (אינדקס, מקור, שורה שבורה). מחזיר אינדקס ← שורה מתוקנת."""
    if not items or not available():
        return {}
    import httpx
    listing = "\n".join(f"[{i}] מקור: {src}\n[{i}] שבורה: {bad}"
                        for i, src, bad in items)
    fixed: dict[int, str] = {}
    last = ""
    for model in config.GROQ_FIX_MODELS:
        for key in config.GROQ_API_KEYS:
            try:
                async with httpx.AsyncClient(timeout=90) as client:
                    answer = await client.post(
                        URL, headers={"Authorization": f"Bearer {key}"},
                        json={"model": model, "temperature": 0.2,
                              "response_format": {"type": "json_object"},
                              "messages": [
                                  {"role": "system", "content": SYSTEM},
                                  {"role": "user", "content": listing}]})
                if answer.status_code in (429, 503):
                    last = f"{model}: {answer.status_code}"
                    continue
                answer.raise_for_status()
                body = answer.json()["choices"][0]["message"]["content"]
                for row in json.loads(body).get("lines", []):
                    index, text = int(row.get("i", -1)), str(row.get("he", ""))
                    if any(index == i for i, _, _ in items) and _accept(text):
                        fixed[index] = text.strip()
                log.info("Groq (%s) תיקן %d מתוך %d שורות שבורות",
                         model, len(fixed), len(items))
                return fixed
            except Exception as exc:  # noqa: BLE001 — מנסים מפתח/מודל אחר
                last = f"{model}: {str(exc)[:100]}"
                continue
    log.warning("תיקון Groq נכשל בכל המפתחות והמודלים (%s)", last)
    return fixed
