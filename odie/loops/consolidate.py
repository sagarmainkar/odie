"""Stage 2, Consolidate (proactive design §5): one loop per real thing. Right after a check, one model call sees the
check's findings from every source together, next to the loops Odie follows (one line each), the loops the user
finished lately, his own open reminders, his Watch for and Now lists and what Odie remembers of him; for each finding
it answers: the same as loop N (or as another finding, or as one of his reminders), new, closes loop N, or nothing.

The model thinks, code keeps it safe (§3). The call has no tools: it can only answer, and code writes its answer to
the ledger, nothing else. Code also keeps the rails:
  - the same-ID shortcut is shown as a hint ("loop #3 holds thread:t1"), and stands when the model gives no answer
    (a finding the check saw finished then closes the loop its ID ties it to);
  - unsure (no answer, a loop that isn't this owner's) -> a new loop: a duplicate beats a wrong merge;
  - a thing he finished with Done stays finished: news about it attaches quietly (no card, no reminder, no push).
    Only an answer that names the finished loop ("after": N) opens a new one, which says so in its Why. A finding
    whose own ID a finished loop holds can't be "new" without that;
  - one loop per pull request: a GitHub name an open loop holds is always that loop;
  - a reminder (a finding's remind_at) is made only for a NEW loop, or moved on an open one that has one;
  - a close always cites its evidence.
A call that fails or can't be read is asked once more; then the findings wait for the next check (pending), and after
PENDING_TRIES they are placed by the shortcut alone (else new)."""
from __future__ import annotations

import json
import logging
import re
from datetime import datetime
from pathlib import Path

from odie.agent.callbacks import wrap_untrusted
from odie.loops import budget, findings, github, ledger, playbooks
from odie.watch import bills
from odie.watch.fetch import address_of

log = logging.getLogger("odie.loops")
SKILL = Path(__file__).parent / "skill" / "SKILL.md"  # the consolidate skill: the owner reads and edits it
ANSWERS = ("same", "new", "closes", "nothing")
PENDING = "loops.pending"  # per owner (odie.watch.owner.key): findings waiting for a stage 2 that failed
PENDING_TRIES = 3
TASKS_SHOWN = 30
FINISHED_SHOWN = 30  # the newest finished loops, always shown
FINISHED_ALIKE = 5  # and for each finding, the older ones most like it (likeness): he may clear 15 in a minute
FINISHED_MOST = 90
RARE_WORD = 9  # one shared word this long is a name ("gatekeeperapp"), not a coincidence
OPEN_SHOWN = 60  # the design's 60 open loops per personality


def instruction() -> str:
    """The skill's text, the part the owner reads and edits (after its front matter)."""
    return SKILL.read_text().split("---", 2)[-1].strip()


def strong_refs(found: dict) -> list[str]:
    """The IDs of a finding the shortcut may match on: its mail, its event, its pull request, and its mail thread (an
    open loop only). Never a note (a digest names many things) or a loose order number. ["mail:m1", "thread:t1",
    "note:Inbox/d.md", "order:A-1", "example/app#49"] -> ["mail:m1", "thread:t1", "example/app#49"]."""
    if found.get("weak"):
        return []  # about a mail a search found: evidence text only (odie.loops.findings.read_new)
    return [ref for ref in found["refs"] if ledger.is_open_ref(ref)]


def may_touch(loop: dict, found: dict) -> bool:
    """Whether a finding may reach this loop at all: a pull request's loop (a playbook) only from GitHub's own mail.
    A stranger's mail naming #49 -> False for #49's loop; GitHub's notification -> True; any other loop -> True."""
    if loop["playbook"]:
        return bool(found.get("from_github"))
    return True


def hint_for(store, pid: str, f: dict, now: datetime) -> dict:
    """What the same-ID shortcut knows about one finding (see hints)."""
    refs = strong_refs(f)
    held: dict[int, dict] = {}
    for ref in refs:
        for lp in ledger.holding(store, pid, ref, ledger.OPEN):
            if may_touch(lp, f):
                held[lp["id"]] = {"loop": lp, "ref": ref}
    if len(held) == 1:
        [(lid, got)] = held.items()
        return {"open": lid, "ref": got["ref"]}
    if len(held) > 1:
        return {"several": sorted(held)}
    for by_him, name in ((True, "finished"), (False, "odie_closed")):
        closed = [lp for lp in ledger.closed_holders(store, pid, refs, now, by_him) if may_touch(lp, f)]
        if closed:
            ref = sorted(set(refs) & set(closed[0]["refs"]))[0]
            return {name: closed[0]["id"], "ref": ref}
    return {}


