from fastapi.testclient import TestClient

import main

client = TestClient(main.app)


def test_health_is_live_without_dependency_checks():
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_ready_returns_expected_shape_when_dependencies_are_ready(monkeypatch):
    monkeypatch.setattr(main, "dependencies_ready", lambda: True)

    response = client.get("/ready")

    assert response.status_code == 200
    assert response.json() == {"ready": True}


def test_ready_returns_service_unavailable_when_dependency_is_down(monkeypatch):
    monkeypatch.setattr(main, "dependencies_ready", lambda: False)

    response = client.get("/ready")

    assert response.status_code == 503
    assert response.json() == {"ready": False}
