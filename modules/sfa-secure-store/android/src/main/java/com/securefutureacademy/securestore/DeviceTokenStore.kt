package com.securefutureacademy.securestore

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal object DeviceTokenStore {
  private const val alias = "sfa_owner_device_token_key"
  private const val preferenceFile = "sfa_secure"
  private const val tokenKey = "device_token"

  private fun secretKey(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(alias, null) as? SecretKey)?.let { return it }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setRandomizedEncryptionRequired(true).build())
    return generator.generateKey()
  }

  fun set(context: Context, token: String) {
    require(token.matches(Regex("[a-f0-9]{64}"))) { "Invalid device token" }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, secretKey())
    val ciphertext = cipher.doFinal(token.toByteArray(Charsets.UTF_8))
    val encoded = Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(ciphertext, Base64.NO_WRAP)
    context.getSharedPreferences(preferenceFile, Context.MODE_PRIVATE).edit().putString(tokenKey, encoded).apply()
  }

  fun get(context: Context): String? {
    val saved = context.getSharedPreferences(preferenceFile, Context.MODE_PRIVATE).getString(tokenKey, null) ?: return null
    return try {
      val parts = saved.split(":", limit = 2)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)))
      String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), Charsets.UTF_8)
    } catch (_: Exception) { null }
  }

  fun delete(context: Context) {
    context.getSharedPreferences(preferenceFile, Context.MODE_PRIVATE).edit().remove(tokenKey).apply()
  }
}
