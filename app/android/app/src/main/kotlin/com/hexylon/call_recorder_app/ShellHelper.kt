package com.hexylon.call_recorder_app

import android.content.Context
import android.content.ContextWrapper
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Looper
import android.os.Process
import java.io.File
import java.io.RandomAccessFile
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.math.abs

/**
 * Runs as the ADB *shell* user (started via app_process), which holds CAPTURE_AUDIO_OUTPUT,
 * so it can open the VOICE_CALL source that normal apps are denied.
 * Protocol (one line per command, TCP 127.0.0.1:PORT):  PING | START <path> | PEAK | STOP | QUIT
 *
 * Start with:
 *   CLASSPATH=$(pm path com.hexylon.call_recorder_app | cut -d: -f2) \
 *   app_process /system/bin com.hexylon.call_recorder_app.ShellHelper
 */
object ShellHelper {
    const val PORT = 38917
    private const val RATE = 16000
    private const val PKG = "com.android.shell"

    @Volatile private var record: AudioRecord? = null
    @Volatile private var out: RandomAccessFile? = null
    @Volatile private var peak = 0
    @Volatile private var bytes = 0L
    private var worker: Thread? = null

    private fun log(m: String) = println("[ShellHelper] $m")

    private class FakeContext(base: Context) : ContextWrapper(base) {
        override fun getPackageName() = PKG
        override fun getOpPackageName() = PKG
        override fun getApplicationContext(): Context = this
        override fun getAttributionSource(): android.content.AttributionSource =
            android.content.AttributionSource.Builder(Process.SHELL_UID).setPackageName(PKG).build()
    }

    private fun systemContext(): Context {
        val at = Class.forName("android.app.ActivityThread")
        val systemMain = at.getDeclaredMethod("systemMain")
        val thread = systemMain.invoke(null)
        return at.getDeclaredMethod("getSystemContext").invoke(thread) as Context
    }

    @JvmStatic
    fun main(args: Array<String>) {
        try { Looper.prepareMainLooper() } catch (_: Throwable) {}
        val ctx = FakeContext(systemContext())
        log("uid=${Process.myUid()} sdk=${Build.VERSION.SDK_INT} started on :$PORT")
        val server = ServerSocket(PORT, 4, InetAddress.getByName("127.0.0.1"))
        while (true) {
            val s = server.accept()
            Thread {
                try {
                    val r = s.getInputStream().bufferedReader(); val w = s.getOutputStream().bufferedWriter()
                    while (true) {
                        val line = r.readLine() ?: break
                        val reply = try { if (line.startsWith("PLAY ")) playFile(ctx, line.removePrefix("PLAY ").trim()) else handle(ctx, line.trim()) } catch (t: Throwable) { "ERR ${t.javaClass.simpleName}: ${t.message}" }
                        w.write(reply + "\n"); w.flush()
                        if (line.trim() == "QUIT") { stopRec(); System.exit(0) }
                    }
                } catch (_: Throwable) {} finally { try { s.close() } catch (_: Throwable) {} }
            }.start()
        }
    }

    @Synchronized
    private fun handle(ctx: Context, cmd: String): String = when {
        cmd == "PING" -> "OK uid=${Process.myUid()}"
        cmd == "PEAK" -> { val p = peak; peak = 0; "OK $p $bytes" }
        cmd == "STOP" -> "OK ${stopRec()}"
        cmd == "QUIT" -> "OK"
        cmd.startsWith("START ") -> { startRec(ctx, File(cmd.removePrefix("START ").trim())); "OK" }
        else -> "ERR unknown"
    }

