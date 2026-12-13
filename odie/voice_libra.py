"""The voice markup the chat model writes when the voice has styles (Libra-TTS on the voice server, odie/voice_url.py),
and Libra's known voices, tones and tags.

The markup: a reply may open with a tone marker, <tone:wry>, change it later with another (each one holds until the
next), set the pace the same way, <pace:slow> / <pace:fast> / <pace:normal>, and carry sound tags where they happen,
<laugh>, <sigh>. Nobody sees them: every screen hides them (web drawnText, the Mac's reply parts, pushes, the
terminal, thread snippets). Libra hears them: the tone becomes its style, the pace its pace, and the tags are
performed. Any other voice gets them stripped. Only these known markers count, so any other <something> a reply has
stays as it is."""
from __future__ import annotations

import asyncio
import re
import tempfile
from dataclasses import dataclass
from pathlib import Path

DEFAULT_VOICE = "nina"
VOICES = [
    {"id": "nina", "label": "Nina", "group": "female"},
    {"id": "sofia", "label": "Sofia", "group": "female"},
    {"id": "aliya", "label": "Aliya", "group": "female"},
    {"id": "maya", "label": "Maya", "group": "female"},
    {"id": "omar", "label": "Omar", "group": "male"},
    {"id": "jon", "label": "Jon", "group": "male"},
    {"id": "bob", "label": "Bob", "group": "male"},
    {"id": "sam", "label": "Sam", "group": "male"},
]
TONES = ["warm", "cheerful", "excited", "sad", "frightened", "calm", "serious", "wry", "tender", "whispering",
         "dramatic", "documentary"]
TAGS = ["laugh", "chuckle", "giggle", "snicker", "sigh", "gasp", "breath", "heavy breath", "exhales", "phew",
        "short pause", "long pause", "cough", "throat-clearing", "sneeze", "yawn", "sob", "cry", "whimper", "groan",
        "tsk", "shout"]
# The tags the chat model is offered: the ones that suit a conversation, each heard performed (not read out) on the
# voice server on 8 Dec. All of TAGS are still hidden and spoken. Left out: cough, sneeze, throat-clearing and heavy
# breath (not feelings), shout (it shouts the words after it) and sob (it added almost nothing to a clip; cry does it).
CHAT_TAGS = ["laugh", "chuckle", "giggle", "snicker", "sigh", "gasp", "breath", "exhales", "phew", "yawn", "cry",
             "whimper", "groan", "tsk", "short pause", "long pause"]
# How quickly a stretch of a reply is said: <pace:slow> until the next pace marker. "normal" goes back to Libra's own.
# Libra's pace is "slow" or "fast" and needs a style beside it; the Settings speed is still applied on top (quicken).
PACES = ["slow", "normal", "fast"]

# Cyrillic letters that look like Latin ones. Chat models sometimes write a marker with them ("tonе" with a Cyrillic е,
# seen live 28 Nov), and then it showed in chat and was read aloud. Markers match either letter.
_LOOKALIKES = {"a": "\u0430", "c": "\u0441", "e": "\u0435", "i": "\u0456", "o": "\u043e", "p": "\u0440",
               "x": "\u0445", "y": "\u0443"}
_TO_LATIN = str.maketrans({cyrillic: latin for latin, cyrillic in _LOOKALIKES.items()})


def _either_letter(word: str) -> str:
    """A regex for `word` that also matches it written with Cyrillic lookalikes. "tone" -> "t[oо]n[eе]";
    "short pause" -> "sh[oо]rt\\ p[aа]us[eе]"."""
    parts = []
    for letter in word:
        if letter in _LOOKALIKES:
            parts.append(f"[{letter}{_LOOKALIKES[letter]}]")
        else:
            parts.append(re.escape(letter))
    return "".join(parts)


def latin(text: str) -> str:
    """`text` with Cyrillic lookalikes turned into the Latin letters they imitate. "tonе" (Cyrillic е) -> "tone"."""
    return text.translate(_TO_LATIN)


