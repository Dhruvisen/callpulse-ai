package com.hexylon.call_recorder_app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** ACTION_NEW_OUTGOING_CALL: captures the dialed number before the call connects. */
class OutgoingCallReceiver : BroadcastReceiver() {
    @Suppress("DEPRECATION")
    override fun onReceive(context: Context, intent: Intent) {
        val n = intent.getStringExtra(Intent.EXTRA_PHONE_NUMBER) ?: return
        Prefs.setLastOutgoing(context, n)
        CallRecorderService.instance?.onNumberHint(n, outgoing = true)
    }
}