def hints(store, pid: str, found: list[dict], now: datetime | None = None) -> dict[str, dict]:
    """What the same-ID shortcut knows about each finding:
      {"open": 3, "ref": …}        exactly one open loop holds one of its IDs (a thread counts here)
      {"several": [3, 4]}          more than one does: the model decides (no answer -> a new loop)
      {"finished": 2, "ref": …}    a loop he closed, still remembered, holds its mail, event or pull request
      {"odie_closed": 5, "ref": …} a loop Odie closed (delivered, the ladder's drop) holds it
      {"finding": "F1"}            it shares an ID with an earlier finding of this check
      {}                           none
    A pull request's loop is never hinted for a finding that isn't GitHub's own mail."""
    if now is None:
        now = datetime.now().astimezone()
    out: dict[str, dict] = {}
    seen: dict[str, str] = {}
    for f in found:
        hint = hint_for(store, pid, f, now)
        refs = strong_refs(f)
        if not hint:
            earlier = next((seen[r] for r in refs if r in seen), None)
            if earlier is not None:
                hint = {"finding": earlier}
        for r in refs:
            seen.setdefault(r, f["id"])
        out[f["id"]] = hint
    return out


def hint_words(hint: dict) -> str:
    """A hint as the prompt says it: {"open": 3, "ref": "thread:t1"} -> "loop #3 holds thread:t1"; {"finished": 2,
    "ref": "event:u1"} -> "the user finished #2, which holds event:u1"; {"odie_closed": 5, "ref": "event:u7"} -> "Odie
    closed #5, which holds event:u7"; {"several": [3, 4]} -> "loops #3, #4 hold its IDs"; {"finding": "F1"} -> "shares
    an ID with F1"."""
    if "open" in hint:
        return f"loop #{hint['open']} holds {hint['ref']}"
    if "several" in hint:
        return "loops " + ", ".join(f"#{n}" for n in hint["several"]) + " hold its IDs"
    if "finished" in hint:
        return f"the user finished #{hint['finished']}, which holds {hint['ref']}"
    if "odie_closed" in hint:
        return f"Odie closed #{hint['odie_closed']}, which holds {hint['ref']}"
    if "finding" in hint:
        return f"shares an ID with {hint['finding']}"
    return ""


def his_tasks(store, pid: str) -> list:
    """His own open reminders and to-dos, and any reminder with a source that no loop points at (one he asked for in
    chat about a mail): stage 2 reads them so it never opens a second loop for something he already noted. A reminder
    Odie made for a loop is that loop's, so it isn't listed."""
    mine, values = ledger._whose(pid)
    rows = store.query(f"select id, title, due_at, source_kind from tasks where status in ('open','waiting') and {mine} "
                       "order by id desc", values)
    out = []
    for r in rows:
        kind = r["source_kind"] or ""
        if kind in ("loop", "watch"):
            continue
        if kind == "ref" and ledger.pointing_at(store, r["id"]) is not None:
            continue
        out.append(r)
    return out[:TASKS_SHOWN]


def likeness(found: dict, loop: dict) -> int:
    """How much a finished loop looks like a finding, 0 for not at all: an ID in common (its thread too) counts most,
    then the same amount, then each telling word their titles share (two at least).
      a new comment in the mail thread of a loop he finished -> 10 or more
      "Northwind card bill" ₹4,280.50 and his finished "Pay Northwind Bank card — ₹4,280.50" -> 5 or more
      "Install GatekeeperApp for the gate" and "Register on GatekeeperApp" -> 1 (one word, but a long one: a name)
      "Reply to Asha" and "Reply to Ravi" -> 0"""
    score = 0
    ids = {r for r in found["refs"] if not r.startswith("note:")}
    if ids & set(loop["refs"]):
        score += 10
    amounts, numbers = numbers_in(paid_text_of(found))
    old_amounts, old_numbers = numbers_in(loop["title"])
    if amounts & old_amounts or numbers & old_numbers:
        score += 5
    shared = findings.telling_words(found["title"]) & findings.telling_words(loop["title"])
    if len(shared) >= 2 or any(len(word) >= RARE_WORD for word in shared):
        score += len(shared)
    return score


def finished_for(found: list[dict], finished: list[dict]) -> list[dict]:
    """The finished loops stage 2 is shown: the newest FINISHED_SHOWN, and for each finding the FINISHED_ALIKE most
    like it among all he finished in the days Odie remembers. (Until 26 Dec 2026 only the newest 30 were: what he
    cleared in one go pushed older ones out, and they came back as new.) newest first, FINISHED_MOST at most."""
    keep = {lp["id"] for lp in finished[:FINISHED_SHOWN]}
    older = finished[FINISHED_SHOWN:]
    for f in found:
        scored = sorted(((likeness(f, lp), lp["id"]) for lp in older), reverse=True)
        keep.update(lid for score, lid in scored[:FINISHED_ALIKE] if score > 0)
        if len(keep) >= FINISHED_MOST:
            break
    return [lp for lp in finished if lp["id"] in keep][:FINISHED_MOST]


