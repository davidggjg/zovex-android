package com.zovexapp.zvauth

import android.content.Context
import com.google.android.play.core.integrity.IntegrityManagerFactory
import com.google.android.play.core.integrity.IntegrityTokenRequest
import com.google.android.gms.tasks.Tasks
import java.util.concurrent.TimeUnit

/**
 * Play Integrity — בקשה קלאסית.
 *
 * עוטף הכול ב-try: מכשיר בלי Google Play (קופסאות TV, Qin, רומים
 * מותאמים) פשוט לא יחזיר טוקן, והפרוטוקול ממשיך בלעדיו. זה לא מקרה
 * קצה אצלנו — חלק מהמשתמשים הם בדיוק המכשירים האלה, והערת הקוד
 * ב-MainApplication מתעדת שאתחול GMS שם מקריס את האפליקציה בעלייה.
 *
 * הקריאה חוסמת בכוונה: היא רצה בתוך לחיצת היד, שממילא רצה על thread
 * של רשת ולא על ה-UI.
 */
object PlayIntegrity {

    @Volatile var lastError: String = ""
        private set

    fun token(ctx: Context, nonce: String): String? {
        return try {
            val mgr = IntegrityManagerFactory.create(ctx.applicationContext)
            val task = mgr.requestIntegrityToken(
                IntegrityTokenRequest.builder().setNonce(nonce).build())
            // תקרה: בקשת Integrity יכולה להיתקע, ולחיצת יד שלא נגמרת
            // משמעה אפליקציה שלא טוענת כלום.
            val res = Tasks.await(task, 12, TimeUnit.SECONDS)
            lastError = ""
            res.token()
        } catch (e: Throwable) {
            lastError = (e.message ?: e.javaClass.simpleName).take(120)
            null
        }
    }
}
