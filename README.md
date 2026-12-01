# CallVault

- `app/` — Flutter + Kotlin Android app (records calls, stores them locally, uploads to the backend)
- `backend/` — FastAPI + PostgreSQL upload API (Docker)
- `.env` — all settings (copy `.env.example`); used by the backend and `setup_adb.sh`
- `setup_adb.sh` — one-shot phone setup over ADB

## Build the app
    cd app && flutter pub get && flutter build apk --release

## Run the backend
    cd backend && docker compose up -d --build && curl localhost:8000/health

## Set up a phone (USB debugging on, `adb devices` shows `device`)
    ./setup_adb.sh                 # after reboot: ./setup_adb.sh --helper-only

## Transcripts
Every uploaded call is transcribed automatically (AI4Bharat IndicConformer 600M multilingual, 22 Indian languages).
- `backend/stt/` runs the model (CPU). `backend/app/transcriber.py` is the worker: it picks `calls` rows with
  `transcript_status='pending'`, sends the audio to `stt`, and stores the result in the `transcripts` table.
- Status: `pending -> processing -> completed | failed`. Failed or stuck calls are retried up to `MAX_RETRIES` (3).
- Language is `STT_DEFAULT_LANG` in `.env` (one of: as bn brx doi gu hi kn kok ks mai ml mni mr ne or pa sa sat sd ta te ur).
- The model is gated on Hugging Face: accept its terms with your account and put a read token in `HF_TOKEN` in `.env`.
  The first start downloads ~2.4 GB into the `hfcache` volume.
- Read transcripts: `select c.phone_number, t.language, t.text from calls c join transcripts t on t.call_id=c.id;`
- Retry failed calls after fixing a problem:
  `UPDATE calls SET transcript_status='pending', transcript_retry=0 WHERE transcript_status='failed';`

### Accuracy settings (mixed Gujarati / Hindi / English calls)
- `STT_DECODE=rnnt` (accurate). `ctc` is faster but gives broken words on phone audio.
- `STT_MAX_CHUNK_S=8`: audio is cut at pauses (or the quietest point) into pieces of at most 8 s. rnnt returns empty text on long pieces.
- If a piece comes back empty although it contains speech, it is split in two and retried, then tried with `ctc`.
- The worker runs hi, gu and en on every piece and an LLM merges them (`LLM_URL`, `LLM_MODEL`). The raw per-language text of every piece
  is kept in `transcripts.segments`, so the LLM result can always be compared with the model output.
- Measure quality against a human-corrected reference: `backend/.venv/bin/python backend/tools/eval_wer.py reference.txt transcript.txt`
- Restart the backend after changing any of these (`uv run main.py`), then re-run old calls with the reset SQL above.

### Speaker labels
- `backend/diarizer/` is a separate container (pyannote `speaker-diarization-3.1`, CPU) that says who spoke when. It is separate on purpose:
  pyannote 4 needs numpy 2, which would disturb the speech-to-text container.
- The worker asks it for the speaker turns, cuts the audio per speaker, transcribes each piece, and the final text looks like
  `Speaker 1 [5.0s - 10.0s]: ...`. Speakers are named in order of first appearance, so "Speaker 1" is whoever talks first.
- `DIARIZE=off` in `.env` turns it off. If the diarizer is down, calls are still transcribed, just without labels.
- The model is gated: accept the terms of `pyannote/speaker-diarization-3.1` and `pyannote/segmentation-3.0` on Hugging Face
  with the account that owns `HF_TOKEN`.
- Known limits: the recording is one mixed channel, so labels are a best guess (overlapping speech can be mislabeled), and
  "Speaker 1/2" does not say which one is you. Chunks of different speakers that overlap and read almost the same are merged into one.

### Call analysis
- After a call is transcribed, `backend/app/analysis.py` sends the transcript to the LLM (`LLM_URL`, `LLM_MODEL`) with the **same prompt and JSON
  shape as call-analysis-service** (13 risk categories, evidence quotes, severity, confidence, sentiment, daily verdict).
- It is a second queue, so an LLM outage never repeats the speech-to-text work: `calls.analysis_status` = `pending -> processing -> completed | failed | skipped`
  (`skipped` = empty transcript). Failed analyses are retried up to `MAX_RETRIES`.
- Result: `transcripts.analysis` (JSONB) and `transcripts.score` (0-100, from the risk score). `ANALYSIS=off` in `.env` turns it off.
- Read it: `select c.phone_number, t.score, t.analysis->'overall_risk'->>'risk_level' as risk, t.analysis->>'summary' from calls c join transcripts t on t.call_id=c.id;`
- Re-run on all calls: `UPDATE calls SET analysis_status='pending', analysis_retry=0;`
- Note: employee name / department are "unknown" here (the phone has no employee directory); the device id is used as `employee_id`.

