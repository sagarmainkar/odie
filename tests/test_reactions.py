"""Emoji reactions both ways (odie.reactions): the user's emoji on a reply, read as a turn of its own or mentioned with
the next message; and Odie's emoji on the user's message, written as a mark the app never shows as words."""
from types import SimpleNamespace
from typing import ClassVar

import httpx
import pytest
from google.adk.models.base_llm import BaseLlm
from google.adk.models.llm_response import LlmResponse
from google.genai import types

from odie import reactions
from odie.store.db import Store

SESSION = "chat-2099-01-01"
ASKS = "The plumber hasn't rung. Shall I remind you at 6?"
TELLS = "Your train is confirmed."


# --- the pure parts ---------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("text, yes", [("👍", True), ("❤️", True), ("👍🏽", True), ("👨‍👩‍👧", True), ("⏰", True), ("", False),
                                       ("ok", False), ("👍 send it", False), ("7", False), ("👍" * 20, False), ("\n", False)])
def test_only_emoji_come_in(text, yes):
    assert reactions.is_emoji(text) is yes


@pytest.mark.parametrize("emoji, reply, asks", [("❤️", TELLS, False), ("😂", TELLS, False), ("👏🏽", TELLS, False),
                                                ("❤️", ASKS, True), ("👍", TELLS, True), ("👎", TELLS, True), ("🤔", TELLS, True)])
def test_plain_warmth_on_a_plain_reply_needs_no_turn(emoji, reply, asks):
    assert reactions.needs_a_turn(emoji, reply) is asks


@pytest.mark.parametrize("written, shown, emoji", [
    ("<react:❤️>", "", "❤️"), ("<react:🎉> Well done!", "Well done!", "🎉"), ("<react:🎉>\nWell done!", "Well done!", "🎉"),
    ("Sure. <react:👍> Done.", "Sure. Done.", "👍"), ("Done. <react:👍>", "Done.", "👍"), ("<quiet>", "", ""),
    ("<tone:warm><react:❤️>", "", "❤️"), ("<react:send it>", "", ""), ("a < b and <b>c</b>", "a < b and <b>c</b>", ""),
    ("Plain.", "Plain.", "")])
def test_marks_never_show_and_their_emoji_is_found(written, shown, emoji):
    assert reactions.without_marks(written) == shown
    assert reactions.emoji_in(written) == emoji


def test_a_mark_cut_anywhere_never_flashes_while_streaming():
    whole = "<react:❤️> Glad it helped, 3 < 5."
    for cut in range(len(whole)):
        for second in range(cut, len(whole)):
            marks = reactions.StreamedMarks()
            shown = [marks.feed(whole[:cut]), marks.feed(whole[cut:second]), marks.feed(whole[second:])]
            assert "react" not in "".join(shown) and "❤" not in "".join(shown), (cut, second, shown)
            assert "".join(shown).strip() == "Glad it helped, 3 < 5."


def test_a_long_reply_is_quoted_with_its_end():
    words = reactions.quoted("Start. " + "filler " * 400 + "```odie-blocks\n[1]\n``` Shall I book it?")
    assert words.startswith("Start.") and words.endswith("Shall I book it?") and len(words) < 760 and "[1]" not in words


def test_a_reaction_is_read_once_and_a_new_emoji_is_unread_again(tmp_path):
    store = Store(tmp_path / "a.db")
    store.init_schema()
    reactions.save(store, SESSION, "k1", "👍")
    assert not reactions.take(store, SESSION, "k1", "👎")  # changed since it was sent
    assert reactions.take(store, SESSION, "k1", "👍")
    assert not reactions.take(store, SESSION, "k1", "👍")  # a second device, or a retry
    reactions.save(store, SESSION, "k1", "👎")
    assert reactions.on_replies(store, SESSION) == {"k1": "👎"}
    assert reactions.take(store, SESSION, "k1", "👎")
    reactions.save(store, SESSION, "k1", "")
    assert reactions.on_replies(store, SESSION) == {}


