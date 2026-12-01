package com.hexylon.call_recorder_app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class RestartReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (Prefs.serviceWanted(context)) CallRecorderService.start(context)
    }
}