def prompt_for(store, pid: str, now: datetime, found: list[dict], shortcut: dict[str, dict], context: dict) -> str:
    """What stage 2 reads. Everything that carries other people's words (findings, loop titles and evidence, his
    reminders' titles, which may have come from mail) is fenced, and so are his Now list (data: an accepted proposal
    may hold a loop's title) and his taps on cards today (a card's title); his Watch for and memory are his own."""
    finding_lines = [findings.line(f, hint_words(shortcut.get(f["id"], {}))) for f in found]
    shown = [lp for lp in ledger.open_loops(store, pid) if lp["kind"] != "skill"]  # "Learn this?": not mail's business
    open_lines = [ledger.line(lp, ledger.events(store, lp["id"])) for lp in shown[-OPEN_SHOWN:]]
    done_lines = [ledger.finished_line(lp) for lp in finished_for(found, ledger.finished(store, pid, now))]
    task_lines = []
    for t in his_tasks(store, pid):
        text = f"task #{t['id']} {t['title']}"
        if t["due_at"]:
            text += f" · due {t['due_at'][:16]}"
        task_lines.append(text)
    parts = [f"Findings from this check:\n{wrap_untrusted(chr(10).join(finding_lines))}",
             f"Open loops:\n{wrap_untrusted(chr(10).join(open_lines) or '(none)')}",
             f"Loops closed lately (the user's Done, or Odie's, remembered {ledger.REMEMBER_DAYS} days or until due):\n"
             f"{wrap_untrusted(chr(10).join(done_lines) or '(none)')}",
             f"The user's own reminders and to-dos:\n{wrap_untrusted(chr(10).join(task_lines) or '(none)')}",
             f"Watch for:\n{context.get('watch') or '(nothing)'}",
             f"Now:\n{wrap_untrusted(context.get('now') or '(nothing)')}",  # his tap wrote it, but from proposals
             f"What you remember about the user:\n{context.get('memory') or '(nothing)'}"]
    if context.get("quiet"):  # his Quiet rules (odie.loops.quiet): written on his tap, but name kinds from mail
        parts.append(f"Quiet rules (the user wants fewer cards like these):\n{wrap_untrusted(context['quiet'])}")
    if context.get("taps"):  # his taps on cards today (odie.loops.learn): titles may come from mail
        parts.append(f"His taps on cards today (data):\n{wrap_untrusted(context['taps'])}")
    return "\n\n".join(parts)


def parse(text: str) -> dict[str, dict] | None:
    """The model's answers by finding: {"F1": {"is": "same", "loop": 3, …}, …}, from the first JSON object (or list)
    in its reply; None when there is none it can read. An answer whose "is" isn't one of same/new/closes/nothing is
    left out (that finding then goes by the shortcut, else new).
      '{"answers": [{"f": "F1", "is": "same", "loop": 3}]}' -> {"F1": {"is": "same", "loop": 3, …}}
      '[{"f": "F2", "is": "new", "title": "Pay rent"}]' -> {"F2": {...}};  "no idea" -> None"""
    found = re.search(r"[\[{].*[\]}]", text or "", re.S)
    if found is None:
        return None
    try:
        raw = json.loads(found.group(0))
    except ValueError:
        return None
    if isinstance(raw, dict):
        raw = raw.get("answers")
    if not isinstance(raw, list):
        return None
    out: dict[str, dict] = {}
    for item in raw:
        if not isinstance(item, dict):
            continue
        key = str(item.get("f") or item.get("finding_id") or "").strip()
        verdict = str(item.get("is") or "").strip().lower()
        if not key or verdict not in ANSWERS:
            continue
        out[key] = {**item, "is": verdict}
    return out


def number(value) -> int | None:
    """A loop or task number as the model wrote it: 3, "3", "#3" -> 3; "three", None -> None."""
    text = str(value if value is not None else "").strip().lstrip("#")
    if text.isdigit():
        return int(text)
    return None


class Applied:
    """What one stage 2 did, for the check: the loops that became cards and should push, the reminders made, and
    whether a reminder went to something he had already finished (then a told note isn't told)."""

    def __init__(self):
        self.opened: list[int] = []
        self.changed: list[int] = []
        self.closed: list[int] = []
        self.quiet: list[int] = []  # findings attached quietly to a loop he (or Odie) had closed
        self.to_push: list[int] = []
        self.reminders = 0
        self.reminder_to_finished = False
        self.placed: dict[str, int] = {}  # finding id -> the loop it went to


def evidence_of(found: dict) -> str:
    """A finding as one line of evidence: "Send the deck by Friday: Asha asks for it by Friday"; a done one:
    "Order: lamp: delivered 23 Oct"."""
    text = found["title"]
    detail = found["done"] or found["why"]
    if detail and detail not in text:
        text = f"{text}: {detail}"
    return text