    /** Plays a 16-bit PCM WAV, preferring the telephony (call transmit) output so the other party can hear it. */
    private fun playFile(ctx: Context, path: String): String {
        val b = File(path).readBytes()
        fun le32(o: Int) = (b[o].toInt() and 0xFF) or ((b[o + 1].toInt() and 0xFF) shl 8) or ((b[o + 2].toInt() and 0xFF) shl 16) or ((b[o + 3].toInt() and 0xFF) shl 24)
        fun le16(o: Int) = (b[o].toInt() and 0xFF) or ((b[o + 1].toInt() and 0xFF) shl 8)
        var pos = 12; var rate = 16000; var ch = 1; var bits = 16; var off = -1; var len = 0
        while (pos + 8 <= b.size) {
            val id = String(b, pos, 4); val n = le32(pos + 4)
            if (id == "fmt ") { ch = le16(pos + 10); rate = le32(pos + 12); bits = le16(pos + 22) }
            else if (id == "data") { off = pos + 8; len = minOf(n, b.size - off); break }
            pos += 8 + n + (n and 1)
        }
        require(off >= 0 && bits == 16) { "unsupported wav" }
        val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val outs = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        val tel = outs.firstOrNull { it.type == AudioDeviceInfo.TYPE_TELEPHONY }
        val track = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setAudioFormat(AudioFormat.Builder().setSampleRate(rate).setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setChannelMask(if (ch == 2) AudioFormat.CHANNEL_OUT_STEREO else AudioFormat.CHANNEL_OUT_MONO).build())
            .setBufferSizeInBytes(len).setTransferMode(AudioTrack.MODE_STATIC).build()
        if (tel != null) track.setPreferredDevice(tel)
        track.write(b, off, len); track.play()
        val ms = len * 1000L / (rate * ch * 2)
        Thread.sleep(ms + 300); track.stop(); track.release()
        log("announcement played telephony=${tel != null} outputs=${outs.map { it.type }}")
        return "OK telephonyDevice=${tel != null} outputs=${outs.map { it.type }} ms=$ms"
    }

    private fun startRec(ctx: Context, f: File) {
        stopRec()
        val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val builder = AudioRecord.Builder()
            .setAudioSource(MediaRecorder.AudioSource.VOICE_CALL)
            .setAudioFormat(AudioFormat.Builder().setSampleRate(RATE)
                .setChannelMask(AudioFormat.CHANNEL_IN_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
            .setBufferSizeInBytes(min * 4)
        try {
            AudioRecord.Builder::class.java.getMethod("setContext", Context::class.java).invoke(builder, ctx)
        } catch (t: Throwable) { log("setContext unavailable: $t") }
        val rec = builder.build()
        if (rec.state != AudioRecord.STATE_INITIALIZED) { rec.release(); error("AudioRecord not initialized (VOICE_CALL denied)") }
        f.parentFile?.mkdirs()
        val raf = RandomAccessFile(f, "rw"); raf.setLength(0); raf.write(ByteArray(44))
        peak = 0; bytes = 0
        rec.startRecording()
        if (rec.recordingState != AudioRecord.RECORDSTATE_RECORDING) { rec.release(); raf.close(); error("startRecording refused") }
        record = rec; out = raf
        worker = Thread {
            val buf = ByteArray(min)
            while (record === rec) {
                val n = rec.read(buf, 0, buf.size)
                if (n <= 0) continue
                synchronized(this) { try { raf.write(buf, 0, n) } catch (_: Throwable) {} ; bytes += n }
                var i = 0; var p = 0
                while (i + 1 < n) { val v = abs(((buf[i + 1].toInt() shl 8) or (buf[i].toInt() and 0xFF)).toShort().toInt()); if (v > p) p = v; i += 2 }
                if (p > peak) peak = p
            }
        }.also { it.start() }
        log("recording VOICE_CALL -> $f")
    }

    private fun stopRec(): Long {
        val rec = record ?: return 0
        record = null
        try { worker?.join(1000) } catch (_: Throwable) {}
        try { rec.stop() } catch (_: Throwable) {}
        rec.release()
        val raf = out ?: return 0
        out = null
        val total = bytes
        raf.seek(0)
        fun le32(v: Long) = byteArrayOf(v.toByte(), (v shr 8).toByte(), (v shr 16).toByte(), (v shr 24).toByte())
        fun le16(v: Int) = byteArrayOf(v.toByte(), (v shr 8).toByte())
        raf.write("RIFF".toByteArray()); raf.write(le32(36 + total)); raf.write("WAVEfmt ".toByteArray())
        raf.write(le32(16)); raf.write(le16(1)); raf.write(le16(1)); raf.write(le32(RATE.toLong()))
        raf.write(le32(RATE * 2L)); raf.write(le16(2)); raf.write(le16(16))
        raf.write("data".toByteArray()); raf.write(le32(total))
        raf.close()
        log("stopped, $total pcm bytes")
        return total
    }
}
