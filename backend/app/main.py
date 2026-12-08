import mimetypes
import re
import time

import psycopg
from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from . import transcriber
from .core import BUCKET, db, store

app = FastAPI(title="CallVault server")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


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


@app.get("/api/dashboard")
def dashboard_summary(
    start: str = Query("", description="YYYY-MM-DD or 'all': first day of the calls-per-day range"),
    end: str = Query("", description="YYYY-MM-DD: last day of the calls-per-day range (default today)"),
):
    """Without start/end the daily trend behaves as before; with them it covers every day of the range (0 on quiet days)."""
    import datetime as _dt
    rng = None
    if start or end:
        try:
            e = _dt.date.fromisoformat(end) if end else _dt.date.today()
            s_ = None if start in ("", "all") else _dt.date.fromisoformat(start)
        except ValueError:
            raise HTTPException(status_code=400, detail="start/end must be YYYY-MM-DD (start may be 'all')")
        rng = (s_, e)
    with db() as c:
        stats = c.execute("""
            SELECT
                COUNT(*)::int AS total_calls,
                COUNT(*) FILTER (WHERE c.analysis_status = 'completed')::int AS analyzed_calls,
                COUNT(*) FILTER (WHERE c.transcript_status IN ('pending', 'processing')
                                    OR c.analysis_status IN ('pending', 'processing'))::int AS pending_calls,
                COUNT(*) FILTER (WHERE c.transcript_status = 'failed'
                                    OR c.analysis_status = 'failed')::int AS failed_calls,
                COALESCE(ROUND(AVG(t.score) FILTER (WHERE c.analysis_status = 'completed'), 1), 0)::float AS avg_score,
                COALESCE(ROUND(AVG(c.duration_s)), 0)::int AS avg_duration_s,
                COUNT(*) FILTER (
                    WHERE c.analysis_status = 'completed' AND (
                        t.analysis->'overall_risk'->>'risk_level' IN ('CRITICAL', 'HIGH')
                        OR COALESCE(t.score, 0) >= 70
                    )
                )::int AS red_flags
            FROM calls c
            LEFT JOIN transcripts t ON t.call_id = c.id
        """).fetchone()

        risk_rows = c.execute("""
            SELECT COALESCE(t.analysis->'overall_risk'->>'risk_level', 'CLEAN') AS level,
                   COUNT(*)::int AS count
            FROM calls c
            JOIN transcripts t ON t.call_id = c.id
            WHERE c.analysis_status = 'completed' AND t.analysis IS NOT NULL
            GROUP BY 1
        """).fetchall()
        risk_map = {r["level"]: r["count"] for r in risk_rows}
        risk_distribution = [
            {"level": lvl, "count": risk_map.get(lvl, 0)}
            for lvl in ("CRITICAL", "HIGH", "MEDIUM", "LOW", "CLEAN")
        ]

        cat_rows = c.execute("""
            SELECT COALESCE(f->>'category', 'OTHER') AS category, COUNT(*)::int AS count
            FROM transcripts t,
                 jsonb_array_elements(COALESCE(t.analysis->'findings', '[]'::jsonb)) AS f
            GROUP BY 1
            ORDER BY count DESC
            LIMIT 8
        """).fetchall()

        trend_rows = c.execute("""
            SELECT to_char(date_trunc('day', c.created_at), 'YYYY-MM-DD') AS date,
                   COUNT(*)::int AS calls,
                   COALESCE(ROUND(AVG(t.score) FILTER (WHERE c.analysis_status = 'completed'), 1), 0)::float AS avg_score
            FROM calls c
            LEFT JOIN transcripts t ON t.call_id = c.id
            GROUP BY 1
            ORDER BY 1 ASC
            LIMIT 30
        """).fetchall() if rng is None else None
        # calendar day in India time (the phones' local time), not the UTC day
        first_day = c.execute("SELECT to_char(MIN((created_at AT TIME ZONE 'Asia/Kolkata')::date), 'YYYY-MM-DD') AS d FROM calls").fetchone()["d"]
        if rng is not None:
            s_, e = rng
            s_ = s_ or (_dt.date.fromisoformat(first_day) if first_day else e)
            if s_ > e:
                s_, e = e, s_
            if (e - s_).days > 3660:
                raise HTTPException(status_code=400, detail="range is limited to 10 years")
            # India calendar day; level = the analysis' overall risk (analysed calls without one count as CLEAN)
            day = "(c.created_at AT TIME ZONE 'Asia/Kolkata')::date"
            lvl = "COALESCE(t.analysis->'overall_risk'->>'risk_level', 'CLEAN')"
            done = "c.analysis_status = 'completed'"
            trend_rows = c.execute(f"""
                WITH days AS (SELECT generate_series(%s::date, %s::date, interval '1 day')::date AS d),
                per AS (
                    SELECT {day} AS d, COUNT(*)::int AS calls,
                           COALESCE(ROUND(AVG(t.score) FILTER (WHERE {done}), 1), 0)::float AS avg_score,
                           COUNT(*) FILTER (WHERE {done} AND {lvl} = 'CRITICAL')::int AS critical,
                           COUNT(*) FILTER (WHERE {done} AND {lvl} = 'HIGH')::int AS high,
                           COUNT(*) FILTER (WHERE {done} AND {lvl} = 'MEDIUM')::int AS medium,
                           COUNT(*) FILTER (WHERE {done} AND {lvl} = 'LOW')::int AS low,
                           COUNT(*) FILTER (WHERE {done} AND {lvl} = 'CLEAN')::int AS clean,
                           COUNT(*) FILTER (WHERE NOT {done})::int AS not_analysed
                    FROM calls c LEFT JOIN transcripts t ON t.call_id = c.id
                    WHERE {day} BETWEEN %s AND %s
                    GROUP BY 1)
                SELECT to_char(days.d, 'YYYY-MM-DD') AS date, COALESCE(per.calls, 0)::int AS calls,
                       COALESCE(per.avg_score, 0)::float AS avg_score,
                       COALESCE(critical, 0)::int AS critical, COALESCE(high, 0)::int AS high, COALESCE(medium, 0)::int AS medium,
                       COALESCE(low, 0)::int AS low, COALESCE(clean, 0)::int AS clean, COALESCE(not_analysed, 0)::int AS not_analysed
                FROM days LEFT JOIN per USING (d) ORDER BY days.d
            """, (s_, e, s_, e)).fetchall()

            def period_totals(a, b):
                return c.execute(f"""
                    SELECT COUNT(*)::int AS calls,
                           COUNT(*) FILTER (WHERE {done})::int AS analysed,
                           COUNT(*) FILTER (WHERE {done} AND {lvl} IN ('CRITICAL', 'HIGH'))::int AS high_risk,
                           COALESCE(ROUND(AVG(t.score) FILTER (WHERE {done}), 1), 0)::float AS avg_score,
                           COALESCE(ROUND(AVG(c.duration_s)), 0)::int AS avg_duration_s
                    FROM calls c LEFT JOIN transcripts t ON t.call_id = c.id
                    WHERE {day} BETWEEN %s AND %s""", (a, b)).fetchone()

            period = period_totals(s_, e)
            pr = {r["level"]: r["count"] for r in c.execute(f"""
                SELECT {lvl} AS level, COUNT(*)::int AS count FROM calls c JOIN transcripts t ON t.call_id = c.id
                WHERE {done} AND t.analysis IS NOT NULL AND {day} BETWEEN %s AND %s GROUP BY 1""", (s_, e)).fetchall()}
            period["risk_distribution"] = [{"level": l, "count": pr.get(l, 0)} for l in ("CRITICAL", "HIGH", "MEDIUM", "LOW", "CLEAN")]
            period["categories"] = c.execute(f"""
                SELECT COALESCE(f->>'category', 'OTHER') AS category, COUNT(*)::int AS count
                FROM calls c JOIN transcripts t ON t.call_id = c.id,
                     jsonb_array_elements(COALESCE(t.analysis->'findings', '[]'::jsonb)) AS f
                WHERE {day} BETWEEN %s AND %s GROUP BY 1 ORDER BY count DESC LIMIT 8""", (s_, e)).fetchall()
            period["start"], period["end"] = s_.isoformat(), e.isoformat()
            # the same number of days just before, for "vs previous period" (not for 'all time')
            n = (e - s_).days + 1
            period["prev"] = None if start == "all" else period_totals(s_ - _dt.timedelta(days=n), s_ - _dt.timedelta(days=1))

        # Call-intelligence breakdown (supports new QA schema + legacy call_classification fallback)
        day_col = "(c.created_at AT TIME ZONE 'Asia/Kolkata')::date"
        where_rng = f"{day_col} BETWEEN %s AND %s" if rng is not None else "TRUE"
        rng_params = (rng[0] or (_dt.date.fromisoformat(first_day) if first_day else rng[1]), rng[1]) if rng is not None else ()
        cls = "t.analysis->'call_classification'"
        q_expr = f"COALESCE(NULLIF(t.analysis->>'call_score', ''), {cls}->>'quality_score')"
        dept_expr = f"LOWER(COALESCE(NULLIF(t.analysis->>'department', ''), {cls}->>'department', ''))"
        sent_expr = f"""COALESCE(
            NULLIF(t.analysis->'customer_sentiment'->>'end', ''),
            NULLIF({cls}->>'customer_sentiment_end', ''),
            CASE t.analysis->'sentiment_summary'->>'overall_morale'
                WHEN 'positive' THEN 'positive' WHEN 'negative' THEN 'negative'
                WHEN 'frustrated' THEN 'negative' WHEN 'neutral' THEN 'neutral' ELSE NULL END
        )"""
        sales_ready_expr = f"""(
            EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(t.analysis->'parameters', '[]'::jsonb)) p
                    WHERE p->>'key' = 'closing' AND (p->>'score') ~ '^[0-9]+(\\.[0-9]+)?$' AND (p->>'score')::numeric >= 4)
            OR (({cls}->>'sales_closing_score') ~ '^[0-9]+$' AND ({cls}->>'sales_closing_score')::int >= 4)
        )"""
        sup_resolved_expr = f"""(
            LOWER(COALESCE(t.analysis->>'outcome', '')) ~ 'resolv'
            OR LOWER(COALESCE({cls}->>'support_outcome', '')) = 'resolved'
        )"""
        intel = c.execute(f"""
            SELECT
                COUNT(*) FILTER (WHERE c.analysis_status = 'completed')::int AS completed,
                COUNT(*) FILTER (WHERE c.analysis_status = 'processing' OR c.transcript_status = 'processing')::int AS processing,
                COUNT(*) FILTER (WHERE c.analysis_status = 'pending' AND c.transcript_status != 'processing')::int AS pending,
                COUNT(*) FILTER (WHERE c.analysis_status = 'failed' OR c.transcript_status = 'failed')::int AS failed,
                COALESCE(ROUND(AVG(({q_expr})::numeric)
                    FILTER (WHERE c.analysis_status = 'completed' AND ({q_expr}) ~ '^[0-9]+(\\.[0-9]+)?$'), 1), 0)::float AS avg_quality_score,
                COUNT(*) FILTER (WHERE c.analysis_status = 'completed' AND ({q_expr}) ~ '^[0-9]+(\\.[0-9]+)?$')::int AS quality_scored_calls,
                COUNT(*) FILTER (WHERE c.analysis_status = 'completed' AND {dept_expr} = 'sales')::int AS sales_total,
                COUNT(*) FILTER (WHERE c.analysis_status = 'completed' AND {dept_expr} = 'sales' AND {sales_ready_expr})::int AS sales_ready,
                COUNT(*) FILTER (WHERE c.analysis_status = 'completed' AND {dept_expr} = 'support')::int AS support_total,
                COUNT(*) FILTER (WHERE c.analysis_status = 'completed' AND {dept_expr} = 'support' AND {sup_resolved_expr})::int AS support_resolved,
                COUNT(*) FILTER (WHERE c.analysis_status = 'completed' AND {sent_expr} = 'positive')::int AS sent_pos,
                COUNT(*) FILTER (WHERE c.analysis_status = 'completed' AND {sent_expr} = 'neutral')::int AS sent_neu,
                COUNT(*) FILTER (WHERE c.analysis_status = 'completed' AND {sent_expr} = 'negative')::int AS sent_neg,
                COALESCE(SUM(jsonb_array_length(COALESCE(t.analysis->'red_flags', '[]'::jsonb))) FILTER (WHERE c.analysis_status = 'completed'), 0)::int AS red_flag_count
            FROM calls c
            LEFT JOIN transcripts t ON t.call_id = c.id
            WHERE {where_rng}
        """, rng_params).fetchone()
        rf_rows = c.execute(f"""
            SELECT COALESCE(rf->>'type', 'flag') AS category, COUNT(*)::int AS count
            FROM calls c JOIN transcripts t ON t.call_id = c.id,
                 jsonb_array_elements(COALESCE(t.analysis->'red_flags', '[]'::jsonb)) AS rf
            WHERE c.analysis_status = 'completed' AND {where_rng}
            GROUP BY 1 ORDER BY count DESC LIMIT 6
        """, rng_params).fetchall()
        intel["red_flag_types"] = rf_rows

    return {
        "stats": stats,
        "risk_distribution": risk_distribution,
        "categories": cat_rows,
        "daily_trend": trend_rows,
        "first_day": first_day,
        "period": period if rng is not None else None,
        "intelligence": intel,
    }


