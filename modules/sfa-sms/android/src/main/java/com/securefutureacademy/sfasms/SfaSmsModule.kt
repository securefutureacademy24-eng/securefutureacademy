package com.securefutureacademy.sfasms

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.telephony.SmsManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SfaSmsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SfaSms")
    AsyncFunction("setToken") { token: String ->
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      DeviceTokenStore.set(context, token)
    }
    AsyncFunction("getToken") {
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      DeviceTokenStore.get(context)
    }
    AsyncFunction("deleteToken") {
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      DeviceTokenStore.delete(context)
    }
    AsyncFunction("startQueue") {
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED)
        throw Exception("SMS permission has not been granted")
      if (DeviceTokenStore.get(context) == null) throw Exception("Pair this phone with the portal first")
      context.getSharedPreferences("sfa_secure", 0).edit().putBoolean("sms_queue_enabled", true).apply()
      val intent = Intent(context, SmsQueueService::class.java)
      try { ContextCompat.startForegroundService(context, intent) }
      catch (error: Exception) {
        context.getSharedPreferences("sfa_secure", 0).edit().putBoolean("sms_queue_enabled", false).apply()
        throw error
      }
    }
    AsyncFunction("stopQueue") {
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      context.getSharedPreferences("sfa_secure", 0).edit().putBoolean("sms_queue_enabled", false).apply()
      context.stopService(Intent(context, SmsQueueService::class.java))
    }
    AsyncFunction("isQueueEnabled") {
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      context.getSharedPreferences("sfa_secure", 0).getBoolean("sms_queue_enabled", false)
    }
    AsyncFunction("send") { to: String, message: String ->
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      sendSms(context, to, message)
    }
  }
}

internal fun sendSms(context: android.content.Context, to: String, message: String) {
  if (ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED)
    throw Exception("SMS permission has not been granted")
  if (!to.matches(Regex("\\+[1-9][0-9]{7,14}"))) throw Exception("Invalid international phone number")
  if (message.isBlank() || message.length > 1400) throw Exception("Invalid message length")
  @Suppress("DEPRECATION")
  val manager = SmsManager.getDefault()
  val parts = manager.divideMessage(message)
  if (parts.size == 1) manager.sendTextMessage(to, null, message, null, null)
  else manager.sendMultipartTextMessage(to, null, parts, null, null)
}
