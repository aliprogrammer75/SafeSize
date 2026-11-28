package com.example

import android.Manifest
import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.work.*
import com.google.android.gms.tasks.Tasks
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.HttpsURLConnection

internal const val NATIVE_ALERT_API = "https://alifatemii.ir/safesize/?push=1&native=1"
private const val KEY_ALIAS = "safesize.native.session.v1"
private const val CHANNEL = "safesize-price-alerts-v1"

internal data class NativeSession(
    val secret: String, val linked: Boolean, val created: Long,
    val firebase: JSONObject? = null
)
internal object NativeSessionStore {
    private fun file(c: Context) = AtomicFile(File(c.noBackupFilesDir, "native-alert-session.v1"))
    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build())
        }.generateKey()
    }
    @Synchronized fun load(c: Context): NativeSession? {
        val f = file(c)
        if (!f.baseFile.exists()) return null
        return runCatching {
            val raw = f.readFully()
            require(raw.size in 29..32768)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw.copyOfRange(0, 12)))
            val data = JSONObject(String(cipher.doFinal(raw.copyOfRange(12, raw.size)), StandardCharsets.UTF_8))
            val secret = data.getString("secret")
            require(secret.matches(Regex("[a-f0-9]{64}")))
            NativeSession(secret, data.getBoolean("linked"), data.getLong("created"), data.optJSONObject("firebase"))
        }.getOrNull()
    }
    @Synchronized fun save(c: Context, session: NativeSession) {
        val data = JSONObject().put("secret", session.secret).put("linked", session.linked)
            .put("created", session.created).put("firebase", session.firebase ?: JSONObject.NULL)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val bytes = cipher.iv + cipher.doFinal(data.toString().toByteArray(StandardCharsets.UTF_8))
        val f = file(c)
        val stream = f.startWrite()
        try { stream.write(bytes); f.finishWrite(stream) }
        catch (e: Exception) { f.failWrite(stream); throw e }
    }
    @Synchronized fun replaceIfCurrent(c: Context, old: NativeSession, next: NativeSession): Boolean {
        if (load(c)?.secret != old.secret) return false
        save(c, next)
        return true
    }
    @Synchronized fun clearIfCurrent(c: Context, secret: String): Boolean {
        if (load(c)?.secret != secret) return false
        clear(c)
        return true
    }
    @Synchronized fun clear(c: Context) { file(c).delete() }
}
internal fun newNativeSecret(): String = ByteArray(32).also { SecureRandom().nextBytes(it) }.toHex()
internal fun ByteArray.toHex() = joinToString("") { "%02x".format(it.toInt() and 255) }
internal fun nativePairHash(secret: String) = MessageDigest.getInstance("SHA-256")
    .digest(secret.toByteArray(StandardCharsets.UTF_8)).toHex()
internal fun nativePairUri(secret: String): Uri = Uri.parse("$NATIVE_ALERT_API&pair=" + nativePairHash(secret))

internal data class NativeReply(val status: Int, val json: JSONObject)
internal object NativeAlertApi {
    fun call(secret: String, action: String, fields: JSONObject = JSONObject()): NativeReply {
        require(secret.matches(Regex("[a-f0-9]{64}")))
        val url = URL(NATIVE_ALERT_API)
        val conn = url.openConnection() as HttpsURLConnection
        try {
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 12000
            conn.readTimeout = 20000
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("X-SafeSize-Device", secret)
            conn.setRequestProperty("Cache-Control", "no-store")
            val bytes = fields.put("action", action).toString().toByteArray(StandardCharsets.UTF_8)
            conn.setFixedLengthStreamingMode(bytes.size)
            conn.outputStream.use { it.write(bytes) }
            val status = conn.responseCode
            val body = (if (status in 200..299) conn.inputStream else conn.errorStream)?.use {
                val result = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(4096)
                while (true) {
                    val count = it.read(buffer)
                    if (count < 0) break
                    require(result.size() + count <= 65536)
                    result.write(buffer, 0, count)
                }
                result.toString("UTF-8")
            }
            return NativeReply(status, runCatching { JSONObject(body ?: "{}") }.getOrDefault(JSONObject()))
        } finally { conn.disconnect() }
    }
}
internal object NativeFirebase {
    @Synchronized fun initialize(c: Context, config: JSONObject?): Boolean {
        if (config == null) return false
        return runCatching {
            val options = FirebaseOptions.Builder()
                .setApplicationId(config.getString("applicationId"))
                .setApiKey(config.getString("apiKey"))
                .setProjectId(config.getString("projectId"))
                .setGcmSenderId(config.getString("senderId"))
                .build()
            val existing = FirebaseApp.getApps(c).firstOrNull { it.name == FirebaseApp.DEFAULT_APP_NAME }
            if (existing == null) FirebaseApp.initializeApp(c.applicationContext, options)
            else require(existing.options.applicationId == options.applicationId &&
                existing.options.projectId == options.projectId)
            FirebaseMessaging.getInstance().isAutoInitEnabled = true
            true
        }.getOrDefault(false)
    }
    fun stop(c: Context) {
        runCatching {
            if (FirebaseApp.getApps(c).any { it.name == FirebaseApp.DEFAULT_APP_NAME }) {
                FirebaseMessaging.getInstance().isAutoInitEnabled = false
                FirebaseMessaging.getInstance().deleteToken()
            }
        }
    }
}

