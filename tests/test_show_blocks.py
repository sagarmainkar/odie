"""Drawing through show_blocks (13 Dec 2026): the model hands over its blocks, the check refuses a broken board with what
to fix, a good one is saved and the model pastes its tag; the server puts the board back as an ```odie-blocks fence
everywhere reply text leaves it (the stream, the history, the done text the terminal, pushes and Talk read, thread
snippets, a background turn, a posted message). ODIE_DRAW=fence keeps everything as before.

The chat runs through the real OdieRunner, ADK and session store, with a small scripted model that pastes whatever tag
show_blocks gave it (tests.test_append_only's Scripted can't: the id is new every time)."""
from __future__ import annotations

import json
import logging
import re
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from google.adk.models.base_llm import BaseLlm
from google.adk.models.llm_response import LlmResponse
from google.genai import types

from odie import blocks
from odie.agent.tools.blocks import DRAWN, NOT_DRAWN, make_block_tools, refused_kinds, show_text
from odie.blocks import boards
from odie.store.db import Store

SESSION = "chat-2099-01-01"
NOW = datetime(2026, 12, 13, 8, 0, tzinfo=ZoneInfo("Asia/Kolkata"))
CALLOUT = {"type": "callout", "tone": "tip", "text": "Carry cash at the shrine."}
BAD_TABS = {"type": "tabs", "tabs": [{"type": "kpis", "items": [{"label": "Rent", "value": 45000}]},
                                     {"type": "text", "text": "Save first."}]}


@pytest.fixture
def store(tmp_path) -> Store:
    s = Store(tmp_path / "assistant.db")
    s.init_schema()
    return s


@pytest.fixture(autouse=True)
def tool_drawing(monkeypatch):
    monkeypatch.setattr(blocks, "DRAW", "tool")


# --- the switch ---

def test_the_tool_is_the_default_way_to_draw(monkeypatch):
    monkeypatch.delenv("ODIE_DRAW", raising=False)
    assert blocks.draw_from_env() == "tool"
    monkeypatch.setenv("ODIE_DRAW", " Fence ")
    assert blocks.draw_from_env() == "fence"
    monkeypatch.setenv("ODIE_DRAW", "sketch")
    assert blocks.draw_from_env() == "tool"


def test_the_menu_says_to_draw_with_show_blocks_and_stays_the_same(monkeypatch):
    text = blocks.menu()
    assert text.startswith(blocks.VISUALS_HEADING_TOOL + "\n" + blocks.HOW_TOOL + "\n")
    assert "call show_blocks once" in text and '::blocks{id="..."}' in text and '"Not drawn"' in text
    assert text == blocks.menu()  # the same on every request: the prompt stays byte-identical
    assert len(text) / 4 <= 1200
    monkeypatch.setattr(blocks, "DRAW", "fence")
    fence = blocks.menu()
    assert fence.startswith(blocks.VISUALS_HEADING + "\n") and "show_blocks" not in fence
    assert text.split("\n", 2)[2] == fence.split("\n", 2)[2]  # only the heading and the How line differ


def test_the_full_guide_says_how_to_call_it(monkeypatch):
    monkeypatch.setattr(blocks, "GUIDE", "full")
    text = blocks.visuals_prompt()
    assert text.startswith(blocks.VISUALS_HEADING_TOOL) and blocks.HOW_TOOL_FULL in text
    monkeypatch.setattr(blocks, "DRAW", "fence")
    assert "show_blocks" not in blocks.visuals_prompt()


def test_specs_nudge_and_promise_point_at_the_tool(monkeypatch):
    from odie.agent import visual_nudge
    from odie.agent.tools.blocks import NEXT, NEXT_TOOL, guide_text
    from odie.app import runner
    assert blocks.spec("callout").startswith('callout: write {"type": "callout", ...} in the show_blocks list.')
    assert guide_text(["callout"]).endswith(NEXT_TOOL)
    assert visual_nudge.nudge_line() == visual_nudge.NUDGE_TOOL and runner.promise_text() == runner.PROMISE_TEXT_TOOL
    monkeypatch.setattr(blocks, "GUIDE", "full")
    assert visual_nudge.nudge_line() == visual_nudge.NUDGE_FULL_TOOL
    assert runner.promise_text() == runner.PROMISE_TEXT_FULL_TOOL
    monkeypatch.setattr(blocks, "DRAW", "fence")
    assert visual_nudge.nudge_line() == visual_nudge.NUDGE_FULL and runner.promise_text() == runner.PROMISE_TEXT_FULL
    monkeypatch.setattr(blocks, "GUIDE", "menu")
    assert guide_text(["callout"]).endswith(NEXT) and "show_blocks" not in blocks.spec("callout")


