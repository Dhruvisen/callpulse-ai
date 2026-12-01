"""Background worker: turns uploaded call audio into stored transcripts.

Same queue idea as call-analysis-service: poll Postgres for a pending call (FOR UPDATE SKIP LOCKED), mark it
processing, transcribe, then completed or failed. A cleanup pass retries failed/stuck calls (capped).
"""
import difflib
import io
import os
import re
import subprocess
import tempfile
import threading
import time

import httpx
import numpy as np
import soundfile as sf
from psycopg.types.json import Jsonb

from . import analysis
from .core import BUCKET, db, store

STT_URL = os.environ.get("STT_URL") or f"http://127.0.0.1:{os.environ.get('STT_PORT', '3036')}/api/transcribe"
LANGUAGE = os.environ.get("STT_DEFAULT_LANG", "gu")
DIARIZE_URL = os.environ.get("DIARIZE_URL") or f"http://127.0.0.1:{os.environ.get('DIARIZER_PORT', '3037')}/api/diarize"
DIARIZE = os.environ.get("DIARIZE", "on").lower() not in ("off", "0", "false", "no")
DIARIZE_SPEAKERS = int(os.environ.get("DIARIZE_SPEAKERS", "2"))   # a phone call has two people
ENSEMBLE_LANGS = ("hi", "gu", "en")
LLM_URL = os.environ.get("LLM_URL", "https://u4main.lineomatic.ai/vllm").rstrip("/")
LLM_MODEL = os.environ.get("LLM_MODEL", "Qwen/Qwen3.5-9B")
DECODE = os.environ.get("STT_DECODE", "rnnt")   # rnnt is far more accurate than ctc on phone audio
MAX_RETRIES = int(os.environ.get("MAX_RETRIES", "3"))
STUCK_MINUTES = 30
SR = 16000
MAX_CHUNK_S = float(os.environ.get("STT_MAX_CHUNK_S", "8"))   # rnnt gives empty text on long chunks; <= 8 s is reliable
MIN_CHUNK_S = 0.2   
JOIN_GAP_S = 3.0     # merge utterances closer than this, so the model gets context
PAD_S = 0.15         # a little margin so word edges are not clipped


def log(msg: str):
    print(f"[transcriber] {msg}", flush=True)


def to_wav16k(src: str, dst: str):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", src, "-ar", str(SR), "-ac", "1", dst], check=True)


def split_on_silence(x: np.ndarray) -> list[tuple[float, float]]:
    """Cut at pauses (>= 0.4 s of quiet), never longer than MAX_CHUNK_S. Returns (start_s, end_s) pairs."""
    frame = int(0.03 * SR)
    n = len(x) // frame
    if n == 0:
        return []
    rms = np.sqrt((x[: n * frame].reshape(n, frame) ** 2).mean(axis=1))
    loud = rms > max(0.01, 0.1 * np.percentile(rms, 95))
    min_gap = int(0.4 / 0.03)
    segs, start, quiet = [], None, 0
    for i, v in enumerate(loud):
        if v:
            if start is None:
                start = i
            quiet = 0
        elif start is not None:
            quiet += 1
            if quiet >= min_gap:
                segs.append((start, i - quiet + 1))
                start, quiet = None, 0
    if start is not None:
        segs.append((start, n))
    # pack neighbouring pieces up to MAX_CHUNK_S; cut longer ones at the quietest moment, not mid-word
    def cut_point(start: float) -> float:
        lo = int((start + max(MAX_CHUNK_S - 3.0, MAX_CHUNK_S / 2)) / 0.03)
        hi = min(int((start + MAX_CHUNK_S) / 0.03), n)
        if hi - lo < 1:
            return start + MAX_CHUNK_S
        return (lo + int(np.argmin(rms[lo:hi]))) * 0.03

    out: list[tuple[float, float]] = []
    for s, e in segs:
        s, e = s * 0.03, e * 0.03
        while e - s > MAX_CHUNK_S:
            c = cut_point(s)
            out.append((s, c))
            s = c
        if out and s - out[-1][1] < JOIN_GAP_S and e - out[-1][0] <= MAX_CHUNK_S:
            out[-1] = (out[-1][0], e)
        elif e - s >= MIN_CHUNK_S:
            out.append((s, e))
    total = len(x) / SR
    return [(max(0.0, s - PAD_S), min(total, e + PAD_S)) for s, e in out]


