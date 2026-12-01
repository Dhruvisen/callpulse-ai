package com.hexylon.call_recorder_app

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent

/**
 * Intentionally passive. Having an enabled accessibility service keeps the process
 * eligible for background microphone capture on Android 11-15, and lets us re-launch the
 * recorder service if the system killed it.
 */
class CallAccessibilityService : AccessibilityService() {
    override fun onServiceConnected() {
        super.onServiceConnected()
        CallRecorderService.start(this)
    }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (!CallEvents.serviceRunning) CallRecorderService.start(this)
    }
    override fun onInterrupt() {}
}
