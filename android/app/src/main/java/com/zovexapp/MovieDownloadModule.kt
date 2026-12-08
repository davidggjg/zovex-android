package com.zovexapp

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

// ── הגשר בין ה-JS לשירות ההורדה ──────────────────────────────────────────────
//
// השירות (‎DownloadService‎) הוא זה שמוריד, מצפין ומחזיק את ההתראה. המודול
// הזה רק מתחיל אותו, שואל מה המצב, ומבטל. בכוונה דק: כל מה שחייב לשרוד
// סגירה של האפליקציה חי בשירות ולא כאן.
class MovieDownloadModule(private val ctx: ReactApplicationContext) :
    ReactContextBaseJavaModule(ctx) {

    override fun getName() = "MovieDownloader"

    /**
     * מתחיל הורדה ברקע. נדחה אם כבר רצה אחת — הורדה מקבילה של שני סרטים
     * על קו ביתי פירושה ששתיהן זוחלות, ובכל מקרה אין לזה ממשק.
     */
    @ReactMethod
    fun start(opts: ReadableMap, promise: Promise) {
        try {
            val id = opts.getString("id") ?: throw IllegalArgumentException("id")
            val url = opts.getString("url") ?: throw IllegalArgumentException("url")
            val part = opts.getString("partPath") ?: throw IllegalArgumentException("partPath")
            val secure = opts.getString("securePath") ?: throw IllegalArgumentException("securePath")
            val title = if (opts.hasKey("title")) opts.getString("title") ?: "" else ""
            val size = if (opts.hasKey("size")) opts.getDouble("size").toLong() else 0L
            if (!DownloadService.start(ctx, id, url, part, secure, title, size)) {
                promise.reject("BUSY", "הורדה אחרת כבר מתבצעת")
                return
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("START_FAILED", e.message, e)
        }
    }

    /**
     * מצב ההורדה. נקרא בפתיחת מסך — ככה חזרה לאפליקציה מוצאת הורדה
     * שכבר רצה במקום להציג כפתור "הורדה" כאילו כלום לא קורה.
     */
    @ReactMethod
    fun status(promise: Promise) {
        val m = Arguments.createMap()
        m.putString("id", DownloadService.activeId)
        m.putString("title", DownloadService.activeTitle)
        m.putString("phase", DownloadService.phase)
        m.putDouble("bytes", DownloadService.bytes.toDouble())
        m.putDouble("total", DownloadService.total.toDouble())
        m.putDouble("speed", DownloadService.speed)
        m.putString("error", DownloadService.lastError)
        promise.resolve(m)
    }

    /** אותו ביטול בדיוק שכפתור ההתראה מפעיל. */
    @ReactMethod
    fun cancel(promise: Promise) {
        DownloadService.requestCancel()
        promise.resolve(true)
    }

    // ‎NativeEventEmitter‎ דורש שהמודול יממש את שניהם, אחרת RN מזהיר בכל
    // הרשמה. אין כאן מה לספור — השירות משדר בלי קשר למאזינים.
    @ReactMethod fun addListener(eventName: String) {}

    @ReactMethod fun removeListeners(count: Int) {}
}
