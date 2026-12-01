package com.hexylon.call_recorder_app

import android.content.Context
import android.media.MediaRecorder
import android.os.Build
import android.util.Log
import java.io.File

/**
 * AAC/.m4a recorder with an audio-source fallback chain.
 * Order: VOICE_CALL -> VOICE_COMMUNICATION -> VOICE_RECOGNITION -> MIC.
 * A source is rejected if it throws on start, or if it records pure silence for the
 * first ~2.5 s (common: VOICE_CALL "works" but is blocked on non-system apps).
 */
class AudioEngine(private val ctx: Context) {
    companion object {
        const val TAG = "AudioEngine"
        val CHAIN = listOf(
            "SHELL_VOICE_CALL" to -1, // ADB-privileged helper, both sides of the call
            "VOICE_CALL" to MediaRecorder.AudioSource.VOICE_CALL,
            "VOICE_COMMUNICATION" to MediaRecorder.AudioSource.VOICE_COMMUNICATION,
            "VOICE_RECOGNITION" to MediaRecorder.AudioSource.VOICE_RECOGNITION,
            "MIC" to MediaRecorder.AudioSource.MIC,
        )
        const val SILENCE_PROBE_MS = 2500L
        const val HELPER_PROBE_MS = 8000L   // both-sides source: allow a quiet start before falling back
    }

    private var rec: MediaRecorder? = null
    var file: File? = null; private set
    var sourceName: String = ""; private set
    private var chainIndex = 0
    private var silentSince = 0L
    private var sourceStartedAt = 0L
    private var firstRead = true

    private var helperActive = false
    val active get() = rec != null || helperActive

    fun dir(): File = File(ctx.getExternalFilesDir(null) ?: ctx.filesDir, "recordings").apply { mkdirs() }

    /** Start with fallback. Returns the winning source name or null. */
    fun start(tag: String, from: Int = 0): String? {
        stopQuietly()
        for (i in from until CHAIN.size) {
            val (name, src) = CHAIN[i]
            if (src == -1) {
                val wav = File(dir(), "${tag}_$name.wav")
                val err = if (HelperClient.available()) HelperClient.start(wav.absolutePath) else "helper not running"
                if (err == null) {
                    helperActive = true; file = wav; sourceName = name; chainIndex = i
                    silentSince = 0; sourceStartedAt = System.currentTimeMillis(); firstRead = false
                    StepLog.step(5, "Source OK: $name", "ADB shell helper, both sides")
                    return name
                }
                StepLog.step(5, "Source REJECTED: $name", "reason=$err")
                continue
            }
            val f = File(dir(), "${tag}_$name.m4a")
            try {
                val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(ctx) else @Suppress("DEPRECATION") MediaRecorder()
                r.setAudioSource(src)
                r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                r.setAudioChannels(1)
                r.setAudioSamplingRate(44100)
                r.setAudioEncodingBitRate(64000)
                r.setOutputFile(f.absolutePath)
                r.prepare(); r.start()
                rec = r; file = f; sourceName = name; chainIndex = i; silentSince = 0; sourceStartedAt = System.currentTimeMillis(); firstRead = true
                Log.i(TAG, "Recording started with source $name")
                StepLog.step(5, "Source OK: $name", "chainIndex=$i")
                return name
            } catch (t: Throwable) {
                Log.w(TAG, "Source $name failed: ${t.message}")
                StepLog.step(5, "Source REJECTED: $name", "reason=${t.message}")
                try { f.delete() } catch (_: Throwable) {}
                rec?.let { try { it.release() } catch (_: Throwable) {} }
                rec = null
            }
        }
        return null
    }

    /**
     * Called by the service every ~500 ms while recording. Returns the new source name
     * if it had to fall back because the current one is silent, else null.
     */
    fun probeSilence(elapsedMs: Long, tag: String): String? {
        val sourceMs = System.currentTimeMillis() - sourceStartedAt
        if (helperActive) {
            if (sourceMs < HELPER_PROBE_MS || silentSince == -1L) return null
            val pk = HelperClient.peak() ?: return null
            if (pk > 200) { silentSince = -1L; StepLog.step(5, "Source AUDIBLE: $sourceName", "peak=$pk"); return null }
            StepLog.step(5, "Source SILENT: $sourceName", "peak=$pk after ${sourceMs}ms")
            return start(tag, chainIndex + 1)
        }
        val r = rec ?: return null
        if (chainIndex >= CHAIN.size - 1 || sourceMs < SILENCE_PROBE_MS) return null
        if (silentSince == -1L) return null // already verified audible
        if (firstRead) { firstRead = false; try { r.maxAmplitude } catch (_: Throwable) {}; return null } // first read is always 0
        val amp = try { r.maxAmplitude } catch (_: Throwable) { return null }
        if (amp > 0) { silentSince = -1L; StepLog.step(5, "Source AUDIBLE: $sourceName", "amplitude=$amp"); return null }
        // still silent past the probe window -> fall back
        Log.w(TAG, "Source $sourceName silent, falling back")
        StepLog.step(5, "Source SILENT: $sourceName", "amplitude=0 after ${sourceMs}ms on this source")
        return start(tag, chainIndex + 1)
    }

    /** Returns finished file (or null if nothing usable). */
    fun stop(): File? {
        if (helperActive) {
            helperActive = false; HelperClient.stop()
            val done = file; file = null   // finished: the next start() must not delete it
            return done?.takeIf { it.exists() && it.length() > 44 }
        }
        val r = rec ?: return null
        val f = file; file = null          // finished: the next start() must not delete it
        try { r.stop() } catch (t: Throwable) { Log.w(TAG, "stop: ${t.message}"); f?.delete(); release(r); return null }
        release(r)
        return f?.takeIf { it.exists() && it.length() > 0 }
    }

    private fun release(r: MediaRecorder) { try { r.release() } catch (_: Throwable) {}; rec = null }
    private fun stopQuietly() { if (helperActive) { helperActive = false; HelperClient.stop() }; rec?.let { try { it.stop() } catch (_: Throwable) {}; release(it) }; try { file?.delete() } catch (_: Throwable) {}; file = null }
}
