"""What is going on in the background, for the app's small faces (odie.running): one list of Workers and makers in one
shape, tool names only (never a tool's arguments), a live "running" event at every change for the owner only, and
GET /api/running for the picked personality."""
from __future__ import annotations

import asyncio

import httpx
import pytest

from odie import personalities, running
from odie.agent.tools.files import workspace
from odie.app.events import EventBus
from odie.making import jobs as making
from odie.store.db import Store
from odie.workers import router
from odie.workers import store as jobs
from tests.test_making_jobs import Chat as MakerChat
from tests.test_making_jobs import Notes, wait_until_idle
from tests.test_workers import Chat


@pytest.fixture
def store(isolated_settings, tmp_path, monkeypatch):
    from odie import config
    assert str(config.settings.data_dir).startswith(str(tmp_path))  # never a real home
    s = Store(tmp_path / "a.db")
    s.init_schema()
    router.setup(s, Chat())
    monkeypatch.setattr(making, "_going", {})
    monkeypatch.setitem(making.hooks, "store", s)
    yield s
    running.listen_on(None)


@pytest.fixture
def heard():
    """Every live event the bus carries from now on."""
    bus = EventBus()
    q = bus.queue()
    running.listen_on(bus)
    events = []

    def drain():
        while not q.empty():
            events.append(q.get_nowait())
        return events
    return drain


def a_worker(store, tmp_path, title="Tides", pid="", session="chat-2026-12-13"):
    folder = tmp_path / title
    folder.mkdir()
    return jobs.create(store, "task", title, "Find the tide times.", session, folder, 60, personality=pid)


# ── Workers ──

def test_a_worker_is_listed_with_its_tool_names_and_no_arguments(store, tmp_path):
    job = a_worker(store, tmp_path)
    assert running.of_owner(store, "") == [{
        "id": job.id, "kind": "worker", "title": "Tides", "state": "waiting", "doing": "", "doing_tool": "",
        "started_at": jobs.get(store, job.id)["created_at"], "steps": [], "can_stop": True}]
    jobs.started(store, job)
    for tool in ("web_search", "fetch_page", "run_shell", "write_file", "web_search", "read_file"):
        jobs.record_action(store, job.id, tool, {"query": "secret subject from Asha"}, result_chars=40)
    got = running.of_owner(store, "")[0]
    assert got["state"] == "working" and got["doing_tool"] == "read_file"
    assert got["steps"] == [{"tool": t} for t in ("fetch_page", "run_shell", "write_file", "web_search", "read_file")]
    assert "secret" not in repr(got)
    jobs.ended(store, job.id, "done", outcome="ready", report="Low tide at 4.")
    assert running.of_owner(store, "") == []


def test_each_owner_sees_only_their_own_workers(store, tmp_path):
    mira = personalities.create(store, "Mira")
    a_worker(store, tmp_path, "Mine")
    a_worker(store, tmp_path, "Hers", pid=mira.id)
    assert [j["title"] for j in running.of_owner(store, "")] == ["Mine"]
    assert [j["title"] for j in running.of_owner(store, mira.id)] == ["Hers"]


@pytest.mark.parametrize("status, state", [("queued", "waiting"), ("running", "working")])
def test_worker_state(status, state):
    assert running.worker_state(status) == state


def test_a_worker_tells_the_faces_when_it_starts_steps_and_ends(store, tmp_path, heard):
    mira = personalities.create(store, "Mira")
    job = a_worker(store, tmp_path, pid=mira.id)
    jobs.started(store, job)
    jobs.record_action(store, job.id, "web_search", {"query": "tides"})
    jobs.ended(store, job.id, "stopped", error="stopped by you")
    assert heard() == [{"type": "running", "owner": mira.id}] * 4  # queued, started, a step, ended


def test_a_worker_that_finishes_or_fails_says_so_and_one_stopped_does_not(store, tmp_path, heard):
    done = a_worker(store, tmp_path, "Done")
    failed = a_worker(store, tmp_path, "Failed")
    stopped = a_worker(store, tmp_path, "Stopped")
    heard()
    jobs.ended(store, done.id, "done", outcome="ready", report="Low tide at 4.")
    jobs.ended(store, failed.id, "failed", error="no network")
    jobs.ended(store, stopped.id, "stopped", error="stopped by you")
    assert heard()[-3:] == [{"type": "running", "owner": "", "ended": "done"},
                            {"type": "running", "owner": "", "ended": "failed"},
                            {"type": "running", "owner": ""}]


@pytest.mark.parametrize("status, end", [("done", "done"), ("failed", "failed"), ("stopped", ""), ("running", ""),
                                         ("queued", "")])
def test_ending(status, end):
    assert running.ending(status) == end


# ── makers ──