# The tone marker opens with "<", or (models slip) with ":" or nothing before a word start: ":tone:calm>" after a chart
# was seen live 29 Nov. "baritone:calm>" isn't one: "tone" there is inside a word. A space after the "<" is a slip too:
# "< tone:warm>" was seen live 8 Dec in Talk, and matching only from "tone" left the "<" in every reply. So spaces
# after the "<" belong to the marker, for a tone and for a sound tag ("< laugh>").
_TONE_OPENING = r"(?:<[ \t]*|:|\b)"
_TONE_PATTERN = _TONE_OPENING + _either_letter("tone") + ":(" + "|".join(_either_letter(t) for t in TONES) + ")>"
# The pace marker takes the same slips as the tone marker: "< pace:slow>", ":pace:fast>", "pacе" (Cyrillic е), any case.
_PACE_PATTERN = _TONE_OPENING + _either_letter("pace") + ":(" + "|".join(_either_letter(p) for p in PACES) + ")>"
_TAG_PATTERN = r"<[ \t]*(?:" + "|".join(_either_letter(t) for t in TAGS) + ")>"
TONE_MARKER = re.compile(_TONE_PATTERN, re.IGNORECASE)
PACE_MARKER = re.compile(_PACE_PATTERN, re.IGNORECASE)
TAG_MARKER = re.compile(_TAG_PATTERN, re.IGNORECASE)
# a tone or pace marker, with the tone in group 1 or the pace in group 2: what splits a reply into stretches
SETTING_MARKER = re.compile(f"{_TONE_PATTERN}|{_PACE_PATTERN}", re.IGNORECASE)
ANY_MARKER = re.compile(f"{_TONE_PATTERN}|{_PACE_PATTERN}|{_TAG_PATTERN}", re.IGNORECASE)
# one marker, then a run of markers (spaces between them allowed) with the spaces before it in group 1
_ONE_MARKER = f"(?:{_TONE_PATTERN}|{_PACE_PATTERN}|{_TAG_PATTERN})"
_MARKER_WITH_SPACES = re.compile(f"([ \t]*){_ONE_MARKER}(?:[ \t]*{_ONE_MARKER})*", re.IGNORECASE)
_MARKER_AT_END = re.compile(f"[ \t]*{_ONE_MARKER}(?:[ \t]*{_ONE_MARKER})*$", re.IGNORECASE)
_SPACES_BEFORE_PUNCTUATION = re.compile(r"[ \t]+([.,!?;:])")
_DOUBLE_SPACES = re.compile(r"[ \t]{2,}")


def tone_of(text: str) -> str | None:
    """The tone a reply asks for: its first tone marker, else None. "<tone:wry>You paid twice?" -> "wry";
    "<TONE:Calm>Breathe." -> "calm"; "Plain answer." -> None; "<tone:grumpy>Hi" -> None (not a Libra tone)."""
    found = TONE_MARKER.search(text)
    if found is None:
        return None
    return latin(found.group(1)).lower()


def pace_of(text: str) -> str | None:
    """The pace a piece of text asks for: its first pace marker, else None. "<pace:slow>Take your time." -> "slow";
    "< PACE:Fast>Go!" -> "fast"; "Plain." -> None; "<pace:crawl>Hi" -> None (not a pace)."""
    found = PACE_MARKER.search(text)
    if found is None:
        return None
    return latin(found.group(1)).lower()


def tidy(text: str) -> str:
    """The text after markers came out: no space left before punctuation, no double spaces, no blank ends.
    "Oh  , really" -> "Oh, really"; "  Hi " -> "Hi"."""
    text = _SPACES_BEFORE_PUNCTUATION.sub(r"\1", text)
    text = _DOUBLE_SPACES.sub(" ", text)
    return text.strip()


def hidden(text: str) -> str:
    """The reply as people see it: every tone marker, pace marker and sound tag taken out. "<tone:wry>You paid twice?
    <laugh> <pace:slow>No harm." -> "You paid twice? No harm."; "a <b>bold</b> move" -> unchanged (not Libra markup)."""
    if not ANY_MARKER.search(text):
        return text
    return tidy(ANY_MARKER.sub("", text))


_WHOLE_MARKERS = ([f"<tone:{tone}>" for tone in TONES] + [f"<pace:{pace}>" for pace in PACES]
                  + [f"<{tag}>" for tag in TAGS])


def could_be_marker(start: str) -> bool:
    """Whether text that ends a streamed piece may be the first part of a marker still on its way, so it is held back
    until the next piece shows. "<to" -> True; "<tone:w" -> True; "<pace:sl" -> True; "<lau" -> True;
    "<tonе" (Cyrillic е) -> True; "<div" -> False; "< 5" -> False."""
    lowered = latin(start).lower()
    return any(marker.startswith(lowered) for marker in _WHOLE_MARKERS)


def _markers_out(text: str) -> str:
    """`text` with its markers taken out, each run of them with the spaces before it, unless a word starts right after
    the run: then the spaces stay, so the words either side don't run together.
    "Oh <laugh>, fine." -> "Oh, fine."; "Okay. <pace:slow>Breathe" -> "Okay. Breathe"; "Hi <tone:sad> there" -> "Hi
    there"; "you. <pace:normal><tone:excited>Oh" -> "you. Oh"."""
    def gone(found: re.Match) -> str:
        after = text[found.end():found.end() + 1]
        if after.isalnum():
            return found.group(1)
        return ""
    return _MARKER_WITH_SPACES.sub(gone, text)


