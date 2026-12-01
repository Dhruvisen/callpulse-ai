import re
import time

import psycopg
from fastapi import FastAPI, File, Form, UploadFile

from . import transcriber
from .core import BUCKET, db, store

app = FastAPI(title="CallVault server")


@app.on_event("startup")
def init():
    for _ in range(40):  # wait for postgres and MinIO
        try:
            with db() as c:
                c.execute("""CREATE TABLE IF NOT EXISTS calls (
                    id SERIAL PRIMARY KEY,
                    device_id TEXT NOT NULL,
                    phone_number TEXT NOT NULL DEFAULT '',
                    contact_name TEXT,
                    direction TEXT NOT NULL,
                    duration_s INT NOT NULL DEFAULT 0,
                    file_size BIGINT NOT NULL DEFAULT 0,
                    audio_source TEXT,
                    audio_key TEXT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now())""")
                c.execute("ALTER TABLE calls DROP CONSTRAINT IF EXISTS calls_device_id_local_id_key")
                c.execute("DROP INDEX IF EXISTS calls_device_ts")
                c.execute("ALTER TABLE calls DROP COLUMN IF EXISTS ts_ms")
                c.execute("ALTER TABLE calls DROP COLUMN IF EXISTS local_id")
                c.execute("ALTER TABLE calls ADD COLUMN IF NOT EXISTS audio_key TEXT")
                c.execute("CREATE UNIQUE INDEX IF NOT EXISTS calls_device_audio_key ON calls (device_id, audio_key)")
                # --- transcripts: queue columns on calls, results in their own table ---
                # Existing rows get 'pending' automatically (column default), so old calls are transcribed too.
                c.execute("ALTER TABLE calls ADD COLUMN IF NOT EXISTS transcript_status TEXT NOT NULL DEFAULT 'pending'")
                c.execute("ALTER TABLE calls ADD COLUMN IF NOT EXISTS transcript_retry INT NOT NULL DEFAULT 0")
                c.execute("ALTER TABLE calls ADD COLUMN IF NOT EXISTS transcript_picked_at TIMESTAMPTZ")
                # --- analysis: second queue (after transcription), result stored next to the transcript ---
                c.execute("ALTER TABLE calls ADD COLUMN IF NOT EXISTS analysis_status TEXT NOT NULL DEFAULT 'pending'")
                c.execute("ALTER TABLE calls ADD COLUMN IF NOT EXISTS analysis_retry INT NOT NULL DEFAULT 0")
                c.execute("ALTER TABLE calls ADD COLUMN IF NOT EXISTS analysis_picked_at TIMESTAMPTZ")
                c.execute("""CREATE TABLE IF NOT EXISTS transcripts (
                    call_id INT PRIMARY KEY REFERENCES calls(id) ON DELETE CASCADE,
                    language TEXT NOT NULL,
                    text TEXT NOT NULL DEFAULT '',
                    segments JSONB NOT NULL DEFAULT '[]',
                    model TEXT,
                    decode_mode TEXT,
                    audio_seconds REAL,
                    processing_ms INT,
                    error TEXT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now())""")
                c.execute("ALTER TABLE transcripts ADD COLUMN IF NOT EXISTS analysis JSONB")
                c.execute("ALTER TABLE transcripts ADD COLUMN IF NOT EXISTS score INT")
                c.execute("ALTER TABLE transcripts ADD COLUMN IF NOT EXISTS analysis_error TEXT")
            if not store.bucket_exists(BUCKET):
                store.make_bucket(BUCKET)
            transcriber.start()
            return
        except Exception:
            time.sleep(1)
    raise RuntimeError("database not reachable")


def safe(s: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]", "_", s)[:80]


@app.post("/api/calls")
async def upload(
    device_id: str = Form(...), local_id: int = Form(0), phone_number: str = Form(""),
    contact_name: str = Form(""), direction: str = Form(...), ts_ms: int = Form(0),
    duration_s: int = Form(0), audio_source: str = Form(""), audio: UploadFile = File(...),
):
    key = f"{safe(device_id)}/{safe(audio.filename or 'call.m4a')}"
    # Idempotent: the phone may retry after a timeout, so the same call never duplicates.
    with db() as c:
        row = c.execute("SELECT id FROM calls WHERE device_id=%s AND audio_key=%s", (device_id, key)).fetchone()
        if row:
            return {"id": row["id"], "duplicate": True}
    store.put_object(BUCKET, key, audio.file, length=-1, part_size=10 * 1024 * 1024)
    size = store.stat_object(BUCKET, key).size
    with db() as c:
        row = c.execute(
            """INSERT INTO calls (device_id, phone_number, contact_name, direction,
               duration_s, file_size, audio_source, audio_key) VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
               ON CONFLICT (device_id, audio_key) DO UPDATE SET audio_key=EXCLUDED.audio_key RETURNING id""",
            (device_id, phone_number, contact_name or None, direction,
             duration_s, size, audio_source, key)).fetchone()
    return {"id": row["id"], "duplicate": False}


@app.get("/health")
def health():
    return {"ok": True}
