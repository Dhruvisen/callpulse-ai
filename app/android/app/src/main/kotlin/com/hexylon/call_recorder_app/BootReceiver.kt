package com.hexylon.call_recorder_app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        A11y.ensureEnabled(context)
        if (Prefs.serviceWanted(context)) CallRecorderService.start(context)
    }
}
