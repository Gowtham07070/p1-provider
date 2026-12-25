package com.keystone.events.provider

import android.app.UiModeManager
import android.content.Context
import android.graphics.Color
import android.os.Build
import androidx.appcompat.app.AppCompatDelegate
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.uimanager.ViewManager

/**
 * The app's chosen appearance, mirrored to Android (same module as the customer app):
 * - setSystemNavigationBar colours the system navigation bar (back / home / recent apps) to match the app, so a dark app never sits on a
 *   white bar when the phone itself is in light mode;
 * - setPreference stores the choice as the app's own night mode, which Android uses for the splash and window background next launch.
 * Neither changes the phone's global appearance.
 */
class KeystoneAppearanceModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    private val preferences = context.getSharedPreferences("keystone_appearance", Context.MODE_PRIVATE)

    override fun getName() = "KeystoneAppearance"
    override fun getConstants(): Map<String, Any> =
        mapOf("initialPreference" to (preferences.getString("theme", "") ?: ""))

    @ReactMethod
    fun setSystemNavigationBar(dark: Boolean, background: String, promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                val activity = context.currentActivity as? MainActivity
                if (activity == null) {
                    promise.reject("ACTIVITY_UNAVAILABLE", "No active Keystone window.")
                    return@runOnUiThread
                }
                activity.applyKeystoneNavigationBar(dark, Color.parseColor(background))
                promise.resolve(null)
            } catch (error: Exception) {
                promise.reject("APPEARANCE_SYNC_FAILED", error)
            }
        }
    }

    @ReactMethod
    fun setPreference(preference: String, promise: Promise) {
        if (preference !in listOf("light", "dark", "system")) {
            promise.reject("INVALID_APPEARANCE", "Unknown appearance preference.")
            return
        }
        UiThreadUtil.runOnUiThread {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val manager = context.getSystemService(UiModeManager::class.java)
                    manager.setApplicationNightMode(when (preference) {
                        "light" -> UiModeManager.MODE_NIGHT_NO
                        "dark" -> UiModeManager.MODE_NIGHT_YES
                        else -> UiModeManager.MODE_NIGHT_AUTO
                    })
                } else {
                    AppCompatDelegate.setDefaultNightMode(when (preference) {
                        "light" -> AppCompatDelegate.MODE_NIGHT_NO
                        "dark" -> AppCompatDelegate.MODE_NIGHT_YES
                        else -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
                    })
                }
                preferences.edit().putString("theme", preference).apply()
                promise.resolve(null)
            } catch (error: Exception) {
                promise.reject("APPEARANCE_SYNC_FAILED", error)
            }
        }
    }
}

class KeystoneAppearancePackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
        listOf(KeystoneAppearanceModule(reactContext))
    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}
