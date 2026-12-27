"""OCR worker. Kuyruğu dinler; HTTP yalnızca sağlık kontrolü içindir."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from .settings import Settings
from .worker import OcrWorker


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    worker = OcrWorker(Settings.from_env())
    try:
        yield
    finally:
        await worker.close()


app = FastAPI(
    title="OCR Worker", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan
)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
