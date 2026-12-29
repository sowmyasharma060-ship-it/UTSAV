import asyncio
import os
from contextlib import asynccontextmanager

import boto3
import psycopg
import redis
from botocore.exceptions import BotoCoreError, ClientError
from botocore.config import Config
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from psycopg import OperationalError
from redis.exceptions import RedisError

from approval_workflow import router as approval_router
from auth import router as auth_router
from command_innovations import router as command_router
from db_bootstrap import bootstrap_database
from live_tracking_api import router as live_tracking_router
from demo_seed import seed_demo_data
from gis import router as gis_router
from innovations_api import router as innovations_router
from operations import (
    emergency_router,
    noise_cutoff_monitor,
    procession_router,
    router as operations_router,
)
from platform_api import router as platform_router
from route_engine import router as route_router
from simulations import router as simulation_router
from tracking import router as tracking_router
from translation import router as translation_router


@asynccontextmanager
async def lifespan(_app):
    try:
        bootstrap_database()
    except Exception:
        # Allow API tests without a live Postgres instance to start cleanly.
        pass
    monitor_task = asyncio.create_task(noise_cutoff_monitor())
    try:
        yield
    finally:
        monitor_task.cancel()
        try:
            await monitor_task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title="Shivamogga Event Safety API",
    version="0.1.0",
    description="Local development API for festival operations.",
    lifespan=lifespan,
)

app.include_router(auth_router)
app.include_router(platform_router)
app.include_router(approval_router)
app.include_router(command_router)
app.include_router(live_tracking_router)
app.include_router(route_router)
app.include_router(innovations_router)
app.include_router(gis_router)
app.include_router(operations_router)
app.include_router(emergency_router)
app.include_router(procession_router)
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
