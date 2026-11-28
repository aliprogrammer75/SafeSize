package com.example.data

import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec
import java.util.Base64
import kotlinx.serialization.json.*

/** Explicit encrypted snapshot of the native Room journal. No network or order API. */
object LegacyJournalArchive {
    const val MAX_ROWS = 10000
    const val MAX_PLAIN = 1500000
    private const val ITERATIONS = 600000
    private const val FORMAT = "SafeSize-Legacy-Journal-v1"
    private val random = SecureRandom()
    private fun b64(bytes: ByteArray) = Base64.getEncoder().encodeToString(bytes)

    fun encrypt(rows: List<Trade>, password: CharArray, exportedAt: Long = System.currentTimeMillis()): String {
        require(password.size >= 12 && password.size <= 256) { "عبارت عبور باید ۱۲ تا ۲۵۶ نویسه باشد." }
        require(rows.size <= MAX_ROWS) { "تعداد معاملات بیشتر از سقف انتقال است." }
        require(rows.map { it.id }.distinct().size == rows.size)
        val records = buildJsonArray {
            rows.forEach { row ->
                require(row.id > 0 && row.totalPositionSize.isFinite() && row.lockedMargin.isFinite() && (row.pnl == null || row.pnl.isFinite()))
                add(buildJsonObject {
                    put("id", row.id); put("symbol", row.symbol); put("isLong", row.isLong)
                    put("riskPercent", row.riskPercent); put("totalPositionSize", row.totalPositionSize)
                    put("entrySteps", row.entrySteps); put("executedSteps", row.executedSteps)
                    put("canceledSteps", row.canceledSteps); put("leverage", row.leverage)
                    put("lockedMargin", row.lockedMargin); put("timestamp", row.timestamp)
                    put("isClosed", row.isClosed)
                    put("pnl", row.pnl?.let { JsonPrimitive(it) } ?: JsonNull)
                    put("psychologicalReason", row.psychologicalReason?.let { JsonPrimitive(it) } ?: JsonNull)
                    put("closedTimestamp", row.closedTimestamp?.let { JsonPrimitive(it) } ?: JsonNull)
                    put("strategy", row.strategy?.let { JsonPrimitive(it) } ?: JsonNull)
                    put("signalSource", row.signalSource?.let { JsonPrimitive(it) } ?: JsonNull)
                })
            }
        }
        val plain = buildJsonObject {
            put("v", 1); put("source", "native-room"); put("exportedAt", exportedAt); put("rows", records)
        }.toString().toByteArray(Charsets.UTF_8)
        var key: ByteArray? = null
        val salt = ByteArray(16).also(random::nextBytes)
        val iv = ByteArray(12).also(random::nextBytes)
        val spec = PBEKeySpec(password, salt, ITERATIONS, 256)
        try {
            require(plain.size <= MAX_PLAIN) { "حجم ژورنال بیشتر از سقف انتقال است." }
            val derived = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
            key = derived
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(derived, "AES"), GCMParameterSpec(128, iv))
            cipher.updateAAD(FORMAT.toByteArray(Charsets.UTF_8))
            val encrypted = cipher.doFinal(plain)
            return buildJsonObject {
                put("format", FORMAT); put("v", 1); put("alg", "AES-256-GCM/PBKDF2-SHA256")
                put("iterations", ITERATIONS); put("salt", b64(salt)); put("iv", b64(iv)); put("cipher", b64(encrypted))
            }.toString()
        } finally {
            spec.clearPassword(); key?.fill(0); plain.fill(0)
        }
    }
}