def _wav(x: np.ndarray) -> bytes:
    buf = io.BytesIO()
    sf.write(buf, x, SR, format="WAV", subtype="PCM_16")
    return buf.getvalue()


def transcribe_chunk(client: httpx.Client, wav_bytes: bytes, language: str, decode: str | None = None) -> str:
    r = client.post(STT_URL, files={"file": ("chunk.wav", wav_bytes, "audio/wav")},
                    data={"language": language, "decode": decode or DECODE})
    body = r.json()
    if r.status_code != 200:
        raise RuntimeError(f"STT {r.status_code}: {body.get('message')}")
    return (body.get("data") or {}).get("text", "").strip()


def diarize(client: httpx.Client, x: np.ndarray) -> list[dict] | None:
    """Who spoke when, from the stt service (pyannote). None if disabled or unavailable: transcription still works."""
    if not DIARIZE:
        return None
    try:
        r = client.post(DIARIZE_URL, files={"file": ("call.wav", _wav(x), "audio/wav")},
                        data={"speakers": DIARIZE_SPEAKERS}, timeout=1800)
        body = r.json()
        if r.status_code != 200:
            raise RuntimeError(f"{r.status_code}: {body.get('message')}")
        return body["data"]["turns"]
    except Exception as e:
        log(f"diarization unavailable, continuing without speaker labels: {str(e)[:200]}")
        return None


def speaker_chunks(x: np.ndarray, turns: list[dict]) -> list[tuple[float, float, str]]:
    """Cut the audio into pieces that each belong to one speaker. Speakers are named in order of first appearance."""
    merged: list[dict] = []
    for t in sorted(turns, key=lambda t: t["start"]):
        if merged and merged[-1]["speaker"] == t["speaker"] and t["start"] - merged[-1]["end"] < 1.0:
            merged[-1]["end"] = max(merged[-1]["end"], t["end"])
        else:
            merged.append(dict(t))
    names: dict[str, str] = {}
    out: list[tuple[float, float, str]] = []
    for t in merged:
        name = names.setdefault(t["speaker"], f"Speaker {len(names) + 1}")
        if t["end"] - t["start"] < 0.3:
            continue
        base = t["start"]
        for s, e in split_on_silence(x[int(t["start"] * SR): int(t["end"] * SR)]):
            out.append((round(base + s, 2), round(base + e, 2), name))
    return sorted(out)


def dedupe_overlaps(segs: list[dict]) -> list[dict]:
    """When two speakers' chunks overlap in time and say nearly the same words, the same sound was picked up twice
    (a voice leaking into the other speaker's turn). Keep the longer chunk."""
    def text(g: dict) -> str:
        return g.get(LANGUAGE) or g.get("gu") or g.get("hi") or ""

    drop: set[int] = set()
    for i, a in enumerate(segs):
        for j in range(i + 1, len(segs)):
            b = segs[j]
            if j in drop or i in drop or a.get("speaker") == b.get("speaker"):
                continue
            overlap = min(a["end"], b["end"]) - max(a["start"], b["start"])
            shorter = min(a["end"] - a["start"], b["end"] - b["start"])
            if overlap <= 0.3 * max(shorter, 0.01):
                continue
            ta, tb = text(a), text(b)
            if ta and tb and difflib.SequenceMatcher(None, ta, tb).ratio() >= 0.5:
                drop.add(i if (a["end"] - a["start"]) < (b["end"] - b["start"]) else j)
    return [g for k, g in enumerate(segs) if k not in drop]


LINE = re.compile(r"^\s*\[\s*([\d.]+)\s*s?\s*-\s*([\d.]+)\s*s?\s*\]\s*:?\s*(.*)$")


def attach_speakers(fused: str, segments: list[dict]) -> str:
    """Put 'Speaker N' on each line of the fused transcript, using the segment that starts at the same time."""
    spk = [(g["start"], g["end"], g["speaker"]) for g in segments if g.get("speaker")]
    if not spk:
        return fused
    lines = []
    for line in fused.splitlines():
        m = LINE.match(line)
        if not m:
            lines.append(line)
            continue
        start, end = float(m.group(1)), float(m.group(2))
        # two chunks can start together (one speaker's short remark), so compare the end as well
        nearest = min(spk, key=lambda p: abs(p[0] - start) + abs(p[1] - end))
        label = nearest[2] if abs(nearest[0] - start) <= 0.5 else None
        lines.append(f"{label} [{m.group(1)}s - {m.group(2)}s]: {m.group(3)}" if label else line)
    return "\n".join(lines)