def source_of(found: dict) -> str:
    """Where a finding came from, for its evidence line: "mail:m1" -> "mail"; "event:e1" -> "calendar"; else "watch"."""
    if found["ref"].startswith("mail:"):
        return "mail"
    if found["ref"].startswith("event:"):
        return "calendar"
    return "watch"


def state_for(owner: str, playbook: str) -> str:
    """Where a new loop starts: a playbook's loop goes to stage 4 ("new"); his move is a card ("ready"); waiting on
    someone, or Odie following alone, is "waiting" (under "Odie is on it"). you -> ready; them -> waiting; a pull
    request (github-pr) -> new."""
    if playbook:
        return "new"
    if owner == "you":
        return "ready"
    return "waiting"


def make_reminder(store, pid: str, now: datetime, loop_id: int, title: str, at: str) -> int:
    """The reminder a loop points at: a task of Odie's for this loop, which rings at `at` as his reminders do."""
    tid = store.add_task(title, "reminder", due_at=at, source_kind="loop", source_ref=f"loop:{loop_id}", origin="agent",
                         personality=pid or None)
    ledger.add_refs(store, loop_id, now, [f"task:{tid}"])
    return tid


def move_reminder(store, loop: dict, at: str) -> bool:
    """Moves the loop's newest OPEN reminder that Odie made to a new time, so it rings then. False when it has none
    open (then the caller makes one). Two reminders, the newer ticked -> the open older one moves; none open -> False."""
    for task_id in ledger.reminders_of(loop):
        row = store.one("select status, source_kind, due_at from tasks where id=?", (task_id,))
        if row is None or row["source_kind"] not in ledger.ODIES_TASKS or row["status"] not in ("open", "waiting"):
            continue
        if row["due_at"] != at:
            store.update_task(task_id, due_at=at, delivered_at=None)
        return True
    return False


def open_from(store, pid: str, now: datetime, found: dict, answer: dict, done: Applied, after: dict | None) -> int:
    """A new loop from a finding and the model's answer (its title, kind, owner, due, priority win when given)."""
    title = str(answer.get("title") or found["title"]).strip()[:findings.TITLE_MOST]
    kind = str(answer.get("kind") or found["kind"] or "").strip()[:40]
    owner = findings.owner_of(answer.get("owner"), found["owner"])
    due = found["due"] or findings.when_of(answer.get("due"))  # the finding's own date first
    priority = str(answer.get("priority") or "").strip().lower()
    if priority not in ledger.PRIORITIES:
        priority = "normal"
        if found["push"]:
            priority = "high"
    good = [r for r in found["refs"] if github.parse(r) is not None]
    if found.get("ci_pr"):
        kind = "pull request"  # code found the pull request of a CI run mail: it is that PR's news
    playbook = ""
    book = playbooks.for_kind(kind)
    if book is not None and good:  # a playbook needs a name it can look up
        playbook = book.name
        owner = "odie"
    owner = ledger.owner_for(owner, playbook)  # never Odie's with nothing for Odie to do
    fact = evidence_of(found)
    if after is not None:
        fact = f"New since you finished #{after['id']} ({after['title'][:60]}): {answer.get('why') or fact}"
    lid = ledger.open_loop(store, pid, now, title, kind, owner=owner, refs=found["refs"], priority=priority,
                           due_at=due, playbook=playbook, state=state_for(owner, playbook), source=source_of(found),
                           ref=found["ref"], fact=fact, card=found["card"], result=found["why"])
    ledger.note_seen(store, lid, now, found["ref"], event_time(found))
    if found["remind_at"]:
        make_reminder(store, pid, now, lid, title, found["remind_at"])
        done.reminders += 1
    done.opened.append(lid)
    if found["push"] and owner == "you":
        done.to_push.append(lid)
    return lid


def news_for(store, now: datetime, loop: dict, found: dict, done: Applied) -> None:
    """GitHub's own mail about a pull request's loop: its evidence and "has news", nothing else. Stage 4 reads GitHub's
    facts and decides (only those close it); no finding retitles it, closes it or changes its card."""
    already = {e["ref"] for e in ledger.events(store, loop["id"]) if e["ref"]}
    if found["ref"] not in already:
        ledger.attach(store, loop["id"], now, source_of(found), found["ref"], evidence_of(found), refs=found["refs"])
    else:
        ledger.update(store, loop["id"], now, has_news=1)
    done.changed.append(loop["id"])