def test_a_thumbs_up_never_uses_a_shell_pass(tmp_path):
    from odie import approvals_mode
    from odie.agent import shell_grant, turn
    store = Store(tmp_path / "a.db")
    store.init_schema()
    needs_tap = shell_grant.make_check(store)
    ctx = SimpleNamespace(session=SimpleNamespace(id=SESSION), function_call_id="c1")
    from datetime import datetime
    shell_grant.grant(SESSION, datetime.now())
    shell_grant.grant_kind(SESSION, "deletes or stops something", datetime.now())
    try:
        for mode, command in ((approvals_mode.CAREFUL, "ls ~/Downloads"), (approvals_mode.SMART, "rm ~/old.txt")):
            approvals_mode.set_mode(store, mode)
            assert needs_tap(command, tool_context=ctx) is False  # typed: the pass counts
            token = turn.SENT_VIA.set(reactions.VIA)
            assert needs_tap(command, tool_context=ctx) is True   # an emoji: the card
            turn.SENT_VIA.reset(token)
    finally:
        shell_grant.forget_all()


# --- through the real runner, with a scripted model ---------------------------------------------------------------------

class Scripted(BaseLlm):
    """Says the next line of `lines` for each request; a tuple is a tool call."""
    lines: ClassVar[list] = []
    seen: ClassVar[list[str]] = []

    async def generate_content_async(self, llm_request, stream: bool = False):
        texts = ["".join(p.text or "" for p in c.parts or []) for c in llm_request.contents or [] if c.role == "user"]
        Scripted.seen.append([t for t in texts if t][-1])
        line = Scripted.lines.pop(0)
        if isinstance(line, tuple):
            part = types.Part(function_call=types.FunctionCall(id=f"c{len(Scripted.seen)}", name=line[0], args=line[1]))
        else:
            part = types.Part(text=line)
        yield LlmResponse(content=types.Content(role="model", parts=[part]))


@pytest.fixture
async def app(isolated_settings, tmp_path, monkeypatch):
    """A runner on the scripted model and an HTTP client on the real routes, over one temporary database."""
    from odie.app import runner as runner_mod
    from odie.app.main import create_app
    Scripted.lines, Scripted.seen = [], []
    monkeypatch.setattr(runner_mod, "model_for", lambda selection, thinking: Scripted(model="scripted"))
    monkeypatch.setattr(runner_mod.OdieRunner, "_read_for_promises", lambda self, *args: None)
    store = Store(tmp_path / "assistant.db")
    store.init_schema()
    runner = runner_mod.OdieRunner(store)
    await runner.load_plugins()
    web = create_app(store=store, runner=runner)
    web.state.store, web.state.runner, web.state.bus = store, runner, runner.bus
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=web), base_url="http://t") as client:
        yield SimpleNamespace(runner=runner, store=store, client=client)
    await runner.close()


async def _say(app, text, *lines, **kw):
    Scripted.lines = list(lines)
    kw.setdefault("reacts", True)
    events = [e async for e in app.runner.chat(text, session_id=SESSION, **kw)]
    assert not [e for e in events if e["type"] == "error"], events
    assert not Scripted.lines
    return events


async def _history(app):
    return (await app.runner.session_history(SESSION))["items"]


async def _put(app, key, emoji):
    return await app.client.put("/api/reactions", json={"session_id": SESSION, "message_key": key, "emoji": emoji})


async def _react(app, key, emoji, *lines):
    """What the app does: saves the emoji, then sends it as a turn."""
    Scripted.lines = list(lines)
    r = await app.client.post("/api/chat", json={"text": emoji, "via": "reaction", "session_id": SESSION, "on_key": key, "reacts": True})
    assert r.status_code == 200
    return r.text


