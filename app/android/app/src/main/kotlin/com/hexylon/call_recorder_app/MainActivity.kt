package com.hexylon.call_recorder_app

import android.Manifest
import android.app.AlarmManager
import android.app.role.RoleManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel

/** Bridges the Flutter UI to the native recorder service, permissions and prefs. */
class MainActivity : FlutterActivity() {
    private val permRequestCode = 7001
    private var pendingPerm: MethodChannel.Result? = null

    private val runtimePerms: List<String> get() = buildList {
        add(Manifest.permission.RECORD_AUDIO)
        add(Manifest.permission.READ_PHONE_STATE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) add(Manifest.permission.READ_PHONE_NUMBERS)
        add(Manifest.permission.READ_CALL_LOG)
        add(Manifest.permission.READ_CONTACTS)
        if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS)
    }

    private fun granted(p: String) =
        checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED

    private val a11yComponent get() =
        ComponentName(this, CallAccessibilityService::class.java).flattenToString()

    private fun accessibilityEnabled(): Boolean {
        val s = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)
            ?: return false
        return s.split(':').any { it.equals(a11yComponent, ignoreCase = true) }
    }

    private fun screeningRoleHeld(): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
            getSystemService(RoleManager::class.java).isRoleHeld(RoleManager.ROLE_CALL_SCREENING)

    private fun exactAlarmOk(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
            getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    private fun status(): Map<String, Boolean> {
        val m = LinkedHashMap<String, Boolean>()
        for (p in runtimePerms) m[p.substringAfterLast('.')] = granted(p)
        m["battery"] = getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName)
        m["accessibility"] = accessibilityEnabled()
        m["screening"] = screeningRoleHeld()
        m["exactAlarm"] = exactAlarmOk()
        m["writeSecure"] = granted(Manifest.permission.WRITE_SECURE_SETTINGS)
        return m
    }

    private fun enableAccessibility(): Boolean {
        if (!granted(Manifest.permission.WRITE_SECURE_SETTINGS)) {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return false
        }
        val cur = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: ""
        if (!cur.split(':').any { it.equals(a11yComponent, true) }) {
            val v = if (cur.isBlank()) a11yComponent else "$cur:$a11yComponent"
            Settings.Secure.putString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES, v)
        }
        Settings.Secure.putInt(contentResolver, Settings.Secure.ACCESSIBILITY_ENABLED, 1)
        return true
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val messenger = flutterEngine.dartExecutor.binaryMessenger

        EventChannel(messenger, "hexylon/events").setStreamHandler(object : EventChannel.StreamHandler {
            override fun onListen(args: Any?, events: EventChannel.EventSink?) { CallEvents.sink = events }
            override fun onCancel(args: Any?) { CallEvents.sink = null }
        })

        MethodChannel(messenger, "hexylon/recorder").setMethodCallHandler { call, result ->
            try {
                when (call.method) {
                    "getState" -> result.success(CallEvents.snapshot() + ("autoRecord" to Prefs.autoRecord(this)))
                    "startService" -> { Prefs.setServiceWanted(this, true); CallRecorderService.start(this); result.success(true) }
                    "stopService" -> { CallRecorderService.stop(this); result.success(true) }
                    "setAutoRecord" -> {
                        Prefs.setAutoRecord(this, call.argument<Boolean>("value") ?: true); result.success(true)
                    }
                    "startManual" -> {
                        val svc = CallRecorderService.instance
                        if (svc == null) {
                            CallRecorderService.start(this); result.success(false)
                        } else { svc.startManual(); result.success(true) }
                    }
                    "stopManual" -> { CallRecorderService.instance?.stopManual(); result.success(true) }
                    "status" -> result.success(status())
                    "requestRuntimePermissions" -> {
                        val missing = runtimePerms.filter { !granted(it) }
                        if (missing.isEmpty()) result.success(status())
                        else { pendingPerm = result; requestPermissions(missing.toTypedArray(), permRequestCode) }
                    }
                    "requestOne" -> {
                        val perm = "android.permission." + (call.argument<String>("name") ?: "")
                        if (granted(perm)) result.success(status())
                        else { pendingPerm = result; requestPermissions(arrayOf(perm), permRequestCode) }
                    }
                    "requestBattery" -> {
                        startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:$packageName")))
                        result.success(true)
                    }
                    "enableAccessibility" -> result.success(enableAccessibility())
                    "requestScreeningRole" -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            val rm = getSystemService(RoleManager::class.java)
                            startActivityForResult(rm.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING), 7002)
                        }
                        result.success(true)
                    }
                    "requestExactAlarm" -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                            startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                                Uri.parse("package:$packageName")))
                        }
                        result.success(true)
                    }
                    "openAppSettings" -> {
                        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:$packageName")))
                        result.success(true)
                    }
                    "helperAlive" -> Thread { val ok = HelperClient.available(); runOnUiThread { result.success(ok) } }.start()
                    "packageName" -> result.success(packageName)
                    "getPref" -> result.success(
                        getSharedPreferences("ui_prefs", Context.MODE_PRIVATE).getString(call.argument<String>("key"), null))
                    "setPref" -> {
                        getSharedPreferences("ui_prefs", Context.MODE_PRIVATE).edit()
                            .putString(call.argument<String>("key"), call.argument<String>("value")).apply()
                        result.success(true)
                    }
                    else -> result.notImplemented()
                }
            } catch (t: Throwable) {
                result.error("native_error", t.message, null)
            }
        }
    }

    private fun readSyncExtras(i: Intent?) {
        val url = i?.getStringExtra("sync_url") ?: return
        Prefs.setSync(this, url, i.getStringExtra("sync_token") ?: "")
        Uploader.kick(this)
    }
    override fun onCreate(savedInstanceState: android.os.Bundle?) { super.onCreate(savedInstanceState); readSyncExtras(intent) }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); readSyncExtras(intent) }
    override fun onResume() { super.onResume(); A11y.ensureEnabled(this); Uploader.kick(this) }

    override fun onRequestPermissionsResult(code: Int, perms: Array<out String>, res: IntArray) {
        super.onRequestPermissionsResult(code, perms, res)
        if (code == permRequestCode) {
            pendingPerm?.success(status()); pendingPerm = null
            if (granted(Manifest.permission.RECORD_AUDIO)) CallRecorderService.start(this)
        }
    }
}