def transcribe_robust(client: httpx.Client, x: np.ndarray, language: str) -> str:
    """One chunk. If the model returns nothing although there is speech: split at the quietest point and retry,
    then fall back to ctc decoding."""
    text = transcribe_chunk(client, _wav(x), language)
    if text or language == "en" or float(np.sqrt((x ** 2).mean())) < 0.01 or len(x) < 2 * SR:
        return text
    mid, w = len(x) // 2, int(0.5 * SR)
    quiet = np.convolve(np.abs(x[mid - w: mid + w]), np.ones(320) / 320, mode="same")
    cut = mid - w + int(np.argmin(quiet))
    text = " ".join(t for t in (transcribe_chunk(client, _wav(x[:cut]), language),
                                transcribe_chunk(client, _wav(x[cut:]), language)) if t).strip()
    if not text and DECODE != "ctc":
        text = transcribe_chunk(client, _wav(x), language, decode="ctc")
    return text


def reconstruct_transcript(client: httpx.Client, transcripts_by_lang: dict[str, str]) -> str:
    """Fuse hi, gu, and en ASR outputs into one clean mixed Gujarati-Hindi-English transcript."""
    prompt = f"""You are an advanced AI tasked with reconstructing a mixed Gujarati-Hindi-English phone conversation.
I processed the same audio three times through an ASR model. Each output has flaws:

1. HINDI OUTPUT:
{transcripts_by_lang.get("hi") or "N/A"}

2. GUJARATI OUTPUT:
{transcripts_by_lang.get("gu") or "N/A"}

3. ENGLISH OUTPUT:
{transcripts_by_lang.get("en") or "N/A"}

INSTRUCTIONS:
1. Analyze all 3 scripts together. The Hindi and Gujarati outputs contain the closest phonetic sounds of what was actually spoken; the English model (`whisper-tiny.en`) sometimes hallucinates generic phrases (like  "Thank you", "You", or repeated words) on short or non-English audio.
2. If the English output contradicts the Hindi/Gujarati phonetic output, trust the Hindi/Gujarati phonetic output and ignore the English hallucination.
3. Use logical deduction to find the actual meaning and exact words spoken in the conversation.
4. Reconstruct a meaningful, natural conversation that matches the original spoken languages. If they spoke Gujarati, output Gujarati text. If Hindi, Hindi text. Do not just transliterate or translate everything to one language.
5. Write Gujarati in Gujarati script (ગુજરાતી), Hindi in Devanagari script (हिंदी), and English in the English alphabet.
6. Output ONLY the final formatted transcript in this format: [start - end]: text. Do not include any reasoning or explanations.

Final Transcript:
"""
    try:
        r = client.post(
            f"{LLM_URL}/v1/chat/completions",
            json={"model": LLM_MODEL, "messages": [{"role": "user", "content": prompt}], "temperature": 0.0},
            timeout=120,
        )
        r.raise_for_status()
        content = r.json()["choices"][0]["message"]["content"].strip()
        if content:
            return content
    except Exception as e:
        log(f"LLM reconstruction failed, falling back to en/default: {e}")
    indic = max(("hi", "gu"), key=lambda l: len(transcripts_by_lang.get(l) or ""))
    return transcripts_by_lang.get(LANGUAGE) or transcripts_by_lang.get(indic) or transcripts_by_lang.get("en") or ""


