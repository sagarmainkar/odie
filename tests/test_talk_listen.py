"""/api/talk/listen copies frames both ways to the voice server's live stream (voiced's /v1/audio/stream), behind
pairing. Odie runs no voice server of its own."""
import asyncio
import json
import socket
import threading

import httpx
import pytest
import websockets
from starlette.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from odie import devices, voice, voice_url
from odie.app.main import create_app
from odie.store.db import Store
from tests.test_api import FakeRunner


@pytest.fixture
def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _app(tmp_path, monkeypatch):
    """Odie with a fresh store, pairing on and a fake brain."""
    monkeypatch.setenv("ODIE_PAIRING", "on")
    store = Store(tmp_path / "assistant.db")
    store.init_schema()
    return create_app(runner=FakeRunner(), store=store), store


@pytest.fixture
def app_client(isolated_settings, tmp_path, monkeypatch):
    """A paired Mac app: it holds a device cookie and sends no Origin (not a browser)."""
    app, store = _app(tmp_path, monkeypatch)
    key = devices.add_device(store, "Test Mac")
    with TestClient(app) as c:
        c.cookies.set(devices.COOKIE, key)
        yield c


@pytest.fixture
def unpaired_client(isolated_settings, tmp_path, monkeypatch):
    app, _ = _app(tmp_path, monkeypatch)
    with TestClient(app) as c:
        yield c


class FakeEars:
    """What the stand-in voice server saw: the stream path asked for, each binary frame's length, and whether its
    socket closed."""
    def __init__(self):
        self.path = ""
        self.got: list[int] = []
        self.closed = threading.Event()


def fake_voice_server(port: int, ears: FakeEars, ready: threading.Event, stop: threading.Event):
    """A stand-in voiced: /health answers; /v1/audio/stream says ready, echoes each binary frame's length as a words
    event, final on 'end'. On 'fail' it does what the real one does when a model fails: an error event, then a close
    with 1011."""
    def health(connection, request):
        if request.path == "/health":
            return connection.respond(200, json.dumps({"ok": True}))
        ears.path = request.path
        return None  # anything else: the WebSocket handshake

    async def handle(ws):
        try:
            await ws.send(json.dumps({"type": "ready"}))
            async for frame in ws:
                if isinstance(frame, bytes):
                    ears.got.append(len(frame))
                    await ws.send(json.dumps({"type": "words", "text": f"{len(frame)} bytes", "final": False}))
                elif json.loads(frame)["type"] == "fail":
                    await ws.send(json.dumps({"type": "error", "text": "the model failed"}))
                    await ws.close(1011, "the model failed")
                    return
                else:
                    await ws.send(json.dumps({"type": "words", "text": "done", "final": True}))
                    return
        finally:
            ears.closed.set()

    async def main():
        async with websockets.serve(handle, "127.0.0.1", port, process_request=health):
            ready.set()
            while not stop.is_set():
                await asyncio.sleep(0.05)

    asyncio.run(main())


@pytest.fixture
def voice_server(monkeypatch, free_port):
    ears = FakeEars()
    ready, stop = threading.Event(), threading.Event()
    t = threading.Thread(target=fake_voice_server, args=(free_port, ears, ready, stop), daemon=True)
    t.start()
    assert ready.wait(5)
    monkeypatch.setattr(voice_url, "DEFAULT_URL", f"http://127.0.0.1:{free_port}")
    yield ears
    stop.set()
    t.join(5)


def test_frames_go_through_in_order_and_the_stream_closes(app_client, voice_server):
    with app_client.websocket_connect("/api/talk/listen") as ws:
        assert json.loads(ws.receive_text()) == {"type": "ready"}
        for size in (320, 640, 960):
            ws.send_bytes(b"\x00" * size)
        for size in (320, 640, 960):
            assert json.loads(ws.receive_text()) == {"type": "words", "text": f"{size} bytes", "final": False}
        ws.send_text(json.dumps({"type": "end"}))
        assert json.loads(ws.receive_text()) == {"type": "words", "text": "done", "final": True}
        with pytest.raises(WebSocketDisconnect) as closed:
            ws.receive_text()
        assert closed.value.code == 1000
    assert voice_server.got == [320, 640, 960]


