"""Effort, one level per chat (odie.thinking): kept by Odie and shared by every app, the default following the last
choice, old Think harder values (True/False) read as medium/low; and on a local server the effort never changes (the
level goes as words at the end of the turn instead), so the server's prompt cache survives a change."""
import asyncio

import httpx
import pytest
from google.adk.events import Event
from google.genai import types

from odie.agent.model import (EFFORT_WORDS, THINK_HARDER_WORDS, chat_effort, completion_args, effort_words,
                              runs_on_local_server)
from odie.models import Provider, Selection
from odie.store.db import Store


@pytest.fixture
def store(isolated_settings, tmp_path):
    s = Store(tmp_path / "assistant.db")
    s.init_schema()
    return s


def _sel(provider_id: str, model: str, base: str = "http://127.0.0.1:1234/v1", local: bool = False) -> Selection:
    return Selection(Provider(provider_id, provider_id.title(), base, "sk-test", local), model, "chat")


LMSTUDIO = _sel("lmstudio", "gemma-4-26b-a4b-it-qat", local=True)
CUSTOM = _sel("my-local-server", "qwen3.8-27b", base="http://127.0.0.1:8001/v1")  # added by the user: not marked local
OLLAMA_HERE = _sel("ollama", "gemma3:12b", base="http://localhost:11434/v1", local=True)
OLLAMA_CLOUD = _sel("ollama", "deepseek-v4.1-flash:cloud", base="http://localhost:11434/v1", local=True)
OLLAMA_CLOUD_DASH = _sel("ollama", "glm-5.3-flash-cloud", base="http://localhost:11434/v1", local=True)
OPENAI = _sel("openai", "gpt-5.5", base="https://api.openai.com/v1")


# ── which selections keep one effort ──
@pytest.mark.parametrize("selection, expected", [
    (LMSTUDIO, True),
    (CUSTOM, True),
    (OLLAMA_HERE, True),
    (OLLAMA_CLOUD, False),
    (OLLAMA_CLOUD_DASH, False),
    (OPENAI, False),
    (_sel("anthropic", "claude-sonnet-5-5", base="https://api.anthropic.com/v1"), False),
    (_sel("gemini", "gemini-3-pro", base="https://generativelanguage.googleapis.com/v1beta/openai"), False),
    (_sel("openrouter", "some/model", base="https://openrouter.ai/api/v1"), False),
])
def test_runs_on_local_server(selection, expected):
    assert runs_on_local_server(selection) is expected


LEVELS = ("none", "low", "medium", "high", "xhigh", "max")


def test_a_local_selection_gets_one_effort_and_the_level_as_words():
    for sel in (LMSTUDIO, CUSTOM, OLLAMA_HERE):
        built = [completion_args(sel, chat_effort(sel, level)) for level in LEVELS]
        assert all(b == built[0] for b in built)  # the whole request setup is the same: nothing near the start changes
        assert built[0]["reasoning_effort"] == "low"
        assert effort_words(sel, "low") == ""  # the server's own effort: no words
        assert effort_words(sel, "medium") == "\n" + THINK_HARDER_WORDS  # as Think harder always said it
        assert effort_words(sel, "high") == "\n" + EFFORT_WORDS["high"] and "effort for this message is high." in EFFORT_WORDS["high"]
        assert "effort for this message is xhigh." in effort_words(sel, "xhigh")
        assert "effort for this message is max." in effort_words(sel, "max")
        assert effort_words(sel, "none") == "\n[Answer this one directly: reasoning effort for this message is none. No extended reasoning.]"


def test_a_cloud_selection_gets_the_level_as_its_effort_word():
    for sel in (OPENAI, OLLAMA_CLOUD):
        for level in LEVELS:
            assert completion_args(sel, chat_effort(sel, level))["reasoning_effort"] == level
            assert effort_words(sel, level) == ""


# ── the turn itself ──
def _reply(text):
    return Event(author="odie", invocation_id="i", content=types.Content(role="model", parts=[types.Part(text=text)]))


async def _turns(store, monkeypatch, selection, turns):
    """Run each (text, thinking) turn through a real OdieRunner; what each sent and the effort its model had."""
    from odie import brains
    from odie.app import runner as R
    monkeypatch.setattr(brains, "resolve_selection", lambda st, slot: selection)
    r = R.OdieRunner(store)
    seen = []

    async def fake_run(**kw):
        model = r.agent.canonical_model  # the turn's own model (odie.agent.agent.ChatAgent)
        seen.append({"text": kw["new_message"].parts[0].text, "effort": model._additional_args["reasoning_effort"],
                     "model": model})
        yield _reply("Done.")
    r.runner.run_async = fake_run
    for text, thinking in turns:
        [e async for e in r.chat(text, thinking=thinking, session_id="chat-2026-10-28")]
    await r.close()
    return seen


