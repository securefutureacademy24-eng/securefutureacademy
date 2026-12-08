package com.securefutureacademy.sfasms

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import android.telephony.SubscriptionManager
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
    AsyncFunction("getQueueStatus") {
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      val prefs = context.getSharedPreferences("sfa_secure", 0)
      val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      mapOf("lastCheck" to prefs.getLong("sms_queue_last_check", 0L),
        "lastError" to prefs.getString("sms_queue_last_error", null),
        "batteryUnrestricted" to (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.M ||
          power.isIgnoringBatteryOptimizations(context.packageName)))
    }
    AsyncFunction("requestBackgroundExemption") {
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
        val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        if (!power.isIgnoringBatteryOptimizations(context.packageName)) {
          val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
            Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(intent)
        }
      }
    }
    AsyncFunction("openAppSettings") {
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }
    AsyncFunction("getSimSubscriptions") {
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED)
        throw Exception("Phone permission is needed to list SIM slots")
      val manager = context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as SubscriptionManager
      val defaultId = SubscriptionManager.getDefaultSmsSubscriptionId()
      manager.activeSubscriptionInfoList.orEmpty().sortedBy { it.simSlotIndex }.map { sim ->
        mapOf("subscriptionId" to sim.subscriptionId, "slotIndex" to sim.simSlotIndex,
          "isDefault" to (sim.subscriptionId == defaultId))
      }
    }
    AsyncFunction("getSelectedSim") {
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      context.getSharedPreferences("sfa_secure", 0).getInt("sms_subscription_id", SubscriptionManager.INVALID_SUBSCRIPTION_ID)
    }
    AsyncFunction("selectSim") { subscriptionId: Int ->
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED)
        throw Exception("Phone permission is needed to select a SIM slot")
      val manager = context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as SubscriptionManager
      val isActive = manager.activeSubscriptionInfoList.orEmpty().any { it.subscriptionId == subscriptionId }
      if (!isActive) throw Exception("That SIM is no longer active. Refresh the SIM list and choose an active slot.")
      context.getSharedPreferences("sfa_secure", 0).edit().putInt("sms_subscription_id", subscriptionId).apply()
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
  if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED)
    throw Exception("Phone permission is needed to use the selected SIM")
  if (!to.matches(Regex("\\+[1-9][0-9]{7,14}"))) throw Exception("Invalid international phone number")
  if (message.isBlank() || message.length > 1400) throw Exception("Invalid message length")
  val subscriptions = context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as SubscriptionManager
  val activeIds = subscriptions.activeSubscriptionInfoList.orEmpty().map { it.subscriptionId }.toSet()
  val storedId = context.getSharedPreferences("sfa_secure", 0)
    .getInt("sms_subscription_id", SubscriptionManager.INVALID_SUBSCRIPTION_ID)
  val subscriptionId = if (storedId != SubscriptionManager.INVALID_SUBSCRIPTION_ID) storedId
    else SubscriptionManager.getDefaultSmsSubscriptionId()
  if (subscriptionId == SubscriptionManager.INVALID_SUBSCRIPTION_ID || subscriptionId !in activeIds)
    throw Exception("Choose an active SMS SIM in the owner app")
  @Suppress("DEPRECATION")
  val manager = SmsManager.getSmsManagerForSubscriptionId(subscriptionId)
  val parts = manager.divideMessage(message)
  if (parts.size == 1) manager.sendTextMessage(to, null, message, null, null)
  else manager.sendMultipartTextMessage(to, null, parts, null, null)
}