def _agent_tool_names(store) -> set[str]:
    from odie.agent.agent import build_agent
    return {t.name for t in build_agent(store).tools if hasattr(t, "name")}


def test_the_chat_agent_offers_show_blocks_unless_the_fence_is_asked_for(isolated_settings, store, monkeypatch):
    assert {"block_guide", "show_blocks"} <= _agent_tool_names(store)
    monkeypatch.setattr(blocks, "GUIDE", "full")
    names = _agent_tool_names(store)
    assert "show_blocks" in names and "block_guide" not in names
    monkeypatch.setattr(blocks, "DRAW", "fence")
    assert "show_blocks" not in _agent_tool_names(store)


# --- the tool ---

def test_a_good_board_is_saved_and_its_tag_handed_back(store):
    out = show_text(store, SESSION, [CALLOUT])
    assert out.startswith(DRAWN)
    [board_id] = boards.ids_in(out)
    assert out.endswith(boards.tag_for(board_id))
    assert boards.blocks_of(store, board_id) == [CALLOUT]
    assert store.one("select session_id from boards where id=?", (board_id,))["session_id"] == SESSION


def test_a_broken_board_is_refused_with_what_to_fix_and_how_and_nothing_is_saved(store):
    out = show_text(store, SESSION, [CALLOUT, BAD_TABS])
    assert out.startswith(NOT_DRAWN + "- 1.tabs.0: this is a block, not a tab")
    assert "\n- 1.tabs.1: this is a block" in out
    assert "How to write it:\ntabs: write" in out  # the spec of the block it refused
    assert store.one("select count(*) as n from boards")["n"] == 0


def test_a_refusal_names_the_innermost_block_with_a_type():
    board = [{"type": "row", "children": [{"type": "stat", "label": "Rent"}, CALLOUT]}]
    assert refused_kinds(['0.children.0: a stat needs "value"'], board) == ["stat"]
    assert refused_kinds(['0: unknown type "sundial"'], [{"type": "sundial"}]) == []


def test_a_refusal_lists_twelve_problems_at_most(store):
    board = [{"type": "kpis", "items": [{"label": f"K{n}"} for n in range(4)]}] * 4
    out = show_text(store, SESSION, board)
    assert out.count("\n- ") == 13 and "(4 more; fix these first)" in out


def test_a_list_sent_as_text_is_read(store):
    assert show_text(store, SESSION, json.dumps([CALLOUT])).startswith(DRAWN)


async def test_show_blocks_is_a_real_adk_tool_that_never_asks(store):
    """The declaration a model gets from a real LlmAgent, and a call through ADK's own FunctionTool with a tool
    context carrying the chat's session."""
    from google.adk.agents import LlmAgent
    tools = make_block_tools(store)
    assert [t.name for t in tools] == ["block_guide", "show_blocks"]
    show = tools[1]
    agent = LlmAgent(name="t", model="gemini-2.5-flash", tools=tools)
    [declared] = [t for t in await agent.canonical_tools() if t.name == "show_blocks"]
    decl = declared._get_declaration().model_dump(exclude_none=True, mode="json")
    params = decl["parameters_json_schema"]
    assert params["properties"]["blocks"]["type"] == "array" and params["required"] == ["blocks"]
    assert "tool_context" not in params["properties"]
    assert "Not drawn" in decl["description"] and "::blocks" in decl["description"]
    assert getattr(show, "_require_confirmation", False) is False

    class Session:
        id = SESSION

    class Context:
        session = Session()

    out = await show.run_async(args={"blocks": [CALLOUT]}, tool_context=Context())
    [board_id] = boards.ids_in(out)
    assert store.one("select session_id from boards where id=?", (board_id,))["session_id"] == SESSION


