from fastapi.testclient import TestClient

import main
import translation

client = TestClient(main.app)


class FakeResponse:
    def __init__(self, payload, status_code=200):
        self.payload = payload
        self.status_code = status_code

    def raise_for_status(self):
        if self.status_code >= 400:
            import httpx

            request = httpx.Request("POST", "https://example.test")
            response = httpx.Response(self.status_code, request=request)
            raise httpx.HTTPStatusError("upstream failure", request=request, response=response)

    def json(self):
        return self.payload


def test_translation_requires_server_side_api_key(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    response = client.post(
        "/api/translation/translate",
        json={
            "text": "ನಮ್ಮ ಪಂಡಾಲ್ ಮುಖ್ಯ ರಸ್ತೆಯ ಬಳಿ ಇದೆ",
            "source_language": "kn",
            "target_language": "en",
        },
    )

    assert response.status_code == 503
    assert "edit and use the transcript" in response.json()["detail"]


def test_same_language_translation_does_not_call_gemini(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    response = client.post(
        "/api/translation/translate",
        json={"text": "ನಮ್ಮ ಪಂಡಾಲ್", "source_language": "kn", "target_language": "kn"},
    )

    assert response.status_code == 200
    assert response.json()["translated_text"] == "ನಮ್ಮ ಪಂಡಾಲ್"
    assert response.json()["model"] == "identity"


def test_translation_uses_server_key_and_returns_target_text(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "server-only-test-key")
    calls = {}

    class FakeClient:
        def __init__(self, *, timeout):
            calls["timeout"] = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def post(self, url, *, headers, json):
            calls.update(url=url, headers=headers, payload=json)
            return FakeResponse(
                {
                    "candidates": [
                        {"content": {"parts": [{"text": "Our pandal is near the main road."}]}}
                    ]
                }
            )

    monkeypatch.setattr(translation.httpx, "AsyncClient", FakeClient)
    response = client.post(
        "/api/translation/translate",
        json={
            "text": "ನಮ್ಮ ಪಂಡಾಲ್ ಮುಖ್ಯ ರಸ್ತೆಯ ಬಳಿ ಇದೆ",
            "source_language": "kn",
            "target_language": "en",
        },
    )

    assert response.status_code == 200
    assert response.json()["translated_text"] == "Our pandal is near the main road."
    assert response.json()["source_language"] == "kn"
    assert response.json()["target_language"] == "en"
    assert calls["headers"]["x-goog-api-key"] == "server-only-test-key"
    assert "server-only-test-key" not in response.text
    assert calls["payload"]["contents"][0]["parts"][0]["text"] == "ನಮ್ಮ ಪಂಡಾಲ್ ಮುಖ್ಯ ರಸ್ತೆಯ ಬಳಿ ಇದೆ"


def test_translation_rejects_unsupported_language_and_oversized_text():
    unsupported_language = client.post(
        "/api/translation/translate",
        json={"text": "hello", "source_language": "fr", "target_language": "en"},
    )
    oversized_text = client.post(
        "/api/translation/translate",
        json={"text": "x" * 1501, "source_language": "hi", "target_language": "kn"},
    )

    assert unsupported_language.status_code == 422
    assert oversized_text.status_code == 422


def test_translation_upstream_failure_preserves_a_safe_error(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "server-only-test-key")

    class FailedClient:
        def __init__(self, *, timeout):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def post(self, *args, **kwargs):
            return FakeResponse({}, status_code=429)

    monkeypatch.setattr(translation.httpx, "AsyncClient", FailedClient)
    response = client.post(
        "/api/translation/translate",
        json={"text": "नमस्ते", "source_language": "hi", "target_language": "en"},
    )

    assert response.status_code == 502
    assert "still available to edit" in response.json()["detail"]