class StreamHider:
    """Hides the markup in a reply that arrives in pieces (the terminal's streamed words). A piece that ends in what
    could be the start of a marker keeps that part back until the next piece completes or rules it out; a marker that
    ends a piece waits too, until the next piece shows whether a word follows it (_markers_out); and spaces at a
    piece's end wait, so a marker that follows takes them away with it (no double space where it was). Spaces before
    the first word are dropped: "<tone:sad><sigh> Sorry." starts "Sorry.", not " Sorry.".
    feed("<to") -> ""; feed("ne:wry>Hi <la") -> "Hi"; feed("ugh> ok") -> " ok"; flush() -> ""."""

    def __init__(self) -> None:
        self.held = ""
        self.started = False

    def feed(self, piece: str) -> str:
        text = self.held + piece
        self.held = ""
        cut = text.rfind("<")
        if cut != -1 and ">" not in text[cut:] and could_be_marker(text[cut:]):
            self.held = text[cut:]
            text = text[:cut]
        ending = _MARKER_AT_END.search(text)
        if ending is not None:
            self.held = text[ending.start():] + self.held
            text = text[:ending.start()]
        shown = _markers_out(text)
        kept = shown.rstrip(" \t")
        self.held = shown[len(kept):] + self.held
        if not self.started:
            kept = kept.lstrip(" \t")
            self.started = bool(kept)
        return kept

    def flush(self) -> str:
        rest = _markers_out(self.held)
        self.held = ""
        return rest


def for_libra(text: str) -> str:
    """The reply as Libra hears it: tone and pace markers go (they travel as the style and the pace), the sound tags
    stay, written the way Libra knows them. "<tone:wry>You paid twice? <Laugh> <pace:slow>No harm." -> "You paid
    twice? <laugh> No harm."."""
    without_settings = SETTING_MARKER.sub("", text)
    lowered = TAG_MARKER.sub(_tag_as_libra_knows_it, without_settings)
    return tidy(lowered)


@dataclass(frozen=True)
class Stretch:
    """A run of a reply said one way: its words (sound tags kept), the tone and the pace in force there."""
    text: str
    tone: str | None
    pace: str | None


def stretches(text: str, tone: str | None = None, pace: str | None = None) -> list[Stretch]:
    """`text` cut where a tone or pace marker is written, each stretch said in the tone and pace in force there: a
    marker holds until the next one of its kind. Before any tone marker, the reply's first tone counts (it opens the
    reply), else `tone`; before any pace marker, `pace`. "normal" ends a pace (None). Stretches with nothing to say
    are dropped.
    "<tone:warm>Ha! <tone:sad>But Bruno… <pace:slow>I'm sorry." -> [("Ha!", warm, None), ("But Bruno…", sad, None),
    ("I'm sorry.", sad, slow)]; "Plain." with tone "calm" -> [("Plain.", calm, None)]."""
    opening = tone_of(text)
    if opening is not None:
        tone = opening
    found: list[Stretch] = []
    start = 0
    for marker in SETTING_MARKER.finditer(text):
        _keep(found, text[start:marker.start()], tone, pace)
        if marker.group(1) is not None:
            tone = latin(marker.group(1)).lower()
        else:
            pace = _pace_or_none(marker.group(2))
        start = marker.end()
    _keep(found, text[start:], tone, pace)
    return found


def _pace_or_none(written: str) -> str | None:
    """A pace marker's word as the pace Libra is asked for: "slow" -> "slow"; "Fаst" (Cyrillic а) -> "fast";
    "normal" -> None (Libra's own pace)."""
    pace = latin(written).lower()
    if pace == "normal":
        return None
    return pace


def _keep(found: list[Stretch], piece: str, tone: str | None, pace: str | None) -> None:
    """Adds one stretch, said as for_libra says it, unless it has nothing to say; a stretch said just like the one
    before joins it. "Hi." after ("Oh.", warm, None) with warm, None -> ("Oh. Hi.", warm, None); "  " -> nothing."""
    spoken = for_libra(piece)
    if not has_words(spoken):
        return
    if found and (found[-1].tone, found[-1].pace) == (tone, pace):
        found[-1] = Stretch(f"{found[-1].text} {spoken}", tone, pace)
        return
    found.append(Stretch(spoken, tone, pace))


def _tag_as_libra_knows_it(found: re.Match) -> str:
    """One sound tag written Libra's way: Latin letters, lower case, no space after the "<".
    "<Laugh>" -> "<laugh>"; "< sigh>" -> "<sigh>"."""
    name = found.group(0)[1:-1].strip()
    return "<" + latin(name).lower() + ">"


