package com.hexylon.call_recorder_app

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

/**
 * Native writer for the same SQLite file the Flutter side (sqflite) reads.
 * The service must be able to persist calls even when no Flutter engine is alive.
 */
class CallDb(ctx: Context) : SQLiteOpenHelper(ctx.applicationContext, DB_NAME, null, 3) {
    companion object {
        const val DB_NAME = "calls.db"
        const val TABLE = "calls"
        const val CREATE = """CREATE TABLE IF NOT EXISTS calls (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            phoneNumber TEXT NOT NULL DEFAULT '',
            contactName TEXT,
            direction TEXT NOT NULL,
            timestamp INTEGER NOT NULL,
            durationSeconds INTEGER NOT NULL DEFAULT 0,
            audioFilePath TEXT,
            audioSourceUsed TEXT,
            fileSizeBytes INTEGER NOT NULL DEFAULT 0,
            uploadStatus TEXT NOT NULL DEFAULT 'pending')"""
    }

    override fun onCreate(db: SQLiteDatabase) { db.execSQL(CREATE) }
    override fun onUpgrade(db: SQLiteDatabase, o: Int, n: Int) {
        // v1 -> v2 added a numeric `uploaded` flag; v3 replaces it with readable text statuses.
        if (o < 2) db.execSQL("ALTER TABLE calls ADD COLUMN uploaded INTEGER NOT NULL DEFAULT 0")
        if (o < 3) {
            db.execSQL("ALTER TABLE calls RENAME TO calls_old")
            db.execSQL(CREATE)
            db.execSQL("""INSERT INTO calls (id, phoneNumber, contactName, direction, timestamp, durationSeconds,
                audioFilePath, audioSourceUsed, fileSizeBytes, uploadStatus)
                SELECT id, phoneNumber, contactName, direction, timestamp, durationSeconds, audioFilePath,
                audioSourceUsed, fileSizeBytes,
                CASE uploaded WHEN 1 THEN 'sent' WHEN 2 THEN 'file_missing' ELSE 'pending' END FROM calls_old""")
            db.execSQL("DROP TABLE calls_old")
        }
    }

    class Row(val id: Long, val number: String, val name: String?, val direction: String, val ts: Long,
              val duration: Int, val path: String?, val source: String?)

    /** Rows not yet sent to the backend (uploadStatus = pending), oldest first. */
    fun pending(): List<Row> = readableDatabase.query(TABLE,
        arrayOf("id", "phoneNumber", "contactName", "direction", "timestamp", "durationSeconds", "audioFilePath", "audioSourceUsed"),
        "uploadStatus = 'pending'", null, null, null, "id ASC").use {
        buildList { while (it.moveToNext()) add(Row(it.getLong(0), it.getString(1) ?: "", it.getString(2), it.getString(3),
            it.getLong(4), it.getInt(5), it.getString(6), it.getString(7))) }
    }

    /** Uploaded calls older than cutoff whose audio file is still on the phone. */
    fun expiredAudio(cutoffMs: Long): List<Pair<Long, String>> = readableDatabase.query(TABLE,
        arrayOf("id", "audioFilePath"), "uploadStatus = 'sent' AND audioFilePath IS NOT NULL AND timestamp < ?",
        arrayOf(cutoffMs.toString()), null, null, null).use {
        buildList { while (it.moveToNext()) add(it.getLong(0) to it.getString(1)) }
    }

    fun clearAudioPath(id: Long) = update(id, ContentValues().apply { putNull("audioFilePath") })

    /** status: "pending" | "sent" | "file_missing" */
    fun setUploadStatus(id: Long, status: String) = update(id, ContentValues().apply { put("uploadStatus", status) })
    override fun onConfigure(db: SQLiteDatabase) { db.enableWriteAheadLogging() }

    fun insert(v: ContentValues): Long = writableDatabase.insert(TABLE, null, v)
    fun update(id: Long, v: ContentValues) {
        writableDatabase.update(TABLE, v, "id=?", arrayOf(id.toString()))
    }
}
