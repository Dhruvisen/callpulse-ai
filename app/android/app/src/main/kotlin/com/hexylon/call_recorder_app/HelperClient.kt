package com.hexylon.call_recorder_app

import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Talks to the ADB-started ShellHelper over localhost. All calls are safe from the main thread. */
object HelperClient {
    private val pool = Executors.newSingleThreadExecutor()

    private fun send(cmd: String, timeoutMs: Long = 2500): String? = try {
        pool.submit(Callable {
            Socket().use { s ->
                s.connect(InetSocketAddress("127.0.0.1", ShellHelper.PORT), 800)
                s.soTimeout = 2000
                s.getOutputStream().write((cmd + "\n").toByteArray())
                s.getOutputStream().flush()
                s.getInputStream().bufferedReader().readLine()
            }
        }).get(timeoutMs, TimeUnit.MILLISECONDS)
    } catch (_: Throwable) { null }

    /** Plays a WAV into the call via the helper. Blocks (call from a background thread). Returns the helper reply. */
    fun play(path: String): String? = try {
        Socket().use { s ->
            s.connect(InetSocketAddress("127.0.0.1", ShellHelper.PORT), 800)
            s.soTimeout = 20000
            s.getOutputStream().write("PLAY $path\n".toByteArray()); s.getOutputStream().flush()
            s.getInputStream().bufferedReader().readLine()
        }
    } catch (_: Throwable) { null }

    fun available() = send("PING")?.startsWith("OK") == true
    /** Returns null on success or an error string. */
    fun start(path: String): String? { val r = send("START $path") ?: return "helper not running"; return if (r.startsWith("OK")) null else r }
    fun peak(): Int? = send("PEAK")?.split(" ")?.getOrNull(1)?.toIntOrNull()
    fun stop() { send("STOP", 4000) }
}
