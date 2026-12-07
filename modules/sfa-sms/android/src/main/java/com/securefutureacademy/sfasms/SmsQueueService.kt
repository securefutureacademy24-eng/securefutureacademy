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

  private val pollLoop = object : Runnable {
    override fun run() {
      val prefs = getSharedPreferences("sfa_secure", MODE_PRIVATE)
      if (!prefs.getBoolean("sms_queue_enabled", false)) {
        stopSelf()
        return
      }
      executor.execute {
        try { pollOnce() } catch (_: Exception) { /* Retry on the next scheduled poll. */ }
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
      .setContentText("The SIM SMS queue is active")
      .setOngoing(true)
      .build()
  }

  private fun pollOnce() {
    val token = DeviceTokenStore.get(this)
    if (token == null) {
      getSharedPreferences("sfa_secure", MODE_PRIVATE).edit().putBoolean("sms_queue_enabled", false).apply()
      stopSelf()
      return
    }
    val response = request("GET", "/portal/api/device/next", token, null)
    val job = response.optJSONObject("job") ?: return
    val id = job.optString("id")
    if (id.isBlank()) return
    val status: String
    val detail: String
    try {
      sendSms(this, job.getString("recipient"), job.getString("message"))
      status = "sent"
      detail = ""
    } catch (error: Exception) {
      status = "failed"
      detail = (error.message ?: "SIM send failed").take(100)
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
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
