package com.securefutureacademy.securestore

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SfaSecureStoreModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SfaSecureStore")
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
  }
}
