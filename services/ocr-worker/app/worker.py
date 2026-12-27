"""BullMQ köprüsü: `ocr-read` işini alır, sonucu `ocr-result` kuyruğuna bırakır.

Worker veritabanına yazmaz (ADR-001). Loglara belge içeriği, dosya yolu veya hata metni yazılmaz;
yalnızca iş kimliği ve hata türü görünür.
"""

from __future__ import annotations

import asyncio
import logging
import re

import boto3
from botocore.config import Config
from bullmq import Queue, Worker

from .document import read_pages
from .extract import extract
from .model import UnreadableDocument
from .qr import read_qr
from .settings import Settings

READ_QUEUE = "ocr-read"
RESULT_QUEUE = "ocr-result"
MAX_BYTES = 15 * 1024 * 1024
MIME_TYPES = {"application/pdf", "image/jpeg", "image/png", "image/webp"}
UUID = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
SCOPE = ("tenantId", "companyId", "userId", "extractionId", "attempt")

log = logging.getLogger("ocr")


def in_scope(job: dict) -> bool:
    """Dosya yolu, işin tenant ve şirket klasöründe olmalıdır."""
    ids = [str(job.get(name, "")) for name in ("tenantId", "companyId", "extractionId")]
    if not all(re.fullmatch(UUID, value) for value in ids):
        return False
    prefix = f"tenants/{ids[0]}/companies/{ids[1]}/documents/"
    key = str(job.get("s3Key", ""))
    return key.startswith(prefix) and ".." not in key and job.get("mimeType") in MIME_TYPES


def read_document(content: bytes, mime_type: str) -> dict:
    pages = read_pages(content, mime_type)
    if not any(page.lines for page in pages):
        raise UnreadableDocument("NO_TEXT")
    first = pages[0].image
    return extract(pages, read_qr(first) if first is not None else {})


class OcrWorker:
    def __init__(self, settings: Settings) -> None:
        self._bucket = settings.s3_bucket
        self._s3 = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint,
            region_name=settings.s3_region,
            aws_access_key_id=settings.s3_access_key,
            aws_secret_access_key=settings.s3_secret_key,
            config=Config(
                s3={"addressing_style": "path"},
                connect_timeout=5,
                read_timeout=20,
                retries={"max_attempts": 2},
            ),
        )
        self._results = Queue(RESULT_QUEUE, {"connection": settings.redis_url})
        self._worker = Worker(
            READ_QUEUE,
            self._process,
            {"connection": settings.redis_url, "concurrency": settings.concurrency},
        )

    async def close(self) -> None:
        await self._worker.close()
        await self._results.close()

    async def _process(self, job, _token: str) -> None:
        data = job.data
        if not isinstance(data, dict) or not in_scope(data):
            # Kapsamı doğrulanamayan işin sonucu hiçbir şirkete yazılmaz.
            log.error("Geçersiz iş atlandı: %s", job.id)
            return
        try:
            result = await asyncio.to_thread(self._read, data)
        except UnreadableDocument as error:
            log.warning("Belge okunamadı: %s %s", job.id, error.code)
            await self._publish(data, failure=error.code)
            return
        except Exception as error:
            log.error("İş başarısız: %s %s", job.id, type(error).__name__)
            attempts = job.opts.get("attempts") or 1
            if job.attemptsMade + 1 < attempts:
                # Hata metni belge veya adres taşıyabilir; kuyruğa yalnızca türü yazılır.
                raise RuntimeError(type(error).__name__) from None
            await self._publish(data, failure="WORKER_ERROR")
            return
        await self._publish(data, result=result)
        log.info("Belge okundu: %s", job.id)

    def _read(self, data: dict) -> dict:
        response = self._s3.get_object(Bucket=self._bucket, Key=data["s3Key"])
        if response["ContentLength"] > MAX_BYTES:
            raise UnreadableDocument("FILE_TOO_LARGE")
        return read_document(response["Body"].read(), data["mimeType"])

    async def _publish(self, data: dict, result: dict | None = None, failure: str | None = None):
        scope = {name: data.get(name) for name in SCOPE}
        await self._results.add(
            "result",
            {**scope, "failureCode": failure, "result": result},
            {
                "jobId": f"{data['extractionId']}-{data['attempt']}",
                "attempts": 5,
                "backoff": {"type": "exponential", "delay": 1000},
            },
        )
