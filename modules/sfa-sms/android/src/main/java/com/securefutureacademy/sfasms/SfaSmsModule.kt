package com.securefutureacademy.sfasms

import android.Manifest
import android.content.pm.PackageManager
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.telephony.SmsManager
import android.util.Base64
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class SfaSmsModule : Module() {
  private val alias = "sfa_owner_device_token_key"

  private fun secretKey(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(alias, null) as? SecretKey)?.let { return it }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setRandomizedEncryptionRequired(true).build())
    return generator.generateKey()
  }

  override fun definition() = ModuleDefinition {
    Name("SfaSms")
    AsyncFunction("setToken") { token: String ->
      require(token.matches(Regex("[a-f0-9]{64}"))) { "Invalid device token" }
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, secretKey())
      val ciphertext = cipher.doFinal(token.toByteArray(Charsets.UTF_8))
      val encoded = Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(ciphertext, Base64.NO_WRAP)
      context.getSharedPreferences("sfa_secure", 0).edit().putString("device_token", encoded).apply()
    }
    AsyncFunction("getToken") {
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      val saved = context.getSharedPreferences("sfa_secure", 0).getString("device_token", null) ?: return@AsyncFunction null
      try {
        val parts = saved.split(":", limit = 2)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)))
        String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), Charsets.UTF_8)
      } catch (_: Exception) { null }
    }
    AsyncFunction("deleteToken") {
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
      context.getSharedPreferences("sfa_secure", 0).edit().remove("device_token").apply()
    }
    AsyncFunction("send") { to: String, message: String ->
      val context = appContext.reactContext ?: throw Exception("Android context is unavailable")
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
  }
}
