package com.hexylon.call_recorder_app

import android.telecom.Call
import android.telecom.CallScreeningService

/** Gets the incoming number on Android 12+ (where PhoneStateListener no longer reports it). */
class CallScreener : CallScreeningService() {
    override fun onScreenCall(details: Call.Details) {
        val n = details.handle?.schemeSpecificPart ?: ""
        if (details.callDirection == Call.Details.DIRECTION_INCOMING && n.isNotEmpty()) {
            Prefs.setLastIncoming(this, n)
            CallRecorderService.instance?.onNumberHint(n, outgoing = false)
        }
        // Never block / alter the call.
        respondToCall(details, CallResponse.Builder().build())
    }
}
