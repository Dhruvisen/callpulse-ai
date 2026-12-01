"""Speaker diarization service (who spoke when) using pyannote.

POST /api/diarize  (multipart: file = wav, speakers = 2) -> {data:{turns:[{start,end,speaker}]}}

Gated on Hugging Face: the account that owns HF_TOKEN must have accepted the terms of
pyannote/speaker-diarization-3.1 and pyannote/segmentation-3.0.
"""
import io
import os
import threading
import time

os.environ.setdefault("TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD", "1")  # pyannote checkpoints are plain pickles

import numpy as np
import soundfile as sf
import torch
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

MODEL = os.environ.get("DIARIZE_MODEL", "pyannote/speaker-diarization-3.1")
torch.set_num_threads(int(os.environ.get("DIARIZE_THREADS", os.cpu_count() or 4)))
state = {"pipe": None, "error": None, "loading": True}
lock = threading.Lock()
app = FastAPI(title="CallVault diarizer")


def load():
    try:
        from pyannote.audio import Pipeline
        t = time.time()
        token = os.environ.get("HF_TOKEN") or None
        pipe = Pipeline.from_pretrained(MODEL, token=token)
        if pipe is None:
            raise RuntimeError("no access to the pyannote models: accept their terms on Hugging Face")
        pipe.to(torch.device("cpu"))
        state["pipe"] = pipe
        print(f"diarization model loaded in {time.time() - t:.0f}s ({MODEL})", flush=True)
    except Exception as e:  # keep serving /api/health so the reason is visible
        state["error"] = f"{type(e).__name__}: {e}"
        print("diarization load failed:", state["error"], flush=True)
    finally:
        state["loading"] = False


@app.on_event("startup")
def startup():
    threading.Thread(target=load, daemon=True).start()


@app.get("/api/health")
def health():
    return {"ok": state["pipe"] is not None, "loading": state["loading"], "error": state["error"], "model": MODEL}


def reply(code: int, message: str, data=None):
    return JSONResponse({"status_code": code, "message": message, "data": data}, status_code=code)


def run(raw: bytes, speakers: int) -> list[dict]:
    x, sr = sf.read(io.BytesIO(raw), dtype="float32", always_2d=True)
    x = np.ascontiguousarray(x.mean(axis=1))
    if sr != 16000:
        import torchaudio.functional as F
        x = F.resample(torch.from_numpy(x), sr, 16000).numpy()
    audio = {"waveform": torch.from_numpy(x).unsqueeze(0), "sample_rate": 16000}
    with lock, torch.inference_mode():
        result = state["pipe"](audio, min_speakers=speakers, max_speakers=speakers)
    annotation = getattr(result, "speaker_diarization", result)
    return sorted(({"start": round(t.start, 2), "end": round(t.end, 2), "speaker": spk}
                   for t, _, spk in annotation.itertracks(yield_label=True)), key=lambda d: d["start"])


@app.post("/api/diarize")
async def diarize(file: UploadFile = File(...), speakers: int = Form(2)):
    if state["pipe"] is None:
        return reply(503, state["error"] or "Diarization model is still loading")
    raw = await file.read()
    if not raw:
        return reply(400, "Empty file")
    try:
        turns = await run_in_threadpool(run, raw, max(1, min(speakers, 6)))
    except Exception as e:
        return reply(500, f"{type(e).__name__}: {e}")
    return reply(200, "Diarization completed successfully", {"turns": turns})
