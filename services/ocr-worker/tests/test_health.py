from fastapi.testclient import TestClient

from app.main import app


def test_health_returns_ok() -> None:
    response = TestClient(app).get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_docs_are_not_exposed() -> None:
    assert TestClient(app).get("/openapi.json").status_code == 404