def test_fence_drawing_offers_no_show_blocks(store, monkeypatch):
    monkeypatch.setattr(blocks, "DRAW", "fence")
    assert [t.name for t in make_block_tools(store)] == ["block_guide"]
    assert make_block_tools(store, guide=False) == []


# --- the tag, put back ---

def test_a_tag_becomes_the_fence_on_lines_of_its_own(store):
    board_id = boards.save(store, SESSION, [CALLOUT])
    tag = boards.tag_for(board_id)
    fence = boards.fence_of([CALLOUT])
    assert boards.expand(f"Your day:\n{tag}\nEnjoy!", store) == f"Your day:\n{fence}\nEnjoy!"
    assert boards.expand(f"Here: {tag} done", store) == f"Here: \n{fence}\n done"
    assert boards.expand(f"`{tag}`", store) == fence  # a model that wraps it as code
    assert boards.expand(f'::blocks{{ id = "{board_id}" }}', store) == fence
    assert boards.expand("Plain words.", store) == "Plain words."


def test_the_fence_is_always_valid_json_whatever_the_text(store):
    board = [{"type": "text", "text": "Use ``` and ` freely; \"quotes\" and ] brackets"}]
    tag = boards.tag_for(boards.save(store, SESSION, board))
    body = re.fullmatch(r"```odie-blocks\n(.*)\n```", boards.expand(tag, store), re.S).group(1)
    assert "`" not in body and json.loads(body) == board


def test_a_tag_with_no_board_is_dropped_and_logged(store, caplog):
    with caplog.at_level(logging.WARNING, logger="odie.blocks.boards"):
        assert boards.expand('See ::blocks{id="nosuchboard1"} below.', store) == "See  below."
        assert boards.expand("Half ::blocks{oops} made", store) == "Half  made"
    assert "nosuchboard1" in caplog.text and "malformed" in caplog.text


def test_boards_survive_a_restart_and_go_with_their_chat(tmp_path, store):
    board_id = boards.save(store, SESSION, [CALLOUT])
    store.close()
    again = Store(tmp_path / "assistant.db")
    again.init_schema()
    assert boards.blocks_of(again, board_id) == [CALLOUT]
    boards.forget_session(again, SESSION)
    assert boards.blocks_of(again, board_id) is None


def test_the_stream_holds_back_a_tag_until_it_is_whole(store):
    tag = boards.tag_for(boards.save(store, SESSION, [CALLOUT]))
    fence = boards.fence_of([CALLOUT])
    streamed = boards.StreamedTags(lambda text: boards.expand(text, store))
    pieces = ["Your day:\n::blo", tag[5:20], tag[20:] + "\nEnjoy", "!"]
    shown = [streamed.feed(p) for p in pieces]
    assert shown == ["Your day:\n", "", fence + "\nEnjoy", "!"]
    assert streamed.feed("Plain: words") == "Plain: words"  # a colon in a sentence isn't held


@pytest.mark.parametrize("tail, held", [
    ("::blo", True), ('`::blocks{id="3f9', True), (":", True),
    ('::blocks{id="3f"} ok', False), (": then", False), ("::blocks{" + "x" * 120, False),
])
def test_what_may_be_a_tag_still_being_written(tail, held):
    assert boards.could_be_a_tag(tail) is held


@pytest.mark.parametrize("drawn, said, lost", [
    (["3f9a"], 'Your day:\n::blocks{id="3f9a"}', None),
    (["3f9a"], "Here's your day.", "3f9a"),
    (["3f9a", "77b0"], '::blocks{id="77b0"}', None),
    (["3f9a", "77b0"], "Done.", "77b0"),
    ([], "Anything.", None),
])
def test_which_board_a_reply_forgot(drawn, said, lost):
    assert boards.lost_board(drawn, said) == lost