@app.get("/api/calls")
def list_calls(
    search: str = Query("", description="Filter by phone, contact, device, or summary"),
    risk_level: str = Query("", description="CRITICAL|HIGH|MEDIUM|LOW|CLEAN"),
    direction: str = Query("", description="incoming|outgoing|manual"),
    status: str = Query("", description="completed|pending|processing|failed|skipped"),
    start: str = Query("", description="YYYY-MM-DD: first upload day (India time)"),
    end: str = Query("", description="YYYY-MM-DD: last upload day (India time)"),
    order: str = Query("recent", description="recent | risk (highest risk score first)"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    where, params = ["1=1"], []
    if search.strip():
        q = f"%{search.strip()}%"
        where.append("""(c.phone_number ILIKE %s OR COALESCE(c.contact_name,'') ILIKE %s
                         OR c.device_id ILIKE %s OR COALESCE(t.analysis->>'summary','') ILIKE %s)""")
        params.extend([q, q, q, q])
    if risk_level.strip():
        where.append("t.analysis->'overall_risk'->>'risk_level' = %s")
        params.append(risk_level.strip().upper())
    if direction.strip():
        where.append("c.direction = %s")
        params.append(direction.strip().lower())
    if status.strip().lower() == "not_analysed":  # anything without a finished analysis (pending, processing, failed, skipped)
        where.append("c.analysis_status <> 'completed'")
    elif status.strip():
        where.append("c.analysis_status = %s")
        params.append(status.strip().lower())
    for value, op in ((start, ">="), (end, "<=")):
        if value.strip():
            try:
                import datetime as _dt
                _dt.date.fromisoformat(value.strip())
            except ValueError:
                raise HTTPException(status_code=400, detail="start/end must be YYYY-MM-DD")
            where.append(f"(c.created_at AT TIME ZONE 'Asia/Kolkata')::date {op} %s")
            params.append(value.strip())
    order_by = "t.score DESC NULLS LAST, c.id DESC" if order == "risk" else "c.id DESC"

    clause = " AND ".join(where)
    with db() as c:
        total = c.execute(
            f"SELECT COUNT(*)::int AS n FROM calls c LEFT JOIN transcripts t ON t.call_id = c.id WHERE {clause}",
            params,
        ).fetchone()["n"]
        rows = c.execute(
            f"""SELECT c.id, c.device_id, c.phone_number, c.contact_name, c.direction,
                       c.duration_s, c.file_size, c.audio_source, c.audio_key, c.created_at,
                       c.transcript_status, c.analysis_status,
                       t.language, t.score, t.processing_ms, t.error AS transcript_error, t.analysis_error,
                       t.analysis->'overall_risk'->>'risk_level' AS risk_level,
                       t.analysis->'overall_risk'->>'one_line_summary' AS one_line_summary,
                       t.analysis->>'summary' AS summary,
                       t.analysis->'analysis_meta'->>'transcript_quality' AS transcript_quality,
                       t.analysis->'analysis_meta'->>'recorded_on_whose_phone' AS recorded_on_whose_phone,
                       COALESCE(jsonb_array_length(t.analysis->'findings'), 0)::int AS findings_count,
                       COALESCE(jsonb_array_length(t.analysis->'watch_signals'), 0)::int AS watch_signals_count
                FROM calls c
                LEFT JOIN transcripts t ON t.call_id = c.id
                WHERE {clause}
                ORDER BY {order_by}
                LIMIT %s OFFSET %s""",
            [*params, limit, offset],
        ).fetchall()
    return {"items": rows, "total": total}


@app.get("/api/calls/{call_id}")
def get_call_detail(call_id: int):
    with db() as c:
        row = c.execute(
            """SELECT c.*, t.language, t.text, t.segments, t.model, t.decode_mode,
                      t.audio_seconds, t.processing_ms, t.error AS transcript_error,
                      t.analysis, t.score, t.analysis_error
               FROM calls c
               LEFT JOIN transcripts t ON t.call_id = c.id
               WHERE c.id = %s""",
            (call_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Call not found")
    row["audio_url"] = f"/api/calls/{call_id}/audio" if row.get("audio_key") else None
    return row


@app.get("/api/calls/{call_id}/audio")
def stream_audio(call_id: int, request: Request):
    with db() as c:
        row = c.execute("SELECT audio_key FROM calls WHERE id = %s", (call_id,)).fetchone()
    if not row or not row.get("audio_key"):
        raise HTTPException(status_code=404, detail="Audio not found")
    key = row["audio_key"]
    try:
        stat = store.stat_object(BUCKET, key)
    except Exception as e:
        raise HTTPException(status_code=404, detail=f"Audio object unavailable: {e}")

    # Browsers seek in <audio> with HTTP Range requests; without 206 answers the seek bar does not work.
    size, start, end, code = stat.size, 0, stat.size - 1, 200
    m = re.match(r"bytes=(\d*)-(\d*)$", (request.headers.get("range") or "").strip())
    if m and (m.group(1) or m.group(2)):
        if m.group(1):
            start = int(m.group(1))
            end = min(size - 1, int(m.group(2))) if m.group(2) else size - 1
        else:  # suffix range: the last N bytes
            start = max(0, size - int(m.group(2)))
        if start > end or start >= size:
            raise HTTPException(status_code=416, detail="Range not satisfiable", headers={"Content-Range": f"bytes */{size}"})
        code = 206
    try:
        obj = store.get_object(BUCKET, key, offset=start, length=end - start + 1)
    except Exception as e:
        raise HTTPException(status_code=404, detail=f"Audio object unavailable: {e}")

    ctype, _ = mimetypes.guess_type(key)
    if key.endswith(".m4a"):
        ctype = "audio/mp4"

    def iter_chunks():
        try:
            for chunk in obj.stream(64 * 1024):
                yield chunk
        finally:
            obj.close()
            obj.release_conn()

    headers = {"Content-Length": str(end - start + 1), "Accept-Ranges": "bytes"}
    if code == 206:
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    return StreamingResponse(iter_chunks(), status_code=code, media_type=ctype or "application/octet-stream", headers=headers)


@app.post("/api/calls/{call_id}/reanalyze")
def reanalyze_call(call_id: int, full: bool = Query(False)):
    with db() as c:
        if full:
            n = c.execute(
                """UPDATE calls SET transcript_status='pending', transcript_retry=0,
                   analysis_status='pending', analysis_retry=0 WHERE id=%s""",
                (call_id,),
            ).rowcount
        else:
            n = c.execute(
                "UPDATE calls SET analysis_status='pending', analysis_retry=0 WHERE id=%s",
                (call_id,),
            ).rowcount
    if not n:
        raise HTTPException(status_code=404, detail="Call not found")
    return {"ok": True, "call_id": call_id, "full": full}


@app.get("/health")
def health():
    return {"ok": True}
