"""Boards drawn through show_blocks, and the tag that stands for one in a reply.

The model hands show_blocks a list of blocks; once odie.blocks.check finds no problem, the board is saved here and the
model gets back a short tag to paste on its own line where the board belongs:

    ::blocks{id="3f9a0c1d2e4b"}

The model's own history keeps that tag (a few tokens instead of the whole board). Everywhere the reply leaves the
server, expand() puts the board back in the tag's place as the ordinary ```odie-blocks fence, written by Python, so
its brackets are always right, and every client (web, Mac app, terminal) reads fences as before. A tag with no saved
board (mistyped, or made up) is dropped and logged, never shown.

Boards live in the boards table of Odie's own database (odie.store.schema.sql), each with the chat it was drawn in:
they survive a restart, and erasing a chat erases its boards (forget_session). A board is found by its id alone, as
a job's report drawn in one chat may be posted into another; the ids are random, so one chat can't name another's.
"""
from __future__ import annotations

import json
import logging
import re
import secrets
from collections.abc import Callable

from odie.store.db import Store, now_iso

log = logging.getLogger(__name__)

TAG_START = "::blocks{"
# A tag as the model pastes it, forgiving the slips seen in hermes-genui: spaces inside the braces, single or no
# quotes, and backticks around it (a model that thinks it is code).
_TAG = re.compile(r"`{0,3}::blocks\{\s*id\s*=\s*[\"']?([A-Za-z0-9_-]{1,40})[\"']?\s*\}`{0,3}")
# Anything else that starts like a tag (::blocks{whatever}): dropped too, so no half-made tag reaches the user.
_LOOSE_TAG = re.compile(r"`{0,3}::blocks\{[^}\n]{0,80}\}`{0,3}")
LONGEST_TAG = 100  # characters; the stream holds back at most this much while a tag may be forming


def tag_for(board_id: str) -> str:
    """The line the model pastes: tag_for("3f9a0c1d2e4b") -> '::blocks{id="3f9a0c1d2e4b"}'."""
    return f'::blocks{{id="{board_id}"}}'


def save(store: Store, session_id: str, blocks: list) -> str:
    """Save a checked board for a chat and return its new id (12 random hex characters)."""
    board_id = secrets.token_hex(6)
    store.execute("insert into boards(id, session_id, blocks_json, created_at) values(?,?,?,?)",
                  (board_id, session_id or "", json.dumps(blocks, ensure_ascii=False), now_iso()))
    return board_id


def blocks_of(store: Store, board_id: str) -> list | None:
    """A saved board's blocks, or None when no board has that id."""
    row = store.one("select blocks_json from boards where id=?", (board_id,))
    if row is None:
        return None
    return json.loads(row["blocks_json"])


def forget_session(store: Store, session_id: str) -> None:
    """Erase the boards drawn in a chat (the chat itself was erased)."""
    store.execute("delete from boards where session_id=?", (session_id,))


def has_tag(text: str) -> bool:
    """Whether a text holds something that starts like a tag: "A plan:\\n::blocks{id=\\"ab\\"}" -> True; "A plan." ->
    False."""
    return TAG_START in (text or "")


def fence_of(blocks: list) -> str:
    """A board as the ```odie-blocks fence the apps read. Backticks inside the blocks' text are written as \\u0060 (the
    same character to a JSON reader), so nothing inside can close the fence early.
      [{"type": "text", "text": "a"}] -> '```odie-blocks\\n[{"type": "text", "text": "a"}]\\n```'"""
    body = json.dumps(blocks, ensure_ascii=False).replace("`", "\\u0060")
    return f"```odie-blocks\n{body}\n```"


def expand(text: str, store: Store | None) -> str:
    """The text with each tag replaced by its board's fence, each on lines of its own; a tag with no saved board, and
    anything else shaped like a tag, is dropped (and logged). Text with no tag comes back as it is.
      'Your day:\\n::blocks{id="3f9a0c1d2e4b"}\\nEnjoy!' -> 'Your day:\\n```odie-blocks\\n[...]\\n```\\nEnjoy!'
      'Here: ::blocks{id="3f9a0c1d2e4b"}'                -> 'Here: \\n```odie-blocks\\n[...]\\n```'
      'See ::blocks{id="nosuchboard1"} below.'           -> 'See  below.'
      'Plain words.'                                     -> 'Plain words.'"""
    if not text or not has_tag(text):
        return text

    def board_for(match: re.Match) -> str:
        board_id = match.group(1)
        blocks = None
        if store is not None:
            blocks = blocks_of(store, board_id)
        if blocks is None:
            log.warning("dropped a board tag with no saved board: %s", board_id)
            return ""
        before = match.string[:match.start()]
        after = match.string[match.end():]
        lead = "" if before == "" or before.endswith("\n") else "\n"
        trail = "" if after == "" or after.startswith("\n") else "\n"
        return lead + fence_of(blocks) + trail

    expanded = _TAG.sub(board_for, text)
    if not has_tag(expanded):
        return expanded
    log.warning("dropped a malformed board tag")
    return _LOOSE_TAG.sub("", expanded)


