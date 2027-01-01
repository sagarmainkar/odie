"""Owns the ADK Runner. One session per calendar day. Builds the per-request system prompt
(now, memory prefetch, ledger) through an InstructionProvider."""
from __future__ import annotations

import asyncio
import logging
import re
import time
import uuid

import json
from google.adk.events import Event
from collections.abc import AsyncIterator, Callable
from contextlib import aclosing
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from google.adk.agents.run_config import RunConfig, StreamingMode
from google.adk.apps import App, ResumabilityConfig
from google.adk.runners import Runner
from google.adk.sessions.sqlite_session_service import SqliteSessionService
from google.genai import types

from odie import addons, approvals_mode, brains, config
from odie.agent.agent import build_agent, chat_generate_config, memory_file
from odie.agent.callbacks import OdiePlugin
from odie.agent.context import parts_of, session_id_of
from odie.agent.model import WRITER_REPLY_TOKENS, chat_effort, effort_words, model_for
from odie.making.writer import MAX_LLM_CALLS as WRITER_MAX_LLM_CALLS
from odie.models import chat_completion, context_window, history_limit_for, resolve_selection
from odie.sampling import BACKGROUND_TEMPERATURE
from odie.agent.prompt import ALL_CAPS, Who, build_static_prompt, build_turn_context, format_open_threads
from odie.agent.agent import GATED_TOOLS
from odie.agent.tools.local import threads_summary
from odie.app.events import EventBus
from odie.app.steps import allowed_of, answer_of, capped_args
from odie import reactions
from odie.blocks import boards
from odie.memory.index import build_index, render_prefetch
from odie.memory.review import run_review
from odie.memory.search import prefetch_hits
from odie.push.send import send_to_all
from odie.store.db import Store

log = logging.getLogger("odie.runner")


IMAGE_MARK = re.compile(r"\n?\[image:([0-9a-f]{6,64})\]")


def strip_trailer(text: str) -> str:
    """Remove what Odie adds after the user's words (prefetched blocks, the [context ...] note) before showing history."""
    from odie.agent.prefetch import block_starts
    cuts = [i for i in (text.find(m) for m in block_starts()) if i >= 0]
    i = text.rfind("\n\n[context: ")
    if i >= 0:
        cuts.append(i)
    return text[:min(cuts)] if cuts else text


# Added to the hidden context of a message the odie command sent (odie chat), so the model knows a program typed it,
# and history can label it "via Terminal". It sits after "[context: ", so strip_trailer removes it with the rest.
VIA_TERMINAL = "\n[sent from the terminal: a program on this Mac (an AI agent or a script) typed this for the user]"


# Added to the hidden context of a message a button or card in the app sent for him (via "tap"), so a later reader of
# the stored chat (odie.loops.learning) never takes a card's words, which may come from mail, as his typing.
VIA_TAP = "\n[sent by a tap in the app: a button or card wrote this, not the user]"


def came_via_tap(text: str) -> bool:
    """Whether a stored user message was sent by a tap: its hidden context carries VIA_TAP.
      "Help me prepare for X\n\n[context: …]\n[sent by a tap …]" -> True;  typed -> False"""
    return VIA_TAP in text


def came_via_terminal(text: str) -> bool:
    """Whether a stored user message was sent by the odie command: its hidden context carries VIA_TERMINAL.
      "hi\n\n[context: now 09:30 …]"                                -> False (typed in the app)
      "hi\n\n[context: now 09:30 …]\n[sent from the terminal: …]"  -> True"""
    return VIA_TERMINAL in text


def split_images(text: str) -> tuple[str, list[str]]:
    ids = IMAGE_MARK.findall(text)
    return IMAGE_MARK.sub("", text).strip(), ids


def merge_approvals(items: list[dict[str, Any]], rows: list[Any]) -> list[dict[str, Any]]:
    """Put each approval card where it happened, so decided ones stay visible after a reload."""
    from odie.store.db import approval_dict
    out = list(items)
    for row in rows:
        a = approval_dict(row)
        try:
            ts = datetime.fromisoformat(a["created_at"].replace("Z", "+00:00")).timestamp()
        except (ValueError, AttributeError):
            ts = 0.0
        card = {"role": "approval", "text": "", "tools": [], "ts": ts, "approval": a}
        at = next((i for i, m in enumerate(out) if (m.get("ts") or 0) > ts), len(out))
        out.insert(at, card)
    return out


