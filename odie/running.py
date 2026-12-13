"""What is going on in the background right now, as one list for the app's small faces (GET /api/running): every
Worker job that is queued or running (odie.workers) and everything being made (odie.making.jobs: videos, podcasts,
decks, research), in one shape:

  {"id": "job-3f9a2c", "kind": "worker", "title": "Tides report", "state": "working", "doing": "",
   "doing_tool": "web_search", "started_at": "2026-12-13T10:02:11Z",
   "steps": [{"tool": "web_search"}, {"tool": "fetch_page"}], "can_stop": true}

  {"id": "video:attention", "kind": "maker", "title": "How attention works", "state": "working",
   "doing": "Making the video", "doing_tool": "", "started_at": "…", "steps": [{"words": "Writing the script"},
   {"words": "Making the video"}], "can_stop": false}

A Worker's steps are its tool names only (the app turns them into words with the chat's own step labels): never a
tool's arguments or results. When the list changes (a job queued, started, took a step, changed phase or ended) one
small event goes on the live stream, {"type": "running", "owner": ""}, and the app reads the list again. When a job
has just finished well or failed, the event also says so ({"ended": "done"} or {"ended": "failed"}): the app's big face
smiles or winces."""
from __future__ import annotations

import logging
from datetime import UTC, datetime

log = logging.getLogger("odie.running")

STEPS_SHOWN = 5  # the last steps a face's popover lists, newest last
_bus = None  # the live stream's bus (odie.app.events.EventBus), set at startup by listen_on


def listen_on(bus) -> None:
    """Startup: changes go on this bus from now on (None: nowhere, as in a test that doesn't ask for them)."""
    global _bus
    _bus = bus


def ending(status: str) -> str:
    """How a job's new status ends it, for the app's face: "done" and "failed" are told; a job stopped by hand, or a
    status that is no ending, is not.
      "done" -> "done";  "failed" -> "failed";  "stopped" -> "";  "running" -> "" """
    if status in ("done", "failed"):
        return status
    return ""


def changed(owner: str, status: str = "") -> None:
    """The list of what is going on changed for this owner ("" everyday Odie, else a personality's id): one event on
    the live stream, carrying whose list it is and, when a job just finished well or failed (`status`), how it ended.
    The stream sends a personality's only to an app that picked it (odie.personalities.event_for_stream). Never
    raises: a face that is late never stops a job.
      changed("", "running") -> {"type": "running", "owner": ""}
      changed("", "done")    -> {"type": "running", "owner": "", "ended": "done"}"""
    if _bus is None:
        return
    event = {"type": "running", "owner": owner}
    end = ending(status)
    if end:
        event["ended"] = end
    try:
        _bus.emit(event)
    except Exception:  # the job goes on whatever the stream does
        log.warning("couldn't tell the app that the running list changed", exc_info=True)


# ── Workers ──

def worker_state(status: str) -> str:
    """A Worker job's status as a face's mood: "queued" -> "waiting" (for a slot); "running" -> "working"."""
    if status == "queued":
        return "waiting"
    return "working"


def worker_entry(row: dict, actions: list[dict]) -> dict:
    """One Worker job for the list, from its row and its actions: the tool names of its last STEPS_SHOWN calls and the
    newest one as what it is doing now. A queued job, or one that hasn't called anything yet, does "".
      running, actions web_search then fetch_page -> state "working", doing_tool "fetch_page", two steps
      queued, no actions                          -> state "waiting", doing_tool "", no steps"""
    tools = [a["tool"] for a in actions]
    state = worker_state(row["status"])
    doing_tool = ""
    if state == "working" and tools:
        doing_tool = tools[-1]
    started = row.get("started_at") or row.get("created_at")
    return {"id": row["id"], "kind": "worker", "title": row["title"], "state": state, "doing": "",
            "doing_tool": doing_tool, "started_at": started,
            "steps": [{"tool": t} for t in tools[-STEPS_SHOWN:]], "can_stop": True}


def workers_of(store, owner: str) -> list[dict]:
    """This owner's Worker jobs going now, oldest first."""
    from odie.workers import store as jobs
    going = [r for r in jobs.of_owner(store, owner, 30) if r["status"] in jobs.GOING]
    going.reverse()  # of_owner is newest first
    return [worker_entry(row, jobs.actions(store, row["id"])) for row in going]


# ── Makers ──

# What a maker's making step is called, when it isn't "Making the <its word>": research makes a report.
MADE_THING = {"research": "report"}


def maker_doing(status: str, word: str) -> str:
    """One line for what a maker is doing now, from its job.json status and its kind's word.
      "queued", any          -> "Waiting its turn"
      "writing", "podcast"   -> "Writing the script"
      "making", "video"      -> "Making the video"
      "making", "research"   -> "Making the report" """
    if status == "queued":
        return "Waiting its turn"
    if status == "writing":
        return "Writing the script"
    thing = MADE_THING.get(word, word)
    return f"Making the {thing}"


def maker_state(status: str) -> str:
    """A maker's status as a face's mood: "queued" -> "waiting" (its turn in the line); "writing", "making" ->
    "working"."""
    if status == "queued":
        return "waiting"
    return "working"


def iso(seconds: float) -> str:
    """A time.time() as the app reads times: 0.0 -> "1970-01-01T00:00:00Z"."""
    return datetime.fromtimestamp(seconds, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def maker_entry(going: dict) -> dict:
    """One maker for the list, from what odie.making.jobs keeps about it while it goes (going_now): its phases so far
    as steps (each in words), the newest one as what it is doing."""
    word = going["word"]
    phases = [maker_doing(status, word) for status in going["phases"] if status != "queued"]
    status = going["status"]
    return {"id": going["id"], "kind": "maker", "title": going["title"], "state": maker_state(status),
            "doing": maker_doing(status, word), "doing_tool": "", "started_at": iso(going["since"]),
            "steps": [{"words": p} for p in phases[-STEPS_SHOWN:]], "can_stop": False}


def makers_of(store, owner: str) -> list[dict]:
    """This owner's makers going now, in line order: a maker belongs to the owner of the chat that asked for it."""
    from odie import personalities
    from odie.making import jobs as making
    out = []
    for going in making.going_now():
        if personalities.of_session(store, going["session_id"]) == owner:
            out.append(maker_entry(going))
    return out


def of_owner(store, owner: str) -> list[dict]:
    """Everything going on for this owner: Workers first, then makers."""
    return [*workers_of(store, owner), *makers_of(store, owner)]
