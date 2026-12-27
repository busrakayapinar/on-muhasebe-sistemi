from __future__ import annotations

import os
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Settings:
    redis_url: str = field(repr=False)
    s3_endpoint: str
    s3_bucket: str
    s3_access_key: str = field(repr=False)
    s3_secret_key: str = field(repr=False)
    s3_region: str = "us-east-1"
    concurrency: int = 1

    @classmethod
    def from_env(cls) -> Settings:
        names = {
            "redis_url": "REDIS_URL",
            "s3_endpoint": "S3_ENDPOINT",
            "s3_bucket": "S3_BUCKET",
            "s3_access_key": "S3_ACCESS_KEY_ID",
            "s3_secret_key": "S3_SECRET_ACCESS_KEY",
        }
        missing = [name for name in names.values() if not os.environ.get(name)]
        if missing:
            raise RuntimeError(f"Eksik ortam değişkenleri: {', '.join(missing)}")
        return cls(
            **{key: os.environ[name] for key, name in names.items()},
            s3_region=os.environ.get("S3_REGION", "us-east-1"),
            concurrency=int(os.environ.get("OCR_CONCURRENCY", "1")),
        )
