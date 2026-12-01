package com.hexylon.call_recorder_app

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.io.File
import java.util.Locale

/**
 * "This call is being recorded" announcement.
 * The audio is generated on the phone by Android text-to-speech (nothing to record or ship),
 * then played into the call through the ADB helper. If the helper is not running it plays locally.
 */
object Announcer {
    const val TEXT = "This call is being recorded."

    fun file(ctx: Context) = File(ctx.getExternalFilesDir(null) ?: ctx.filesDir, "announce.wav")

    /** Creates announce.wav once (and again if TEXT changes). */
    fun prepare(ctx: Context) {
        val app = ctx.applicationContext
        val f = file(app); val stamp = File(f.path + ".txt")
        if (f.exists() && f.length() > 1000 && stamp.exists() && stamp.readText() == TEXT) return
        var engine: TextToSpeech? = null
        engine = TextToSpeech(app) { status ->
            val e = engine
            if (status != TextToSpeech.SUCCESS || e == null) { StepLog.error("Text-to-speech not available on this phone"); return@TextToSpeech }
            e.language = Locale.ENGLISH
            e.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(id: String?) {}
                override fun onDone(id: String?) {
                    stamp.writeText(TEXT); StepLog.step(4, "Announcement audio created", "${f.length()} bytes"); e.shutdown()
                }
                @Deprecated("Deprecated in Java") override fun onError(id: String?) { StepLog.error("Announcement synthesis failed"); e.shutdown() }
            })
            e.synthesizeToFile(TEXT, Bundle(), f, "announce")
        }
    }

    /** Plays the announcement into the call. Safe to call from any thread. */
    fun play(ctx: Context) {
        val app = ctx.applicationContext
        Thread {
            val f = file(app)
            if (!f.exists()) { StepLog.error("Announcement not ready yet"); return@Thread }
            val reply = HelperClient.play(f.absolutePath)
            if (reply != null && reply.startsWith("OK")) { StepLog.step(4, "Announcement sent into call (helper)", reply); return@Thread }
            StepLog.step(4, "Announcement: helper could not play, playing on this phone only", reply ?: "helper not running")
            try {
                val mp = MediaPlayer()
                mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                mp.setDataSource(f.absolutePath); mp.prepare(); mp.setOnCompletionListener { it.release() }; mp.start()
            } catch (t: Throwable) { StepLog.error("Local announcement failed: ${t.message}") }
        }.start()
    }
}