def keeping_markers(clean, text: str) -> str:
    """`clean(text)` with the markers kept whole: the read-aloud cleaners drop symbols such as ">" and "_" that the
    markers are made of. Each marker is swapped for a placeholder of plain letters first, then put back.
    keeping_markers(lambda t: t.replace(">", ""), "Hi <laugh> there") -> "Hi <laugh> there"."""
    kept: list[str] = []

    def park(found: re.Match) -> str:
        kept.append(found.group(0))
        return f" QQLIBRA{len(kept) - 1}QQ "

    parked = ANY_MARKER.sub(park, text)
    cleaned = clean(parked)
    for number, marker in enumerate(kept):
        cleaned = cleaned.replace(f"QQLIBRA{number}QQ", marker)
    return tidy(cleaned)


# ── Settings: the tone used when a reply names none ──
def settings_tone(settings: dict) -> str | None:
    """The tone chosen in Settings, used when a reply names none: {"server_style": "calm"} -> "calm"; {} -> None;
    {"server_style": "grumpy"} -> None (not a Libra tone)."""
    chosen = str(settings.get("server_style") or "").strip().lower()
    if chosen in TONES:
        return chosen
    return None


def pace_to_use(asked: str | None, text: str) -> str | None:
    """The pace Libra is asked for: the one the caller passed (Talk sends the pace in force with each sentence), else
    the text's own marker, else none. "normal" (or a word that isn't a pace) is none: Libra's own pace.
    asked "slow" -> "slow"; nothing asked, "<pace:fast>Go!" -> "fast"; asked "normal" -> None; asked "crawl" -> None."""
    if asked and asked.strip().lower() in PACES:
        return _pace_or_none(asked.strip())
    marked = pace_of(text)
    if marked is not None:
        return _pace_or_none(marked)
    return None


def tone_to_use(asked: str | None, text: str, settings: dict) -> str | None:
    """The style Libra speaks a piece of text in: the tone the caller passed (the Mac sends the reply's tone with each
    sentence), else the text's own marker, else the Settings tone, else none.
    asked "wry" -> "wry"; nothing asked, "<tone:sad>…" -> "sad"; nothing asked, no marker, Settings "calm" -> "calm";
    asked "grumpy" (not a tone), no marker, no Settings tone -> None."""
    if asked and asked.strip().lower() in TONES:
        return asked.strip().lower()
    marked = tone_of(text)
    if marked is not None:
        return marked
    return settings_tone(settings)


# ── How quickly it talks ──
# Libra reads like a storyteller: unhurried. Odie is talked to, so its speech is played a little quicker, with the
# pitch kept (ffmpeg's atempo). Libra's own "fast" pace changes the reading too, and has no "a little": it is what a
# <pace:fast> marker asks for, and the Settings speed is applied on top of it, so a marker moves relative to the
# speed he chose (measured 8 Dec on one sentence: slow 4.8 s, Libra's own 4.2 s, fast 3.7 s, before the speed).
SPEEDS = {"normal": 1.0, "brisk": 1.1, "quick": 1.2}
DEFAULT_SPEED = "brisk"


def settings_speed(settings: dict) -> str:
    """The speed chosen in Settings → Voice: {"server_speed": "quick"} -> "quick"; {} -> "brisk" (the
    default, a tenth quicker); {"server_speed": "zoom"} -> "brisk"."""
    chosen = str(settings.get("server_speed") or "").strip().lower()
    if chosen in SPEEDS:
        return chosen
    return DEFAULT_SPEED


async def quicken(wav: bytes, speed: str) -> bytes:
    """`wav` played `speed` quicker with its pitch kept, through ffmpeg. "normal" (or no ffmpeg, or ffmpeg failing)
    gives the WAV back as it was: a voice at its own speed beats no voice. "brisk" -> about 10% shorter."""
    factor = SPEEDS.get(speed, 1.0)
    if factor == 1.0:
        return wav
    # written to a file, not a pipe: a piped WAV has no lengths in its header, and the Mac app's reader refuses that
    with tempfile.TemporaryDirectory() as folder:
        out = Path(folder) / "quicker.wav"
        try:
            process = await asyncio.create_subprocess_exec(
                "ffmpeg", "-loglevel", "error", "-i", "pipe:0", "-filter:a", f"atempo={factor}", str(out),
                stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
        except FileNotFoundError:
            return wav
        await process.communicate(wav)
        if process.returncode != 0 or not out.exists():
            return wav
        return out.read_bytes()


def has_words(spoken: str) -> bool:
    """Whether a piece of text has anything to say: a letter or digit, or a sound tag. A lone "—" or "…" (a sentence
    split leaves those) is nothing, and isn't sent to Libra. "Okay." -> True; "<laugh>" -> True; "—" -> False."""
    return re.search(r"\w", spoken) is not None
