package com.hexylon.call_recorder_app

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.provider.CallLog
import android.provider.ContactsContract
import android.telephony.PhoneStateListener
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import android.util.Log
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executor

class CallRecorderService : Service() {

    companion object {
        const val TAG = "CallRecorderService"
        const val CHANNEL_ID = "call_recorder_channel"
        const val NOTIF_ID = 4102

        const val ACTION_START = "com.hexylon.call_recorder_app.START"
        const val ACTION_STOP_SERVICE = "com.hexylon.call_recorder_app.STOP_SERVICE"
        const val ACTION_START_MANUAL = "com.hexylon.call_recorder_app.START_MANUAL"
        const val ACTION_STOP_MANUAL = "com.hexylon.call_recorder_app.STOP_MANUAL"

        @Volatile
        var instance: CallRecorderService? = null
            private set

        /** Foreground-service types that need a granted permission at start time. */
        fun canStart(ctx: Context) =
            ctx.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED

        fun start(ctx: Context) {
            if (!canStart(ctx)) { Log.w(TAG, "start skipped: RECORD_AUDIO not granted yet"); return }
            val intent = Intent(ctx, CallRecorderService::class.java).setAction(ACTION_START)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(intent)
            } else {
                ctx.startService(intent)
            }
        }

        fun stop(ctx: Context) {
            Prefs.setServiceWanted(ctx, false)
            val intent = Intent(ctx, CallRecorderService::class.java).setAction(ACTION_STOP_SERVICE)
            ctx.startService(intent)
        }
    }

    private lateinit var audio: AudioEngine
    private lateinit var db: CallDb
    private lateinit var telephony: TelephonyManager
    private val mainHandler = Handler(Looper.getMainLooper())

    private var telephonyCallback: Any? = null
    @Suppress("DEPRECATION")
    private var legacyListener: PhoneStateListener? = null

    private var activeNumber: String = ""
    private var activeDirection: String = "incoming"
    private var activeTag: String = ""
    private var callStartedAt: Long = 0L
    private var sawRinging: Boolean = false
    private var manualRecording: Boolean = false

    private val probeRunnable = object : Runnable {
        override fun run() {
            if (!audio.active) return
            val elapsed = System.currentTimeMillis() - CallEvents.recordingStartedAt
            val fallback = audio.probeSilence(elapsed, activeTag)
            if (fallback != null) {
                StepLog.step(5, "FALLBACK to $fallback", "previous source was silent")
                CallEvents.source = fallback
                CallEvents.emit("source_fallback")
            }
            updateNotification()
            mainHandler.postDelayed(this, 500L)
        }
    }

    private val syncTick = object : Runnable {
        override fun run() { Uploader.kick(this@CallRecorderService); mainHandler.postDelayed(this, 300_000L) }
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        A11y.ensureEnabled(this)
        Uploader.kick(this)
        Announcer.prepare(this)
        mainHandler.postDelayed(syncTick, 300_000L)
        audio = AudioEngine(this)
        db = CallDb(this)
        telephony = getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
        createNotificationChannel()
        try {
            startAsForeground(buildNotification("Monitoring calls", "Ready to record"))
        } catch (t: Throwable) {
            StepLog.error("startForeground refused: ${t.message}")
            CallEvents.lastError = "Cannot run in background yet: ${t.message}"
            stopSelf()
            return
        }
        registerCallListener()
        CallEvents.serviceRunning = true
        CallEvents.emit("service_started")
        Log.i(TAG, "Service created")
        StepLog.step(1, "Service created, monitoring calls", "autoRecord=${Prefs.autoRecord(this)}")
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP_SERVICE -> {
                Prefs.setServiceWanted(this, false)
                if (audio.active) finishRecording()
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_START_MANUAL -> startManual()
            ACTION_STOP_MANUAL -> stopManual()
            else -> {
                Prefs.setServiceWanted(this, true)
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        super.onDestroy()
        mainHandler.removeCallbacks(probeRunnable)
        mainHandler.removeCallbacks(syncTick)
        unregisterCallListener()
        if (audio.active) finishRecording()
        CallEvents.serviceRunning = false
        CallEvents.recording = false
        CallEvents.callState = "idle"
        CallEvents.emit("service_stopped")
        instance = null
        if (Prefs.serviceWanted(this)) {
            scheduleRestart()
        }
        Log.i(TAG, "Service destroyed")
        StepLog.step(1, "Service destroyed", "restartWanted=${Prefs.serviceWanted(this)}")
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        if (Prefs.serviceWanted(this)) {
            scheduleRestart()
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    fun onNumberHint(number: String, outgoing: Boolean) {
        if (number.isBlank()) return
        activeNumber = number
        activeDirection = if (outgoing) "outgoing" else "incoming"
        CallEvents.number = number
        CallEvents.direction = activeDirection
        CallEvents.emit("number_hint")
    }

    fun startManual() {
        if (audio.active) return
        manualRecording = true
        activeNumber = "Manual Recording"
        activeDirection = "manual"
        beginRecording()
    }

    fun stopManual() {
        if (!audio.active) return
        finishRecording()
        manualRecording = false
    }

    private fun registerCallListener() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val cb = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
                override fun onCallStateChanged(state: Int) {
                    handleCallState(state, null)
                }
            }
            val executor: Executor = mainExecutor
            try {
                telephony.registerTelephonyCallback(executor, cb)
                telephonyCallback = cb
            } catch (t: Throwable) {
                CallEvents.lastError = "TelephonyCallback failed: ${t.message}"
                Log.e(TAG, CallEvents.lastError, t)
            }
        } else {
            @Suppress("DEPRECATION")
            val listener = object : PhoneStateListener() {
                @Deprecated("Deprecated in Java")
                override fun onCallStateChanged(state: Int, phoneNumber: String?) {
                    handleCallState(state, phoneNumber)
                }
            }
            @Suppress("DEPRECATION")
            try {
                telephony.listen(listener, PhoneStateListener.LISTEN_CALL_STATE)
                legacyListener = listener
            } catch (t: Throwable) {
                CallEvents.lastError = "PhoneStateListener failed: ${t.message}"
                Log.e(TAG, CallEvents.lastError, t)
            }
        }
    }

    private fun unregisterCallListener() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (telephonyCallback as? TelephonyCallback)?.let {
                try { telephony.unregisterTelephonyCallback(it) } catch (_: Throwable) {}
            }
            telephonyCallback = null
        } else {
            @Suppress("DEPRECATION")
            legacyListener?.let {
                try { telephony.listen(it, PhoneStateListener.LISTEN_NONE) } catch (_: Throwable) {}
            }
            legacyListener = null
        }
    }

    private fun handleCallState(state: Int, rawNumber: String?) {
        val now = System.currentTimeMillis()
        when (state) {
            TelephonyManager.CALL_STATE_RINGING -> {
                sawRinging = true
                activeDirection = "incoming"
                val hint = Prefs.lastIncoming(this)
                activeNumber = when {
                    !rawNumber.isNullOrBlank() -> rawNumber
                    now - hint.second < 15_000L && hint.first.isNotBlank() -> hint.first
                    else -> ""
                }
                StepLog.step(2, "RINGING", "number='$activeNumber'")
                CallEvents.callState = "ringing"
                CallEvents.direction = activeDirection
                CallEvents.number = activeNumber
                CallEvents.emit("call_ringing")
                updateNotification()
            }

            TelephonyManager.CALL_STATE_OFFHOOK -> {
                if (sawRinging) {
                    activeDirection = "incoming"
                    if (activeNumber.isBlank()) {
                        val hint = Prefs.lastIncoming(this)
                        if (now - hint.second < 30_000L) activeNumber = hint.first
                    }
                } else {
                    activeDirection = "outgoing"
                    val hint = Prefs.lastOutgoing(this)
                    if (!rawNumber.isNullOrBlank()) {
                        activeNumber = rawNumber
                    } else if (now - hint.second < 30_000L && hint.first.isNotBlank()) {
                        activeNumber = hint.first
                    }
                }
                StepLog.step(2, "OFFHOOK (connected)", "direction=$activeDirection number='$activeNumber' autoRecord=${Prefs.autoRecord(this)}")
                CallEvents.callState = "offhook"
                CallEvents.direction = activeDirection
                CallEvents.number = activeNumber
                CallEvents.emit("call_offhook")

                if (Prefs.autoRecord(this) && !audio.active) {
                    manualRecording = false
                    beginRecording()
                } else {
                    updateNotification()
                }
            }

            TelephonyManager.CALL_STATE_IDLE -> {
                sawRinging = false
                StepLog.step(2, "IDLE (call ended)", "recording=${audio.active}")
                CallEvents.callState = "idle"
                if (audio.active && !manualRecording) {
                    finishRecording()
                }
                CallEvents.emit("call_idle")
                updateNotification()
            }
        }
    }

    private fun beginRecording() {
        val ts = System.currentTimeMillis()
        callStartedAt = ts
        activeTag = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date(ts))
        val free = android.os.StatFs(audio.dir().absolutePath).availableBytes
        if (free < 200L * 1024 * 1024) {
            StepLog.error("Storage almost full (${free / 1024 / 1024} MB free) - not recording")
            CallEvents.lastError = "Storage almost full"
            CallEvents.emit("recording_error")
            return
        }
        StepLog.step(4, "Starting recording", "tag=$activeTag direction=$activeDirection")
        val source = audio.start(activeTag)
        if (source == null) {
            StepLog.error("All audio sources failed to start")
            CallEvents.lastError = "All audio sources failed (check RECORD_AUDIO)"
            CallEvents.recording = false
            CallEvents.emit("recording_error")
            updateNotification()
            return
        }
        StepLog.step(4, "Recording running", "source=$source")
        if (Prefs.announce(this) && !manualRecording) mainHandler.postDelayed({ Announcer.play(this) }, 1500)
        CallEvents.recording = true
        CallEvents.recordingStartedAt = ts
        CallEvents.source = source
        CallEvents.lastError = ""
        CallEvents.emit("recording_started")
        updateNotification()
        mainHandler.removeCallbacks(probeRunnable)
        mainHandler.postDelayed(probeRunnable, 500L)
    }

    private fun finishRecording() {
        mainHandler.removeCallbacks(probeRunnable)
        val startedAt = callStartedAt.takeIf { it > 0L } ?: System.currentTimeMillis()
        val durationSec = ((System.currentTimeMillis() - startedAt) / 1000L).toInt().coerceAtLeast(1)
        val file: File? = audio.stop()
        val sourceUsed = audio.sourceName
        StepLog.step(6, "Recording stopped", "source=$sourceUsed duration=${durationSec}s file=${file?.name} bytes=${file?.length() ?: 0}")

        CallEvents.recording = false
        CallEvents.recordingStartedAt = 0L

        var resolvedNumber = activeNumber
        if (resolvedNumber.isBlank() && !manualRecording) {
            resolvedNumber = queryRecentCallLogNumber(startedAt)
        }
        StepLog.step(3, "Resolved", "number='$resolvedNumber'")
        val contactName = if (!manualRecording && resolvedNumber.isNotBlank()) {
            lookupContactName(resolvedNumber)
        } else null

        if (file != null && file.exists()) {
            val cv = ContentValues().apply {
                put("phoneNumber", resolvedNumber)
                put("contactName", contactName)
                put("direction", activeDirection)
                put("timestamp", startedAt)
                put("durationSeconds", durationSec)
                put("audioFilePath", file.absolutePath)
                put("audioSourceUsed", sourceUsed)
                put("fileSizeBytes", file.length())
            }
            val rowId = db.insert(cv)
            Uploader.kick(this)
            StepLog.step(7, "Saved to DB", "rowId=$rowId contact=$contactName number='$resolvedNumber'")
            Log.i(TAG, "Saved call: $resolvedNumber ($activeDirection, ${durationSec}s, $sourceUsed)")
        } else {
            StepLog.error("Recording produced empty/missing file - nothing saved to DB")
            CallEvents.lastError = "Recording produced empty file"
        }

        activeNumber = ""
        callStartedAt = 0L
        CallEvents.number = ""
        CallEvents.source = ""
        CallEvents.emit("recording_saved")
        updateNotification()
    }

    private fun queryRecentCallLogNumber(sinceMs: Long): String {
        return try {
            val cursor: Cursor? = contentResolver.query(
                CallLog.Calls.CONTENT_URI,
                arrayOf(CallLog.Calls.NUMBER, CallLog.Calls.DATE),
                "${CallLog.Calls.DATE} >= ?",
                arrayOf((sinceMs - 10_000L).toString()),
                "${CallLog.Calls.DATE} DESC"
            )
            cursor?.use {
                if (it.moveToFirst()) {
                    it.getString(0) ?: ""
                } else ""
            } ?: ""
        } catch (_: Throwable) {
            ""
        }
    }

    private fun lookupContactName(number: String): String? {
        return try {
            val uri = Uri.withAppendedPath(
                ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                Uri.encode(number)
            )
            contentResolver.query(uri, arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0) else null
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun scheduleRestart() {
        try {
            val am = getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val intent = Intent(this, RestartReceiver::class.java)
            val pi = PendingIntent.getBroadcast(
                this, 1001, intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 2000L, pi)
        } catch (t: Throwable) {
            Log.w(TAG, "scheduleRestart failed: ${t.message}")
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            val ch = NotificationChannel(
                CHANNEL_ID,
                "Call Recorder Service",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "System-level call tracking and recording"
                setShowBadge(false)
            }
            nm.createNotificationChannel(ch)
        }
    }

    private fun buildNotification(title: String, text: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java)
        val openPi = PendingIntent.getActivity(
            this, 0, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle(title)
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentIntent(openPi)
            .setOngoing(true)
            .build()
    }

    private fun updateNotification() {
        val nm = getSystemService(NotificationManager::class.java)
        val (title, text) = if (CallEvents.recording) {
            val sec = ((System.currentTimeMillis() - CallEvents.recordingStartedAt) / 1000L).coerceAtLeast(0L)
            val who = activeNumber.ifBlank { activeDirection.replaceFirstChar { it.uppercase() } }
            "Recording: $who" to "${sec}s • ${CallEvents.source}"
        } else {
            val auto = if (Prefs.autoRecord(this)) "Auto-record ON" else "Auto-record OFF"
            "Call Recorder Active" to auto
        }
        nm.notify(NOTIF_ID, buildNotification(title, text))
    }

    private fun startAsForeground(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                var t = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                if (checkSelfPermission(android.Manifest.permission.MANAGE_OWN_CALLS) == android.content.pm.PackageManager.PERMISSION_GRANTED)
                    t = t or ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL
                t
            } else {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            }
            startForeground(NOTIF_ID, notification, type)
        } else {
            startForeground(NOTIF_ID, notification)
        }
    }
}