def test_stream_items_and_history_lines_are_expanded(store):
    from odie.app.runner import events_to_history, with_boards
    tag = boards.tag_for(boards.save(store, SESSION, [CALLOUT]))
    fence = boards.fence_of([CALLOUT])
    streamed = boards.StreamedTags(lambda text: boards.expand(text, store))
    assert with_boards({"type": "text", "text": f"Tip:\n{tag}"}, streamed)["text"] == f"Tip:\n{fence}"
    assert with_boards({"type": "token", "text": "Tip:\n::blo"}, streamed)["text"] == "Tip:\n"
    assert with_boards({"type": "tool_start", "tool": "x"}, streamed) == {"type": "tool_start", "tool": "x"}

    class Event:
        author = "odie"
        partial = False
        timestamp = 1.0
        invocation_id = "inv-1"
        content = types.Content(role="model", parts=[types.Part(text=f"Tip:\n{tag}")])

    [line] = events_to_history([Event()], lambda text: boards.expand(text, store))
    assert line["text"] == f"Tip:\n{fence}"
    [raw] = events_to_history([Event()])
    assert raw["text"] == f"Tip:\n{tag}"  # without expand: as the model wrote it (its own history)


# --- a whole turn through the runner ---

class Drawer(BaseLlm):
    """A model that draws: each turn's plan is a list of steps; a step is ("show_blocks", blocks), "PASTE" (a reply
    pasting the tag show_blocks last gave), "PASTE_STREAMED" (the same, streamed in pieces that cut the tag), or plain
    text."""
    plans: dict = {}
    seen: list = []

    async def generate_content_async(self, llm_request, stream: bool = False):
        from odie.agent.callbacks import turn_start
        contents = llm_request.contents or []
        Drawer.seen.append(contents)
        start = turn_start(contents)
        words = contents[start].parts[0].text
        steps = next(s for q, s in Drawer.plans.items() if words.startswith(q))
        answers = [p.function_response for c in contents[start:] for p in c.parts or [] if p.function_response]
        step = steps[len(answers)]
        if isinstance(step, tuple):
            call = types.FunctionCall(id=f"call-{len(Drawer.seen)}", name=step[0], args={"blocks": step[1]})
            yield LlmResponse(content=types.Content(role="model", parts=[types.Part(function_call=call)]))
            return
        text = step
        if step.startswith("PASTE"):
            given = answers[-1].response.get("result", "")
            [board_id] = boards.ids_in(given)
            text = f"Your tip:\n{boards.tag_for(board_id)}\nHave fun!"
        if step == "PASTE_STREAMED":
            for piece in (text[:12], text[12:24], text[24:]):
                yield LlmResponse(content=types.Content(role="model", parts=[types.Part(text=piece)]), partial=True)
        yield LlmResponse(content=types.Content(role="model", parts=[types.Part(text=text)]))


async def _turn(tmp_path, monkeypatch, plans: dict, words: str):
    from odie.app import runner as runner_mod
    monkeypatch.setattr(runner_mod.OdieRunner, "_read_for_promises", lambda self, *args: None)
    Drawer.plans = plans
    Drawer.seen = []
    monkeypatch.setattr(runner_mod, "model_for", lambda selection, thinking: Drawer(model="drawer"))
    store = Store(tmp_path / "assistant.db")
    store.init_schema()
    r = runner_mod.OdieRunner(store)
    posted: list[dict] = []
    real_publish = r.bus.publish

    async def publish(event):
        posted.append(event)
        await real_publish(event)

    r.bus.publish = publish
    await r.load_plugins()
    try:
        events = [e async for e in r.chat(words, session_id=SESSION)]
        history = (await r.session_history(SESSION))["items"]
    finally:
        await r.close()
    return store, events, history, posted


async def test_a_turn_that_draws_shows_the_board_everywhere_the_reply_goes(isolated_settings, tmp_path, monkeypatch):
    """A first board refused (two blocks put straight in tabs), the fixed one drawn, its tag pasted: the stream, the done
    text and the history all carry the fence; the model's own history keeps the tag; the thread list's snippet reads
    the board as the chat shows it."""
    from odie import threads
    plan = {"Rent or buy": [("show_blocks", [BAD_TABS]), ("show_blocks", [CALLOUT]), "PASTE"]}
    store, events, history, _ = await _turn(tmp_path, monkeypatch, plan, "Rent or buy?")
    fence = boards.fence_of([CALLOUT])
    done = [e for e in events if e["type"] == "tool_done"]
    assert [d["result"].split(".")[0] for d in done] == ["Not drawn", "Drawn"]
    [text] = [e["text"] for e in events if e["type"] == "text"]
    assert text == f"Your tip:\n{fence}\nHave fun!"
    assert events[-1]["type"] == "done" and events[-1]["text"] == text  # the terminal's .text, pushes, Talk
    [reply] = [i for i in history if i["role"] == "odie" and i["text"]]
    assert reply["text"] == text and "::blocks" not in json.dumps(history)
    sent_back = json.dumps([c.model_dump(mode="json") for c in Drawer.seen[-1]])
    assert "::blocks{id=" in sent_back and "```odie-blocks" not in sent_back  # the model reads its tag, not the board
    found = threads.list_threads(store, q="shrine")
    assert found and "Carry cash at the shrine" in found[0]["snippet"]


