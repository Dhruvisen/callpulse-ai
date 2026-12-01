package com.hexylon.call_recorder_app

import android.os.Handler
import android.os.Looper
import io.flutter.plugin.common.EventChannel

/** Process-wide live state + fan-out to the Flutter EventChannel (if attached). */
object CallEvents {
    @Volatile var sink: EventChannel.EventSink? = null
    @Volatile var serviceRunning = false
    @Volatile var callState = "idle"          // idle | ringing | offhook
    @Volatile var recording = false
    @Volatile var number: String = ""
    @Volatile var direction: String = ""
    @Volatile var recordingStartedAt = 0L
    @Volatile var source: String = ""
    @Volatile var lastError: String = ""

    private val main = Handler(Looper.getMainLooper())

    fun snapshot(): Map<String, Any?> = mapOf(
        "serviceRunning" to serviceRunning, "callState" to callState,
        "recording" to recording, "number" to number, "direction" to direction,
        "startedAt" to recordingStartedAt, "source" to source, "error" to lastError,
    )

    fun emit(type: String) {
        val payload = snapshot() + ("type" to type)
        main.post { try { sink?.success(payload) } catch (_: Throwable) {} }
    }
}
