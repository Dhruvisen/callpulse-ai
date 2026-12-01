"""Local entry point so `uv run main.py` works directly against .env (Docker still uses `uvicorn app.main:app`)."""
import os
from pathlib import Path

from dotenv import load_dotenv
import uvicorn

load_dotenv(Path(__file__).resolve().parent / ".env", override=False)

if __name__ == "__main__":
    uvicorn.run("app.main:app", host="0.0.0.0", port=int(os.environ.get("BACKEND_PORT", "8000")))
