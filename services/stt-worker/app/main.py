"""Konuşmayı yazıya çevirir. Durumsuzdur: ses gövdede gelir, yanıtla birlikte bellekten düşer."""

import asyncio
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from .audio import AudioTooLong, UnreadableAudio, decode
from .speech import Language, Speech

MAX_BYTES = 2 * 1024 * 1024


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.speech = await run_in_threadpool(
        Speech, os.environ.get("MODEL_PATH", "/models/small")
    )
    # İşlemci tek modele yeter; ikinci istek sırasını bekler.
    app.state.turn = asyncio.Lock()
    yield


app = FastAPI(
    title="STT Worker", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan
)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/transcribe")
async def transcribe(request: Request, language: Language) -> dict[str, str]:
    # Form (multipart) kullanılmaz: çözümleyicisi büyük parçayı geçici dosyaya yazar.
    content = bytearray()
    async for chunk in request.stream():
        content += chunk
        if len(content) > MAX_BYTES:
            raise HTTPException(413, "TOO_LARGE")
    async with app.state.turn:
        # Sırada beklerken vazgeçen istemci için model çalıştırılmaz.
        if await request.is_disconnected():
            raise HTTPException(499, "CLIENT_CLOSED")
        try:
            audio = await run_in_threadpool(decode, bytes(content))
        except AudioTooLong as error:
            raise HTTPException(413, "TOO_LONG") from error
        except UnreadableAudio as error:
            raise HTTPException(422, "UNREADABLE") from error
        text = await run_in_threadpool(app.state.speech.transcribe, audio, language)
    return {"text": text}