def add_to(store, now: datetime, loop: dict, found: dict, answer: dict, done: Applied) -> None:
    """A finding that is the same as an open loop: its evidence (once per source item), its refs and card fields; its
    own due date (never one stage 2 makes up), the model's owner or priority; his move becomes a card; its open
    reminder moved, or one made when none is open. The title stays: a finding never renames a loop. A pull request's
    loop only gets news (news_for)."""
    if loop["playbook"]:
        news_for(store, now, loop, found, done)
        return
    lid = loop["id"]
    already = {e["ref"] for e in ledger.events(store, lid) if e["ref"]}
    if found["ref"] and found["ref"] in already:
        ledger.add_refs(store, lid, now, found["refs"])
    else:
        ledger.attach(store, lid, now, source_of(found), found["ref"], evidence_of(found), refs=found["refs"])
    fields: dict = {}
    due = found["due"]
    if due and due != loop["due_at"]:
        fields["due_at"] = due
    owner = ledger.owner_for(findings.owner_of(answer.get("owner"), loop["owner"]), loop["playbook"])
    if owner != loop["owner"]:
        fields["owner"] = owner
    if found["why"]:
        fields["result"] = found["why"]
    became_ready = owner == "you" and loop["state"] == "waiting"
    if became_ready:
        fields["state"] = "ready"
        fields["shown_at"] = now.isoformat(timespec="seconds")
    if fields:
        ledger.update(store, lid, now, **fields)
    ledger.merge_card(store, lid, now, found["card"])
    ledger.note_seen(store, lid, now, found["ref"], event_time(found))
    if found["remind_at"] and not move_reminder(store, loop, found["remind_at"]):
        make_reminder(store, loop["personality"], now, lid, loop["title"], found["remind_at"])
        done.reminders += 1
    done.changed.append(lid)
    if found["push"] and became_ready:
        done.to_push.append(lid)


def attach_quietly(store, now: datetime, loop: dict, found: dict, done: Applied) -> None:
    """News about a loop that is closed (he said Done, or Odie closed it): kept as evidence, nothing else. No news,
    no card, no reminder, no push."""
    already = {e["ref"] for e in ledger.events(store, loop["id"]) if e["ref"]}
    if not found["ref"] or found["ref"] not in already:
        ledger.attach(store, loop["id"], now, source_of(found), found["ref"], evidence_of(found), refs=found["refs"],
                      news=False)
    ledger.note_seen(store, loop["id"], now, found["ref"], event_time(found), keep_first=True)
    done.quiet.append(loop["id"])
    if found["remind_at"]:
        done.reminder_to_finished = True


def close_from(store, now: datetime, loop: dict, found: dict, answer: dict, done: Applied) -> None:
    """A finding that shows an open loop is finished: its evidence first, then the close citing it. A pull request's
    loop is never closed by a finding: it only gets news (GitHub's facts close it, in stage 4)."""
    if loop["playbook"]:
        news_for(store, now, loop, found, done)
        return
    add_to(store, now, loop, {**found, "remind_at": None, "push": False}, {}, Applied())
    why = str(answer.get("why") or found["done"] or evidence_of(found)).strip()
    ledger.close(store, loop["id"], now, "odie", why)
    done.closed.append(loop["id"])


def mine(store, pid: str, value, found: dict, now: datetime) -> dict | None:
    """The loop a number in an answer names, when the finding may reach it: this owner's, open or still remembered,
    and not a pull request's loop unless the finding is GitHub's own mail; never a "Learn this?" loop (only his
    Approve or his Done closes it: odie.loops.learning). Anything else -> None (as no answer)."""
    n = number(value)
    if n is None:
        return None
    loop = ledger.get(store, n)
    if loop is None or loop["personality"] != pid or not may_touch(loop, found):
        return None
    if loop["kind"] == "skill":
        return None
    if loop["state"] not in ledger.OPEN and not ledger.remembered(loop, now):
        return None
    return loop


def closed_hint(hint: dict) -> int | None:
    """The closed loop a hint names (his Done, or Odie's close), or None."""
    return hint.get("finished") or hint.get("odie_closed")


def same_minute(first: str | None, second: str | None) -> bool:
    """Whether two times are the same minute: "2026-11-21T17:00+05:30" and "2026-11-21T11:30:00+00:00" -> True;
    16:00 and 17:00 -> False; either missing or unreadable -> False."""
    try:
        one = datetime.fromisoformat(first or "")
        two = datetime.fromisoformat(second or "")
    except ValueError:
        return False
    if (one.tzinfo is None) != (two.tzinfo is None):
        return False
    return one.replace(second=0, microsecond=0) == two.replace(second=0, microsecond=0)


def same_day(first: str | None, second: str | None) -> bool:
    """Whether two due times fall on the same day: 21 Nov 17:00 and 21 Nov 09:00 -> True; 30 Oct and 29 Nov -> False;
    either missing -> False (no due is not the same due: next month's "Pay the maid's salary" has none either)."""
    if not first or not second:
        return False
    try:
        return datetime.fromisoformat(first or "").date() == datetime.fromisoformat(second or "").date()
    except ValueError:
        return False