def could_be_a_tag(tail: str) -> bool:
    """Decides whether the end of a streamed reply may be a tag still being written, so the stream holds it back
    until the next piece says. Worked examples:
      "::blo"                 -> True  (the start of "::blocks{")
      "`::blocks{id=\\"3f9"    -> True  (inside the braces, not closed yet)
      ":"                     -> True  (could be the first colon)
      "::blocks{id=\\"3f\\"} ok" -> False (closed: expand() takes it)
      ": then"                -> False (a colon in a sentence)
      "::blocks{" + 120 chars -> False (too long for a tag: shown as it is, and the final text drops it)"""
    bare = tail.lstrip("`")
    if not bare or len(tail) > LONGEST_TAG:
        return False
    if len(bare) <= len(TAG_START):
        return TAG_START.startswith(bare)
    if not bare.startswith(TAG_START):
        return False
    inside = bare[len(TAG_START):]
    return "}" not in inside and "\n" not in inside


class StreamedTags:
    """The streamed reply's pieces, with tags put right before the app sees them. A piece that ends partway into what
    may be a tag holds that end back until the next piece shows whether it is one. The app adds pieces up as they
    come, then takes the finished text (expanded whole) in their place, so a held end is never lost.
      feed("Your day:\\n::blo") -> "Your day:\\n"  (holds "::blo")
      feed('cks{id="3f9a0c1d2e4b"}\\n') -> "```odie-blocks\\n[...]\\n```\\n"
      feed("Plain: words") -> "Plain: words"  (": words" can't be a tag)"""

    def __init__(self, expand_text: Callable[[str], str]):
        self._expand = expand_text
        self._held = ""

    def feed(self, piece: str) -> str:
        text = self._held + piece
        self._held = ""
        start = _held_from(text)
        if start is not None:
            self._held = text[start:]
            text = text[:start]
        return self._expand(text)

    def whole(self, text: str) -> str:
        """The finished text, expanded whole; what was held is in it, so nothing stays held."""
        self._held = ""
        return self._expand(text)


def _held_from(text: str) -> int | None:
    """Where the end of a streamed text that may be a tag starts (backticks before it included), or None.
      "Your day:\\n::blo" -> 10;  "Plain: words" -> None;  "Day ``::blocks{id=" -> 4"""
    window_start = max(0, len(text) - LONGEST_TAG)
    for i in range(window_start, len(text)):
        if text[i] not in ":`":
            continue
        if could_be_a_tag(text[i:]):
            return i
    return None


def ids_in(text: str) -> list[str]:
    """The board ids of the tags in a text, in order: 'Drawn. …\\n::blocks{id="3f9a0c1d2e4b"}' -> ["3f9a0c1d2e4b"]."""
    return _TAG.findall(text or "")


def lost_board(drawn: list[str], said: str) -> str | None:
    """Decides whether a turn drew a board with show_blocks and then left every board out of its reply (the model
    forgot to paste the line), and if so which one to show after the reply anyway: the last one drawn (an earlier one
    was a draft it drew again). Worked examples:
      drawn ["3f9a"], reply 'Your day:\n::blocks{id="3f9a"}'  -> None    (pasted)
      drawn ["3f9a"], reply "Here's your day."                 -> "3f9a"  (forgotten: shown after the reply)
      drawn ["3f9a", "77b0"], reply pastes 77b0 only           -> None    (3f9a was a draft)
      drawn ["3f9a", "77b0"], reply pastes neither             -> "77b0"
      drawn [], any reply                                      -> None"""
    if not drawn:
        return None
    if ids_in(said):
        return None
    return drawn[-1]


def without_tags(text: str) -> str:
    """A text with its tags taken out, for show_blocks' answer as the step shows it (the board itself is in the reply):
    'Drawn. Now write …:\n::blocks{id="3f9a0c1d2e4b"}' -> 'Drawn. Now write …:\n'."""
    return _LOOSE_TAG.sub("", text or "")
