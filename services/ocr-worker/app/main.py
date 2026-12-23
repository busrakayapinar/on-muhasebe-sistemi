"""OCR worker iskeleti. Belge okuma Faz 7'de eklenecek."""

from fastapi import FastAPI

app = FastAPI(title="OCR Worker", docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
