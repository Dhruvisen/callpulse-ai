package com.hexylon.call_recorder_app

import android.content.Context
import android.provider.Settings
import android.util.Log
import java.io.DataOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

/** Background upload of finished calls. Rows stay in the local DB; `uploadStatus` goes pending -> sent on success. */
object Uploader {
    private val running = AtomicBoolean(false)
    private fun log(m: String) = Log.i(StepLog.TAG, "===== [SYNC] $m =====")

    fun kick(ctx: Context) {
        val app = ctx.applicationContext
        if (Prefs.syncUrl(app).isBlank() || !running.compareAndSet(false, true)) return
        Thread { try { run(app) } catch (t: Throwable) { log("failed: ${t.message}") } finally { running.set(false) } }.start()
    }

    private const val KEEP_DAYS = 7L

    /** Frees phone storage: audio is removed KEEP_DAYS after the call once it is safely on the server. */
    private fun cleanup(ctx: Context, db: CallDb) {
        val cutoff = System.currentTimeMillis() - KEEP_DAYS * 24 * 3600 * 1000
        for ((id, path) in db.expiredAudio(cutoff)) {
            try { File(path).delete() } catch (_: Throwable) {}
            db.clearAudioPath(id)
            log("removed local audio id=$id (uploaded, older than $KEEP_DAYS days)")
        }
    }

    private fun run(ctx: Context) {
        try { cleanup(ctx, CallDb(ctx)) } catch (t: Throwable) { log("cleanup failed: ${t.message}") }
        val base = Prefs.syncUrl(ctx).trimEnd('/'); val token = Prefs.syncToken(ctx)
        val device = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ANDROID_ID) ?: "unknown"
        val db = CallDb(ctx)
        for (r in db.pending()) {
            val f = r.path?.let { File(it) }
            if (f == null || !f.exists()) { db.setUploadStatus(r.id, "file_missing"); continue } // file gone: stop retrying
            val code = try { post("$base/api/calls", token, device, r, f) } catch (t: Throwable) { log("id=${r.id} error ${t.message}"); -1 }
            if (code in 200..299) { db.setUploadStatus(r.id, "sent"); log("uploaded id=${r.id} (${f.length()} bytes)") }
            else if (code in 400..499 && code != 408 && code != 429) { log("id=${r.id} rejected HTTP $code"); return } // bad token/URL: stop, retry later
            else { log("id=${r.id} retry later (HTTP $code)"); return }
        }
    }

    private fun post(url: String, token: String, device: String, r: CallDb.Row, f: File): Int {
        val boundary = "----cv" + UUID.randomUUID()
        val c = URL(url).openConnection() as HttpURLConnection
        c.requestMethod = "POST"; c.doOutput = true; c.connectTimeout = 15000; c.readTimeout = 60000
        if (token.isNotBlank()) c.setRequestProperty("Authorization", "Bearer $token")
        c.setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
        c.setChunkedStreamingMode(64 * 1024)
        DataOutputStream(c.outputStream).use { o ->
            fun field(k: String, v: String) =
                o.write("--$boundary\r\nContent-Disposition: form-data; name=\"$k\"\r\n\r\n$v\r\n".toByteArray())
            field("device_id", device); field("local_id", r.id.toString()); field("phone_number", r.number)
            field("contact_name", r.name ?: ""); field("direction", r.direction); field("ts_ms", r.ts.toString())
            field("duration_s", r.duration.toString()); field("audio_source", r.source ?: "")
            o.write("--$boundary\r\nContent-Disposition: form-data; name=\"audio\"; filename=\"${f.name}\"\r\nContent-Type: application/octet-stream\r\n\r\n".toByteArray())
            f.inputStream().use { it.copyTo(o) }
            o.write("\r\n--$boundary--\r\n".toByteArray())
        }
        val code = c.responseCode
        c.disconnect()
        return code
    }
}
