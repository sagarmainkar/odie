"""Emoji reactions in a chat, both ways.

The user puts an emoji on one of Odie's replies. It is saved here at once, so it shows on every device. Then Odie reads it
in a turn of its own (OdieRunner.chat with via="reaction"), judging it by the reply it sits on: a 👍 on "Shall I remind you
at 6?" is a yes. The user always sees that it was read: words when the reply asked something, else an emoji back beside
theirs (answer). One the app never got to send is mentioned in the next message's hidden context (untold_lines).

Odie puts an emoji on the user's message by writing a mark in its reply: <react:❤️>. The mark is taken out everywhere the
reply leaves the server and the emoji goes on the user's message instead, or beside the user's emoji when it answers one.
A reply that is only the mark shows no bubble at all. The model's own history keeps the marks, and in older chats
<quiet>, which was the answer to a reaction that needed no words.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from odie.store.db import Store, now_iso

VIA = "reaction"  # ChatIn.via, and what odie.agent.turn.SENT_VIA says during such a turn
EMOJI_MAX = 12    # characters: a family emoji is 7 to 11 joined ones
QUOTE_MAX = 700   # characters of the reply quoted to the model; its end matters most, a question sits there

SEEN = "👀"        # what goes back when the model left nothing to see: "I saw it"

MARK_START = "<react:"
QUIET = "<quiet>"
_MARK = re.compile(r"[ \t]*<react:\s*([^<>\n]{1,24}?)\s*>[ \t]*|[ \t]*<quiet>[ \t]*", re.I)
LONGEST_MARK = 40  # characters; the stream holds back at most this much while a mark may be forming


def is_emoji(text: str) -> bool:
    """Whether a text is one or more emoji and nothing else, so no words can come in as a reaction:
      "👍" -> True;  "❤️" -> True;  "👨‍👩‍👧" -> True;  "👍🏽" -> True;  "" -> False;  "ok" -> False;  "👍 send it" -> False"""
    if not text or len(text) > EMOJI_MAX:
        return False
    kinds = [unicodedata.category(ch) for ch in text]
    allowed = {"So", "Sk", "Mn", "Cf"}  # pictures, skin tones, the "draw it in colour" mark, the joiner
    return "So" in kinds and all(kind in allowed for kind in kinds)


@dataclass(frozen=True)
class OnReply:
    """The reply a reaction sits on: the chat it is in, its lasting name there, and its words."""
    session_id: str
    key: str
    words: str


# --- the user's emoji on a reply ---

def save(store: Store, session_id: str, message_key: str, emoji: str) -> None:
    """Puts the user's emoji on a reply, in place of the one before; "" takes it off. A new emoji is unread again,
    and Odie's answer to the old one goes."""
    if not emoji:
        store.execute("delete from reactions where session_id=? and message_key=?", (session_id, message_key))
        return
    store.execute("insert into reactions(session_id, message_key, emoji, created_at, told_at) values (?,?,?,?,null) "
                  "on conflict(session_id, message_key) do update set emoji=excluded.emoji, created_at=excluded.created_at, "
                  "told_at=null, answer=null",
                  (session_id, message_key, emoji, now_iso()))


def take(store: Store, session_id: str, message_key: str, emoji: str) -> bool:
    """Marks a reaction as read by Odie, once: True for the first caller, False when it was read already, taken back or
    changed since (so two devices, or a retry, never act on one 👍 twice)."""
    told = store.execute("update reactions set told_at=? where session_id=? and message_key=? and emoji=? and told_at is null",
                         (now_iso(), session_id, message_key, emoji))
    return told.rowcount == 1


def answer(store: Store, session_id: str, message_key: str, emoji: str, back: str) -> bool:
    """Puts Odie's emoji beside the user's. False, and nothing saved, when theirs was taken back or changed while Odie
    was reading it."""
    put = store.execute("update reactions set answer=? where session_id=? and message_key=? and emoji=?",
                        (back, session_id, message_key, emoji))
    return put.rowcount == 1


def with_reactions(store: Store, session_id: str, lines: list[dict]) -> list[dict]:
    """History lines with the user's emoji put on the replies they sit on, as "reaction", and Odie's beside it, as
    "back"."""
    rows = store.query("select message_key, emoji, answer from reactions where session_id=?", (session_id,))
    found = {row["message_key"]: row for row in rows}
    for line in lines:
        row = found.get(line.get("key") or "")
        if row is None or line.get("role") != "odie":
            continue
        line["reaction"] = row["emoji"]
        if row["answer"]:
            line["back"] = row["answer"]
    return lines


