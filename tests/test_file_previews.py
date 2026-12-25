"""Made files shown inside Odie: a web page runs in a locked box (odie.app.page_view), and a sound's player gets its
length and loudness bars (odie.media.sound_shape)."""
import io
import math
import struct
import wave

import httpx
import pytest

from odie import media
from odie.app import page_view
from odie.store.db import Store


@pytest.fixture
def store(isolated_settings, tmp_path):
    s = Store(tmp_path / "assistant.db")
    s.init_schema()
    return s


async def ask(store, address, method="GET"):
    from odie.app.main import create_app
    from tests.test_api import FakeRunner
    app = create_app(runner=FakeRunner(), store=store)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c, app.router.lifespan_context(app):
        return await c.request(method, address)


def save_page(name="Goa weekend.html", body=b"<!doctype html><title>Goa</title><p>Hi"):
    return media.save(body, "file", "html", "text/html", name, {"filename": name})["id"]


def rules(response) -> dict[str, str]:
    """The policy as {"img-src": "data: blob:", ...}."""
    pairs = [rule.strip().partition(" ") for rule in response.headers["content-security-policy"].split(";")]
    return {name: value for name, _, value in pairs}


def tone(seconds: float) -> bytes:
    """A WAV that is silent in its first half and loud in its second."""
    rate, out = 8000, io.BytesIO()
    count = int(rate * seconds)
    loud = [int(20000 * math.sin(i / 3)) if i > count / 2 else 0 for i in range(count)]
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(struct.pack(f"<{count}h", *loud))
    return out.getvalue()


def test_which_files_are_pages():
    assert page_view.is_page("Goa weekend.html") and page_view.is_page("old.HTM")
    assert not page_view.is_page("notes.md") and not page_view.is_page("html") and not page_view.is_page("page.html.pdf")


def test_the_helper_goes_after_the_doctype():
    assert page_view.prepared(b"<!DOCTYPE html>\n<p>Hi", False).startswith(b"<!DOCTYPE html><script>")
    assert page_view.prepared(b"\xef\xbb\xbf <!doctype html><p>Hi", False).startswith(b"\xef\xbb\xbf <!doctype html><script>")
    assert page_view.prepared(b"<p>Hi", True).startswith(b"<script>") and page_view.prepared(b"<p>Hi", True).endswith(b"<p>Hi")


async def test_a_page_is_shown_in_a_locked_box(store):
    r = await ask(store, f"/api/media/{save_page()}/page")
    assert r.status_code == 200 and r.headers["content-type"] == "text/html; charset=utf-8" and "content-disposition" not in r.headers
    policy = rules(r)
    assert policy["sandbox"] == "allow-scripts allow-forms"  # never allow-same-origin: the page would be Odie's own
    assert policy["default-src"] == "'none'" and policy["connect-src"] == "'none'" and policy["form-action"] == "'none'"
    assert policy["frame-ancestors"] == "'self'"
    assert "https:" not in r.headers["content-security-policy"] and "http:" not in r.headers["content-security-policy"]
    assert b"<p>Hi" in r.content and b"RTCPeerConnection" in r.content


async def test_load_from_the_web_takes_a_pass_and_keeps_the_box(store):
    mid, other = save_page(), save_page("other.html")
    for guess in ("1", "true", "nonsense", page_view.web_pass(other)):  # the page can send itself to any of these
        assert "https:" not in (await ask(store, f"/api/media/{mid}/page?web={guess}")).headers["content-security-policy"]
    policy = rules(await ask(store, f"/api/media/{mid}/page?web={page_view.web_pass(mid)}"))
    assert "https:" in policy["img-src"] and "https:" in policy["script-src"]
    assert policy["sandbox"] == "allow-scripts allow-forms" and policy["form-action"] == "'none'"


async def test_a_pass_is_asked_for_with_a_post_and_ends(store, monkeypatch):
    mid = save_page()
    assert (await ask(store, f"/api/media/{mid}/page/web")).status_code in (404, 405)
    key = (await ask(store, f"/api/media/{mid}/page/web", "POST")).json()["pass"]
    assert page_view.may_load_from_web(mid, key)
    now = page_view.time.monotonic()
    monkeypatch.setattr(page_view.time, "monotonic", lambda: now + page_view.PASS_SECONDS + 1)
    assert not page_view.may_load_from_web(mid, key)


def test_a_closed_page_has_no_frames_links_or_calls():
    written = b'<!doctype html><link rel="preconnect" href="https://example.com"><IFRAME srcdoc="x"></iframe><p>framework'
    closed = page_view.prepared(written, from_web=False)
    assert closed.endswith(b'<x-link rel="preconnect" href="https://example.com"><x-IFRAME srcdoc="x"></x-iframe><p>framework')
    assert b"RTCPeerConnection" in closed and "trusted-types default" in page_view.policy(from_web=False)
    opened = page_view.prepared(written, from_web=True)
    assert opened.endswith(written.removeprefix(b"<!doctype html>")) and b"RTCPeerConnection" not in opened
    assert "trusted-types" not in page_view.policy(from_web=True)


async def test_only_web_pages_have_a_page(store):
    notes = media.save(b"# Hi", "file", "md", "text/markdown", "notes.md", {"filename": "notes.md"})["id"]
    drawing = media.save(b"<svg/>", "picture", "svg", "image/svg+xml", "a.html", {"filename": "a.html"})["id"]
    for mid in (notes, drawing, "0" * 16, "nonsense"):
        assert (await ask(store, f"/api/media/{mid}/page")).status_code == 404


async def test_the_plain_address_still_only_downloads(store):
    r = await ask(store, f"/api/media/{save_page()}")
    assert r.headers["content-disposition"].startswith("attachment") and r.headers["content-security-policy"] == "sandbox"


async def test_a_sounds_shape_is_worked_out_once(store, monkeypatch):
    mid = media.save(tone(2.0), "audio", "wav", "audio/wav", "tone.wav", {"filename": "tone.wav"})["id"]
    shape = (await ask(store, f"/api/media/{mid}/shape")).json()
    assert shape["duration"] == 2.0 and len(shape["peaks"]) == media.SHAPE_BARS
    assert max(shape["peaks"][:15]) < 0.05 and min(shape["peaks"][-15:]) > 0.8

    async def never(path):
        raise AssertionError("read again")
    monkeypatch.setattr(media, "_plain_samples", never)
    assert await media.sound_shape(mid) == shape


async def test_a_sound_that_cant_be_read_has_no_bars(store):
    mid = media.save(b"not a sound", "audio", "mp3", "audio/mpeg", "x.mp3", {"filename": "x.mp3"})["id"]
    assert (await ask(store, f"/api/media/{mid}/shape")).json() == {"duration": 0.0, "peaks": []}
    assert "peaks" not in media.get(mid)[1]
    assert (await ask(store, f"/api/media/{save_page()}/shape")).status_code == 404