def test_the_voice_server_hears_the_app_go(app_client, voice_server):
    with app_client.websocket_connect("/api/talk/listen") as ws:
        assert json.loads(ws.receive_text()) == {"type": "ready"}
        ws.send_bytes(b"\x00" * 320)
        assert json.loads(ws.receive_text())["text"] == "320 bytes"
    assert voice_server.closed.wait(5)  # the app closed first: Odie closed its side to the voice server too


def test_a_voice_server_error_reaches_the_app_with_its_code(app_client, voice_server):
    with app_client.websocket_connect("/api/talk/listen") as ws:
        assert json.loads(ws.receive_text()) == {"type": "ready"}
        ws.send_text(json.dumps({"type": "fail"}))
        assert json.loads(ws.receive_text()) == {"type": "error", "text": "the model failed"}
        with pytest.raises(WebSocketDisconnect) as closed:
            ws.receive_text()
    assert closed.value.code == 1011
    assert closed.value.reason == "the model failed"


def test_the_stream_asks_voiced_for_its_hearing_model(app_client, voice_server):
    with app_client.websocket_connect("/api/talk/listen") as ws:
        assert json.loads(ws.receive_text()) == {"type": "ready"}
    assert voice_server.path == "/v1/audio/stream?model=parakeet"


def test_no_voice_server_closes_with_4503(app_client, monkeypatch, free_port):
    """The route accepts first and then closes with 4503, so the code reaches the Mac (a close before accept is only
    an HTTP 403 there)."""
    monkeypatch.setattr(voice_url, "DEFAULT_URL", f"http://127.0.0.1:{free_port}")  # nothing listens there
    with pytest.raises(WebSocketDisconnect) as closed, app_client.websocket_connect("/api/talk/listen") as ws:
        ws.receive_text()
    assert closed.value.code == 4503
    assert closed.value.reason == voice.SERVER_NOT_HEARING


def test_an_unpaired_browser_is_refused(unpaired_client):
    with pytest.raises(WebSocketDisconnect) as closed, unpaired_client.websocket_connect("/api/talk/listen"):
        pass
    assert closed.value.code == 4401  # DeviceGate: not paired


def test_the_stream_url_is_voiced_s_with_the_hearing_model():
    assert voice.hearing_stream_url("http://127.0.0.1:12000", "parakeet") == \
        "ws://127.0.0.1:12000/v1/audio/stream?model=parakeet"
    assert voice.hearing_stream_url("https://studio.local:12000/v1/", "whisper-small") == \
        "wss://studio.local:12000/v1/audio/stream?model=whisper-small"


def _answers() -> httpx.MockTransport:
    return httpx.MockTransport(lambda request: httpx.Response(200, json={"ok": True}))


def _nothing_answers() -> httpx.MockTransport:
    def refuse(request):
        raise httpx.ConnectError("refused", request=request)
    return httpx.MockTransport(refuse)


async def test_hearing_is_offered_when_the_voice_server_answers(isolated_settings, tmp_path):
    store = Store(tmp_path / "a.db")
    store.init_schema()
    assert await voice.hearing_available(store, transport=_answers())
    assert not await voice.hearing_available(store, transport=_nothing_answers())


async def test_no_hearing_model_means_no_hearing(isolated_settings, tmp_path):
    """A voice server that lists only speaking models can't listen."""
    store = Store(tmp_path / "a.db")
    store.init_schema()
    voice.learn_server_models([voice_url.Model("kokoro", "tts")])
    assert not await voice.hearing_available(store, transport=_answers())


def test_health_says_hearing_to_a_paired_app(app_client, voice_server):
    assert app_client.get("/api/health").json()["hearing"] is True


def test_health_says_no_hearing_when_nothing_answers(app_client, free_port, monkeypatch):
    monkeypatch.setattr(voice_url, "DEFAULT_URL", f"http://127.0.0.1:{free_port}")
    assert app_client.get("/api/health").json()["hearing"] is False


def test_an_unpaired_health_says_nothing_of_hearing(unpaired_client):
    r = unpaired_client.get("/api/health")
    assert r.status_code == 200 and "hearing" not in r.json()
