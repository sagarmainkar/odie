"""Effort, kept by Odie for each chat, so every app (the web app in any browser, the Mac app) sees and sends the same
choice. Six levels, from none to max (LEVELS); a chat that hasn't been set starts with the default, and the default is
the last choice made in any chat (low before the first). Kept in the store's settings as "chat.thinking":
{"default": level, "chats": {session_id: level}}, the latest KEEP chats only (an older chat that comes back starts from
the default again). It began as a Think harder switch (True/False); those saved values still read (level_of)."""
from __future__ import annotations

KEY = "chat.thinking"
KEEP = 300               # chats remembered; one a day plus the odd new chat or thread is under a year of them
LEVELS = ("none", "low", "medium", "high", "xhigh", "max")
FIRST_DEFAULT = "low"    # before any choice was made: what every turn got before there was a choice


def level_of(saved) -> str:
    """A saved or sent choice as a level. The old Think harder switch was True or False; a level is kept as its word.
      True -> "medium" (Think harder on);  False -> "low" (off, every turn's effort)
      "high" -> "high";  "xhigh" -> "xhigh"
      None, "ultra", 3 (nothing known) -> "low" """
    if saved is True:
        return "medium"
    if saved is False:
        return "low"
    if saved in LEVELS:
        return saved
    return FIRST_DEFAULT


def is_on(level: str) -> bool:
    """The one rule for the old on/off answer (the Mac app's switch and the live event's "on"): on means more effort
    than every turn gets by default, so the switch reads "Think harder" for medium and up.
      "medium", "high", "xhigh", "max" -> True;  "low", "none" -> False"""
    return LEVELS.index(level_of(level)) > LEVELS.index("low")


def _load(store) -> dict:
    saved = store.get_setting(KEY) or {}
    default = level_of(saved.get("default", FIRST_DEFAULT))
    chats = {str(sid): level_of(level) for sid, level in (saved.get("chats") or {}).items()}
    return {"default": default, "chats": chats}


def _save(store, default: str, chats: dict[str, str]) -> None:
    """Save the default and the chats, the latest KEEP only (the dict keeps them oldest first)."""
    while len(chats) > KEEP:
        oldest = next(iter(chats))
        del chats[oldest]
    store.set_setting(KEY, {"default": default, "chats": chats})


def forget(store, session_ids) -> None:
    """Drop these chats' own effort choices (threads that were erased); the default stays."""
    saved = _load(store)
    kept = {sid: level for sid, level in saved["chats"].items() if sid not in set(session_ids)}
    if len(kept) != len(saved["chats"]):
        _save(store, saved["default"], kept)


def default(store) -> str:
    """What a chat that hasn't been set starts with: the last choice made in any chat (low before the first)."""
    return _load(store)["default"]


def get(store, session_id: str) -> str:
    """This chat's effort: its own when it has one, else the default. Saves nothing.
      a chat set to high, default low   -> "high"
      a chat never set, default max     -> "max"
      a chat never set, nothing chosen  -> "low" """
    saved = _load(store)
    chats = saved["chats"]
    if session_id in chats:
        return chats[session_id]
    return saved["default"]


def put(store, session_id: str, level) -> str:
    """Set this chat's effort, and make it the default for chats that haven't been set. Returns it. An old True/False
    is read as medium/low (level_of)."""
    chosen = level_of(level)
    saved = _load(store)
    chats = saved["chats"]
    chats.pop(session_id, None)  # re-added at the end: the most recently changed chats are the ones kept
    chats[session_id] = chosen
    _save(store, chosen, chats)
    return chosen


def settle(store, session_id: str) -> str:
    """This chat's effort for a turn about to run. A chat that hasn't been set keeps the default it starts with from
    now on, so a later change in another chat doesn't change it halfway. The default itself is left as it is.
      a chat never set, default high     -> "high", and the chat now says high
      a chat set to low, default high    -> "low" """
    saved = _load(store)
    chats = saved["chats"]
    if session_id in chats:
        return chats[session_id]
    chats[session_id] = saved["default"]
    _save(store, saved["default"], chats)
    return saved["default"]


def answer(session_id: str | None, level: str) -> dict:
    """What GET and PUT /api/chat/thinking answer: the level, and "on" for an app that knows only the switch."""
    return {"session_id": session_id, "level": level, "on": is_on(level)}


def event(session_id: str, level: str) -> dict:
    """What the live stream (/api/events) carries when a chat's effort changes."""
    return {"type": "thinking", **answer(session_id, level)}
