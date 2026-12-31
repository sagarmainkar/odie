"""Whether Odie is working in a chat right now: said with the history and live, so an app that was away or was reloaded
can show the work going on again (OdieRunner.is_answering)."""
import asyncio
from types import SimpleNamespace
from typing import ClassVar

import httpx
import pytest
from google.adk.models.base_llm import BaseLlm
from google.adk.models.llm_response import LlmResponse
from google.genai import types

from odie import reactions
from odie.store.db import Store

DAY = "2099-01-01"
SESSION = f"chat-{DAY}"


class Slow(BaseLlm):
    """Answers only once `go` is set; a tuple is a tool call."""
    lines: ClassVar[list] = []
    go: ClassVar[asyncio.Event]
    asked: ClassVar[asyncio.Event]

    async def generate_content_async(self, llm_request, stream: bool = False):
        Slow.asked.set()
        await Slow.go.wait()
        line = Slow.lines.pop(0)
        if isinstance(line, Exception):
            raise line
        part = types.Part(text=line)
        if isinstance(line, tuple):
            part = types.Part(function_call=types.FunctionCall(id="c1", name=line[0], args=line[1]))
        yield LlmResponse(content=types.Content(role="model", parts=[part]))


@pytest.fixture
async def app(isolated_settings, tmp_path, monkeypatch):
    from odie.app import runner as runner_mod
    from odie.app.main import create_app
    Slow.lines, Slow.go, Slow.asked = [], asyncio.Event(), asyncio.Event()
    monkeypatch.setattr(runner_mod, "model_for", lambda selection, thinking: Slow(model="slow"))
    monkeypatch.setattr(runner_mod.OdieRunner, "_read_for_promises", lambda self, *args: None)
    store = Store(tmp_path / "assistant.db")
    store.init_schema()
    runner = runner_mod.OdieRunner(store)
    await runner.load_plugins()
    web = create_app(store=store, runner=runner)
    web.state.store, web.state.runner, web.state.bus = store, runner, runner.bus
    live = runner.bus.queue()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=web), base_url="http://t") as client:
        yield SimpleNamespace(runner=runner, store=store, client=client, live=live)
    await runner.close()


async def _run(turn):
    return [e async for e in turn]


async def _working(app) -> tuple[bool, bool]:
    """What the day's chat and the thread itself say."""
    day = (await app.client.get(f"/api/history?date={DAY}&limit=1")).json()
    thread = (await app.client.get(f"/api/threads/{SESSION}/history?limit=1")).json()
    return day["working"], thread["working"]


def _said_live(app) -> list[bool]:
    said = []
    while not app.live.empty():
        event = app.live.get_nowait()
        if event["type"] == "answering":
            assert event["session_id"] == SESSION
            said.append(event["on"])
    return said


async def test_a_turn_says_it_is_working_until_it_ends(app):
    assert await _working(app) == (False, False)
    Slow.lines = ["Booked."]
    turn = asyncio.create_task(_run(app.runner.chat("Book it", session_id=SESSION)))
    await Slow.asked.wait()
    assert await _working(app) == (True, True)
    assert _said_live(app) == [True]
    Slow.go.set()
    await turn
    assert await _working(app) == (False, False)
    assert _said_live(app) == [False]


async def test_a_failed_turn_stops_saying_so(app):
    Slow.lines = [RuntimeError("no model")]
    Slow.go.set()
    events = await _run(app.runner.chat("Book it", session_id=SESSION))
    assert events[-1]["type"] == "error"
    assert await _working(app) == (False, False)
    assert _said_live(app) == [True, False]


async def test_an_emoji_is_not_waited_for(app):
    Slow.lines = ["Your train is confirmed.", "<quiet>"]
    Slow.go.set()
    await _run(app.runner.chat("Train?", session_id=SESSION))
    _said_live(app)
    await _run(app.runner.chat("👍", session_id=SESSION, via=reactions.VIA, on_reply=reactions.OnReply(SESSION, "k", "Your train is confirmed.")))
    assert _said_live(app) == []


async def test_after_new_chat_the_older_part_of_the_day_does_not_count(app):
    Slow.lines = ["Booked."]
    turn = asyncio.create_task(_run(app.runner.chat("Book it", session_id=SESSION)))
    await Slow.asked.wait()
    app.store.set_setting(f"segment:{DAY}", 2)
    assert await _working(app) == (False, True)
    Slow.go.set()
    await turn


async def test_the_work_after_a_tap_says_so_too(app, monkeypatch):
    row = {"id": app.store.create_approval(SESSION, "inv1", "req1", "gmail_send", {}, "Send it", {}, [], "high", call_id="c1")}
    seen = []

    async def resumed(**kw):
        seen.append(await _working(app))
        for nothing in ():
            yield nothing
    monkeypatch.setattr(app.runner.runner, "run_async", resumed)
    await app.runner.resume_approval(row["id"], True)
    assert seen == [(True, True)]
    assert await _working(app) == (False, False)
    assert _said_live(app) == [True, False]
