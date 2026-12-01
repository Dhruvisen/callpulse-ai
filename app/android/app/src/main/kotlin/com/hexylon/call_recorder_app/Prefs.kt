package com.hexylon.call_recorder_app

import android.content.Context

object Prefs {
    private fun sp(c: Context) = c.getSharedPreferences("recorder_prefs", Context.MODE_PRIVATE)
    fun autoRecord(c: Context) = sp(c).getBoolean("auto_record", true)
    fun setAutoRecord(c: Context, v: Boolean) = sp(c).edit().putBoolean("auto_record", v).apply()
    /** User wants the service alive (set by start, cleared only by explicit stop). */
    fun serviceWanted(c: Context) = sp(c).getBoolean("service_wanted", true)
    fun setServiceWanted(c: Context, v: Boolean) = sp(c).edit().putBoolean("service_wanted", v).apply()
    /** "Announce recording" switch, saved by the Look screen. Default ON. */
    fun announce(c: Context) = c.getSharedPreferences("ui_prefs", Context.MODE_PRIVATE).getString("announce", "1") != "0"
    fun syncUrl(c: Context) = sp(c).getString("sync_url", "")!!
    fun syncToken(c: Context) = sp(c).getString("sync_token", "")!!
    fun setSync(c: Context, url: String, token: String) = sp(c).edit().putString("sync_url", url).putString("sync_token", token).apply()
    fun lastIncoming(c: Context): Pair<String, Long> =
        sp(c).getString("in_num", "")!! to sp(c).getLong("in_ts", 0)
    fun setLastIncoming(c: Context, n: String) =
        sp(c).edit().putString("in_num", n).putLong("in_ts", System.currentTimeMillis()).apply()
    fun lastOutgoing(c: Context): Pair<String, Long> =
        sp(c).getString("out_num", "")!! to sp(c).getLong("out_ts", 0)
    fun setLastOutgoing(c: Context, n: String) =
        sp(c).edit().putString("out_num", n).putLong("out_ts", System.currentTimeMillis()).apply()
}
