package com.hexylon.call_recorder_app

import android.util.Log

/** Seven-step pipeline logger. View with: adb logcat -s CALLREC */
object StepLog {
    const val TAG = "CALLREC"
    fun step(n: Int, title: String, detail: String = "") {
        val names = listOf("", "SERVICE", "CALL STATE", "NUMBER/CONTACT", "REC START", "AUDIO SOURCE", "REC STOP", "DB SAVE")
        Log.i(TAG, "===== [STEP $n/7 ${names[n]}] $title ${if (detail.isNotEmpty()) "| $detail" else ""} =====")
    }
    fun error(msg: String) = Log.e(TAG, "===== [ERROR] $msg =====")
}