async def test_a_local_model_keeps_its_effort_and_model_and_gets_the_words_at_the_end(store, monkeypatch):
    from odie.app.runner import strip_trailer
    seen = await _turns(store, monkeypatch, CUSTOM, [("What can you do?", True), ("Make an audio drama", False),
                                                     ("Make it longer", True)])
    assert [s["effort"] for s in seen] == ["low", "low", "low"]
    assert seen[0]["model"] is seen[1]["model"] is seen[2]["model"]  # no swap: the flip doesn't rebuild the model
    first, second, third = (s["text"] for s in seen)
    assert first.endswith(THINK_HARDER_WORDS) and first.count(THINK_HARDER_WORDS) == 1
    assert first.index("[context: ") < first.index(THINK_HARDER_WORDS)  # after everything the cache holds
    assert THINK_HARDER_WORDS not in second
    assert third.endswith(THINK_HARDER_WORDS) and third.startswith("Make it longer")
    assert strip_trailer(first) == "What can you do?"  # the chat's history shows only the user's words


async def test_a_cloud_model_gets_its_effort_and_no_words(store, monkeypatch):
    seen = await _turns(store, monkeypatch, OPENAI, [("What can you do?", True), ("Make an audio drama", False),
                                                     ("Plan it all", "max"), ("Just say yes", "none")])
    assert [s["effort"] for s in seen] == ["medium", "low", "max", "none"]
    assert seen[2]["model"] is not seen[0]["model"]  # one model object per effort word
    assert all("reasoning effort for this message" not in s["text"] for s in seen)


async def test_a_local_model_gets_the_level_as_words_at_the_end(store, monkeypatch):
    seen = await _turns(store, monkeypatch, LMSTUDIO, [("Plan it all", "xhigh"), ("Just say yes", "none")])
    assert [s["effort"] for s in seen] == ["low", "low"]
    assert seen[0]["text"].endswith(EFFORT_WORDS["xhigh"])
    assert seen[1]["text"].endswith(EFFORT_WORDS["none"])


async def test_a_turn_without_thinking_uses_the_chats_own(store, monkeypatch):
    from odie import thinking
    thinking.put(store, "chat-2026-10-28", "high")
    seen = await _turns(store, monkeypatch, OPENAI, [("What can you do?", None)])
    assert seen[0]["effort"] == "high"
    thinking.put(store, "chat-2026-10-28", "low")
    seen = await _turns(store, monkeypatch, LMSTUDIO, [("And now?", None)])
    assert THINK_HARDER_WORDS not in seen[0]["text"]


# ── the setting ──
def test_each_chat_has_its_own_and_the_default_follows_the_last_change(store):
    from odie import thinking
    assert thinking.get(store, "chat-2026-10-28") == "low"  # nothing chosen yet: low, as every turn was
    thinking.put(store, "chat-2026-10-28", "xhigh")
    assert thinking.get(store, "chat-2026-10-28") == "xhigh"
    assert thinking.get(store, "chat-2026-10-28-2") == "xhigh"  # a new chat starts with the last choice
    thinking.put(store, "chat-2026-10-27", "none")  # an older chat set to none: that's the default now
    assert thinking.get(store, "chat-2026-10-28") == "xhigh"  # set chats keep their own
    assert thinking.get(store, "chat-2026-10-29") == "none"


def test_a_chat_keeps_the_default_it_started_with(store):
    from odie import thinking
    thinking.put(store, "chat-2026-10-27", "high")
    assert thinking.settle(store, "chat-2026-10-28") == "high"  # its first turn: the default, now its own
    thinking.put(store, "chat-2026-10-26", "low")
    assert thinking.get(store, "chat-2026-10-28") == "high"  # another chat's change doesn't change it halfway
    assert thinking.default(store) == "low"


def test_only_the_latest_chats_are_kept(store, monkeypatch):
    from odie import thinking
    monkeypatch.setattr(thinking, "KEEP", 3)
    for day in range(1, 6):
        thinking.put(store, f"chat-2026-10-0{day}", day % 2 == 1)
    kept = store.get_setting(thinking.KEY)["chats"]
    assert list(kept) == ["chat-2026-10-03", "chat-2026-10-04", "chat-2026-10-05"]
    thinking.put(store, "chat-2026-10-03", False)  # changed again: now the newest
    assert list(store.get_setting(thinking.KEY)["chats"])[-1] == "chat-2026-10-03"


# ── the routes and the live event ──
class TurnRecorder:
    """A runner for the routes: what each turn was asked with, and today's chat as the current session."""

    def __init__(self):
        self.asked = []

    def current_session_id(self, date):
        return f"chat-{date}"

    async def chat(self, text, thinking=None, session_id=None, images=None):
        self.asked.append({"text": text, "thinking": thinking, "session_id": session_id})
        yield {"type": "done", "text": "ok"}

    async def history(self, date, limit=None, before=None):
        return {"items": [], "total": 0, "start": 0}

    async def post_message(self, text, session_id=None, media=None, kind="system"):
        pass

    async def close(self):
        pass

    plugins = {"skills": [], "servers": []}

    async def load_plugins(self):
        return self.plugins


