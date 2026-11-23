package com.zovexapp.zvauth

import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * פרימיטיבים של zv-auth v1.
 *
 * הכול כאן טהור וללא מצב, כדי שאפשר יהיה לבדוק אותו מול מימוש עצמאי.
 * טעות של בית אחד בקידוד או ב-HKDF נראית בדיוק כמו "השרת דוחה אותנו",
 * ואין שום דרך לאבחן אותה מהמכשיר — ולכן זה החלק שנבדק ראשון.
 */
object ZvCrypto {

    /** base64url בלי ריפוד ובלי שבירת שורות — כפי שהפרוטוקול מחייב. */
    fun b64url(bytes: ByteArray): String {
        val t = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
        val sb = StringBuilder((bytes.size + 2) / 3 * 4)
        var i = 0
        while (i < bytes.size) {
            val b0 = bytes[i].toInt() and 0xFF
            val b1 = if (i + 1 < bytes.size) bytes[i + 1].toInt() and 0xFF else 0
            val b2 = if (i + 2 < bytes.size) bytes[i + 2].toInt() and 0xFF else 0
            sb.append(t[b0 ushr 2])
            sb.append(t[((b0 and 0x03) shl 4) or (b1 ushr 4)])
            if (i + 1 < bytes.size) sb.append(t[((b1 and 0x0F) shl 2) or (b2 ushr 6)])
            if (i + 2 < bytes.size) sb.append(t[b2 and 0x3F])
            i += 3
        }
        return sb.toString()
    }

    fun sha256(data: ByteArray): ByteArray =
        MessageDigest.getInstance("SHA-256").digest(data)

    fun hmacSha256(key: ByteArray, msg: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        return mac.doFinal(msg)
    }

    fun hex(bytes: ByteArray): String {
        val d = "0123456789abcdef"
        val sb = StringBuilder(bytes.size * 2)
        for (b in bytes) {
            val v = b.toInt() and 0xFF
            sb.append(d[v ushr 4]).append(d[v and 0x0F])
        }
        return sb.toString()
    }

    /**
     * HKDF-SHA256 (RFC 5869): extract ואז expand.
     *
     * salt ריק אינו המקרה שלנו (ה-salt הוא ה-sid), אבל הוא מטופל כפי
     * שהתקן מחייב — בלוק אפסים באורך הגיבוב — כדי שהמימוש יהיה נכון
     * ולא רק "נכון עבורנו".
     */
    fun hkdf(ikm: ByteArray, salt: ByteArray, info: ByteArray, length: Int): ByteArray {
        val prk = hmacSha256(if (salt.isEmpty()) ByteArray(32) else salt, ikm)
        val out = ByteArray(length)
        var t = ByteArray(0)
        var pos = 0
        var counter = 1
        while (pos < length) {
            val input = t + info + byteArrayOf(counter.toByte())
            t = hmacSha256(prk, input)
            val n = minOf(t.size, length - pos)
            System.arraycopy(t, 0, out, pos, n)
            pos += n
            counter++
        }
        return out
    }

    /**
     * המחרוזת שנחתמת בכל בקשה.
     *
     *     METHOD \n encodedPath[?encodedQuery] \n TS \n NONCE
     *
     * **הנתיב המקודד** ולא המפוענח: השרת חותם על מה שעבר על החוט. שם
     * עם רווח או תו עברי מקודד שונה בין השניים, והחתימה הייתה נכשלת רק
     * על אותם פריטים — תקלה שנראית אקראית לגמרי.
     */
    fun signingString(method: String, encodedPath: String, encodedQuery: String?,
                      ts: String, nonce: String): String {
        val q = if (!encodedQuery.isNullOrEmpty()) "?$encodedQuery" else ""
        return "$method\n$encodedPath$q\n$ts\n$nonce"
    }
}