def process(call: dict):
    started = time.time()
    with tempfile.TemporaryDirectory() as tmp:
        src, wav = os.path.join(tmp, "in"), os.path.join(tmp, "out.wav")
        store.fget_object(BUCKET, call["audio_key"], src)
        to_wav16k(src, wav)
        x, _ = sf.read(wav, dtype="float32")

    segments = []
    by_lang: dict[str, list[str]] = {lang: [] for lang in ENSEMBLE_LANGS}
    with httpx.Client(timeout=600) as client:
        turns = diarize(client, x)
        if turns:
            spans = speaker_chunks(x, turns)
        else:
            spans = [(round(s, 2), round(e, 2), None) for s, e in split_on_silence(x)]
        for s, e, speaker in spans:
            chunk = x[int(s * SR): int(e * SR)]
            seg = {"start": s, "end": e}
            if speaker:
                seg["speaker"] = speaker
            for lang in ENSEMBLE_LANGS:
                seg[lang] = transcribe_robust(client, chunk, lang)
            segments.append(seg)
        segments = dedupe_overlaps(segments)
        for seg in segments:
            for lang in ENSEMBLE_LANGS:
                if seg[lang]:
                    by_lang[lang].append(f"[{seg['start']:.1f}s - {seg['end']:.1f}s]: {seg[lang]}")
        transcripts_by_lang = {lang: "\n".join(lines) for lang, lines in by_lang.items()}
        full = attach_speakers(reconstruct_transcript(client, transcripts_by_lang), segments) if spans else ""

    ms = int((time.time() - started) * 1000)
    model_name = f"ensemble(indic-conformer+whisper-tiny.en)+{LLM_MODEL}"
    with db() as c:
        c.execute(
            """INSERT INTO transcripts (call_id, language, text, segments, model, decode_mode, audio_seconds, processing_ms, error)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,NULL)
               ON CONFLICT (call_id) DO UPDATE SET language=EXCLUDED.language, text=EXCLUDED.text,
               segments=EXCLUDED.segments, model=EXCLUDED.model, decode_mode=EXCLUDED.decode_mode,
               audio_seconds=EXCLUDED.audio_seconds, processing_ms=EXCLUDED.processing_ms, error=NULL, created_at=now()""",
            (call["id"], "hi,gu,en", full, Jsonb(segments), model_name, DECODE,
             round(len(x) / SR, 2), ms))
        c.execute("UPDATE calls SET transcript_status='completed' WHERE id=%s", (call["id"],))
    who = len({g["speaker"] for g in segments if g.get("speaker")})
    log(f"call {call['id']} completed (ensemble hi/gu/en + LLM, {who or 'no'} speakers): {len(segments)} segments, {len(x) / SR:.0f}s audio, {ms} ms")


def fail(call_id: int, err: str):
    with db() as c:
        c.execute(
            """INSERT INTO transcripts (call_id, language, text, error) VALUES (%s,%s,'',%s)
               ON CONFLICT (call_id) DO UPDATE SET error=EXCLUDED.error""", (call_id, LANGUAGE, err[:500]))
        c.execute("UPDATE calls SET transcript_status='failed' WHERE id=%s", (call_id,))
    log(f"call {call_id} FAILED: {err[:200]}")


def claim() -> dict | None:
    with db() as c:
        return c.execute(
            """UPDATE calls SET transcript_status='processing', transcript_picked_at=now()
               WHERE id = (SELECT id FROM calls WHERE transcript_status='pending' AND audio_key IS NOT NULL
                           ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
               RETURNING id, audio_key""").fetchone()


def requeue():
    """Failed or stuck calls go back to pending, at most MAX_RETRIES times."""
    with db() as c:
        n = c.execute(
            """UPDATE calls SET transcript_status='pending', transcript_retry=transcript_retry+1
               WHERE transcript_retry < %s AND (transcript_status='failed'
                  OR (transcript_status='processing' AND transcript_picked_at < now() - make_interval(mins => %s)))""",
            (MAX_RETRIES, STUCK_MINUTES)).rowcount
    if n:
        log(f"re-queued {n} call(s)")


def loop():
    last_cleanup = 0.0
    while True:
        try:
            call = claim()
            if call:
                try:
                    process(call)
                except Exception as e:
                    fail(call["id"], f"{type(e).__name__}: {e}")
                continue
            if analysis.work_once():
                continue
            if time.time() - last_cleanup > 60:
                requeue()
                analysis.requeue()
                last_cleanup = time.time()
        except Exception as e:  # DB not ready etc.: keep the worker alive
            log(f"worker error: {e}")
        time.sleep(5)


def start():
    if not STT_URL:
        log("STT_URL not set: transcription disabled")
        return
    threading.Thread(target=loop, daemon=True, name="transcriber").start()
    log(f"started: url={STT_URL} lang={LANGUAGE} decode={DECODE} max_retries={MAX_RETRIES}")