async def test_a_thumbs_up_on_an_offer_is_acted_on_and_never_shown_as_a_message(app):
    await _say(app, "Any news?", ASKS)
    key = (await _history(app))[-1]["key"]
    assert (await _put(app, key, "👍")).json() == {"emoji": "👍", "asks": True}
    await _react(app, key, "👍", ("task_add", {"title": "Ring the plumber", "kind": "reminder", "due": "2099-01-01T18:00"}),
                 "Done, 6 it is.")
    asked = Scripted.seen[1]
    assert f'The user put 👍 on your reply: "{ASKS}"' in asked and "[context: now" in asked and "<quiet>" in asked
    assert app.store.one("select title from tasks")["title"] == "Ring the plumber"
    items = await _history(app)
    assert [(i["role"], i["text"]) for i in items] == [("user", "Any news?"), ("odie", ASKS), ("odie", "Done, 6 it is.")]
    assert items[1]["reaction"] == "👍" and "reaction" not in items[2]
    from odie import threads
    assert all("reaction" not in t["title"] for t in threads.list_threads(app.store))
    before = len(Scripted.seen)
    assert '"done"' in await _react(app, key, "👍")  # sent again: no model, nothing done twice
    assert len(Scripted.seen) == before


async def test_a_quiet_answer_leaves_no_message(app):
    await _say(app, "Train?", TELLS)
    key = (await _history(app))[-1]["key"]
    await _put(app, key, "👍")
    stream = await _react(app, key, "👍", "<quiet>")
    assert "quiet" not in stream
    assert [i["text"] for i in await _history(app)] == ["Train?", TELLS]


async def test_warmth_runs_no_model_and_is_mentioned_once_with_the_next_message(app):
    await _say(app, "Train?", TELLS)
    key = (await _history(app))[-1]["key"]
    assert (await _put(app, key, "❤️")).json()["asks"] is False
    assert len(Scripted.seen) == 1
    await _say(app, "And the hotel?", "Booked.")
    assert f'[the user reacted ❤️ to your reply "{TELLS}"]' in Scripted.seen[1]
    await _say(app, "Good", "Yes.")
    assert "reacted" not in Scripted.seen[2]
    assert [i["text"] for i in await _history(app) if i["role"] == "user"] == ["Train?", "And the hotel?", "Good"]


async def test_odies_emoji_goes_on_the_users_message(app):
    events = await _say(app, "Perfect, thank you!", "<react:❤️>")
    assert {"type": "react", "emoji": "❤️", "session_id": SESSION} in events
    assert events[-1]["text"] == ""
    assert not [e for e in events if e["type"] in ("token", "text") and e["text"]]
    items = await _history(app)
    assert [(i["role"], i["text"], i.get("reaction")) for i in items] == [("user", "Perfect, thank you!", "❤️")]
    await _say(app, "I passed!", "<react:🎉> Well done!")
    assert [(i["text"], i.get("reaction")) for i in (await _history(app))[1:]] == [("I passed!", "🎉"), ("Well done!", None)]


async def test_an_app_that_cannot_draw_it_gets_the_emoji_as_text(app):
    events = await _say(app, "Thanks", "<react:❤️>", reacts=False)
    assert events[-1]["text"] == "❤️" and not [e for e in events if e["type"] == "react"]


async def test_an_emoji_in_answer_to_a_reaction_goes_nowhere_else(app):
    await _say(app, "Train?", TELLS)
    key = (await _history(app))[-1]["key"]
    await _put(app, key, "👍")
    assert '"react"' not in await _react(app, key, "👍", "<react:🙌>")
    assert [(i["text"], i.get("reaction")) for i in await _history(app)] == [("Train?", None), (TELLS, "👍")]


async def test_the_route_refuses_words_and_replies_that_are_not_there(app):
    await _say(app, "Train?", TELLS)
    key = (await _history(app))[-1]["key"]
    assert (await _put(app, key, "do it")).status_code == 422
    assert (await _put(app, "nosuchreply", "👍")).status_code == 404
    assert (await _put(app, key, "👍")).status_code == 200
    assert (await _put(app, key, "")).json() == {"emoji": "", "asks": False}
    assert "reaction" not in (await _history(app))[-1]


async def test_a_posted_reminder_says_its_key_live_so_it_can_be_reacted_to(app):
    heard = []
    real = app.runner.bus.publish

    async def listen(event):
        heard.append(event)
        await real(event)
    app.runner.bus.publish = listen
    ev = await app.runner.post_message("Time to ring the bank.", session_id=SESSION, kind="reminder")
    assert heard[0]["key"] == ev.id == (await _history(app))[-1]["key"]