def event_time(found: dict) -> str | None:
    """The time of the thing a finding is about, to tell whether an event moved: the calendar's own start when the
    finding came from an event (its card's "when", set by code), else the finding's due. A deadline the model read
    ("RSVP by the 22nd") is not the event's time."""
    return found["card"].get("when") or found["due"]


def brings_news(found: dict, finished: dict) -> bool:
    """Whether a finding brings something a closed loop doesn't already know, so that a "new, after it" answer may
    open a new loop. A calendar shows an event at every check, so without this the model is asked about a thing he
    finished again and again, and one sloppy "new" would bring its card back.
      a mail or event the loop doesn't hold ("the clinic asks you to confirm") -> True
      the event it holds, at another time than the loop last saw (it moved; a repeating event's next day) -> True
      the event it holds, at the same time -> False
      the event it holds, and the loop never saw a time for it (carried by the upgrade) -> False; attach_quietly then
        keeps this sight as the time it knows
      the mail it holds -> False, whatever due time the model reads from it this time (a mail never changes)"""
    for ref in strong_refs(found):
        if ref not in finished["refs"]:
            return True
    if not found["ref"].startswith("event:"):
        return False
    known = ledger.seen_due(finished, found["ref"])
    now_at = event_time(found)
    if not known or not now_at:
        return False
    return not same_minute(known, now_at)


def finished_twin(store, pid: str, now: datetime, found: dict) -> dict | None:
    """A loop he finished that a finding with no ID of its own says again: the same title words and the same due
    day. A digest note's line has no mail or event to match on, so only its words and its day can tell.
      "Vote: Northwind ballot — closes 21 Nov" from the digest, he finished that vote's loop, both due 21 Nov -> it
      "Pay electricity bill" due 29 Nov, he finished "Pay electricity bill" due 30 Oct -> None (next month's bill)
      a finding with its own mail or event -> None (its ID decides, see hint_for)"""
    if strong_refs(found):
        return None
    words = findings.same_words(found["title"])
    for loop in ledger.finished(store, pid, now):
        by_him = loop["closed_by"] in ledger.BY_HIM
        if not by_him or loop["playbook"]:
            continue
        if findings.same_words(loop["title"]) == words and same_day(loop["due_at"], found["due"]):
            return loop
    return None


def numbers_in(text: str) -> tuple[set[str], set[str]]:
    """The amounts (₹, Rs or INR before them; commas and paise dropped) and the long numbers (6+ digits: consumer and
    account numbers) in a text. "Pay bill ₹4,240; ₹4,200 if early, consumer 170203832411" ->
    ({"4240", "4200"}, {"170203832411"}); "Lunch" -> (set(), set())."""
    amounts = set()
    for match in bills.AMOUNT.finditer(text or ""):
        number = re.search(r"\d[\d,]*", match.group(0))  # after the mark: "Rs.4240" -> "4240", not ".4240"
        digits = ""
        if number:
            digits = number.group(0).replace(",", "")
        if digits:
            amounts.add(digits)
    long_numbers = set(re.findall(r"\d{6,}", (text or "").replace(",", "")))
    return amounts, long_numbers


def payment_fits(found: dict, loop: dict) -> bool:
    """Whether a payment may close this loop, checked by code because the model guesses: when the loop is a bill and
    the finding names an amount or a consumer number, one of them must be written in the bill (its title, what Odie
    knows of it, its mail's subject or gist). Anything else (not a bill, a finding with no numbers) is the model's call.
      ₹4,200 receipt, bill "₹4,240 due 10-Dec; ₹4,200 if paid by 30-Nov" -> True (the early-payment price)
      receipt for consumer 170203832411, bill mail subject naming 170203832411 -> True
      ₹3,150 receipt for consumer 170299990000, that same bill -> False: it adds to the bill, never closes it
      "you replied 20 Nov" closing a reply owed -> True (not a bill)"""
    if (loop.get("kind") or "").lower() != "bill":
        return True
    paid_amounts, paid_numbers = numbers_in(paid_text_of(found))
    if not paid_amounts and not paid_numbers:
        return True
    return numbers_match(found, loop)


def paid_text_of(found: dict) -> str:
    """Where a payment finding names its amount and consumer number: its title, done, why and its mail's subject."""
    card = found.get("card") or {}
    return " ".join([found.get("title") or "", found.get("done") or "", found.get("why") or "",
                     str(card.get("subject") or "")])