def with_session(sid: str, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Each Odie reply that has a key also says which session it is in, so the app knows where its ticks are saved:
    today's chat can span segments (chat-2026-10-11, then chat-2026-10-11-2 after New chat)."""
    for it in items:
        if it.get("key"):
            it["sid"] = sid
    return items


def media_of(response: Any) -> dict[str, Any] | None:
    """What a tool made for the chat (odie.media), when its result carries one: the full description from its sidecar
    (the tool's result, which the model sees, carries only the id, kind, title and length)."""
    from odie import media
    m = response.get("media") if isinstance(response, dict) else None
    if not (isinstance(m, dict) and isinstance(m.get("id"), str) and media.ID_RE.match(m["id"]) and m.get("kind") in media.KINDS):
        return None
    got = media.get(m["id"])
    return got[1] if got else m


def _step_of(call: Any) -> dict[str, Any]:
    """A tool call as a step that has no answer yet. With no answer at all it is "lost" (Odie restarted while it ran:
    no result will come); its answer fills in result, state and allowed later.
      call web_search id c1 with {"query": "cats"} -> {"name": "web_search", "id": "c1", "args": {"query": "cats"},
                                                      "result": "", "allowed": None, "state": "lost"}"""
    args = dict(call.args or {})
    return {"name": call.name, "id": call.id, "args": capped_args(call.name, args), "result": "", "allowed": None, "state": "lost"}


def _answer_step(step: dict[str, Any], answer: Any, invocation_id: str, asked: set[str]) -> None:
    """Write a tool's answer onto its step (the same meaning as _answer_items gives the live stream). The last answer
    wins: a gated call is first answered "requires confirmation", and its real result arrives after the tap. `asked`
    holds the calls answered "requires confirmation" so far; a call in it was asked on a card, so it is never a pass.
      {"error": "This tool call requires confirmation..."} -> state "wait", nothing else (and c1 joins `asked`)
      {"error": "This tool call is rejected."}             -> state "no", result "", allowed {"by": "no"}
      run_shell {"result": "a.txt"}, never asked           -> state "done", result "a.txt", allowed {"by": "pass"}
      run_shell {"result": "a.txt"}, asked before          -> state "done", result "a.txt", allowed None (a row may say)
      web_search {"result": "3 hits"}                      -> state "done", result "3 hits", allowed None
      speak {"result": "...", "media": {...}}              -> state "done", and made True (it made a file for the chat)"""
    was_asked = step["id"] in asked
    state, result, allowed = answer_of(step["name"], step["id"], invocation_id, answer.response, asked=was_asked)
    if state == "wait":
        asked.add(step["id"])
    step["state"] = state
    step["result"] = result
    step["allowed"] = allowed
    if media_of(answer.response):
        step["made"] = True


def events_to_history(events: list[Any], expand: Callable[[str], str] | None = None) -> list[dict[str, Any]]:
    """Session events -> [{role, text, tools, ts, inv?, media?, key?, steps?}], tool calls (and what they made) folded
    into the following Odie text. key: the id of the event an Odie text came from, which names that reply for good (its
    saved checklist ticks hang off it; see reply_key). inv: the turn the line came from (the event's invocation id), so
    an app can fold a turn's lines into one answer; a message Odie posted on its own is a turn of its own.
    steps (Odie lines): one per tool call, in the order called, each paired with its answer by call id, never by place.
    An answer that lands in a later event (a gated call after the tap) still fills the step on the line of the call.
    A line that raised an approval card is closed: what Odie does after the tap starts a line of its own, with its own
    time, so it sits below the card.
    expand: puts the boards drawn with show_blocks back in Odie's text, in place of their tags (Runner.expand_boards);
    the history the apps read is always expanded, the model's own events keep the tags."""
    out: list[dict[str, Any]] = []
    steps_by_id: dict[str, dict[str, Any]] = {}
    asked: set[str] = set()  # the calls a card asked about
    reacting = False  # this turn answers the user's emoji on a reply (odie.reactions), not a message
    closed: list[dict[str, Any]] = []  # the lines an approval card was raised after

    def adds_to_last() -> bool:
        """Whether Odie's next tool call, file or text joins the last line instead of starting one: it does when the
        last line is Odie's, has no text yet, and no approval card was raised after it.
          [odie "" with run_shell] + text "One file."                          -> joins: the step and its reply, one line
          [odie "" with run_shell], approval card raised, + text "One file."    -> a new line, below the card
          [odie "Sure."] + text "Done."                                          -> a new line"""
        if not out:
            return False
        last = out[-1]
        if last["role"] != "odie" or last["text"]:
            return False
        return not any(last is closed_line for closed_line in closed)

    def line(role: str, text: str, tools: list[str], ts: float, inv: str, **more: Any) -> dict[str, Any]:
        item: dict[str, Any] = {"role": role, "text": text, "tools": tools, "ts": ts, **more}
        if role == "odie":
            item["steps"] = []
        if inv:
            item["inv"] = inv
        return item

    for ev in events:
        if not ev.content or not ev.content.parts or getattr(ev, "partial", False):
            continue
        ts = float(getattr(ev, "timestamp", 0) or 0)
        inv = str(getattr(ev, "invocation_id", "") or "")
        calls = [p.function_call for p in ev.content.parts if p.function_call and p.function_call.name != CONFIRM]
        new_steps = [_step_of(call) for call in calls]
        for step in new_steps:
            if step["id"]:
                steps_by_id[step["id"]] = step
        for p in ev.content.parts:  # an answer may come from any event, so pair every one by id
            answer = p.function_response
            if answer and answer.name != CONFIRM and answer.id in steps_by_id:
                _answer_step(steps_by_id[answer.id], answer, inv, asked)
        texts = [p.text for p in ev.content.parts if p.text and not getattr(p, "thought", False)]  # a model's reasoning is its own, not a reply
        tools = [call.name for call in calls]
        made = [m for p in ev.content.parts if p.function_response and (m := media_of(p.function_response.response))]
        if made and ev.author != "user":
            if adds_to_last():
                out[-1].setdefault("media", []).extend(made)
            else:
                out.append(line("odie", "", [], ts, inv, media=made))
            continue
        if ev.author == "user":
            if texts and "".join(texts).startswith(REACTION_PREFIX):
                reacting = True  # shown on the reply it sits on, never as a message
                continue
            if texts and "".join(texts).startswith(CHECK_PREFIX):
                continue  # a code-made nudge, not something the user said
            if texts:
                reacting = False
                sent = "".join(texts)
                clean, imgs = split_images(strip_trailer(sent))
                if came_via_terminal(sent):
                    out.append(line("user", clean, [], ts, inv, images=imgs, via="terminal"))
                else:
                    out.append(line("user", clean, [], ts, inv, images=imgs))
            continue
        if tools:
            if adds_to_last():
                out[-1]["tools"] += tools
            else:
                out.append(line("odie", "", tools, ts, inv))
            out[-1]["steps"] += new_steps
        if texts:
            written = "".join(texts)
            said = reactions.without_marks(written)
            emoji = reactions.emoji_in(written)
            if emoji and not reacting:
                put_on_users_message(out, emoji)
            if not said.strip() and (reacting or written.strip()) and not adds_to_last():
                continue  # only an emoji, or nothing to say to one: no line
            if expand is not None:
                said = expand(said)
            if adds_to_last():
                out[-1]["text"] = said
            else:
                out.append(line("odie", said, [], ts, inv))
            key = reply_key(ev)
            if key:
                out[-1]["key"] = key
            usage = usage_of(ev)
            if usage:
                out[-1]["usage"] = usage
            meta = getattr(ev, "custom_metadata", None) or {}
            if meta.get("shown"):  # a posted message shown as written, while the model reads it fenced (a job's report)
                out[-1]["text"] = meta["shown"]
            if meta.get("kind"):
                out[-1]["kind"] = meta["kind"]
            posted = [m for x in (meta.get("media") or []) if (m := media_of({"media": x}))]
            if posted:  # a posted message's memo (a spoken reminder)
                out[-1].setdefault("media", []).extend(posted)
        asks_for_tap = any(p.function_call and p.function_call.name == CONFIRM for p in ev.content.parts)
        if asks_for_tap and out:  # the app pauses here; whatever follows the tap goes below the card
            closed.append(out[-1])
    return out


def put_on_users_message(lines: list[dict[str, Any]], emoji: str) -> None:
    """Puts Odie's emoji on the user's last message in these history lines, as "reaction"; no such line: nothing.
      [user "thanks", odie ""] + "❤️" -> [user "thanks" with reaction "❤️", odie ""]"""
    for line in reversed(lines):
        if line["role"] == "user":
            line["reaction"] = emoji
            return


def marked_shell_step(store: Store, session_id: str, item: dict[str, Any]) -> dict[str, Any]:
    """A finished shell step says what the audit log knows about it: that it ran under this chat's "don't ask again"
    pass for its kind (allowed {"by": "chat"}), that it ran in a lock (allowed {"by": "lock"}), and what it moved, for
    its Undo (moved {"count", "to", "undone"}); any other item is returned as it was.
      tool_done run_shell c7 {"by": "pass"}, c7 ran under a deletes pass -> allowed {"by": "chat"}
      tool_done run_shell c8 {"by": "pass"}, ran because Smart needs no tap for it -> unchanged
      tool_done run_shell c9 {"by": "pass"}, c9 ran locked -> allowed {"by": "lock"}
      tool_done run_shell c5, which moved 2 files to Pictures -> moved {"count": 2, "to": "Pictures", "undone": False}
      tool_done web_search -> unchanged"""
    from odie.agent import shell_grant, shell_moves
    if item.get("type") != "tool_done" or item.get("tool") != "run_shell":
        return item
    moved = shell_moves.moved_in_chat(store, session_id).get(item.get("id") or "")
    if moved:
        item["moved"] = moved
    if (item.get("allowed") or {}).get("by") != "pass":
        return item
    if item.get("id") in shell_grant.calls_allowed_for_chat(store, session_id):
        item["allowed"] = {"by": "chat"}
    elif item.get("id") in shell_grant.calls_ran_locked(store, session_id):
        item["allowed"] = {"by": "lock"}
    return item


def steps_with_allowed(store: Store, session_id: str, lines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Fill each step's `allowed` from the session's approval rows, and end a wait that can no longer end. A row for the
    call wins over what the history alone could tell (a shell command that ran with no row stays "pass"). A step still
    waiting whose card was answered or lapsed will get no result now, so it shows as not run.
      c1 approved, step done                -> allowed {"by": "you", "at": <when>}
      c2 rejected, step "no"                -> allowed {"by": "no", "at": <when>}
      c3 card pending, step "wait"          -> stays "wait", allowed None (the card can still be tapped)
      c4 card lapsed, step "wait"           -> state "no" (Not run), allowed {"by": "lapsed", "at": <when>}
      c5 approved, step still "wait"        -> state "no" (Not run), allowed {"by": "you", ...} (the resume never finished)
      web_search, no row                    -> allowed None
      run_shell c7 "pass", ran under this chat's pass for its kind -> allowed {"by": "chat"}
      run_shell c8 "pass", ran in a lock -> allowed {"by": "lock"}
      run_shell c9, which moved files    -> moved {"count", "to", "undone"} (odie.agent.shell_moves)"""
    rows = store.approvals_for_calls(session_id)
    from odie.agent import shell_grant, shell_moves
    chat_passed = shell_grant.calls_allowed_for_chat(store, session_id)
    ran_locked = shell_grant.calls_ran_locked(store, session_id)
    moved = shell_moves.moved_in_chat(store, session_id)
    for item in lines:
        for step in item.get("steps", []):
            if step["id"] in moved and step["name"] == "run_shell":
                step["moved"] = moved[step["id"]]
            # response None: only a row can answer here; the "pass" rule was already applied when the step was built
            decided = allowed_of(step["name"], step["id"], item.get("inv", ""), step["args"], None, rows)
            if decided is None:
                ran_on_its_own = (step.get("allowed") or {}).get("by") == "pass"
                if step["name"] == "run_shell" and ran_on_its_own and step["id"] in chat_passed:
                    step["allowed"] = {"by": "chat"}
                elif step["name"] == "run_shell" and ran_on_its_own and step["id"] in ran_locked:
                    step["allowed"] = {"by": "lock"}
                continue
            step["allowed"] = decided
            if step["state"] == "wait":
                step["state"] = "no"
    return lines


CONFIRM = "adk_request_confirmation"
CHECK_PREFIX = "[odie check] "  # a nudge from code, never shown in history
REACTION_PREFIX = CHECK_PREFIX + "[reaction] "  # the user's emoji on a reply: never shown, listed or recalled as words
CHECK_TEXT = ("Your reply says it was saved, but {tool} was never called, so nothing was saved. Call {tool} now with the "
              "details from the user's message, then confirm in one short line. Don't apologise at length.")
_CLAIMS = {
    "task_add": re.compile(
        r"\b(i(?:'|\s+ha)ve|i've)\s+(?:now\s+)?(?:set|scheduled|added|created|saved)\b[^.?!]*\b(?:remind|reminder|task|to-?do|alarm)"
        r"|\breminder\s+(?:is\s+)?(?:set|scheduled|saved|added|created)\b|\bi'?ll\s+remind\s+you\b", re.I),
    "track": re.compile(
        r"\b(i(?:'|\s+ha)ve|i've)\s+(?:now\s+)?(?:set up|started|created|added)\s+(?:a\s+)?track"
        r"|\b(?:i'?m|i am)\s+(?:now\s+)?tracking\b|\btracking\s+(?:it|this|that)\s+now\b", re.I),
}
# "No milk reminder added." says that nothing was saved (the answer to a no): taken out before the claims are looked for.
_NOTHING_SAVED = re.compile(r"\bno\s+(?:[\w'-]+\s+){0,3}reminder\s+(?:is\s+|was\s+)?(?:set|scheduled|saved|added|created)\b", re.I)
_DONE_BY = {"task_add": {"task_add", "task_update", "task_list"}, "track": {"track", "list_trackers"}}  # listing = describing ones that exist


def _tool_error(resp: Any) -> str | None:
    """The error text of a failed tool result, or None if it worked."""
    if not isinstance(resp, dict):
        return None
    if not (resp.get("isError") or "error" in resp):
        return None
    texts = [c.get("text", "") for c in resp.get("content") or [] if isinstance(c, dict)] or [str(resp.get("error", ""))]
    for t in texts:
        try:
            d = json.loads(t)
            if isinstance(d, dict) and (d.get("message") or d.get("error")):
                return str(d.get("message") or d.get("error"))[:200]
        except ValueError:
            pass
    return " ".join(texts)[:200] or "it failed"


def same_failure_again(ev: Any, fails: dict[tuple[str, str], int], limit: int = 3) -> str | None:
    """A model stuck retrying a call that keeps failing the same way: the third time, the turn stops with this note."""
    for p in parts_of(ev):
        fr = p.function_response
        if not fr:
            continue
        err = _tool_error(fr.response)
        if not err:
            continue
        key = (fr.name or "?", err)
        fails[key] = fails.get(key, 0) + 1
        if fails[key] >= limit:
            label = (fr.name or "a tool").replace("_", " ")
            return (f"I stopped: {label} failed the same way {limit} times (\u201c{err}\u201d), so retrying wasn't going to help. "
                    "Tell me how you'd like to go on.")
    return None


def _has_pending_call(ev: Any) -> bool:
    """An event that asks for a tool call: its result hasn't come back yet, so this isn't a safe point to stop."""
    return any(p.function_call for p in parts_of(ev))


def claimed_but_not_done(text: str, called: set[str]) -> str | None:
    """The tool a reply says it used but didn't: 'I've set a reminder' with no task_add in the turn. "No reminder set."
    claims nothing."""
    text = _NOTHING_SAVED.sub("", text or "")
    for tool, rx in _CLAIMS.items():
        if rx.search(text) and not (called & _DONE_BY[tool]):
            return tool
    return None
_ANNOUNCE = re.compile(r"^(here(?:'s| is| are| it is)|below is|i've drawn|drawn below)\b[^:]*:?\s*$", re.I)
_CONTENT = re.compile(r"^\s*([-*•]|\d+[.)]|\|)", re.M)
# One text per block guide (odie.blocks.GUIDE), each fixed, like the visual nudge.
PROMISE_TEXT = ("Your reply announces the answer but doesn't include it. Send it now: drawn with blocks "
                "(block_guide for a timeline, a table, tiles or a chart, then an ```odie-blocks fence), with a line or "
                "two of text.")
PROMISE_TEXT_FULL = ("Your reply announces the answer but doesn't include it. Send it now: drawn with blocks "
                     "(an ```odie-blocks fence: a timeline, a table, tiles or a chart), with a line or two of text.")
# The same two when the model draws through show_blocks (odie.blocks.DRAW "tool", the default).
PROMISE_TEXT_TOOL = ("Your reply announces the answer but doesn't include it. Send it now: drawn with blocks "
                     "(block_guide for a timeline, a table, tiles or a chart, then show_blocks and its line), with a "
                     "line or two of text.")
PROMISE_TEXT_FULL_TOOL = ("Your reply announces the answer but doesn't include it. Send it now: drawn with blocks "
                          "(show_blocks: a timeline, a table, tiles or a chart, then its line), with a line or two of "
                          "text.")


def promise_text() -> str:
    """The follow-up for a reply that only announced its answer, for the block guide and the way of drawing in use:
      GUIDE "menu", DRAW "tool"  -> PROMISE_TEXT_TOOL (block_guide, then show_blocks)
      GUIDE "full", DRAW "tool"  -> PROMISE_TEXT_FULL_TOOL (show_blocks alone)
      GUIDE "menu", DRAW "fence" -> PROMISE_TEXT (block_guide, then the fence)
      GUIDE "full", DRAW "fence" -> PROMISE_TEXT_FULL (the fence alone)"""
    from odie import blocks
    if blocks.DRAW == "tool":
        if blocks.GUIDE == "menu":
            return PROMISE_TEXT_TOOL
        return PROMISE_TEXT_FULL_TOOL
    if blocks.GUIDE == "menu":
        return PROMISE_TEXT
    return PROMISE_TEXT_FULL


def promised_but_empty(reply: str, called: set[str]) -> bool:
    """A reply after tool work whose last sentence only announces its content ("Here's the full plan — …") and that
    carries none: no block, no list, no table. Some models end the turn there, with the plan left in their reasoning."""
    r = (reply or "").strip()
    if not r or not called or "```" in r or _CONTENT.search(r) or len(r) > 600:
        return False
    last = re.split(r"(?<=[.!?])\s*(?=[A-Z])", r)[-1].strip()
    return bool(_ANNOUNCE.match(last))


# A background turn's system prompt ends with this. The time goes in its message instead: the system prompt stays the
# same from one check to the next, so the provider can reuse it (with the tools before it) from its cache.
BACKGROUND_INSTRUCTION = ("You are Odie, the user's assistant, running a background check. Be brief and factual; use tools "
                          "for current facts; never invent them.")


# A turn may call the model this many times (tools in between). ADK's default is 500, so a model looping on a tool
# never stopped; a heavy skill turn (a 2-day itinerary with ten searches) uses about 15.
MAX_LLM_CALLS = 40


def chat_run_config() -> RunConfig:
    return RunConfig(streaming_mode=StreamingMode.SSE, max_llm_calls=MAX_LLM_CALLS)


def chat_error(e: Exception) -> str:
    from google.adk.agents.invocation_context import LlmCallsLimitExceededError
    if isinstance(e, brains.BrainGone):
        return str(e)  # already words for the user
    if isinstance(e, LlmCallsLimitExceededError):
        return f"I stopped after {MAX_LLM_CALLS} steps without finishing; ask again more narrowly, or I can try a different way."
    return f"{type(e).__name__}: {str(e)[:200]}"


def _safely(fn, *args):
    """An add-on watcher's call; a failure is logged and counts as nothing."""
    try:
        return fn(*args)
    except Exception:  # noqa: BLE001
        log.warning("an add-on turn check failed", exc_info=True)
        return None


def approval_from_confirmation(fc: Any, invocation_id: str, session_id: str, store: Store,
                               server: str | None = None) -> dict[str, Any]:
    """Code, not the model, writes what the card says: the summary comes from the tool arguments (an add-on writes the
    card for its own tools, from its audit log), provenance from the mail the model has seen recently in this session.
    call_id: the id of the tool call waiting for the tap (ADK wraps it as originalFunctionCall); None when the
    confirmation does not say. server: the connected app the waiting tool object reaches (OdiePlugin.server_of_call);
    the card names it and keeps it ("server" in its detail), since a tap is consent for that app alone."""
    from odie.signin import guard as signin_guard
    args = dict(fc.args or {})
    orig = args.get("originalFunctionCall") or {}
    tool = orig.get("name", "?")
    targs = dict(orig.get("args") or {})
    detail: dict[str, Any] = dict(targs)
    risk = "normal"
    if tool == "install_skill":
        from odie.skills import builder
        name = str(targs.get("name", ""))
        code = (builder.staging_dir() / name / "tools.py").exists()
        summary = f"Install skill {name}" + (" (runs code on this computer)" if code else " (instructions only)")
        detail["body"] = builder.staged_text(name) or "(no draft found: decline)"
        same = str(targs.get("version", "")) == builder.staged_version(name)
        risk = "normal" if detail["body"].startswith("──") and same else "unknown"
    elif tool == "run_shell":
        from odie.agent import shell_grant
        cwd = targs.get("cwd") or "~"
        detail["cwd"] = cwd
        summary = f"Run in {cwd}: {targs.get('command', '')}"
        # Smart: why it asks, and whether its second button ("don't ask again in this chat") is offered
        detail.update(shell_grant.card_offer(store, session_id, str(targs.get("command", "")), targs.get("cwd"),
                                             datetime.now()))
    elif tool in signin_guard.GUARDED:
        summary, extra = signin_guard.card(tool, targs, session_id, store)
        detail.update({k: v for k, v in extra.items() if v})
    elif tool == "update_memory":  # only a Watch for entry asks: the background watch would follow it every 30 minutes
        summary = f"Watch for \"{targs.get('title', '')}\": {str(targs.get('content', ''))[:300]}"
        detail["why"] = "The background watch follows Watch for entries every 30 minutes, with nobody there to check."
    elif card := next((c for c in addons.call("card", tool, targs, session_id, store) if c), None):
        summary, risk = card.summary, card.risk
        detail.update(card.detail)
    else:
        from odie.plugins import access
        from odie.plugins.mcp import SERVER_TITLE
        if server is None:  # not noted (an older turn): this thread's own connection, by the tool's name
            server = access.server_of_tool(store, tool, session_id)
        app = access.app_title_of_tool(store, tool, session_id)
        if server is not None:
            app = SERVER_TITLE.get(server, server)
            detail["server"] = server
        label = tool.replace("_", " ").capitalize()
        args_text = "; ".join(f"{k}: {str(v)[:60]}" for k, v in targs.items())
        if app:
            detail["app"] = app
            summary = (f"{label} in {app}" + (f": {args_text}" if args_text else ""))[:200]
        else:
            summary = f"{label}: {args_text}"[:160] if args_text else label
    from odie.agent import turn
    if private := turn.private_sites():  # a tap resumes this turn: it stays private (resume_approval)
        detail["private"] = sorted(private)
    if read := turn.read_sources():  # and it still knows what of the user's own it read
        detail["read"] = sorted(read)
    mails = store.recent_mail_seen(session_id)
    if risk == "normal" and mails:
        risk = "from_email" if any(m.get("turn") == "current" for m in mails) else "mail_earlier"
    return {"tool": tool, "args": targs, "request_id": fc.id, "call_id": orig.get("id"), "invocation_id": invocation_id,
            "session_id": session_id, "summary": summary, "detail": detail, "provenance": mails, "risk": risk}


def push_body(a: dict) -> str:
    """The lock-screen line for an approval: what, never the private details."""
    if a["tool"] == "run_shell":
        return "Run a command"
    if (a.get("detail") or {}).get("app"):
        return f"{a['tool'].replace('_', ' ').capitalize()} in {a['detail']['app']}"
    return a["summary"][:120]


NEW_CHAT = "(New chat.)"  # first event of a segment the user started by hand; the web app draws it as a divider


def model_key(sel) -> str:
    """Which model a Selection runs, as text to compare: the provider, its address and the model's name. A different
    one means the agent's model must be rebuilt (or the context size read again)."""
    return f"{sel.provider.id}|{sel.provider.base_url}|{sel.model}"


def session_id_for(now: datetime) -> str:
    return "chat-" + now.strftime("%Y-%m-%d")


def usage_of(ev: Any) -> dict[str, int] | None:
    """The token counts of the model call an event came from, as the chat shows them under the reply: input, how much of
    it the provider read from its prompt cache, output. None when the event carries no counts (a streamed piece, a tool
    result, an older event).
      prompt 9,800 of which 8,900 cached, 250 out  -> {"input": 9800, "cached": 8900, "output": 250}
      a tool's result (no model call)              -> None"""
    u = getattr(ev, "usage_metadata", None)
    if not u or not u.prompt_token_count:
        return None
    return {"input": u.prompt_token_count, "cached": u.cached_content_token_count or 0, "output": u.candidates_token_count or 0}


def event_to_sse(ev: Any, asked: set[str] | None = None) -> list[dict[str, Any]]:
    """One ADK event as the items the chat stream carries. Every tool call is a step, gated ones too; only ADK's own
    approval question (adk_request_confirmation) stays out, because the approval card shows it. `asked`: the calls
    answered "requires confirmation" so far in this run (the caller keeps one set per run); a call in it was asked on
    a card, so its result is never a pass.
      call run_shell id c1               -> tool_start {id c1, gated True}
      its answer "requires confirmation" -> tool_wait {id c1}
      its answer {"result": "a.txt"}     -> tool_done {id c1, result "a.txt", allowed {"by": "pass"}}
      that answer, c1 asked before       -> tool_done {id c1, result "a.txt"} (no allowed: the card's row says)
      its answer "is rejected"           -> tool_done {id c1, result "", allowed {"by": "no"}}
    The answer is matched to its call by id, never by place: two calls in one event may be answered in either order.
    Every item also carries "inv", the event's invocation id ("" when the event has none):
      any item from an event of turn inv-7 -> {..., "inv": "inv-7"}"""
    if getattr(ev, "author", None) == "user" or not getattr(ev, "content", None) or not ev.content.parts:
        return []
    out: list[dict[str, Any]] = []
    if asked is None:
        asked = set()
    partial = bool(getattr(ev, "partial", False))
    gated_names = GATED_TOOLS | addons.gated_tools()
    invocation_id = getattr(ev, "invocation_id", "") or ""
    for p in ev.content.parts:
        if getattr(p, "thought", False):  # the model's reasoning (DeepSeek's, Gemma's, Claude's summary): never shown as the reply
            continue
        if p.function_call:
            call = p.function_call
            if not partial and call.name != CONFIRM:
                args = dict(call.args or {})
                out.append({"type": "tool_start", "tool": call.name, "id": call.id, "args": capped_args(call.name, args),
                            "gated": call.name in gated_names})
        elif p.function_response:
            answer = p.function_response
            if not partial and answer.name != CONFIRM:
                out.extend(_answer_items(answer, invocation_id, asked))
        elif p.text:
            item = {"type": "token" if ev.partial else "text", "text": p.text}
            key = reply_key(ev)
            if key:
                item["key"] = key
            usage = None if partial else usage_of(ev)
            if usage:
                item["usage"] = usage  # the finished reply's counts, for the line under it
            out.append(item)
    for item in out:
        item["inv"] = invocation_id  # the turn this came from, so a continuation after a tap joins that turn's message
    return out


def step_after_tap(item: dict[str, Any], row: Any, approve: bool) -> dict[str, Any]:
    """The `step` bus event for a finished tool call in a resumed run, so the open chat fills the step in live.
    The call the tap was about says who let it run; any other finished call keeps what the stream said about it.
      tapped call c1, approved     -> allowed {"by": "you", "at": <decided_at>}
      tapped call c1, rejected     -> allowed {"by": "no", "at": <decided_at>}, result "" (nothing ran)
      another call c2 run_shell    -> allowed {"by": "pass"} as the stream gave it
      another call c2 web_search   -> no allowed key at all"""
    step: dict[str, Any] = {"type": "step", "session_id": row["session_id"], "inv": item.get("inv", ""), "id": item["id"],
                            "tool": item["tool"], "result": item["result"]}
    if item["id"] == row["call_id"]:
        step["allowed"] = {"by": "you" if approve else "no", "at": row["decided_at"]}
    elif "allowed" in item:
        step["allowed"] = item["allowed"]
    if "moved" in item:
        step["moved"] = item["moved"]
    return step


def _answer_items(answer: Any, invocation_id: str, asked: set[str]) -> list[dict[str, Any]]:
    """The stream items for one tool answer: a "wait" while it needs a tap, otherwise the finished step (plus its media).
    A wait adds the call to `asked`, so its later result is never a pass.
      {"error": "This tool call requires confirmation..."} -> [tool_wait]
      {"error": "This tool call is rejected."}             -> [tool_done with result "" and allowed {"by": "no"}]
      run_shell {"result": "a.txt"}                        -> [tool_done with result "a.txt" and allowed {"by": "pass"}]
      run_shell {"result": "a.txt"}, asked before          -> [tool_done with result "a.txt", no allowed]
      speak {"result": "...", "media": {...}}              -> [tool_done with made True, media]"""
    was_asked = answer.id in asked
    state, result, allowed = answer_of(answer.name, answer.id, invocation_id, answer.response, asked=was_asked)
    if state == "wait":
        asked.add(answer.id)
        return [{"type": "tool_wait", "tool": answer.name, "id": answer.id}]
    done: dict[str, Any] = {"type": "tool_done", "tool": answer.name, "id": answer.id, "result": result}
    if allowed is not None:
        done["allowed"] = allowed
    items = [done]
    media = media_of(answer.response)
    if media:
        done["made"] = True
        items.append({"type": "media", "media": media})
    return items


def reply_key(ev: Any) -> str | None:
    """The name a reply keeps for good: the id of the ADK event its text came from. It is the same while the reply
    streams in and after any reload: ADK gives a response's streamed pieces the id of the finished event, and the
    session store keeps that id. The app saves a reply's checklist ticks under (session id, this key).
      an event with id "3f2b9c1e-5d…" → "3f2b9c1e-5d…";  a test double without an id → None (nothing is saved)"""
    key = getattr(ev, "id", None)
    if isinstance(key, str) and key:
        return key
    return None


def boards_drawn(ev: Any) -> list[str]:
    """The ids of the boards show_blocks saved in this event's answers (its step shows the answer without the tag).
      an event answering show_blocks with 'Drawn. …\n::blocks{id="3f9a"}' -> ["3f9a"]
      an event answering show_blocks with "Not drawn. …"                   -> []
      any other event                                                     -> []"""
    ids: list[str] = []
    for p in parts_of(ev):
        answer = p.function_response
        if answer is None or answer.name != "show_blocks":
            continue
        response = answer.response
        if isinstance(response, dict):
            ids += boards.ids_in(str(response.get("result") or ""))
    return ids


def without_reaction_marks(item: dict[str, Any], marks: reactions.StreamedMarks) -> dict[str, Any]:
    """A chat stream item without Odie's emoji marks (odie.reactions); any other item as it is.
      {"type": "token", "text": "<react:❤"}          -> {"type": "token", "text": ""}  (held back)
      {"type": "text", "text": "<react:❤️> Good!"}   -> {"type": "text", "text": "Good!"}"""
    if item["type"] == "token":
        return {**item, "text": marks.feed(item["text"])}
    if item["type"] == "text":
        return {**item, "text": marks.whole(item["text"])}
    return item


def with_boards(item: dict[str, Any], streamed: boards.StreamedTags) -> dict[str, Any]:
    """A chat stream item with its board tags put right: a streamed piece through `streamed` (which holds back the end
    of a tag still being written), the finished text expanded whole; any other item as it is.
      {"type": "token", "text": "Your day:\n::blo"}  -> {"type": "token", "text": "Your day:\n"}
      {"type": "text", "text": 'Day:\n::blocks{id="3f9a0c1d2e4b"}'} -> {"type": "text", "text": "Day:\n```odie-blocks…"}
      {"type": "tool_start", ...}                     -> the same item"""
    if item["type"] == "token":
        return {**item, "text": streamed.feed(item["text"])}
    if item["type"] == "text":
        return {**item, "text": streamed.whole(item["text"])}
    return item


def tool_error_as_result(tool, args, tool_context, error: Exception) -> dict:
    """Decides what a focused turn's model sees when one of its tools raises: the error as the tool's result, so the model
    can fix its input and call again, instead of the whole turn aborting. Only the first line of the error, cut to 300
    characters. Example: a tool raising ValueError("page has no title\nat line 3") -> {"error": "ValueError: page has no
    title"}. The full exception goes to the log."""
    log.warning("focused turn: tool %s raised", tool.name, exc_info=error)
    first_line = str(error).splitlines()[0] if str(error) else ""
    return {"error": f"{type(error).__name__}: {first_line}"[:300]}



def previous_questions(history: list[dict]) -> list[str]:
    """The last two things the user said, newest first, as lookups should read them: a form's answer as its line only
    (without_form_answers), empty messages skipped.
    [ask "Plan a trip", answer "Where: Hills" + its fence, "Thanks"] -> ["Thanks", "Where: Hills"]."""
    from odie.blocks.answers import without_form_answers
    said = []
    for h in history:
        if h["role"] != "user" or not h["text"]:
            continue
        said.append(without_form_answers(h["text"]))
    return said[-2:][::-1]

class SessionGone(Exception):
    """A thread that was erased with its personality (odie.personalities.delete): nothing may be written to it, or made
    under its id, again."""


def files_of(events: list[Any]) -> tuple[list[str], list[str]]:
    """What a thread's messages carry besides words: the ids of the files made in it (odie.media: a memo, a podcast, a
    picture) and of the pictures the user uploaded into it. ([made ids], [upload ids])."""
    made = [m["id"] for line in events_to_history(events) for m in line.get("media", []) if m.get("id")]
    uploads: list[str] = []
    for ev in events:
        for part in parts_of(ev):
            text = getattr(part, "text", None) or ""
            uploads += IMAGE_MARK.findall(text)
    return made, uploads


@dataclass
class SessionPrompt:
    """One thread's system prompt, built once for that thread and that day (so a provider's cache can reuse it), and
    what the per-message trailer needs to know about it."""
    text: str
    caps: frozenset  # what this install could do when it was built (the trailer's wording follows it)
    day_summary: str  # the morning's summary it carries ("" when it carries none: the trailer then brings the brief)
    day: str  # the local day it was built on: a thread that lives for days gets a new one each day
    rules_version: int = 0  # his rules as they were (odie.memory.rules.version): a rule saved or undone rebuilds it


class OdieRunner:
    def __init__(self, store: Store):
        s = config.settings
        self.store = store
        self.tz = ZoneInfo(s.timezone)
        # Each thread's own prompt. It used to be one slot for the whole app, which the thread that started last set
        # for every turn then running: harmless with one personality, but with several a turn could have run with
        # another's instructions and memory titles.
        self._prompts: dict[str, SessionPrompt] = {}
        self._chat_models: dict[tuple, Any] = {}  # (effort, model_key) -> the chat model built for it (_chat_model)
        self.gated = True  # approval-gated tools are loaded (send, trash, invites, shell)
        self.memory = memory_file()
        self.memory.ensure()
        self.bus = EventBus()
        self._locks: dict[str, asyncio.Lock] = {}
        self._history_limits: dict[str, int] = {}  # session -> its history limit in tokens (_history_limit)
        self._recent: dict[str, list[str]] = {}  # previous two user questions per session, for prefetch  # one per session: a reminder never appends mid-turn
        self._windows: dict[str, int] = {}  # model_key -> the context size its provider said (_window_of)
        self.plugins: dict = {"skills": [], "servers": []}
        self._stop: set[str] = set()  # sessions the user asked to stop
        self._answering: set[str] = set()  # sessions with a turn running now (is_answering)
        self._new_thread_lock = asyncio.Lock()  # one new personality thread at a time (odie.personalities)
        from odie.skills import builder
        builder.hooks.update(store=store, reload=self.load_plugins, reserved=lambda: self._all_tool_names())
        from odie import trackers
        trackers.hooks.update(store=store, tz=self.tz)
        approvals_mode.hooks.update(store=store)
        from odie import about
        about.hooks.update(runner=self)
        from odie.making import jobs as making_jobs
        making_jobs.hooks.update(runner=self, store=store)
        from odie.workers import router as workers_router
        workers_router.setup(store, self)  # background Workers (odie.workers): post their reports through this runner
        self._plugin_toolsets: list = []  # MCP connections owned by the current plugin set
        self._plugins_lock = asyncio.Lock()  # one reload at a time, each reading the latest config
        self.close_grace = 120.0  # seconds old connections stay open after a reload, for a turn still using them
        self.retry_every = 45.0   # a failed server (the vault still starting at boot) is tried again this often
        self._retries_left = 8
        self._background: set[asyncio.Task] = set()
        self.review_every = config.settings.review_every_turns
        # (user, assistant) pairs since the last review, kept apart for each personality ("" = everyday Odie)
        self._turns: dict[str, list[tuple[str, str]]] = {}
        self._typed: dict[str, list[str]] = {}  # his own typed words of the turns waiting for the memory review
        self._review_for = ""  # whose turns the running review reads (so deleting a personality can stop a review of it)
        self._review_task: asyncio.Task | None = None
        self.agent = build_agent(store, instruction=self._prompt_of, memory=self.memory,
                                 on_memory_change=self._memory_changed, memory_for=self._memory_for_chat)
        self.plugin = OdiePlugin(store)
        from odie.agent.usage import CACHE
        app = App(name=s.app_name, root_agent=self.agent, plugins=[self.plugin],
                  resumability_config=ResumabilityConfig(is_resumable=True), context_cache_config=CACHE)
        s.data_dir.mkdir(parents=True, exist_ok=True)
        self.session_service = SqliteSessionService(db_path=str(s.sessions_db_path))
        self.runner = Runner(app=app, session_service=self.session_service)

    # ── sessions: one thread per day, rolled into numbered segments when it grows too large ──
    def current_session_id(self, date: str) -> str:
        row = self.store.one("select value_json from settings where key=?", (f"segment:{date}",))
        n = int(row["value_json"]) if row else 1
        return f"chat-{date}" if n == 1 else f"chat-{date}-{n}"

    def current_thread(self, personality: str) -> str | None:
        """A personality's current chat: its latest thread, however old, until the user taps New chat (it has no
        thread-a-day rhythm, unlike everyday Odie). None when it has no thread yet."""
        return self.store.get_setting(f"current:{personality}")

    async def session_for(self, personality: str, date: str) -> str:
        """The thread a message for this personality goes to, with no thread named: everyday Odie -> today's chat
        (current_session_id); a personality -> its current thread, made now if it has none."""
        if not personality:
            return self.current_session_id(date)
        async with self._new_thread_lock:
            current = self.current_thread(personality)
            if current:
                return current
            return await self._new_thread(personality, date)

    async def _new_thread(self, personality: str, date: str) -> str:
        """A new thread for a personality, which becomes its current chat. The thread is claimed for it before its
        session exists, so there is never a moment when it could be taken for an everyday thread."""
        from odie import personalities, threads
        sid = threads.next_free_id(self.store, date)
        personalities.claim(self.store, sid, personality)
        await self._ensure_session(sid)
        self.store.set_setting(f"current:{personality}", sid)
        return sid

    def _set_segment(self, date: str, n: int) -> None:
        self.store.execute("insert into settings(key,value_json) values(?,?) on conflict(key) do update set value_json=excluded.value_json",
                           (f"segment:{date}", str(n)))

    async def _recent_questions(self, session_id: str) -> list[str]:
        """The previous two user questions in this session, most recent first (loaded once from the session)."""
        if session_id not in self._recent:
            s = config.settings
            sess = await self.session_service.get_session(app_name=s.app_name, user_id=s.user_id, session_id=session_id)
            self._recent[session_id] = previous_questions(events_to_history(sess.events if sess else []))
        return list(self._recent[session_id])

    async def _words_of(self, session_id: str, invocation_id: str) -> str:
        """What the user said to start this invocation ("" if it's gone)."""
        s = config.settings
        sess = await self.session_service.get_session(app_name=s.app_name, user_id=s.user_id, session_id=session_id)
        for ev in reversed(sess.events if sess else []):
            if ev.author == "user" and ev.invocation_id == invocation_id and ev.content and ev.content.parts:
                if text := "".join(p.text or "" for p in ev.content.parts):
                    return text
        return ""

    async def _history_limit(self, session_id: str) -> int:
        """This chat's history limit in tokens (odie.models.history_limit_for; odie.agent.compaction cuts past it),
        from the context size of the thread's brain (odie.brains: its personality's own, or Odie's), read at the
        session's first turn and then kept for the session: a limit that moved mid-chat would move the cut and rewrite
        history the model has already read. While the provider can't say the size, the 'can't say' limit is used but
        not kept, so the next turn asks again (23 Oct: a chat pinned at 50k all day was trimmed hard, then jumped to
        300k after a restart).
          the first turn of chat-2026-10-15 with DeepSeek (1M)  -> 300,000, kept for chat-2026-10-15
          a later turn there, after switching to Gemma (70k)    -> still 300,000 (the next session uses Gemma's)
          Ollama not saying the size yet                        -> 50,000 this turn; asked again next turn
          a thread of Mira's, her own brain at 70k              -> 52,500, whatever everyday Odie uses
          a thread whose own brain is gone                      -> 50,000, and no provider is asked"""
        if session_id in self._history_limits:
            return self._history_limits[session_id]
        window = await self._window_of_thread(session_id)
        limit = history_limit_for(window)
        if window is not None:
            self._history_limits[session_id] = limit
        return limit

    async def _window_of_thread(self, session_id: str) -> int | None:
        """The context size of this thread's brain (_window_of); None when it isn't known or the brain is gone."""
        try:
            selection = brains.for_thread(self.store, session_id)
        except brains.BrainGone:
            return None
        return await self._window_of(selection)

    def _job_nudge(self, session_id: str, text: str) -> str:
        """The firm line that hands a long job to a Worker (odie.workers.nudge), with a line break before it, when this
        message looks like a job; "" otherwise.
          "Write a script that sorts my photos and run it" -> a line break, then "[This is a job for a Worker: …]"
          "How is the market today?"                       -> """""
        from odie.workers import nudge
        if not nudge.looks_like_a_job(text):
            return ""
        self.store.audit("agent", "job_nudge", result_summary=text[:200], session_id=session_id)
        return "\n" + nudge.NUDGE

    async def _visual_nudge(self, session_id: str, text: str) -> str:
        """The line that reminds the model to draw (odie.agent.visual_nudge), with a line break before it, when this
        message looks like it reads better drawn; "" otherwise. The previous reply is read only for a short message
        ("yes"), the one case that needs it.
          "Packing list for Ooty"                     -> a line break, then "[If this reads better drawn, …]"
          "yes", after a reply that drew a checklist  -> the same
          "Remind me at 9 to call the bank"           -> nothing ("")"""
        from odie.agent import visual_nudge
        previous = ""
        if visual_nudge.is_short(text):
            previous = await self._last_reply(session_id)
        if not visual_nudge.looks_visual(text, previous):
            return ""
        self.store.audit("agent", "visual_nudge", result_summary=text[:200], session_id=session_id)
        return "\n" + visual_nudge.nudge_line()

    async def _last_reply(self, session_id: str) -> str:
        """Odie's whole reply to the user's last message in this session ("" when there's none yet)."""
        s = config.settings
        sess = await self.session_service.get_session(app_name=s.app_name, user_id=s.user_id, session_id=session_id)
        replies: list[str] = []
        for item in reversed(events_to_history(sess.events if sess else [], self.expand_boards)):
            if item["role"] == "user":
                break
            replies.append(item["text"])
        return "\n".join(reversed(replies))

    async def _untold_reactions(self, session_id: str) -> str:
        """The user's reactions Odie hasn't read yet, for this message's hidden context (reactions.untold_lines). The
        chat is read only when there are some."""
        if not self.store.one("select 1 from reactions where session_id=? and told_at is null", (session_id,)):
            return ""
        return reactions.untold_lines(self.store, session_id, await self.replies_by_key(session_id))

    async def replies_by_key(self, session_id: str) -> dict[str, str]:
        """Odie's replies in one chat by their lasting names: {"3f2b…": "Shall I remind you at 6?"}."""
        s = config.settings
        sess = await self.session_service.get_session(app_name=s.app_name, user_id=s.user_id, session_id=session_id)
        lines = events_to_history(sess.events if sess else [], self.expand_boards)
        return {line["key"]: line["text"] for line in lines if line.get("key") and line["text"]}

    def expand_boards(self, text: str) -> str:
        """Odie's text as the user sees it: each board tag show_blocks handed out replaced by its ```odie-blocks fence,
        a tag with no saved board dropped (odie.blocks.boards). Every place reply text leaves the server goes through
        this: the chat stream, the history, a background turn's reply, a posted message."""
        return boards.expand(text, self.store)

    def _remember_question(self, session_id: str, text: str) -> None:
        self._recent[session_id] = [text, *self._recent.get(session_id, [])][:2]

    def is_answering(self, session_id: str) -> bool:
        """Whether Odie is working on something the user asked for in this chat right now. An app that was away or was
        reloaded reads it with the history, so it can show the work going on again."""
        return session_id in self._answering

    def _set_answering(self, session_id: str, on: bool) -> None:
        """A turn in this chat began or ended: kept for the history, and every open app hears it."""
        if on:
            self._answering.add(session_id)
        else:
            self._answering.discard(session_id)
        self.bus.emit({"type": "answering", "session_id": session_id, "on": on})

    def lock_for(self, session_id: str) -> asyncio.Lock:
        return self._locks.setdefault(session_id, asyncio.Lock())

    async def _ensure_session(self, session_id: str) -> str:
        """The thread's session, made if it isn't there yet. A thread that was erased with its personality raises
        SessionGone: a turn or a job that was still finishing can't bring it back."""
        from odie import personalities
        if personalities.is_erased(self.store, session_id):
            raise SessionGone(session_id)
        s = config.settings
        existing = await self.session_service.get_session(app_name=s.app_name, user_id=s.user_id, session_id=session_id)
        if existing is None:
            await self.session_service.create_session(app_name=s.app_name, user_id=s.user_id, session_id=session_id)
        return session_id

    def forget_sessions(self, session_ids) -> None:
        """Drop what the runner remembers about threads that were erased: their prompt, their last questions, their
        history limit, a pending Stop."""
        for session_id in session_ids:
            self._prompts.pop(session_id, None)
            self._recent.pop(session_id, None)
            self._history_limits.pop(session_id, None)
            self._stop.discard(session_id)

    async def erase_thread(self, session_id: str) -> tuple[list[str], list[str]]:
        """Erase one thread's messages for good (its personality was deleted). A turn still running in it is asked to
        stop and waited for first. Returns files_of its messages, for the caller to erase too."""
        s = config.settings
        self.request_stop(session_id)
        async with self.lock_for(session_id):
            sess = await self.session_service.get_session(app_name=s.app_name, user_id=s.user_id, session_id=session_id)
            carried: tuple[list[str], list[str]] = ([], [])
            if sess is not None:
                carried = files_of(sess.events)
                await self.session_service.delete_session(app_name=s.app_name, user_id=s.user_id, session_id=session_id)
            boards.forget_session(self.store, session_id)
            self.forget_sessions([session_id])
        return carried

    async def forget_personality(self, personality: str) -> None:
        """A personality was deleted: drop its turns waiting for a memory review, and stop a review of its turns that
        is still running (it would write its memory file back)."""
        self._turns.pop(personality, None)
        self._typed.pop(personality, None)
        review = self._review_task
        reviewing_it = review is not None and not review.done() and self._review_for == personality
        if reviewing_it:
            review.cancel()
            await asyncio.gather(review, return_exceptions=True)

    def memory_of(self, personality: str):
        """The memory file a personality saves to: everyday Odie -> the shared memories.md; Mira -> her own."""
        if not personality:
            return self.memory
        from odie import personalities
        found = personalities.get(self.store, personality)
        if found is None:
            raise ValueError("no such personality")
        return personalities.memory_file(found)

    def memory_index(self, personality: str = "") -> str:
        """The memory titles a prompt lists. Everyday Odie: the shared memory's. A personality: its own first, then the
        shared ones (it reads both and saves only to its own)."""
        try:
            shared = build_index(self.memory.load(), max_chars=5000)
        except OSError:
            shared = ""
        if not personality:
            return shared
        from odie import personalities
        try:
            own = build_index(self.memory_of(personality).load(), max_chars=5000)
        except OSError:
            own = ""
        return personalities.joined_index(own, shared)

    def rules_text(self, personality: str = "") -> str:
        """His rules, every one in full, for a chat's system prompt (odie.memory.rules): everyday Odie's from the shared
        memory; a personality's own first, then the shared ones."""
        from odie.memory import rules
        if not personality:
            return rules.block(self.memory)
        return rules.block(self.memory_of(personality), self.memory)

    def prefetch(self, text: str, personality: str = "") -> str:
        """The remembered entries that fit this message, for its [memories] block: from the shared memory, and for a
        personality from its own memory first."""
        entries: list = []
        try:
            if personality:
                entries += self.memory_of(personality).load().entries()
            entries += self.memory.load().entries()
        except OSError:
            return ""
        hits = prefetch_hits(entries, text, limit=4)
        rendered, _ = render_prefetch(hits, max_entries=4, max_chars=2500)
        return rendered

    def _memory_for_chat(self, tool_context):
        """The memory file of the chat a tool was called in (ADK's tool_context names the chat): an everyday chat ->
        the shared memories.md; a personality's thread -> its own. No chat at all (a background turn) -> the shared one."""
        from odie import personalities
        personality = personalities.of_session(self.store, session_id_of(tool_context))
        return self.memory_of(personality)

    def _note_turn(self, session_id: str, user: str, assistant: str, typed: str = "") -> None:
        """Every N user turns, review the conversation for things worth remembering (background). Turns are counted
        and reviewed apart for each personality, and what a review finds goes into the memory of whoever the thread
        belongs to: a private thing said to Mira is never reviewed into the shared memory. `typed`: his own typed words
        this turn ("" for a tap's or the terminal's): only those can carry a rule (odie.memory.rules)."""
        from odie import personalities
        personality = personalities.of_session(self.store, session_id)
        if personality and personalities.get(self.store, personality) is None:
            return  # it was deleted while this turn ran: nothing of it is kept
        pending = self._turns.setdefault(personality, [])
        pending.append((user, assistant))
        his = self._typed.setdefault(personality, [])
        if typed:
            his.append(typed)
        if len(pending) < self.review_every:
            return
        self._turns[personality] = []
        self._typed[personality] = []
        if self._review_task is not None and not self._review_task.done():
            return  # one review at a time
        try:
            brain = brains.for_personality(self.store, personality)  # the review reads the turns with their own brain
        except brains.BrainGone:
            return  # its own brain is gone: no other model reads its turns
        memory = self.memory_of(personality)
        index_text = self.memory_index(personality)
        self._review_for = personality
        self._review_task = asyncio.create_task(run_review(memory, pending, index_text, on_change=self._memory_changed,
                                                           store=self.store, brain=brain, typed=his,
                                                           pid=personality))

    def _read_for_promises(self, session_id: str, text: str, reply: str, via: str | None, private: bool,
                           since: str) -> None:
        """After a chat turn: Odie's own promises and his commitments (odie.loops.chat_read), read in the background so
        the reply never waits. Only when the turn may hold one (chat_read.should_read, chat_read.worth_reading); his
        words only when he typed or dictated them (a tap's never)."""
        from odie import personalities
        from odie.blocks.answers import without_form_answers
        from odie.loops import chat_read
        pid = personalities.of_session(self.store, session_id)
        if not chat_read.should_read(self.store, pid, via, private):
            return
        typed = ""
        if via is None:
            typed = without_form_answers(text)
        if not chat_read.worth_reading(typed, reply):
            return
        made = chat_read.made_this_turn(self.store, pid, since)

        async def think(prompt: str, instruction: str) -> str:
            return await self.background_turn(prompt, timeout=120, instruction=instruction, bare=True, owner=pid)
        self._spawn(chat_read.read(self.store, session_id, datetime.now(self.tz), typed, reply, think, made))

    def _memory_changed(self) -> None:
        """The memory file changed (update_memory, the review): when it's in the vault, the notes index re-reads it.
        The system prompt keeps the memory titles it started the chat with: rebuilding it mid-chat would change the
        very start of every later request, so the model would read the whole conversation again (and Claude would drop
        its kept thoughts). The change still reaches the model: each message's [memories] block finds it at once,
        fetch_memory reads it live, recall finds it once the index worker re-syncs, and the next chat (tomorrow, or a
        new chat) lists the new titles.
          "Remember I prefer aisle seats" at 10:00 -> saved; this chat's system prompt is unchanged
          "Which seat do I like?" at 10:05         -> the [memories] block finds the new entry"""
        worker = getattr(self, "vault_worker", None)
        if worker is not None:
            worker.touch(self.memory.path)

    async def reload_vault(self) -> None:
        """The vault setting changed: swap the notes tools, then reload the apps (an MCP server with the same tool
        names is refused while the built-in index is on, and comes back when it's off)."""
        from odie.agent.agent import vault_tools
        tools = [t for t in self.agent.tools if not getattr(t, "_odie_vault", False)]
        self.agent.tools = vault_tools(self.store) + tools
        self.invalidate_prompt()
        await self.load_plugins()

    async def reload_signin(self) -> None:
        """Signed-in browsing was switched on or off: swap the sign-in tool; its rules follow on the next message."""
        from odie.agent.agent import signin_tools
        tools = [t for t in self.agent.tools if not getattr(t, "_odie_signin", False)]
        self.agent.tools = signin_tools(self.store) + tools
        self.invalidate_prompt()

    def invalidate_prompt(self, session_id: str | None = None) -> None:
        """Rebuild the static prompt on the next message (a SOUL, a name or the memory index changed): one thread's, or
        every thread's when none is named."""
        if session_id is None:
            self._prompts.clear()
        else:
            self._prompts.pop(session_id, None)

    def apply_model_selection(self) -> None:
        """Settings changed a brain, a provider or a key: the next message builds its model again."""
        self._chat_models.clear()
        self.invalidate_prompt()

    def _chat_model(self, selection, effort: str):
        """The chat model for a brain at an effort, built the first time it is needed and then kept, so turns on the
        same brain share one model object; Settings clears them (apply_model_selection).
          gemma on LM Studio, low effort, twice        -> the same object both times
          the same, then Mira's qwen on the work box   -> a second object, kept beside the first
          gpt-5.5 at "high", then at "max"             -> two objects, one per effort word"""
        key = (effort, model_key(selection))
        built = self._chat_models.get(key)
        if built is None:
            built = model_for(selection, effort)
            self._chat_models[key] = built
        return built

    def current_model(self) -> dict[str, Any]:
        sel = resolve_selection(self.store, "chat")
        return {"provider": sel.provider.id, "model": sel.model, "leaves_mini": sel.leaves_mini}

    @staticmethod
    def load_soul() -> str | None:
        from odie.app import routes  # single source of truth for the path
        try:
            txt = routes.SOUL_PATH.read_text().strip()
        except OSError:
            return None
        return txt or None

    def _static_prompt(self, session_id: str) -> SessionPrompt:
        """This thread's system prompt, built on its first message of the day and kept (cache-friendly). It opens with
        the instructions and name of whoever the thread belongs to (everyday Odie's SOUL.md, or a personality's own);
        the rules, visual blocks, day and day summary after it are the same for everyone."""
        now = datetime.now(self.tz)
        today = now.strftime("%Y-%m-%d")
        built = self._prompts.get(session_id)
        from odie.memory import rules
        rules_now = rules.version(self.store)
        if built is not None and built.day == today and built.rules_version == rules_now:
            return built
        from odie import persona, personalities
        from odie.morning.round import morning_day
        personality = personalities.of_session(self.store, session_id)
        who = self.who(personality)
        if personality:
            soul = personalities.load_soul(personality)
        else:
            soul = self.load_soul()
        day_summary = self.day_summary(now)
        static = build_static_prompt(now, soul, self.memory_index(personality), gated=self.gated, who=who,
                                     day_summary=day_summary, summary_day=morning_day(now),
                                     rules=self.rules_text(personality))
        text = persona.apply_name(static, who.assistant)
        built = SessionPrompt(text=text, caps=who.caps, day_summary=day_summary, day=today, rules_version=rules_now)
        self._prompts[session_id] = built
        return built

    def _prompt_of(self, ctx) -> str:
        """The chat agent's instruction: the prompt of the thread this model call belongs to, read from ADK's context.
        A turn resumed by a tap, or the first call after a restart, finds nothing built and builds it from the
        thread's own row, so it still talks as whoever the thread belongs to."""
        session_id = session_id_of(ctx)
        if not session_id:  # no chat in the context: today's everyday chat
            today = datetime.now(self.tz).strftime("%Y-%m-%d")
            session_id = self.current_session_id(today)
        return self._static_prompt(session_id).text

    def _prepare_prompt(self, session_id: str, text: str) -> str:
        """Makes sure this thread's static prompt is built (once per thread and day), and returns the per-turn
        context trailer."""
        from odie import personalities
        now = datetime.now(self.tz)
        built = self._static_prompt(session_id)
        personality = personalities.of_session(self.store, session_id)
        rows = self.store.open_tasks(now.isoformat(timespec="minutes"), personality)[:10]
        # The day summary already carries the brief's news, so a chat that has the summary doesn't get the brief too.
        brief = None
        if not built.day_summary:
            brief = self.store.one("select text from briefs where date=? order by id desc limit 1", (now.strftime("%Y-%m-%d"),))
        from odie.agent import shell_moves
        approvals = approvals_mode.context_line(self.store)
        undone = shell_moves.undone_line(self.store, session_id)
        if undone:
            approvals = f"{approvals} · {undone}"
        from odie import location
        place, seen, home = location.location_bits(location.get(self.store), now)  # a place name and home, never coordinates
        if personality:
            remembered = self.prefetch(text, personality)  # its own memories first, then the shared ones
        else:
            remembered = self.prefetch(text)
        return build_turn_context(now, remembered, threads_summary(self.store, personality), format_open_threads(rows),
                                  brief["text"] if brief else "", caps=built.caps, place=place, seen=seen, home=home,
                                  approvals=approvals)

    def day_summary(self, now: datetime) -> str:
        """The summary of today's morning hello, or "" when there is none or it can't be read: a hello saved for this
        morning day -> its summary; no hello yet, or a row that fails to load -> "" (the chat starts without it)."""
        from odie.morning.round import hello_for, morning_day
        try:
            hello = hello_for(self.store, morning_day(now))
        except Exception:
            log.warning("could not read today's hello summary", exc_info=True)
            return ""
        if hello is None:
            return ""
        return hello["summary"]

    def who(self, personality: str = "") -> Who:
        """Who the prompt is for: the profile's name, this computer, the local currency, what this install can do with
        the connected apps this one may use (odie.plugins.access), and the assistant's name: the one the user chose for
        Odie, or a personality's own."""
        from odie import capabilities, persona, personalities, profile, region
        from odie.plugins import access
        assistant = persona.get(self.store)["name"]
        picked = personalities.get(self.store, personality)
        if picked is not None:
            assistant = picked.name
        its_servers = [e for e in self.plugins.get("servers", []) if access.allowed(self.store, e.name, personality)]
        return Who(user=profile.get(self.store)["user_name"], machine=profile.machine_kind(),
                   currency=region.currency_symbol(config.settings.currency), caps=capabilities.detect(its_servers, self.store),
                   assistant=assistant)

    async def chat(self, text: str, thinking: str | bool | None = None, session_id: str | None = None,
                   images: list[str] | None = None, via: str | None = None,
                   on_reply: reactions.OnReply | None = None, reacts: bool = False) -> AsyncIterator[dict[str, Any]]:
        """One user turn. session_id defaults to today's chat session; pass one to start elsewhere (eval, new thread).
        thinking: the effort level for this turn ("none" to "max"; an older True/False is medium/low); None (every app
        now) uses the chat's own (odie.thinking).
        images: upload ids; each becomes an inline image part the vision model sees, and an [image:id] marker in the text.
        via: "terminal" when the odie command sent it (odie chat): VIA_TERMINAL joins the hidden context; "tap" when a
        button or a card in the app sent it for him (recorded so, never taken as his typed words); "reaction" when
        text is the emoji he put on a reply, and on_reply is that reply (odie.reactions).
        reacts: whether the app can draw Odie's emoji on his message; one that can't (the Mac app, the terminal) gets
        an emoji-only answer as the reply's text."""
        s = config.settings
        today = datetime.now(self.tz).strftime("%Y-%m-%d")
        session_id = session_id or self.current_session_id(today)
        lock = self.lock_for(session_id)
        await lock.acquire()
        turn_token = private_token = read_token = compact_token = model_token = via_token = None
        was_private = False
        from odie.agent import turns
        try:
            session_id = await self._ensure_session(session_id)
            if via != reactions.VIA:  # an emoji may get no answer at all, so no app waits for one
                self._set_answering(session_id, True)
            if via == "terminal":  # a program typed it: tools that act as him refuse (odie.loops.chat_done)
                turns.mark(session_id, turns.TERMINAL)
            from odie import thinking as chat_thinking
            if thinking is None:
                level = chat_thinking.settle(self.store, session_id)
            else:
                level = chat_thinking.level_of(thinking)
            selection = brains.for_thread(self.store, session_id)  # its owner's brain; raises BrainGone, with words
            from odie.blocks.answers import without_form_answers
            words = without_form_answers(text)  # a form's answer: lookups use its line, not the fence the model reads
            reacting = via == reactions.VIA
            if reacting:  # an emoji: nothing to look up, and no words that could ask for a drawing or a job
                words = ""
            trailer = self._prepare_prompt(session_id, words)
            if reacting:
                trailer += reactions.HOW_TO_READ
            else:
                trailer += await self._untold_reactions(session_id)
                trailer += await self._visual_nudge(session_id, text)
                trailer += self._job_nudge(session_id, text)
            # The effort on a local server: words at the very end, after everything its cache holds (the effort stays).
            # They stay in the history as sent, so later turns replay the same text.
            trailer += effort_words(selection, level)
            if via == "terminal":
                trailer += VIA_TERMINAL
            elif via == "tap":
                trailer += VIA_TAP
            parts: list[types.Part] = []
            markers = ""
            for iid in images or []:
                from odie.app.images import load_image
                got = load_image(iid)
                if got:
                    parts.append(types.Part(inline_data=types.Blob(mime_type=got[1], data=got[0])))
                    markers += f"\n[image:{iid}]"
            blocks = ""
            if config.settings.prefetch:
                from odie.agent import prefetch
                previous = await self._recent_questions(session_id)
                blocks = await prefetch.gather(words, previous)
                if prefetch.should_search(words):
                    kinds = [o.split(":")[0].strip("[") for o, _ in prefetch.block_marks() if o in blocks]
                    self.store.audit("agent", "prefetch", result_summary=f"chars={len(blocks)} blocks={','.join(kinds) or 'none'}",
                                     session_id=session_id)
            if not reacting:
                self._remember_question(session_id, words)
            from odie.agent import turn as turn_words
            turn_token = turn_words.USER_TEXT.set(text)  # the user's own words, for tools that act only when asked
            via_token = turn_words.SENT_VIA.set(via)  # a tap's or the terminal's: not his typing (odie.workers.tools)
            from odie.signin import guard as signin_guard  # the signed-in sites this chat has read (signed-in browsing)
            private_token = turn_words.PRIVATE.set(signin_guard.private_of(self.store, session_id))
            read_token = turn_words.READ.set(signin_guard.read_of(self.store, session_id))  # its mail, notes, memory read so far
            compact_token = turn_words.HISTORY_LIMIT.set(await self._history_limit(session_id))
            own_words = text
            if reacting:
                own_words = REACTION_PREFIX + reactions.message_for_model(text, on_reply.words)
            sent_text = f"{own_words}{markers}" + (f"\n\n{blocks}" if blocks else "") + f"\n\n{trailer}"
            parts.insert(0, types.Part(text=sent_text))
            effort = chat_effort(selection, level)  # always the same one on a local server
            model_token = turn_words.MODEL.set(self._chat_model(selection, effort))  # this turn's, for all its calls
            self.agent.generate_content_config = chat_generate_config(self.store)  # Creativity, as set right now
            sent_by = None
            if via in ("terminal", "tap", reactions.VIA):
                sent_by = {"via": via}  # not his typing: a Worker's brief never takes it (odie.workers.tools)
            self.store.audit("user", "message", args=sent_by, result_summary=text, session_id=session_id)
            final: list[str] = []
            called: set[str] = set()
            unsaved = False
            unsaved_note = ""
            halt: str | None = None
            stopped = False
            turn_started = datetime.now(UTC).isoformat()
            message = types.Content(role="user", parts=parts)
            self._stop.discard(session_id)
            fails: dict[tuple[str, str], int] = {}
            checks = [c for c in addons.call("turn_check") if c is not None]  # each add-on's watcher for this turn
            nudge = None
            said_private = False
            asked: set[str] = set()  # the calls a card asked about in this turn: their results are never a pass
            streamed = boards.StreamedTags(self.expand_boards)  # the stream's pieces, with board tags put right
            marks = reactions.StreamedMarks()  # and with its emoji marks taken out
            drawn: list[str] = []  # the boards show_blocks saved in this turn
            written: list[str] = []  # the reply as the model wrote it, tags and all
            emoji_back = ""  # Odie's emoji in answer to his
            card_asked = False
            for attempt in range(2):
                text_before = len(final)
                async with aclosing(self.runner.run_async(user_id=s.user_id, session_id=session_id, new_message=message,
                                                          run_config=chat_run_config())) as events:
                    async for ev in events:
                        for item in event_to_sse(ev, asked):
                            item = marked_shell_step(self.store, session_id, item)
                            emoji = ""
                            if item["type"] == "text":
                                written.append(item["text"])
                                emoji = reactions.emoji_in(item["text"])
                                if reacting:  # it goes beside his emoji, once the turn is over
                                    emoji_back = emoji or emoji_back
                                    emoji = ""
                                if emoji and reacts:
                                    yield {"type": "react", "emoji": emoji, "session_id": session_id}
                            item = without_reaction_marks(item, marks)
                            if emoji and not reacts and not item["text"]:
                                item["text"] = emoji
                            item = with_boards(item, streamed)
                            if item["type"] in ("token", "text") and not said_private and turn_words.private_sites():
                                said_private = True
                                yield {"type": "private"}  # the app holds web images in this reply until a tap
                            if item["type"] == "text":
                                final.append(item["text"])
                            if item["type"] in ("token", "text"):
                                item["session_id"] = session_id  # with its key, where the reply's checklist ticks are saved
                            if item["type"] == "tool_start":
                                called.add(item["tool"])
                            yield item
                        for card in self._approvals_in(ev, session_id):
                            card_asked = True
                            called.add(card.get("tool", ""))
                            await self.bus.publish(card)  # live too: the stream is cut if the app went to the background
                            yield card
                        for c in checks:
                            _safely(c.see, ev)
                        called.update(p.function_call.name for p in parts_of(ev)
                                      if p.function_call and p.function_call.name)  # gated calls too (no step chip for those)
                        drawn += boards_drawn(ev)
                        halt = halt or same_failure_again(ev, fails)
                        # Stop (the user's tap) or a loop: end at a safe point, never between a tool call and its result.
                        if (halt or session_id in self._stop) and not _has_pending_call(ev):
                            break
                if halt or session_id in self._stop:
                    stopped = session_id in self._stop
                    break
                missing = claimed_but_not_done("".join(final[text_before:]), called)
                nudge = None  # an add-on's nudge (and its note) only for the call it found missing in this attempt
                if not missing:
                    nudge = next((n for n in (_safely(c.missing, text, called) for c in checks) if n), None)
                    missing = nudge.tool if nudge else None
                if not missing and attempt == 0 and promised_but_empty("".join(final[text_before:]), called):
                    # "Here's the full plan" and nothing after it: ask once, out of the user's sight, for the plan itself.
                    self.store.audit("agent", "announced_not_sent", session_id=session_id)
                    message = types.Content(role="user", parts=[types.Part(text=CHECK_PREFIX + promise_text())])
                    continue
                if not missing:
                    break
                if attempt == 0:
                    # The reply says something was saved but the tool never ran, or an add-on's check found a call
                    # missing (a draft left unsent): tell it once, out of the user's sight, to actually make the call.
                    self.store.audit("agent", "claimed_not_done", tool=missing, session_id=session_id)
                    said = nudge.text if nudge else CHECK_TEXT.format(tool=missing)
                    message = types.Content(role="user", parts=[types.Part(text=CHECK_PREFIX + said)])
                else:
                    unsaved = True
                    unsaved_note = (nudge.note if nudge
                                    else "That wasn't saved: I didn't manage to make the call. Ask me again and I'll set it.")
        except Exception as e:  # noqa: BLE001
            log.exception("chat failed")
            yield {"type": "error", "message": chat_error(e)}
            return
        finally:
            if turn_token is not None:
                from odie.agent import turn as turn_words
                was_private = bool(turn_words.private_sites())
                try:
                    turn_words.USER_TEXT.reset(turn_token)
                    if via_token is not None:
                        turn_words.SENT_VIA.reset(via_token)
                    turn_words.PRIVATE.reset(private_token)
                    if read_token is not None:
                        turn_words.READ.reset(read_token)
                    if compact_token is not None:
                        turn_words.HISTORY_LIMIT.reset(compact_token)
                    if model_token is not None:
                        turn_words.MODEL.reset(model_token)
                except ValueError:  # iterated from another context: it ends with that context
                    pass
            if via == "terminal":
                turns.unmark(session_id)
            if self.is_answering(session_id):
                self._set_answering(session_id, False)
            lock.release()
        self._stop.discard(session_id)
        lost = None
        if not stopped and not halt:
            lost = boards.lost_board(drawn, "".join(written))
        if lost:  # drawn but never pasted: shown after the reply, so the board isn't lost
            log.info("the reply left out the board it drew; posted after it")
            await self.post_message(boards.tag_for(lost), session_id=session_id, kind="reply")
            final.append("\n\n" + self.expand_boards(boards.tag_for(lost)))
        if reacting:
            something_to_see = bool("".join(final).strip()) or card_asked or stopped or bool(halt)
            if not emoji_back and not something_to_see:
                emoji_back = reactions.SEEN
            if emoji_back and reactions.answer(self.store, on_reply.session_id, on_reply.key, text, emoji_back):
                yield {"type": "react", "emoji": emoji_back, "session_id": on_reply.session_id, "key": on_reply.key}
        if stopped:
            await self.post_message("Stopped.", session_id=session_id)
        elif halt:
            await self.post_message(halt, session_id=session_id)
        await addons.acall("after_turn", self, turn_started, session_id)
        if unsaved:  # its own stored message, so it's in history too (the false claim stays visible above it)
            await self.post_message(unsaved_note, session_id=session_id)
        if not was_private:  # a turn that read a signed-in page never feeds the memory review
            typed = ""
            if via is None:  # he typed or dictated it: a tap's words, or the terminal's, never carry a rule
                from odie.blocks.answers import without_form_answers
                typed = without_form_answers(text)
            said_by_user = text
            if reacting:
                said_by_user = f'(put {text} on the reply "{reactions.quoted(on_reply.words, 200)}")'
            self._note_turn(session_id, said_by_user, "".join(final), typed)
        self._read_for_promises(session_id, text, "".join(final), via, was_private, turn_started)
        yield {"type": "done", "text": "".join(final), "session_id": session_id}  # the thread, also when a card ended it

    def request_stop(self, session_id: str) -> None:
        """The user tapped Stop: the turn in this session ends at its next safe point."""
        self._stop.add(session_id)

    async def session_history(self, sid: str, limit: int | None = None, before: int | None = None) -> dict[str, Any]:
        """One thread's messages, oldest first, paged like history(). "working": a turn is running in it now."""
        s = config.settings
        sess = await self.session_service.get_session(app_name=s.app_name, user_id=s.user_id, session_id=sid)
        lines = steps_with_allowed(self.store, sid, self._marked(sid, events_to_history(sess.events if sess else [],
                                                                                        self.expand_boards)))
        lines = reactions.with_reactions(self.store, sid, lines)
        items = merge_approvals(lines, self.store.approvals_in_sessions([sid]))
        items = with_session(sid, items)
        total = len(items)
        end = min(before, total) if before is not None else total
        start = max(0, end - limit) if limit else 0
        return {"items": items[start:end], "total": total, "start": start, "working": self.is_answering(sid)}

    async def history(self, date: str, limit: int | None = None, before: int | None = None,
                      personality: str = "") -> dict[str, Any]:
        """Everyday Odie: all its segments of the day, oldest first, paged: the last `limit` items ending at index
        `before`. A personality's threads and imported threads are never part of the day (their numbers are simply
        skipped). A personality:
        its current thread, with "thread" saying which one (None, and no items, when it has no thread yet).
        "working": a turn is running in the chat on show (the day's newest segment) right now."""
        from odie import personalities, threads
        if personality:
            current = self.current_thread(personality)
            if current is None:
                return {"items": [], "total": 0, "start": 0, "thread": None, "working": False}
            shown = await self.session_history(current, limit=limit, before=before)
            shown["thread"] = current
            return shown
        s = config.settings
        items: list[dict[str, Any]] = []
        sids: list[str] = []
        not_odies = personalities.owned_sessions(self.store)
        for sid in threads.session_ids_on(date):
            if sid in not_odies or threads.is_imported(sid):  # an imported thread stands alone, as it always has
                continue
            sess = await self.session_service.get_session(app_name=s.app_name, user_id=s.user_id, session_id=sid)
            if sess is None:
                continue
            lines = events_to_history(sess.events, self.expand_boards)
            lines = steps_with_allowed(self.store, sid, self._marked(sid, lines))
            lines = reactions.with_reactions(self.store, sid, lines)
            items += with_session(sid, lines)
            sids.append(sid)
        items = merge_approvals(items, self.store.approvals_in_sessions(sids))
        total = len(items)
        end = min(before, total) if before is not None else total
        start = max(0, end - limit) if limit else 0
        working = self.is_answering(self.current_session_id(date))
        return {"items": items[start:end], "total": total, "start": start, "working": working}

    def _marked(self, sid: str, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """A private segment's replies (it read a signed-in page): the app holds their web images until a tap."""
        from odie.signin import guard as signin_guard
        if signin_guard.private_of(self.store, sid):
            for it in items:
                if it.get("role") == "odie":
                    it["private"] = True
        return items

    def _approvals_in(self, ev: Any, session_id: str) -> list[dict[str, Any]]:
        """Turn ADK confirmation requests in an event into approval rows + SSE cards (+ push)."""
        if getattr(ev, "partial", False) or not getattr(ev, "content", None) or not ev.content.parts:
            return []
        cards = []
        for p in ev.content.parts:
            fc = p.function_call
            if not fc or fc.name != CONFIRM:
                continue
            inv = getattr(ev, "invocation_id", "") or ""
            orig = (fc.args or {}).get("originalFunctionCall") or {}
            server = self.plugin.server_of_call(orig.get("id"))  # the app the waiting tool object reaches
            a = approval_from_confirmation(fc, inv, session_id, self.store, server=server)
            aid = self.store.create_approval(session_id, inv, a["request_id"], a["tool"], a["args"], a["summary"], a["detail"], a["provenance"], a["risk"],
                                             call_id=a["call_id"])
            self.store.audit("agent", "approval_requested", tool=a["tool"], args=a["args"], result_summary=a["summary"], session_id=session_id, invocation_id=inv, approval_id=aid)
            # session_id: the live stream sends a card only where its thread's personality is picked (odie.personalities)
            card = {"type": "approval", "id": aid, "tool": a["tool"], "summary": a["summary"], "detail": a["detail"],
                    "provenance": a["provenance"], "risk": a["risk"], "status": "pending", "session_id": session_id}
            cards.append(card)
            try:
                from odie import persona, personalities
                owner_id, owner = personalities.whose_thread(self.store, session_id)
                if owner_id == personalities.ODIE:
                    title = f"{persona.get(self.store)['name']} needs your tap"
                    body = push_body(a)  # nothing sensitive on the lock screen
                    send_to_all(self.store, title, body, url="/#chat", tag=f"approval-{aid}")
                elif owner is not None:  # a personality's card: who, and not even what kind of thing
                    title, body = personalities.quiet_push(owner.name, "needs you")
                    send_to_all(self.store, title, body, url="/#chat", tag=f"approval-{aid}")
                # else: its personality was deleted while the turn ran: no push at all
            except Exception:  # noqa: BLE001
                log.warning("approval push failed", exc_info=True)
        return cards

    async def resume_approval(self, approval_id: int, approve: bool) -> dict[str, Any]:
        """Replay the stored confirmation into the paused invocation. Exactly once; survives restarts."""
        s = config.settings
        row = self.store.get_approval(approval_id)
        if row is None:
            return {"error": "no such approval"}
        if approve:
            from odie.plugins import access
            moved = access.card_moved(self.store, row)
            if moved:  # a tap is consent for the app the card named: it lapses instead of running elsewhere
                await self.lapse_card(row, moved)
                return {"error": moved}
        try:
            selection = brains.for_thread(self.store, row["session_id"])  # the paused turn goes on with its own brain
        except brains.BrainGone as gone:
            if approve:
                return {"error": str(gone)}  # checked before the tap counts: the card stays waiting until the brain is back
            return await self._declined_without_a_turn(row)  # a No needs no model: it is recorded, nothing runs
        if not self.store.decide_approval(approval_id, approve):
            return {"error": f"already {self.store.get_approval(approval_id)['status']}"}
        row = self.store.get_approval(approval_id)  # again, so it carries decided_at
        self.store.audit("user", "approval_" + ("approved" if approve else "rejected"), tool=row["tool"], session_id=row["session_id"],
                         invocation_id=row["invocation_id"], approval_id=approval_id)
        await self.bus.publish({"type": "approval", "id": approval_id, "status": "approved" if approve else "rejected", "summary": row["summary"], "tool": row["tool"],
                                "session_id": row["session_id"]})
        msg = types.Content(role="user", parts=[types.Part(function_response=types.FunctionResponse(
            id=row["request_id"], name=CONFIRM, response={"confirmed": bool(approve)}))])
        final: list[str] = []  # each reply the model wrote after the tap (one event's text parts make one reply)
        asked = {row["call_id"]} if row["call_id"] else set()  # the tapped call was asked: its result is no pass
        from odie import thinking as chat_thinking
        from odie.agent import turn
        effort = chat_effort(selection, chat_thinking.get(self.store, row["session_id"]))
        async with self.lock_for(row["session_id"]):
            brain = turn.MODEL.set(self._chat_model(selection, effort))
            words = turn.USER_TEXT.set(await self._words_of(row["session_id"], row["invocation_id"]))  # the paused turn, resumed
            from odie.signin import guard as signin_guard
            private = turn.PRIVATE.set(set(json.loads(row["detail_json"] or "{}").get("private") or ())
                                       | signin_guard.private_of(self.store, row["session_id"]))
            read = turn.READ.set(set(json.loads(row["detail_json"] or "{}").get("read") or ())
                                 | signin_guard.read_of(self.store, row["session_id"]))
            compact = turn.HISTORY_LIMIT.set(await self._history_limit(row["session_id"]))  # the same cut as the paused turn's
            self._set_answering(row["session_id"], True)
            try:
                async for ev in self.runner.run_async(user_id=s.user_id, session_id=row["session_id"], invocation_id=row["invocation_id"],
                                                      new_message=msg, run_config=chat_run_config()):
                    items = [marked_shell_step(self.store, row["session_id"], item) for item in event_to_sse(ev, asked)]
                    reply = "".join(item["text"] for item in items if item["type"] == "text")
                    if reply:
                        final.append(reply)
                    for item in items:
                        if item["type"] == "tool_start":
                            await self.bus.publish({"type": "step_start", "session_id": row["session_id"], "inv": item["inv"], "id": item["id"],
                                                    "tool": item["tool"], "args": item["args"], "gated": item["gated"]})
                        elif item["type"] == "tool_wait":
                            await self.bus.publish({"type": "step_wait", "session_id": row["session_id"], "inv": item["inv"], "id": item["id"],
                                                    "tool": item["tool"]})
                        elif item["type"] == "tool_done":
                            await self.bus.publish(step_after_tap(item, row, approve))
                    for card in self._approvals_in(ev, row["session_id"]):
                        await self.bus.publish(card)
            except Exception as e:  # noqa: BLE001
                log.exception("resume failed")
                text = f"I couldn't finish that: {type(e).__name__}: {str(e)[:160]}"
                self.store.set_approval_result(approval_id, text)
                await self.bus.publish({"type": "approval_done", "id": approval_id, "status": "approved" if approve else "rejected", "error": text,
                                        "session_id": row["session_id"]})
                return {"error": text}
            finally:
                self._set_answering(row["session_id"], False)
                turn.USER_TEXT.reset(words)
                turn.PRIVATE.reset(private)
                turn.READ.reset(read)
                turn.HISTORY_LIMIT.reset(compact)
                turn.MODEL.reset(brain)
        # The model's own words after the tool, its replies a paragraph each as the history folds them on reload, or ""
        # when it said nothing: no filler is made up.
        lapsed = self.store.get_approval(approval_id)
        if lapsed["status"] == "expired":  # the last guard lapsed it as the call was about to run: nothing ran
            words = lapsed["result_text"] or ""
            await self.bus.publish({"type": "approval_done", "id": approval_id, "status": "expired", "text": words,
                                    "session_id": row["session_id"]})
            return {"error": words}
        text = "\n\n".join(final)
        self.store.set_approval_result(approval_id, text)  # "" still marks the card finished (never None)
        if text.strip():
            from odie.signin import guard as signin_guard
            await self.bus.publish({"type": "message", "kind": "reply", "text": text, "ts": time.time(), "session_id": row["session_id"],
                                    "inv": row["invocation_id"], **({"private": True} if signin_guard.private_of(self.store, row["session_id"]) else {})})
        await self.bus.publish({"type": "approval_done", "id": approval_id, "status": "approved" if approve else "rejected", "text": text,
                                "session_id": row["session_id"]})
        return {"text": text}

    async def _declined_without_a_turn(self, row) -> dict[str, Any]:
        """A No on a card whose thread can't think right now (its brain is gone): the No is recorded and every open
        app hears it; the paused turn is not resumed, since nothing would run anyway."""
        if not self.store.decide_approval(row["id"], False):
            return {"error": f"already {self.store.get_approval(row['id'])['status']}"}
        self.store.set_approval_result(row["id"], "Declined.")
        self.store.audit("user", "approval_rejected", tool=row["tool"], session_id=row["session_id"],
                         invocation_id=row["invocation_id"], approval_id=row["id"])
        await self.bus.publish({"type": "approval_done", "id": row["id"], "status": "rejected", "text": "",
                                "session_id": row["session_id"]})
        return {"text": ""}

    async def lapse_card(self, row, words: str) -> None:
        """A tapped card that can't run as it was asked (its app is now off for the thread's owner): it lapses with
        these words, audited, and every open app hears it; nothing runs."""
        if not self.store.lapse_approval(row["id"]):
            return
        self.store.set_approval_result(row["id"], words)
        self.store.audit("user", "approval_lapsed", tool=row["tool"], result_summary=words, session_id=row["session_id"],
                         approval_id=row["id"])
        await self.bus.publish({"type": "approval_done", "id": row["id"], "status": "expired", "text": words,
                                "session_id": row["session_id"]})

    async def reconcile_approvals(self) -> int:
        """Decided approvals whose replay never finished (restart or crash between the tap and the tool): say so, once."""
        n = 0
        for row in self.store.unfinished_approvals():
            if self.store.tool_ran_after(row["session_id"], row["tool"], row["decided_at"] or row["created_at"]):
                self.store.set_approval_result(row["id"], "Completed.")
                continue
            if row["status"] == "approved":
                text = f"Not done: I never got to this after your tap: {row['summary']}. Ask again if you still want it."
                self.store.set_approval_result(row["id"], text)
                await self.post_message(text, session_id=row["session_id"], kind="reply")
                n += 1
            else:
                self.store.set_approval_result(row["id"], "Declined.")
        return n

    def stage_tools(self, tools: list, free: frozenset[str] = frozenset(), keep=None) -> list:
        """The tool list a background turn's agent gets: Odie's chat tools (signing in left out: it is the user's, in
        chat) and `tools`, with `free` unlocked. keep(name): when given (the watch's allow-list), only the tools it
        keeps — a toolset is wrapped so it lists only those, never dropped whole (the calendar app's writes live in
        one) — and the same holds for `tools`."""
        from odie.agent.free import free_tools, kept_tools
        chat_only = [t for t in self.agent.tools if not getattr(t, "_odie_signin", False)]
        return free_tools(kept_tools([*chat_only, *tools], keep), free)

    async def background_turn(self, prompt: str, timeout: float = 300, tools: list | None = None,
                              instruction: str | None = None, guard=None, bare: bool = False,
                              free: frozenset[str] = frozenset(), skills: tuple[str, ...] | list[str] = (),
                              owner: str = "", keep=None) -> str:
        """One agent turn nobody watches (a tracker check, a watch check): the model, Odie's current tools (plus
        `tools`), a fresh in-memory session, and a guard that refuses anything needing the user's tap. Returns the reply.
        bare: no tools at all (a signed-in tracker's check reads text only). free: tool names that run without the
        tap in this turn (odie.agent.free; the watch's calendar_create_event). skills: skills already loaded when the
        turn starts, so their apps' tools are there at once (the watch's calendar app: it never calls load_skill).
        owner: a personality the turn runs for (its own mail watch): its brain thinks (odie.brains; BrainGone when it
        can't), and the turn's session is its own while it runs, so only its apps are listed and may run. "" is
        everyday Odie, as always. keep(name): when given, only Odie's tools it keeps are handed to the model (the watch's
        allow-list, odie.watch.check.stage1_keeps); the guard stays the second lock."""
        from google.adk.agents import LlmAgent
        from google.adk.sessions import InMemorySessionService

        from odie import personalities
        from odie.trackers import guard as trackers_guard
        from odie.agent.callbacks import background_after_tool
        s = config.settings
        sel = resolve_selection(self.store, "chat")
        if owner:
            sel = brains.for_personality(self.store, owner)
        now = datetime.now(self.tz).strftime("%A %d %B %Y, %H:%M")
        whole_instruction = (f"{instruction}\n\n" if instruction else "") + BACKGROUND_INSTRUCTION

        def as_written(_context) -> str:
            # Handed as a function, so ADK passes the text on untouched: the watch's instruction carries the user's
            # Watch for notes and memory, and a "{name}" there would be read as a session-state value and fail the turn.
            return whole_instruction

        agent = LlmAgent(name="odie_tracker", model=model_for(sel, False), tools=[] if bare else self.stage_tools(tools or [], free, keep),
                         before_tool_callback=[self._apps_stop, guard or trackers_guard],
                         after_tool_callback=background_after_tool(self.plugin),
                         instruction=as_written,
                         generate_content_config=types.GenerateContentConfig(temperature=BACKGROUND_TEMPERATURE))
        sessions = InMemorySessionService()
        from odie.skills import loaded_skills_state
        state = loaded_skills_state(agent.name, skills)
        sess = await sessions.create_session(app_name="odie_tracker", user_id=s.user_id, state=state)
        from odie.agent import turns
        turns.mark(sess.id, turns.BACKGROUND)  # nobody is there to tap: tools that act as him refuse (odie.loops.chat_done)
        if owner:
            personalities.running_for(sess.id, owner)
        from odie.agent.usage import CACHE
        runner = Runner(app=App(name="odie_tracker", root_agent=agent, context_cache_config=CACHE), session_service=sessions)
        out: list[str] = []

        async def go():
            async for ev in runner.run_async(user_id=s.user_id, session_id=sess.id,
                                             new_message=types.Content(role="user", parts=[types.Part(text=f"It is {now} ({s.timezone}).\n\n{prompt}")])):
                if ev.content and ev.content.parts and not getattr(ev, "partial", False):
                    out.extend(p.text for p in ev.content.parts if p.text and not getattr(p, "thought", False))
        try:
            await asyncio.wait_for(go(), timeout)
        finally:
            personalities.done_running(sess.id)
            turns.unmark(sess.id)
            import odie.browser as ob
            if ob._shared is not None:  # browser_open's tab is the session id: close its cookie-free context
                try:
                    await ob._shared.close_tab(sess.id)
                except Exception:  # noqa: BLE001
                    log.warning("couldn't close a background check's tab", exc_info=True)
        return self.expand_boards("\n".join(out))  # a check that drew with show_blocks: its boards, not their tags

    async def focused_turn(self, prompt: str, instruction: str, tools: list, timeout: float = 600,
                           follow_up: Callable[[], str | None] | None = None,
                           max_llm_calls: int = WRITER_MAX_LLM_CALLS, session_id: str | None = None) -> str:
        """One agent turn that sees only what it is handed: the chat's model, `instruction` as its whole system prompt
        (no Odie prompt, no memory, no chat history), exactly the `tools` given (none of Odie's own), and a fresh
        in-memory session. Returns the reply text, thoughts left out; a turn over `timeout` seconds (follow-up
        included) raises asyncio.TimeoutError. Example: the video writer gets its writing guide and its one tool,
        nothing else. The prompt starts with the date and time, as a background check's does.
        follow_up: asked once, after the turn; a text it returns is sent as one more message in the same session (the
        video writer's nudge when it stopped without submitting), None sends nothing.
        max_llm_calls: the model calls each message may lead to (the writer's 10 by default, research 60); one more
        raises ADK's LlmCallsLimitExceededError, as a model looping on a tool would.
        session_id: the thread the work was asked for in (a making job's); the turn thinks with that thread's brain
        (odie.brains), and raises BrainGone when that brain can't be used. None: everyday Odie's brain."""
        from google.adk.agents import LlmAgent
        from google.adk.sessions import InMemorySessionService

        from odie.agent.usage import CACHE
        s = config.settings
        model = model_for(brains.for_thread(self.store, session_id), False, room=WRITER_REPLY_TOKENS)
        now = datetime.now(self.tz).strftime("%A %d %B %Y, %H:%M")

        def as_written(_context) -> str:
            # Handed as a function, so ADK passes the text on untouched: a plain string would have every {name} in it
            # read as a session-state value, and the video writer's LaTeX ("\\frac{a}{b}") would fail the turn.
            return instruction

        agent = LlmAgent(name="odie_writer", model=model, tools=tools, instruction=as_written,
                         on_tool_error_callback=tool_error_as_result)
        sessions = InMemorySessionService()
        sess = await sessions.create_session(app_name="odie_writer", user_id=s.user_id)
        app = App(name="odie_writer", root_agent=agent, context_cache_config=CACHE)
        runner = Runner(app=app, session_service=sessions)
        out: list[str] = []
        capped = RunConfig(max_llm_calls=max_llm_calls)

        async def send(text: str) -> None:
            message = types.Content(role="user", parts=[types.Part(text=text)])
            async for ev in runner.run_async(user_id=s.user_id, session_id=sess.id, new_message=message,
                                             run_config=capped):
                if ev.content and ev.content.parts and not getattr(ev, "partial", False):
                    out.extend(p.text for p in ev.content.parts if p.text and not getattr(p, "thought", False))

        async def go():
            await send(f"It is {now} ({s.timezone}).\n\n{prompt}")
            if follow_up is None:
                return
            more = follow_up()
            if more is not None:
                await send(more)

        await asyncio.wait_for(go(), timeout)
        return "\n".join(out)

    async def tracker_notify(self, row: dict, summary: str, push: str | None = None, private_site: str | None = None) -> None:
        """A tracker found something: a line in Chat and a push to the phone. `push`: what the lock screen says instead of
        the summary (a signed-in tracker's details stay in the app); `private_site`: the chat line came from that
        signed-in site, so today's chat is private for it, as if the user had read the page there."""
        await self.post_message(f"🔔 {row['title']}: {summary}", kind="tracker")
        if private_site:
            from odie.signin import guard as signin_guard
            signin_guard.remember(self.store, self.current_session_id(datetime.now(self.tz).strftime("%Y-%m-%d")), private_site)
        try:
            send_to_all(self.store, row["title"], (push or summary)[:160], url="/#today", tag=f"tracker-{row['id']}")
        except Exception:  # noqa: BLE001
            log.warning("tracker push failed", exc_info=True)

    async def run_trackers(self) -> int:
        from datetime import UTC

        from odie import trackers
        return await trackers.run_due(self.store, self.background_turn, self.tracker_notify, datetime.now(UTC), self.tz)

    async def notify(self, text: str, task_id: int, media: list[dict] | None = None) -> None:
        """A reminder that just fired, raised to every open app as a notice (not a chat message): the curtain shows it,
        and only Act (routes: /reminders/{id}/act) posts it into the chat."""
        await self.bus.publish({"type": "reminder", "id": task_id, "text": text, "ts": time.time(), **({"media": media} if media else {})})

    async def post_message(self, text: str, session_id: str | None = None, media: list[dict] | None = None,
                           kind: str = "system", shown: str | None = None) -> Event:
        """A message from Odie that did not come from a user turn (reminder, 'done as you asked', summary). `media`
        (a spoken reminder's memo) rides in the event's metadata: shown in the chat, never seen by the model. `kind`
        rides on the bus event and says what the message is, for an app that shows them differently (the Mac's
        banners): reply (a reply that came late, after an approval), reminder (the repost after Act), tracker, job (a
        made thing is ready), talk (a call's transcript), or system (housekeeping: "Stopped.", the new-chat marker, a
        lapsed approval), which gets no banner. shown: what the app shows when it differs from what the model reads (a
        job's report: the model reads it fenced as untrusted, the user sees it as written); kept in the event's
        metadata with the kind, so the history shows it the same way after a reload."""
        s = config.settings
        today = datetime.now(self.tz).strftime("%Y-%m-%d")
        sid = session_id or self.current_session_id(today)
        text = self.expand_boards(reactions.without_marks(text))  # a tag in it would reach the bus as it is
        async with self.lock_for(sid):
            sid = await self._ensure_session(sid)
            sess = await self.session_service.get_session(app_name=s.app_name, user_id=s.user_id, session_id=sid)
            meta: dict[str, Any] = {}
            if media:
                meta["media"] = media
            if shown is not None:
                meta.update(shown=shown, kind=kind)
            ev = Event(author="odie", invocation_id=f"odie-{uuid.uuid4().hex[:8]}",
                       content=types.Content(role="model", parts=[types.Part(text=text)]), timestamp=time.time(),
                       custom_metadata=meta or None)
            await self.session_service.append_event(session=sess, event=ev)
        on_screen = text
        if shown is not None:
            on_screen = shown
        self.store.audit("agent", "message", result_summary=on_screen, session_id=sid)
        await self.bus.publish({"type": "message", "kind": kind, "text": on_screen, "ts": ev.timestamp, "session_id": sid,
                                "key": ev.id,
                                **({"media": media} if media else {})})
        return ev

    @staticmethod
    def estimate_tokens(events: list[Any]) -> int:
        from odie.agent import compaction
        return compaction.estimate_tokens(events)

    @staticmethod
    def context_tokens(events: list[Any]) -> int:
        """Tokens the next model call will read (odie.agent.compaction.read_tokens): the last reply's real count from
        the model plus an estimate for anything appended since. The ring shows it; the same number decides the cut."""
        from odie.agent import compaction
        return compaction.read_tokens(events)

    async def _window_of(self, selection) -> int | None:
        """A brain's context size, as its provider reports it (odie.models.context_window), kept for each brain: asked
        the first time, again every time for LM Studio (local, quick), whose loaded size can differ from its maximum,
        and again while the provider has not said it. None while it is not known.
          DeepSeek on Ollama, said 1M once           -> 1,048,576 from then on, not asked again
          Gemma on LM Studio                         -> asked every time (it may have been loaded with less)
          a provider that didn't answer the last time -> asked again"""
        key = model_key(selection)
        ask_now = key not in self._windows or selection.provider.id == "lmstudio"
        if ask_now:
            window = await context_window(selection, store=self.store)  # the user's Settings -> Providers number wins
            if window is None:
                self._windows.pop(key, None)
            else:
                self._windows[key] = window
        return self._windows.get(key)

    def forget_windows(self, provider_id: str) -> None:
        """A provider's context changed in Settings (set or cleared): drop the window its models were asked for, so
        the next turn asks again and finds what the user set. Chats already pinned keep their limit (a limit that
        moved mid-chat would move the cut); the next chat gets the new one.
          Ollama cached at 1M, the user sets 262144 -> its keys leave _windows, the next turn reads 262144"""
        for key in [k for k in self._windows if k.startswith(provider_id + "|")]:
            self._windows.pop(key)

    async def refresh_history_limit(self, selection=None) -> int:
        """The history limit that follows from a brain's context size (3/4, capped): everyday Odie's when no brain is
        given. Read again as _window_of says."""
        if selection is None:
            selection = resolve_selection(self.store, "chat")
        return history_limit_for(await self._window_of(selection))

    async def context_usage(self, date: str, personality: str = "") -> dict[str, int]:
        """How full the current chat is: the tokens the model read last time (after any cut) against the history
        limit, past which older turns go as words only. Everyday Odie: today's current segment. A personality: its
        current thread (nothing used when it has no thread yet), against its own brain's limit."""
        s = config.settings
        if personality:
            sid = self.current_thread(personality)
            if sid is None:
                return {"used": 0, "limit": await self._limit_of_personality(personality)}
        else:
            sid = self.current_session_id(date)
        limit = self._history_limits.get(sid)  # this chat's, once pinned
        if limit is None:
            limit = history_limit_for(await self._window_of_thread(sid))  # not pinned here: the first turn does that
        sess = await self.session_service.get_session(app_name=s.app_name, user_id=s.user_id, session_id=sid)
        return {"used": self.context_tokens(sess.events) if sess else 0, "limit": limit}

    async def _limit_of_personality(self, personality: str) -> int:
        """The history limit a personality's next chat would get: its brain's ('can't say' when its brain is gone)."""
        try:
            selection = brains.for_personality(self.store, personality)
        except brains.BrainGone:
            return history_limit_for(None)
        return await self.refresh_history_limit(selection)

    async def new_chat(self, date: str, personality: str = "") -> str:
        """The user asked for a clean slate: continue in a new segment with nothing carried over. For a personality it
        is a new thread of its own, which becomes its current chat (no "(New chat.)" divider: each of its threads
        stands alone)."""
        from odie import threads
        if personality:
            async with self._new_thread_lock:
                before = self.current_thread(personality)
                new_thread = await self._new_thread(personality, date)
            self.store.audit("user", "new_chat", result_summary=f"{before or '-'} -> {new_thread}", session_id=new_thread)
            return new_thread
        sid = self.current_session_id(date)
        # The number is taken and its session made under the same lock a personality's new thread takes, so the two can
        # never be handed the same id (a personality's thread would otherwise become Odie's current chat).
        async with self._new_thread_lock:
            async with self.lock_for(sid):
                new_sid = threads.next_free_id(self.store, date)  # above every number in use that day, a personality's too
                self._set_segment(date, threads.segment_of(new_sid))
            await self._ensure_session(new_sid)
        self.invalidate_prompt()
        await self.post_message(NEW_CHAT, session_id=new_sid)
        self.store.audit("user", "new_chat", result_summary=f"{sid} -> {new_sid}")
        return new_sid

    def _reserved_tool_names(self) -> dict[str, str]:
        """Tool names Odie already has, which an MCP server may not shadow (ADK keeps the last one registered)."""
        names = {n: "Odie" for n in (*GATED_TOOLS, *addons.tool_names())}
        for t in self.agent.tools:
            if not getattr(t, "_odie_plugin", False) and getattr(t, "name", None):
                names[t.name] = "Odie"
        for n in ("load_skill", "unload_skill", "load_skill_resource", "list_skills", "adk_request_confirmation"):
            names[n] = "Odie"
        return names

    def _all_tool_names(self) -> dict[str, str]:
        """Every tool name in use: Odie's own, each loaded skill's and each app's. A new skill's tools may not reuse one."""
        names = self._reserved_tool_names()
        for e in self.plugins.get("skills", []):
            names.update({t: f"the {e.name} skill" for t in e.tools})
        for e in self.plugins.get("servers", []):
            names.update({t["name"] if isinstance(t, dict) else str(t): f"the {e.name} app" for t in getattr(e, "tools", [])})
        return names

    def _spawn(self, coro) -> None:
        task = asyncio.create_task(coro)
        self._background.add(task)
        task.add_done_callback(self._background.discard)

    async def _close_later(self, toolsets: list, delay: float) -> None:
        await asyncio.sleep(delay)
        for t in toolsets:
            try:
                await t.close()
            except Exception:  # noqa: BLE001
                log.warning("closing an old plugin toolset failed", exc_info=True)

    async def _retry_later(self) -> None:
        await asyncio.sleep(self.retry_every)
        await self.load_plugins()

    async def load_plugins(self) -> dict:
        """(Re)build what the user can plug in: skills and MCP servers. One reload runs at a time. The new tool
        list is built in full, then swapped in with one assignment; ADK picks it up at the turn's next step.
        Old connections stay open for close_grace seconds, for a call already in flight. A server that failed
        (the vault not up yet at boot) is retried in the background. Never raises."""
        from google.adk.tools.skill_toolset import SkillToolset

        from odie.plugins.mcp import load_servers
        from odie.skills import build_skill_toolset
        from odie.skills.registry import discover
        async with self._plugins_lock:
            try:
                skills = discover(self.store)
                reserved = self._reserved_tool_names()
                for e in skills:
                    if e.status == "ok":
                        reserved.update({t: f"the {e.name} skill" for t in e.tools})
                servers = await load_servers(reserved=reserved, smart=lambda session_id: approvals_mode.runs_free(self.store, session_id),
                                             allowed=self._app_allowed, may_share=self._apps_may_share,
                                             could_clash=self._apps_could_clash, advice=self._clash_advice())
                ok = [e for e in servers if e.status == "ok"]
                skill_ts = build_skill_toolset(skills, extra_skills=[e.skill for e in ok if e.skill],
                                               extra_tools=[e.toolset for e in ok if e.skill], left_out_in=self._skills_off)
            except Exception:  # noqa: BLE001
                log.warning("loading plugins failed", exc_info=True)
                return self.plugins
            pinned = [e.toolset for e in ok if not e.skill]
            for t in (skill_ts, *pinned):
                t._odie_plugin = True
            old = [t for t in self.agent.tools if getattr(t, "_odie_plugin", False) or isinstance(t, SkillToolset)]
            old_connections = self._plugin_toolsets
            self.agent.tools = [*(t for t in self.agent.tools if t not in old), skill_ts, *pinned]
            self._plugin_toolsets = [e.toolset for e in ok]
            self._spawn(self._close_later([*old, *old_connections], self.close_grace))
            self.plugins = {"skills": skills, "servers": servers}
            from odie.plugins import access
            access.remember_tools(self.store, {e.name: list(e.tools) for e in servers})  # kept if one fails later
            self.invalidate_prompt()
            failed = any(e.status == "failed" for e in servers)
            self._retries_left = self._retries_left - 1 if failed else 8
            if failed and self._retries_left > 0:
                self._spawn(self._retry_later())
            return self.plugins

    def _apps_stop(self, tool, args, tool_context) -> dict | None:
        """A background turn's first check before a tool runs: a connected app switched off for whoever the turn runs
        for (everyday Odie, or the personality whose watch it is) never runs (odie.plugins.access.refusal); anything
        else goes on to the turn's guard.
          echo, its server on for Mira alone -> {"error": "tester is switched off for Odie, …"}
          now, or an app on for Odie         -> None"""
        from odie.plugins import access
        off_here = access.refusal(self.store, tool, args, session_id_of(tool_context))
        if off_here is None:
            return None
        self.store.audit("agent", "tool_refused", tool=tool.name, result_summary="app switched off for Odie")
        return {"error": off_here}

    def _app_allowed(self, server: str, session_id: str | None) -> bool:
        """Whether a chat may use a connected app: the switch of whoever the thread belongs to (odie.plugins.access).
          ("work-mail", a thread of Mira's), on for her alone -> True
          ("work-mail", an everyday thread)                  -> False
          ("home-mail", None: a listing outside any chat)     -> everyday Odie's switch"""
        from odie.plugins import access
        return access.allowed_in(self.store, server, session_id)

    def _apps_may_share(self, first: str, second: str) -> bool:
        """Whether two connected apps may both load with the same tool names: no one has both switched on
        (odie.plugins.access.no_one_has_both).
          ("mail", "mail-2"), mail Odie's alone and mail-2 Mira's alone -> True
          ("mail", "mail-2"), both on for Odie                         -> False"""
        from odie.plugins import access
        return access.no_one_has_both(self.store, first, second)

    def _clash_advice(self) -> str:
        """What a clash's words say to do: with personalities, a server can also be switched off for one of them;
        with none, only the whole server's switch is there.
          Mira exists      -> "Only one of them can be on for each one: switch one of the two off, or off for whoever…"
          no personalities -> "Only one of them can be on: switch one of the two off." """
        from odie import personalities
        from odie.plugins.mcp import ONE_OF_TWO, ONLY_ONE
        if personalities.list_all(self.store):
            return ONE_OF_TWO
        return ONLY_ONE

    def _apps_could_clash(self, first: str, second: str) -> bool:
        """Whether two connected apps could list the same tool names, from what is known of them beyond this load: the
        names each listed last time, else whether they look like one service (odie.plugins.access.could_clash).
          ("mail", "mail-2"), both listed send_email before -> True
          ("mail", "notes"), nothing in common              -> False"""
        from odie.plugins import access
        from odie.plugins.mcp import read_config
        configured, _ = read_config()
        return access.could_clash(first, second, configured, access.known_tools(self.store))

    def _skills_off(self, session_id: str | None) -> frozenset[str]:
        """The apps' skills a chat's catalog leaves out: those of the apps off for its owner (odie.plugins.access).
          a thread of Mira's, home-mail off for her -> {"mcp-home-mail"}
          an everyday thread, nothing off for Odie  -> {}"""
        from odie.plugins import access
        return access.skills_off_in(self.store, session_id)

    async def reload_addon_tools(self, name: str) -> None:
        """Rebuild one add-on's tools (after its login changed, say), swap them in, and close the old ones so a
        connection with the old credentials doesn't linger."""
        addon = next((a for a in addons.active() if a.name == name), None)
        if addon is None:
            return
        tools = list(self.agent.tools)
        old = [t for t in tools if getattr(t, "_odie_addon", None) == name]
        at = tools.index(old[0]) if old else len(tools)  # in the same place, so the model sees the tools in the same order
        kept = [t for t in tools if t not in old]
        self.agent.tools = kept[:at] + addons.tools_of(addon, self.store) + kept[at:]
        for t in old:
            close = getattr(t, "close", None)
            if close is None:
                continue
            try:
                result = close()
                if asyncio.iscoroutine(result):
                    await result
            except Exception:  # noqa: BLE001
                log.warning("closing an old %s tool failed", name, exc_info=True)

    async def close(self) -> None:
        for task in list(self._background):
            task.cancel()
        for t in self._plugin_toolsets:
            try:
                await t.close()
            except Exception:  # noqa: BLE001
                log.warning("closing a plugin toolset failed", exc_info=True)
        await self.runner.close()