def untold_lines(store: Store, session_id: str, replies: dict[str, str]) -> str:
    """For the next message's hidden context: the reactions Odie hasn't read, each with the start of its reply; they
    count as read from here. replies: the chat's replies by key. "" when there are none.
      a ❤️ on "Your train is confirmed." -> '\\n[the user reacted ❤️ to your reply "Your train is confirmed."]' """
    rows = store.query("select message_key, emoji from reactions where session_id=? and told_at is null order by created_at",
                       (session_id,))
    out = ""
    for row in rows:
        reply = replies.get(row["message_key"])
        if reply is not None and take(store, session_id, row["message_key"], row["emoji"]):
            out += f'\n[the user reacted {row["emoji"]} to your reply "{quoted(reply, 120)}"]'
    return out


def quoted(reply: str, limit: int = QUOTE_MAX) -> str:
    """A reply on one line for the model to recognise: drawn blocks left out, a long one cut in the middle, because its
    end holds the question."""
    words = " ".join(re.sub(r"```.*?(```|$)", " (a drawn block) ", reply, flags=re.S).split())
    if len(words) <= limit:
        return words
    head = limit // 3
    return f"{words[:head].rstrip()} … {words[-(limit - head):].lstrip()}"


def message_for_model(emoji: str, reply: str) -> str:
    """What the model reads when the user reacts; the hidden context and HOW_TO_READ come after it."""
    return f'The user put {emoji} on your reply: "{quoted(reply)}"'


HOW_TO_READ = (
    "\n[A reaction, not a typed message. Read the emoji by that reply. Never stay silent: they must see that you noticed.\n"
    "- The reply asked or offered one thing: 👍 ✅ 🙏 or similar is yes, so do it now with your tools; 👎 ❌ is no, so say in "
    "a few words that you left it.\n"
    "- The reply asked an open question, anywhere in it (\"what shall we start with?\", \"how did it go?\"): an emoji only "
    "answers half of it. Take its mood as the answer and carry on in one short sentence, in words.\n"
    "- The reply only told them something: answer with one emoji that fits, written <react:🙌>, and nothing else.\n"
    "- 🤔 😕: explain that reply more simply, in a sentence or two. 👎 on information: ask what was wrong.\n"
    "- It could mean two things (the reply gave a choice, or the emoji doesn't fit): don't guess. Ask one short question, "
    "with an actions block of 2 or 3 buttons when the answers are few.\n"
    "An emoji is never the go-ahead to send, pay, order, publish or delete: call the tool so its card asks, and say the "
    "card needs their tap.]"
)


# --- Odie's emoji on the user's message ---

def emoji_in(text: str) -> str:
    """The emoji Odie's reply puts on the user's message: "<react:❤️> Glad it helped." -> "❤️"; no mark, or one that
    holds words -> ""."""
    for match in _MARK.finditer(text or ""):
        found = (match.group(1) or "").strip()
        if is_emoji(found):
            return found
    return ""


def without_marks(text: str) -> str:
    """A reply as the user sees it, its marks taken out with the spaces around them:
      "<react:❤️>" -> "";  "<react:🎉> Well done!" -> "Well done!";  "Sure. <react:👍> Done." -> "Sure. Done.";
      "<tone:warm><react:❤️>" -> "" """
    if not text or "<" not in text:
        return text

    def gap(match: re.Match) -> str:
        before = match.string[:match.start()]
        after = match.string[match.end():]
        in_a_line = bool(before) and not before.endswith("\n") and bool(after) and not after.startswith("\n")
        return " " if in_a_line else ""
    cleaned, count = _MARK.subn(gap, text)
    if count == 0:
        return text
    from odie import voice_libra
    if not voice_libra.hidden(cleaned).strip():  # only a tone for the voice is left: nothing to show or say
        return ""
    if _MARK.match(text):
        return cleaned.lstrip("\n")
    return cleaned


def _held_from(text: str) -> int | None:
    """Where the end of a streamed text that may be a mark starts, or None:
      "Hi <rea" -> 3;  "<react:❤" -> 0;  "a < b" -> None;  "<div" -> None"""
    start = text.rfind("<")
    if start < 0 or len(text) - start > LONGEST_MARK:
        return None
    tail = text[start:].lower()
    forming = MARK_START.startswith(tail) or QUIET.startswith(tail)
    inside = tail.startswith(MARK_START) and ">" not in tail and "\n" not in tail
    return start if forming or inside else None


class StreamedMarks:
    """The streamed reply's pieces without their marks. A piece that ends partway into what may be a mark holds that
    end back until the next piece shows whether it is one; the finished text comes whole after the pieces, so nothing
    held is ever lost.
      feed("<reac") -> "";  feed("t:❤️>Glad ") -> "Glad ";  feed("it helped") -> "it helped" """

    def __init__(self) -> None:
        self._held = ""

    def feed(self, piece: str) -> str:
        text = self._held + piece
        self._held = ""
        start = _held_from(text)
        if start is not None:
            self._held = text[start:]
            text = text[:start]
        return without_marks(text)

    def whole(self, text: str) -> str:
        self._held = ""
        return without_marks(text)