internal object NativeNotifications {
    fun permitted(c: Context): Boolean {
        val manager = c.getSystemService(NotificationManager::class.java) ?: return false
        return manager.areNotificationsEnabled() &&
            (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
    }
    fun channel(c: Context) {
        val manager = c.getSystemService(NotificationManager::class.java) ?: return
        val ch = NotificationChannel(CHANNEL, "هشدار قیمت SafeSize", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "هشدارهای مشترک قیمت حساب SafeSize"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 180, 90, 180)
            setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).build())
        }
        manager.createNotificationChannel(ch)
    }
    fun show(c: Context, title: String, body: String, tag: String) {
        if (!permitted(c)) return
        channel(c)
        val intent = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val pending = PendingIntent.getActivity(c, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentTitle(title.take(100)).setContentText(body.take(1000))
            .setStyle(NotificationCompat.BigTextStyle().bigText(body.take(1000)))
            .setPriority(NotificationCompat.PRIORITY_HIGH).setCategory(NotificationCompat.CATEGORY_ALARM)
            .setContentIntent(pending).setAutoCancel(true).build()
        c.getSystemService(NotificationManager::class.java)?.notify(tag.hashCode(), notification)
    }
}
class SafeSizeApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        NativeNotifications.channel(this)
        NativeSessionStore.load(this)?.takeIf { it.linked }?.let {
            NativeFirebase.initialize(this, it.firebase)
            NativeRegistrationWorker.schedule(this)
        }
    }
}
class SafeSizeMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        if (NativeSessionStore.load(this)?.linked == true) NativeRegistrationWorker.schedule(this)
    }
    override fun onMessageReceived(message: RemoteMessage) {
        val session = NativeSessionStore.load(this)?.takeIf { it.linked } ?: return
        if (!NativeNotifications.permitted(this)) return
        val data = message.data
        if (data["device"] != nativePairHash(session.secret)) return
        val tag = data["tag"] ?: return
        if (!tag.startsWith("ss-native-")) return
        val title = data["title"] ?: "SafeSize"
        val body = data["body"] ?: "هشدار قیمت"
        val events = runCatching {
            val a = JSONArray(data["events"] ?: "[]")
            (0 until a.length()).map { a.getString(it) }.filter { it.matches(Regex("[a-f0-9]{24}")) }
        }.getOrDefault(emptyList()).ifEmpty { listOf(tag) }
        val prefs = getSharedPreferences("native-alert-dedup", MODE_PRIVATE)
        if (events.all { prefs.contains(it) }) return
        NativeNotifications.show(this, title, body, tag)
        val edit = prefs.edit()
        val now = System.currentTimeMillis()
        for ((key, value) in prefs.all) if (value is Long && now - value > 86400000L) edit.remove(key)
        for (event in events) edit.putLong(event, now)
        edit.apply()
    }
}
class NativeRegistrationWorker(c: Context, p: WorkerParameters) : Worker(c, p) {
    override fun doWork(): Result {
        val c = applicationContext
        val session = NativeSessionStore.load(c)?.takeIf { it.linked } ?: return Result.success()
        return try {
            val status = NativeAlertApi.call(session.secret, "status")
            if (status.status == 401) {
                // An expired/revoked session must never continue receiving another account's alerts.
                if (NativeSessionStore.clearIfCurrent(c, session.secret)) NativeFirebase.stop(c); return Result.success()
            }
            if (status.status != 200) return Result.retry()
            val config = status.json.optJSONObject("firebase")
            if (!status.json.optBoolean("configured") || config == null) return Result.success()
            if (!NativeSessionStore.replaceIfCurrent(c, session, session.copy(firebase = config))) return Result.success()
            if (!NativeNotifications.permitted(c)) return Result.success()
            if (!NativeFirebase.initialize(c, config)) return Result.failure()
            val token = Tasks.await(FirebaseMessaging.getInstance().token, 25, TimeUnit.SECONDS)
            val reply = NativeAlertApi.call(session.secret, "register", JSONObject().put("token", token))
            when {
                reply.status == 200 && reply.json.optBoolean("registered") -> Result.success()
                reply.status == 401 -> { if (NativeSessionStore.clearIfCurrent(c, session.secret)) NativeFirebase.stop(c); Result.success() }
                reply.status == 400 -> Result.failure()
                else -> Result.retry()
            }
        } catch (_: Exception) { Result.retry() }
    }
    companion object {
        fun schedule(c: Context) {
            val constraints = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            val manager = WorkManager.getInstance(c.applicationContext)
            manager.enqueueUniqueWork("safesize-native-register", ExistingWorkPolicy.KEEP,
                OneTimeWorkRequestBuilder<NativeRegistrationWorker>().setConstraints(constraints).build())
            manager.enqueueUniquePeriodicWork("safesize-native-renew", ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<NativeRegistrationWorker>(12, TimeUnit.HOURS).setConstraints(constraints).build())
        }
        fun cancel(c: Context) {
            WorkManager.getInstance(c.applicationContext).cancelUniqueWork("safesize-native-register")
            WorkManager.getInstance(c.applicationContext).cancelUniqueWork("safesize-native-renew")
        }
    }
}
