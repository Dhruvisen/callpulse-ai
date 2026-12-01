"""Speech-to-text service: AI4Bharat IndicConformer 600M multilingual (22 Indian languages).

POST /api/transcribe  (multipart: file = wav, language = code, decode = ctc|rnnt)
Response shape matches asr-service: {status_code, message, data:{text, language, duration_seconds}}
"""
import io
import os
import shutil
import threading
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
import soundfile as sf
import torch
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import JSONResponse
from huggingface_hub import snapshot_download
from starlette.concurrency import run_in_threadpool

# Allowed languages: Hindi & Gujarati via IndicConformer, English via Whisper tiny.en.
LANGS = ["hi", "en", "gu"]
MODEL_ID = os.environ.get("STT_MODEL", "ai4bharat/indic-conformer-600m-multilingual")
EN_MODEL_ID = os.environ.get("STT_EN_MODEL", "openai/whisper-tiny.en")
DEFAULT_DECODE = os.environ.get("STT_DECODE", "rnnt")
THREADS = int(os.environ.get("STT_THREADS", os.cpu_count() or 4))

state = {"model": None, "en_pipe": None, "error": None, "loading": True}
lock = threading.Lock()  # one transcription at a time: CPU inference is not concurrency friendly
app = FastAPI(title="CallVault STT")


def _materialize_symlinks(snapshot: Path) -> None:
    """Replace HF cache symlinks with hard links so onnxruntime accepts external-data paths."""
    replaced = 0
    for link in snapshot.rglob("*"):
        if not link.is_symlink():
            continue
        blob = link.resolve()
        tmp = link.with_name(link.name + ".tmp-materialize")
        tmp.unlink(missing_ok=True)
        try:
            os.link(blob, tmp)
        except OSError:
            shutil.copy2(blob, tmp)
        os.replace(tmp, link)
        replaced += 1
    if replaced:
        print(f"replaced {replaced} cache symlinks with hard links in {snapshot}", flush=True)


def load_model():
    try:
        from transformers import AutoModel
        token = os.environ.get("HF_TOKEN") or None
        t = time.time()
        snapshot = Path(snapshot_download(repo_id=MODEL_ID, token=token))
        _materialize_symlinks(snapshot)

        # Remote code builds a TorchScript preprocessor + ~25 ONNX sessions; rebuild them with explicit SessionOptions.
        model = AutoModel.from_pretrained(MODEL_ID, trust_remote_code=True, token=token)
        session_paths = {
            name: sess._model_path
            for name, sess in model.models.items()
            if isinstance(sess, ort.InferenceSession)
        }
        preprocessor_path = f"{model.config.ts_folder}/assets/preprocessor.ts"
        model.models = {}

        opts = ort.SessionOptions()
        if torch.cuda.is_available():
            device = torch.device("cuda:0")
            providers = [("CUDAExecutionProvider", {"device_id": 0}), "CPUExecutionProvider"]
        else:
            torch.set_num_threads(THREADS)
            opts.intra_op_num_threads = THREADS
            opts.inter_op_num_threads = 1
            device = torch.device("cpu")
            providers = ["CPUExecutionProvider"]

        models = {"preprocessor": torch.jit.load(preprocessor_path, map_location=device)}
        for name, path in session_paths.items():
            models[name] = ort.InferenceSession(path, opts, providers=providers)
        model.models = models
        model.d = device
        state["model"] = model

        from transformers import pipeline
        pipe_device = 0 if torch.cuda.is_available() else -1
        state["en_pipe"] = pipeline("automatic-speech-recognition", model=EN_MODEL_ID, device=pipe_device)

        print(f"models loaded in {time.time() - t:.0f}s (device={device}, sessions={len(session_paths)}, en={EN_MODEL_ID})", flush=True)
    except Exception as e:  # keep the server up so /api/health can show the reason
        state["error"] = f"{type(e).__name__}: {e}"
        print("model load failed:", state["error"], flush=True)
    finally:
        state["loading"] = False


@app.on_event("startup")
def startup():
    threading.Thread(target=load_model, daemon=True).start()


@app.get("/api/health")
def health():
    return {"ok": state["model"] is not None and state["en_pipe"] is not None,
            "loading": state["loading"], "error": state["error"],
            "model": MODEL_ID, "en_model": EN_MODEL_ID, "languages": LANGS, "decode": DEFAULT_DECODE}


def run(raw: bytes, language: str, decode: str) -> tuple[str, float]:
    x, sr = sf.read(io.BytesIO(raw), dtype="float32", always_2d=True)
    x = x.mean(axis=1)
    if sr != 16000:
        import torchaudio.functional as F
        x = F.resample(torch.from_numpy(x), sr, 16000).numpy()
    seconds = len(x) / 16000
    x = np.ascontiguousarray(x)
    if language == "en":
        with lock, torch.inference_mode():
            res = state["en_pipe"](
                {"array": x, "sampling_rate": 16000},
                generate_kwargs={"no_repeat_ngram_size": 3},
            )
        return str((res or {}).get("text", "")).strip(), seconds
    wav = torch.from_numpy(x).unsqueeze(0)
    with lock, torch.inference_mode():
        out = state["model"](wav, language, decode)
    if isinstance(out, (list, tuple)):
        out = out[0] if out else ""
    return str(out).strip(), seconds


def reply(code: int, message: str, data=None):
    return JSONResponse({"status_code": code, "message": message, "data": data}, status_code=code)


@app.post("/api/transcribe")
async def transcribe(file: UploadFile = File(...), language: str = Form("gu"), decode: str = Form("")):
    decode = decode or DEFAULT_DECODE
    if language not in LANGS:
        return reply(400, f"Unsupported language '{language}'. Use one of: {' '.join(LANGS)}")
    if decode not in ("ctc", "rnnt"):
        return reply(400, "decode must be 'ctc' or 'rnnt'")
    if state["model"] is None or (language == "en" and state["en_pipe"] is None):
        return reply(503, state["error"] or "Model is still loading")
    raw = await file.read()
    if not raw:
        return reply(400, "Empty file")
    try:
        text, seconds = await run_in_threadpool(run, raw, language, decode)
    except Exception as e:
        return reply(500, f"{type(e).__name__}: {e}")
    return reply(200, "Transcription completed successfully",
                 {"text": text, "language": language, "duration_seconds": round(seconds, 2), "filename": file.filename})
