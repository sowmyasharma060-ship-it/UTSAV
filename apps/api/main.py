import os

import boto3
import psycopg
import redis
from botocore.exceptions import BotoCoreError, ClientError
from botocore.config import Config
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from psycopg import OperationalError
from redis.exceptions import RedisError

from gis import router as gis_router
from simulations import router as simulation_router
from tracking import router as tracking_router
from translation import router as translation_router

app = FastAPI(
    title="Shivamogga Event Safety API",
    version="0.1.0",
    description="Local development API for festival operations.",
)

app.include_router(gis_router)
app.include_router(simulation_router)
app.include_router(tracking_router)
app.include_router(translation_router)


def dependencies_ready() -> bool:
    try:
        with psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=2) as connection:
            connection.execute("SELECT 1")
        redis.Redis.from_url(os.environ["REDIS_URL"], socket_connect_timeout=2).ping()
        client = boto3.client(
            "s3",
            endpoint_url=os.environ["MINIO_ENDPOINT"],
            aws_access_key_id=os.environ["MINIO_ROOT_USER"],
            aws_secret_access_key=os.environ["MINIO_ROOT_PASSWORD"],
            region_name="us-east-1",
            config=Config(
                connect_timeout=2,
                read_timeout=2,
                retries={"max_attempts": 0},
            ),
        )
        client.list_buckets()
    except (
        OperationalError,
        RedisError,
        BotoCoreError,
        ClientError,
        KeyError,
        OSError,
    ):
        return False
    return True


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/ready")
def ready():
    if dependencies_ready():
        return {"ready": True}
    return JSONResponse(status_code=503, content={"ready": False})


@app.get("/api/health")
def api_health() -> dict[str, str]:
    return {"status": "ok"}
