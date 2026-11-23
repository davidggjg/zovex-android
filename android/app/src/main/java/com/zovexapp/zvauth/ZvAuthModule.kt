package com.zovexapp.zvauth

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import kotlin.concurrent.thread

/**
 * גשר אבחון בלבד.
 *
 * מה שהוא **לא** עושה: לא מחזיר את מפתח הסשן ולא את הסוד. הוא מחזיר
 * רק האם יש סשן, כמה זמן נשאר, והאם Play Integrity הצליח — בדיוק מה
 * שצריך כדי לדעת מהמכשיר למה אימות נכשל, בלי לפתוח ל-JS גישה לחומר
 * שהפרוטוקול כולו נועד להשאיר נייטיב.
 */
class ZvAuthModule(ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {

    override fun getName() = "ZvAuth"

    @ReactMethod
    fun status(promise: Promise) {
        thread {
            try {
                val m = Arguments.createMap()
                for ((k, v) in ZvAuth.status()) {
                    when (v) {
                        is Boolean -> m.putBoolean(k, v)
                        is Long -> m.putDouble(k, v.toDouble())
                        is Int -> m.putInt(k, v)
                        else -> m.putString(k, v?.toString() ?: "")
                    }
                }
                promise.resolve(m)
            } catch (e: Throwable) {
                promise.reject("status_failed", e.message, e)
            }
        }
    }

    /** מאלץ לחיצת יד. משמש את מסך האבחון בלבד. */
    @ReactMethod
    fun handshake(promise: Promise) {
        thread {
            val s = ZvAuth.forceHandshake()
            promise.resolve(s != null)
        }
    }
}
