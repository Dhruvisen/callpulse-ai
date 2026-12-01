"""Shared connections used by the upload API and the transcription worker."""
import os

import psycopg
from minio import Minio
from psycopg.rows import dict_row

DSN = os.environ.get("DATABASE_URL") or (
    f"postgresql://{os.environ['DB_USER']}:{os.environ['DB_PASSWORD']}"
    f"@{os.environ.get('DB_HOST', '127.0.0.1')}:{os.environ.get('DB_PORT', '5432')}/{os.environ['DB_NAME']}"
)
BUCKET = os.environ.get("MINIO_BUCKET", "call-audio")
_minio_endpoint = os.environ.get("MINIO_ENDPOINT") or (
    f"{os.environ.get('MINIO_HOST', '127.0.0.1')}:{os.environ.get('MINIO_PORT', '9100')}"
)
store = Minio(
    _minio_endpoint,
    access_key=os.environ.get("MINIO_ACCESS_KEY") or os.environ["MINIO_USER"],
    secret_key=os.environ.get("MINIO_SECRET_KEY") or os.environ["MINIO_PASSWORD"],
    secure=False,
)


def db():
    return psycopg.connect(DSN, row_factory=dict_row)
