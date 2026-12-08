package com.securefutureacademy.sfasms

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.telephony.SmsManager
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class SmsQueueService : Service() {
  companion object {
    private const val channelId = "sfa_sms_queue"
    private const val notificationId = 4072
    private const val portal = "https://sfa-attendance-test.securefutureacademy24.workers.dev"
  }

  private val handler = Handler(Looper.getMainLooper())
  private val executor = Executors.newSingleThreadExecutor()
  private var loopStarted = false
  private var wakeLock: PowerManager.WakeLock? = null

  private val pollLoop = object : Runnable {
    override fun run() {
      val prefs = getSharedPreferences("sfa_secure", MODE_PRIVATE)
      if (!prefs.getBoolean("sms_queue_enabled", false)) {
        stopSelf()
        return
      }
      executor.execute {
        try {
          pollOnce()
        } catch (error: Exception) {
          recordPollFailure(error)
        }
      }
      handler.postDelayed(this, 15_000)
    }
  }

  override fun onCreate() {
    super.onCreate()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(channelId, "Academy SMS queue", NotificationManager.IMPORTANCE_LOW)
      getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    startForeground(notificationId, buildNotification())
    acquireWakeLock()
    if (!loopStarted) {
      loopStarted = true
      handler.post(pollLoop)
    }
    return START_STICKY
  }

  private fun buildNotification(): Notification {
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
      Notification.Builder(this, channelId) else @Suppress("DEPRECATION") Notification.Builder(this)
    return builder.setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
      .setContentTitle("Secure Future Academy SMS")
      .setContentText(notificationStatus())
      .setOngoing(true)
      .build()
  }

  private fun notificationStatus(): String {
    val prefs = getSharedPreferences("sfa_secure", MODE_PRIVATE)
    val checkedAt = prefs.getLong("sms_queue_last_check", 0L)
    val lastError = prefs.getString("sms_queue_last_error", null)
    if (!lastError.isNullOrBlank()) {
      return "Connection issue · last check ${ageText(checkedAt)}"
    }
    return if (checkedAt == 0L) "Connecting to the SIM SMS queue…"
      else "Connected · checked ${ageText(checkedAt)} ago"
  }

  private fun ageText(timestamp: Long): String {
    if (timestamp <= 0L) return "not yet"
    val seconds = ((System.currentTimeMillis() - timestamp).coerceAtLeast(0L) / 1000L)
    return when {
      seconds < 60 -> "${seconds}s"
      seconds < 3600 -> "${seconds / 60}m"
      else -> "${seconds / 3600}h ${(seconds % 3600) / 60}m"
    }
  }

  private fun updateNotification() {
    val manager = getSystemService(NotificationManager::class.java)
    manager.notify(notificationId, buildNotification())
  }

  private fun recordPollSuccess() {
    getSharedPreferences("sfa_secure", MODE_PRIVATE).edit()
      .putLong("sms_queue_last_check", System.currentTimeMillis())
      .remove("sms_queue_last_error")
      .apply()
    handler.post { updateNotification() }
  }

  private fun recordPollFailure(error: Exception) {
    val reason = (error.message ?: error.javaClass.simpleName).replace(Regex("[\\r\\n]+"), " ").take(90)
    getSharedPreferences("sfa_secure", MODE_PRIVATE).edit()
      .putString("sms_queue_last_error", reason)
      .apply()
    handler.post { updateNotification() }
  }

  private fun acquireWakeLock() {
    if (wakeLock?.isHeld == true) return
    val power = getSystemService(POWER_SERVICE) as PowerManager
    wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SfaSms:Queue").apply {
      setReferenceCounted(false)
      acquire()
    }
  }

  private fun pollOnce() {
    val token = DeviceTokenStore.get(this)
    if (token == null) {
      getSharedPreferences("sfa_secure", MODE_PRIVATE).edit().putBoolean("sms_queue_enabled", false).apply()
      stopSelf()
      return
    }
    val response = request("GET", "/portal/api/device/next", token, null)
    recordPollSuccess()
    val job = response.optJSONObject("job") ?: return
    val id = job.optString("id")
    if (id.isBlank()) return
    val (status, detail) = try {
      sendSms(this, job.getString("recipient"), job.getString("message"))
      "sent" to ""
    } catch (error: Exception) {
      "failed" to (error.message ?: "SIM send failed").take(100)
    }
    request("POST", "/portal/api/device/result", token,
      JSONObject().put("id", id).put("status", status).put("detail", detail))
  }

  private fun request(method: String, path: String, token: String, body: JSONObject?): JSONObject {
    val connection = (URL(portal + path).openConnection() as HttpURLConnection).apply {
      requestMethod = method
      connectTimeout = 12_000
      readTimeout = 12_000
      setRequestProperty("Authorization", "Bearer $token")
      if (body != null) {
        doOutput = true
        setRequestProperty("Content-Type", "application/json")
      }
    }
    try {
      if (body != null) connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
      val code = connection.responseCode
      val stream = if (code in 200..299) connection.inputStream else connection.errorStream
      val text = stream?.bufferedReader()?.use { it.readText() } ?: "{}"
      if (code !in 200..299) throw Exception("Portal returned HTTP $code")
      return JSONObject(text)
    } finally { connection.disconnect() }
  }

  override fun onDestroy() {
    handler.removeCallbacks(pollLoop)
    executor.shutdownNow()
    if (wakeLock?.isHeld == true) wakeLock?.release()
    wakeLock = null
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