async def test_a_streamed_reply_never_shows_a_half_tag(isolated_settings, tmp_path, monkeypatch):
    plan = {"Tip": [("show_blocks", [CALLOUT]), "PASTE_STREAMED"]}
    _, events, _, _ = await _turn(tmp_path, monkeypatch, plan, "Tip please")
    streamed = "".join(e["text"] for e in events if e["type"] == "token")
    assert "::" not in streamed and "blocks{" not in streamed
    assert streamed == f"Your tip:\n{boards.fence_of([CALLOUT])}\nHave fun!"


async def test_a_board_the_reply_forgot_is_shown_after_it(isolated_settings, tmp_path, monkeypatch):
    plan = {"Tip": [("show_blocks", [CALLOUT]), "That should help."]}
    _, events, history, posted = await _turn(tmp_path, monkeypatch, plan, "Tip please")
    fence = boards.fence_of([CALLOUT])
    assert events[-1]["text"] == "That should help.\n\n" + fence
    assert [p["text"] for p in posted if p.get("type") == "message"] == [fence]
    assert [i["text"] for i in history if i["role"] == "odie" and i["text"]] == ["That should help.", fence]


async def test_a_made_up_tag_never_reaches_the_user(isolated_settings, tmp_path, monkeypatch):
    plan = {"Tip": ['Here:\n::blocks{id="madeup123456"}\nDone.']}
    _, events, history, _ = await _turn(tmp_path, monkeypatch, plan, "Tip please")
    assert events[-1]["text"] == "Here:\n\nDone."
    assert "::blocks" not in json.dumps(events) and "::blocks" not in json.dumps(history)


async def test_a_posted_message_and_a_background_turn_are_expanded(isolated_settings, tmp_path, monkeypatch, store):
    """A job's report posted with a tag in it reaches the bus and the history as the board; a background check that
    drew with show_blocks hands back its reply with the board in place."""
    from odie.app import runner as runner_mod
    tag = boards.tag_for(boards.save(store, SESSION, [CALLOUT]))
    fence = boards.fence_of([CALLOUT])
    Drawer.plans = {"It is ": [("show_blocks", [CALLOUT]), "PASTE"]}
    Drawer.seen = []
    monkeypatch.setattr(runner_mod, "model_for", lambda selection, thinking: Drawer(model="drawer"))
    r = runner_mod.OdieRunner(store)
    posted: list[dict] = []

    async def publish(event):
        posted.append(event)

    r.bus.publish = publish
    try:
        await r.post_message(f"Report:\n{tag}", session_id=SESSION, kind="job")
        items = (await r.session_history(SESSION))["items"]
        checked = await r.background_turn("Check the shrine hours")
    finally:
        await r.close()
    assert posted[-1]["text"] == f"Report:\n{fence}" and items[-1]["text"] == f"Report:\n{fence}"
    assert checked == f"Your tip:\n{fence}\nHave fun!"


async def test_fence_drawing_leaves_a_hand_written_fence_as_it_was(isolated_settings, tmp_path, monkeypatch):
    monkeypatch.setattr(blocks, "DRAW", "fence")
    written = 'Tip:\n```odie-blocks\n[{"type": "callout", "text": "Carry cash"}]\n```'
    _, events, history, _ = await _turn(tmp_path, monkeypatch, {"Tip": [written]}, "Tip please")
    assert events[-1]["text"] == written
    assert [i["text"] for i in history if i["role"] == "odie" and i["text"]] == [written]
