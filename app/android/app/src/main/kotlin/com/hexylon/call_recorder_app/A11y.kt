package com.hexylon.call_recorder_app

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.provider.Settings

/** Self-heals the accessibility service (needed to keep the mic live during calls). */
object A11y {
    fun ensureEnabled(c: Context): Boolean = try {
        if (c.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) != PackageManager.PERMISSION_GRANTED) false
        else {
            val me = ComponentName(c, CallAccessibilityService::class.java).flattenToString()
            val cur = Settings.Secure.getString(c.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: ""
            if (!cur.split(':').any { it.equals(me, true) }) {
                Settings.Secure.putString(c.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
                    if (cur.isBlank()) me else "$cur:$me")
                Settings.Secure.putInt(c.contentResolver, Settings.Secure.ACCESSIBILITY_ENABLED, 1)
                StepLog.step(1, "Accessibility service auto-enabled")
            }
            true
        }
    } catch (_: Throwable) { false }
}