@pytest.mark.parametrize("status, word, doing", [
    ("queued", "video", "Waiting its turn"), ("writing", "podcast", "Writing the script"),
    ("making", "video", "Making the video"), ("making", "deck", "Making the deck"),
    ("making", "research", "Making the report")])
def test_maker_doing(status, word, doing):
    assert running.maker_doing(status, word) == doing


@pytest.mark.parametrize("status, state", [("queued", "waiting"), ("writing", "working"), ("making", "working")])
def test_maker_state(status, state):
    assert running.maker_state(status) == state


def note_job(slug="tides", session_id="chat-2026-12-13"):
    folder = workspace() / "notes" / slug
    folder.mkdir(parents=True, exist_ok=True)
    return making.Job(kind="note", slug=slug, title="Tides", session_id=session_id, folder=folder, topic="tides",
                      minutes=1, brief="For Asha: the moon first.")


@pytest.fixture
def note_kind(monkeypatch):
    notes = Notes()
    kind = making.Kind(word="note", folder="notes", write=notes.write, make=notes.make)
    monkeypatch.setitem(making.KINDS, "note", kind)
    return notes


def test_a_maker_is_listed_through_its_phases_and_leaves_when_done(store, note_kind, heard):
    job = note_job()
    making.write_job(job, "queued")
    got = running.of_owner(store, "")
    assert got[0]["id"] == "note:tides" and got[0]["kind"] == "maker" and got[0]["state"] == "waiting"
    assert got[0]["doing"] == "Waiting its turn" and got[0]["steps"] == [] and got[0]["can_stop"] is False
    making.write_job(job, "writing")
    making.write_job(job, "making")
    got = running.of_owner(store, "")[0]
    assert got["state"] == "working" and got["doing"] == "Making the note"
    assert got["steps"] == [{"words": "Writing the script"}, {"words": "Making the note"}]
    assert "Asha" not in repr(got)  # the brief never shows
    making.write_job(job, "done")
    assert running.of_owner(store, "") == []
    assert heard() == [{"type": "running", "owner": ""}] * 3 + [{"type": "running", "owner": "", "ended": "done"}]


def test_a_makers_face_is_its_chats_owners(store, note_kind):
    mira = personalities.create(store, "Mira")
    hers = "chat-2026-12-13-2"
    personalities.claim(store, hers, mira.id)
    making.write_job(note_job(session_id=hers), "queued")
    assert running.of_owner(store, "") == []
    assert [j["id"] for j in running.of_owner(store, mira.id)] == ["note:tides"]


async def test_a_maker_run_through_the_real_queue_ends_with_no_face(store, monkeypatch, heard, note_kind):
    monkeypatch.setitem(making.hooks, "runner", MakerChat())
    monkeypatch.setattr(making, "send_to_all", lambda *a, **k: 1)
    monkeypatch.setattr(making, "render_browser", lambda: object())
    monkeypatch.setattr(making, "_queue", None)
    monkeypatch.setattr(making, "_worker", None)
    monkeypatch.setattr(making, "_waiting", 0)
    making.submit(note_job())
    await wait_until_idle()
    await asyncio.sleep(0)
    assert running.of_owner(store, "") == []
    assert len(heard()) == 4  # queued, writing, making, done
    making._worker.cancel()


# ── the route and the stream ──

@pytest.fixture
async def api(store, monkeypatch):
    from odie.app.main import create_app
    from tests.test_api import FakeRunner
    monkeypatch.setenv("ODIE_SCHEDULER", "0")
    app = create_app(runner=FakeRunner(), store=store)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c, \
            app.router.lifespan_context(app):
        router.setup(store, Chat())
        yield app, c


async def test_the_route_lists_the_picked_ones_jobs(store, tmp_path, api):
    _, c = api
    mira = personalities.create(store, "Mira")
    a_worker(store, tmp_path, "Mine")
    a_worker(store, tmp_path, "Hers", pid=mira.id)
    assert [j["title"] for j in (await c.get("/api/running")).json()["running"]] == ["Mine"]
    assert [j["title"] for j in (await c.get(f"/api/running?personality={mira.id}")).json()["running"]] == ["Hers"]


async def test_the_change_goes_on_the_live_stream_for_its_owner_only(store, tmp_path, api):
    app, _ = api
    mira = personalities.create(store, "Mira")
    q = app.state.bus.queue()
    try:
        a_worker(store, tmp_path, "Hers", pid=mira.id)
        event = await asyncio.wait_for(q.get(), 2)
    finally:
        app.state.bus.release(q)
    assert event == {"type": "running", "owner": mira.id}
    assert personalities.stream_view(store, event, mira.id) == {**event, "personality": mira.id}
    assert personalities.stream_view(store, event, "") is None  # Odie's app hears nothing of hers
    assert personalities.stream_view(store, event, None) is None  # nor the Mac app
    everyday = {"type": "running", "owner": ""}
    assert personalities.stream_view(store, everyday, "") == everyday