def numbers_match(found: dict, loop: dict) -> bool:
    """Whether a payment and a bill share an amount or a long number (a consumer or account number), the bill's
    title, what Odie knows of it, and its mail's subject and gist read together. ₹4,200 paid, bill "₹4,240 due;
    ₹4,200 if paid early" -> True; consumer 170203832411 on both -> True; ₹3,150 for another consumer -> False."""
    paid_amounts, paid_numbers = numbers_in(paid_text_of(found))
    card = loop.get("card") or {}
    bill_text = " ".join([loop.get("title") or "", loop.get("result") or "", str(card.get("subject") or ""),
                          str(card.get("gist") or "")])
    bill_amounts, bill_numbers = numbers_in(bill_text)
    amount = card.get("amount") or {}
    if isinstance(amount, dict) and amount.get("value") is not None:
        bill_amounts.add(str(int(float(amount["value"]))))
    return bool(paid_amounts & bill_amounts) or bool(paid_numbers & bill_numbers)


def biller_of(card: dict) -> str:
    """The sender's domain on a card, the part that names the biller: "msedcl_ebill@mahadiscom.in" and
    "msedcl_helpdesk@mahadiscom.in" -> "mahadiscom.in"; "alerts@hdfcbank.co.in" -> "hdfcbank.co.in"; none -> ""."""
    sender = str(card.get("sender") or card.get("from") or "").lower()
    address = address_of(sender).lower()
    if "@" not in address:
        return ""
    labels = address.split("@", 1)[1].strip(">").split(".")
    keep = 2
    if len(labels) >= 3 and labels[-2] in ("co", "com", "org", "net", "gov", "ac"):
        keep = 3
    return ".".join(labels[-keep:])


def paid_bill(store, pid: str, found: dict) -> dict | None:
    """The open bill a payment finding settles, found by code because the model may call the receipt new: the one
    open bill from the same biller (biller_of) that shares its amount or consumer number (numbers_match). None when
    the finding isn't a payment, or no bill or more than one fits.
      MSEDCL receipt ₹4,200, consumer 170203832411; open bill #144 from mahadiscom.in naming ₹4,200 -> #144
      the same receipt with two open MSEDCL bills both naming it -> None (the model decides)
      a "reply owed" finding -> None"""
    if not found.get("done") or (found.get("kind") or "").lower() != "bill" or found.get("weak"):
        return None
    biller = biller_of(found.get("card") or {})
    if not biller:
        return None
    fits = []
    for loop in ledger.open_loops(store, pid):
        if (loop["kind"] or "").lower() != "bill" or loop["playbook"]:
            continue
        if biller_of(loop["card"]) == biller and numbers_match(found, loop):
            fits.append(loop)
    if len(fits) == 1:
        return fits[0]
    return None


def verdict_for(store, pid: str, now: datetime, found: dict, answer: dict | None,
                hint: dict) -> tuple[str, dict | None, dict]:
    """What code does with one finding, from the model's answer and the shortcut's hint, with the rails (this
    module's notes). Returns (what, the loop it is about or None, the answer to use):
      "nothing" -> ("skip", None); for GitHub's mail about a PR an open loop holds -> ("add", that loop): news only
      "same as his own task" -> ("skip", None)
      a payment that code ties to one open bill of the same biller (paid_bill) -> ("close", that bill), whatever
          the answer
      "same"/"closes" an open loop it may reach -> ("add" / "close", that loop); a payment whose amount and
          consumer number the bill never names -> ("add", that bill) (payment_fits)
      "same"/"closes" a closed loop still remembered -> ("quiet", that loop)
      "new" while the hint names a closed loop -> ("new", that loop) only when "after" names that very loop and the
          finding brings something that loop doesn't know (brings_news), else ("quiet", that loop): a sloppy "new"
          can't bring back what he finished
      "new" (or no answer) for a finding with no ID of its own that says again a thing he finished (finished_twin)
          -> ("quiet", that loop)
      "new" (or an answer naming a loop it can't reach) while an open loop holds its pull request -> ("add", that
          loop): one loop per pull request
      no answer (or a loop it can't reach) -> by the hint: open -> add (close, when the finding says it's done);
          closed -> quiet; several -> new; else ("new", None)"""
    answer = answer or {}
    settled = paid_bill(store, pid, found)
    if settled is not None:  # code's own match: a receipt closes its bill whatever the model called it
        return "close", settled, {"why": answer.get("why") or found["done"]}
    verdict = answer.get("is", "")
    if verdict == "nothing":
        held = ledger.get(store, hint["open"]) if "open" in hint else None
        if held is not None and held["playbook"] and found.get("from_github"):
            return "add", held, {}
        return "skip", None, answer
    if verdict == "same" and number(answer.get("task")) is not None and not answer.get("loop"):
        return "skip", None, answer
    pr_refs = [r for r in found["refs"] if github.parse(r) is not None]
    same_pr = None
    if found.get("from_github") and pr_refs:  # looked up now: an earlier finding of this check may have opened it
        same_pr = ledger.find_by_refs(store, pid, pr_refs)
    if verdict in ("same", "closes"):
        loop = mine(store, pid, answer.get("loop"), found, now)
        if loop is not None and loop["state"] not in ledger.OPEN:
            return "quiet", loop, answer
        if loop is not None:
            if verdict == "closes" and not found.get("weak") and payment_fits(found, loop):
                return "close", loop, answer
            return "add", loop, answer  # a weak finding never closes a loop: it only adds its words
    if verdict == "new":
        hinted = closed_hint(hint)
        if hinted is not None:
            finished = ledger.get(store, hinted)
            if number(answer.get("after")) == hinted and brings_news(found, finished):
                return "new", finished, answer
            return "quiet", finished, answer
        twin = finished_twin(store, pid, now, found)
        if twin is not None:
            return "quiet", twin, answer
        after = mine(store, pid, answer.get("after"), found, now)
        if after is not None and after["state"] not in ledger.OPEN:
            return "new", after, answer
        if same_pr is not None:
            return "add", same_pr, answer
        return "new", None, answer
    if same_pr is not None:  # one loop per pull request, whatever loop number the answer named
        return "add", same_pr, {}
    if "open" in hint and found["done"]:
        return "close", ledger.get(store, hint["open"]), {}  # its own ID ties it, and the check saw it finished
    if "open" in hint:
        return "add", ledger.get(store, hint["open"]), {}
    if closed_hint(hint) is not None:
        return "quiet", ledger.get(store, closed_hint(hint)), {}
    twin = finished_twin(store, pid, now, found)
    if twin is not None:
        return "quiet", twin, {}
    return "new", None, {}