async def _app(store):
    from odie.app.main import create_app
    runner = TurnRecorder()
    app = create_app(runner=runner, store=store)
    return app, runner, httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t")


async def test_get_and_put_and_every_open_app_hears_of_it(store):
    app, _, c = await _app(store)
    async with c, app.router.lifespan_context(app):
        got = (await c.get("/api/chat/thinking")).json()
        assert got["level"] == "low" and got["on"] is False and got["session_id"].startswith("chat-")  # today's current chat
        live = app.state.bus.queue()
        try:
            r = await c.put("/api/chat/thinking", json={"session_id": "chat-2026-10-28", "level": "xhigh"})
            assert r.json() == {"session_id": "chat-2026-10-28", "level": "xhigh", "on": True}
            event = await asyncio.wait_for(live.get(), 2)
            assert event == {"type": "thinking", "session_id": "chat-2026-10-28", "level": "xhigh", "on": True}
        finally:
            app.state.bus.release(live)
        assert (await c.get("/api/chat/thinking", params={"session_id": "chat-2026-10-28"})).json()["level"] == "xhigh"
        assert (await c.get("/api/chat/thinking", params={"session_id": "chat-2026-10-29"})).json()["level"] == "xhigh"  # the default
        r = await c.put("/api/chat/thinking", json={"level": "none"})  # no session: today's
        assert r.json() == {"session_id": got["session_id"], "level": "none", "on": False}
        assert (await c.get("/api/chat/thinking", params={"session_id": "not a chat"})).status_code == 422
        assert (await c.put("/api/chat/thinking", json={"session_id": "../x", "level": "high"})).status_code == 422
        assert (await c.put("/api/chat/thinking", json={"session_id": "chat-2026-10-28"})).status_code == 422  # a level is needed
        assert (await c.put("/api/chat/thinking", json={"level": "ultra"})).status_code == 422


async def test_the_old_switch_still_works(store):
    """The Mac app sends {"on"} and reads "on": on is medium, off is low, and "on" says more than low."""
    app, _, c = await _app(store)
    async with c, app.router.lifespan_context(app):
        r = await c.put("/api/chat/thinking", json={"session_id": "chat-2026-10-28", "on": True})
        assert r.json() == {"session_id": "chat-2026-10-28", "level": "medium", "on": True}
        r = await c.put("/api/chat/thinking", json={"session_id": "chat-2026-10-28", "on": False})
        assert r.json() == {"session_id": "chat-2026-10-28", "level": "low", "on": False}
        await c.put("/api/chat/thinking", json={"session_id": "chat-2026-10-28", "level": "max"})
        assert (await c.get("/api/chat/thinking", params={"session_id": "chat-2026-10-28"})).json()["on"] is True


async def test_a_chat_turn_without_thinking_leaves_it_to_the_chat_and_with_it_saves_it(store):
    from odie import thinking
    app, runner, c = await _app(store)
    async with c, app.router.lifespan_context(app):
        await c.post("/api/chat", json={"text": "hi", "session_id": "chat-2026-10-28"})
        assert runner.asked[-1]["thinking"] is None  # the runner uses the chat's own (the Mac app sends none)
        assert thinking.get(store, "chat-2026-10-28") == "low"
        live = app.state.bus.queue()
        try:
            await c.post("/api/chat", json={"text": "hi again", "session_id": "chat-2026-10-28", "thinking": True})  # an older web app
            assert runner.asked[-1]["thinking"] is True
            assert thinking.get(store, "chat-2026-10-28") == "medium" and thinking.default(store) == "medium"
            event = await asyncio.wait_for(live.get(), 2)
            assert event == {"type": "thinking", "session_id": "chat-2026-10-28", "level": "medium", "on": True}
        finally:
            app.state.bus.release(live)


# ── reading what was saved before there were levels ──
def test_old_saved_switches_read_as_levels(store):
    from odie import thinking
    store.set_setting(thinking.KEY, {"default": True, "chats": {"chat-2026-10-27": False, "chat-2026-10-28": True}})
    assert thinking.get(store, "chat-2026-10-27") == "low"
    assert thinking.get(store, "chat-2026-10-28") == "medium"
    assert thinking.default(store) == "medium"
    thinking.put(store, "chat-2026-10-29", "max")  # a new save writes words, and keeps the old chats readable
    assert store.get_setting(thinking.KEY) == {"default": "max", "chats": {"chat-2026-10-27": "low", "chat-2026-10-28": "medium",
                                                                           "chat-2026-10-29": "max"}}


@pytest.mark.parametrize("saved, level", [(True, "medium"), (False, "low"), ("high", "high"), ("none", "none"),
                                          (None, "low"), ("ultra", "low"), (3, "low")])
def test_level_of(saved, level):
    from odie.thinking import level_of
    assert level_of(saved) == level


@pytest.mark.parametrize("level, on", [("none", False), ("low", False), ("medium", True), ("high", True),
                                       ("xhigh", True), ("max", True)])
def test_is_on(level, on):
    from odie.thinking import is_on
    assert is_on(level) is on
