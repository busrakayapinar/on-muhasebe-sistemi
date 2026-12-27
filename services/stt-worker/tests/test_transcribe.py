import io
import tempfile
import wave
from collections.abc import Iterator

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import main
from app.audio import SAMPLE_RATE


def wav(seconds: float, rate: int = 8_000) -> bytes:
    output = io.BytesIO()
    with wave.open(output, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(rate)
        file.writeframes(b"\x00\x10" * int(seconds * rate))
    return output.getvalue()


class FakeSpeech:
    heard: list[tuple[int, str]] = []

    def __init__(self, _path: str) -> None:
        self.heard.clear()

    def transcribe(self, audio: np.ndarray, language: str) -> str:
        self.heard.append((audio.size, language))
        return "Bu ay gider ne kadar?"


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setattr(main, "Speech", FakeSpeech)
    with TestClient(main.app) as test_client:
        yield test_client


def test_health_and_hidden_docs(client: TestClient) -> None:
    assert client.get("/health").json() == {"status": "ok"}
    assert client.get("/openapi.json").status_code == 404


def test_returns_text_without_touching_disk(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def forbidden(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("Ses diske yazılamaz")

    for name in ("TemporaryFile", "NamedTemporaryFile", "SpooledTemporaryFile", "mkstemp"):
        monkeypatch.setattr(tempfile, name, forbidden)
    response = client.post("/transcribe?language=tr", content=wav(2))
    assert response.json() == {"text": "Bu ay gider ne kadar?"}
    [(size, language)] = FakeSpeech.heard
    assert language == "tr"
    assert abs(size - 2 * SAMPLE_RATE) < SAMPLE_RATE / 10


def test_rejects_bad_input(client: TestClient) -> None:
    assert client.post("/transcribe?language=tr", content=b"ses degil").status_code == 422
    assert client.post("/transcribe?language=tr", content=b"").status_code == 422
    assert client.post("/transcribe?language=xx", content=wav(1)).status_code == 422
    assert client.post("/transcribe?language=tr", content=wav(61, 8_000)).status_code == 413
    too_large = b"\x00" * (main.MAX_BYTES + 1)
    assert client.post("/transcribe?language=tr", content=too_large).status_code == 413
    assert FakeSpeech.heard == []