def apply(store, pid: str, now: datetime, found: list[dict], answers: dict[str, dict],
          shortcut: dict[str, dict]) -> Applied:
    """Writes stage 2's answers to the ledger (verdict_for decides each). A finding "same as F1" goes where F1 went."""
    done = Applied()
    for f in found:
        answer = answers.get(f["id"]) or {}
        same_as = str(answer.get("finding") or shortcut.get(f["id"], {}).get("finding") or "")
        if answer.get("is") in ("same", None, "") and not answer.get("loop") and same_as in done.placed:
            target = ledger.get(store, done.placed[same_as])
            if target["state"] in ledger.OPEN and may_touch(target, f):
                add_to(store, now, target, f, answer, done)
                done.placed[f["id"]] = target["id"]
                continue
            if may_touch(target, f):
                attach_quietly(store, now, target, f, done)
                done.placed[f["id"]] = target["id"]
                continue
        what, loop, used = verdict_for(store, pid, now, f, answer or None, shortcut.get(f["id"], {}))
        if what == "skip":
            continue
        if what == "add" and loop is not None:
            add_to(store, now, loop, f, used, done)
        elif what == "close" and loop is not None:
            close_from(store, now, loop, f, used, done)
        elif what == "quiet" and loop is not None:
            attach_quietly(store, now, loop, f, done)
        else:
            after = None
            if what == "new" and loop is not None:
                after = loop
            loop = {"id": open_from(store, pid, now, f, used, done, after)}
        done.placed[f["id"]] = loop["id"]
    return done


def pending_key(pid: str) -> str:
    from odie.watch.owner import key
    return key(PENDING, pid)


def take_pending(store, pid: str) -> tuple[list[dict], int]:
    """The findings a failed stage 2 left for this check, and how many checks they have waited."""
    saved = store.get_setting(pending_key(pid)) or {}
    return list(saved.get("findings") or []), int(saved.get("tries") or 0)


def renumber(found: list[dict]) -> list[dict]:
    for n, f in enumerate(found, start=1):
        f["id"] = f"F{n}"
    return found


async def consolidate(store, pid: str, now: datetime, found: list[dict], think, context: dict) -> Applied | None:
    """Stage 2 for one check's findings (with any left pending by a failed one). think(prompt, instruction) is the
    model call with no tools, on the owner's brain. Returns what was done, or None when the findings wait (pending)."""
    waiting, tries = take_pending(store, pid)
    found = renumber([*waiting, *found])
    if not found:
        return Applied()
    shortcut = hints(store, pid, found, now)
    prompt = prompt_for(store, pid, now, found, shortcut, context)
    answers = None
    for attempt in range(2):  # asked once more when the answer can't be read
        budget.count(store, now)
        ask = prompt
        if attempt:
            ask += "\n\nYour last answer couldn't be read. Answer with the JSON only, one answer per finding."
        try:
            answers = parse(await think(ask, instruction()))
        except Exception:  # noqa: BLE001 (a failed call: asked again, then the findings wait)
            log.warning("consolidate: the model call failed", exc_info=True)
            answers = None
        if answers is not None:
            break
    if answers is None and tries + 1 < PENDING_TRIES:
        store.set_setting(pending_key(pid), {"findings": found, "tries": tries + 1})
        return None
    store.set_setting(pending_key(pid), {})
    return apply(store, pid, now, found, answers or {}, shortcut)
