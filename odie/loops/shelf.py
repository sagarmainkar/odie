"""Where a loop that is ready shows on Pulse (26 Dec 2026, the owner's ask: "Pulse is a lot of noise, we get lost"):

  card   it needs him: money due, someone waiting, a sign-in to check, a deadline. A card, as always.
  known  good to know: nobody waits and nothing goes wrong if he never opens it. One line in the "Good to know" fold,
         cleared with one tap. It never rings his phone.
  later  not yet: its day is more than AHEAD away, or he put it off. One line in the "Not yet" fold, with the day it
         comes back as a card.

Code alone decides, from what the loop already holds, so a mail can't talk its way up or down. What it can't place is
a card: one card too many beats a thing missed. The light kinds ("family") are also what Odie counts to learn what he
never opens (odie.loops.learn): "deadline" holds share votes and tax dates alike, "share votes" only the first."""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta

from odie.loops import ledger
from odie.watch import options

CARD = "card"
KNOWN = "known"
LATER = "later"
AHEAD = timedelta(days=7)  # a thing with a date becomes a card this long before it
PAID_WITHIN = timedelta(days=10)  # one bill told twice names days this close; next month's is further off
SUNDAY = 6  # datetime.weekday()
SKILL = "skill"
SHARE_VOTE = re.compile(r"\bpostal ballot|\be-?vot(e|ing)\b|\bproxy vot", re.I)
REVIEW_ASKED = re.compile(r"\brequested your review|\breview requested", re.I)
RECEIPT = re.compile(r"\b(receipt|payout|refund(ed)?)\b", re.I)
GITHUB_BOT = "notifications@github.com"
GITHUB_KINDS = ("pull request", "issue", "invite", "build failure", "review", "discussion")
DAYS_TO_KNOW = ("birthday", "anniversary")
PLAIN_EVENTS = ("event", "travel", "calendar")
PLAIN_WORDS = frozenset(("pay", "bill", "card", "due", "bank", "the", "for", "and", "invoice", "payment", "inr"))


def kind_of(loop: dict) -> str:
    return " ".join((loop.get("kind") or "").lower().split())


def words_of(loop: dict) -> str:
    """What the loop says of itself: its title and its mail's subject."""
    return f"{loop.get('title') or ''} {loop['card'].get('subject') or ''}"


def from_github(loop: dict) -> bool:
    """GitHub's own chatter: its notification mail, or its mail about a pull request, an issue, an invite. A sign-in
    alert or an expiring token from GitHub (noreply@github.com, kind "security" or "deadline") -> False."""
    sender = str(loop["card"].get("sender") or "").lower()
    if sender == GITHUB_BOT:
        return True
    return sender.endswith("@github.com") and kind_of(loop) in GITHUB_KINDS


def is_receipt(loop: dict) -> bool:
    """Money that has already moved: a payment, receipt, payout or refund with nothing to pay. "Broker payout —
    ₹65,000 to bank" -> True; "Pay Supabase invoice" -> False; "Send the rent receipt" (a reply owed) -> False."""
    kind = kind_of(loop)
    if kind in ("receipt", "payout", "refund"):
        return True
    if kind not in ("payment", "bill") or (loop.get("title") or "").lower().startswith("pay "):
        return False
    return RECEIPT.search(loop.get("title") or "") is not None


def only_on_calendar(loop: dict) -> bool:
    """An entry of his own calendar with nothing but its time: "Train to CSMT". One a mail tells of too -> False."""
    refs = loop["refs"]
    if any(r.startswith("mail:") for r in refs) or not any(r.startswith("event:") for r in refs):
        return False
    return kind_of(loop) in PLAIN_EVENTS


def family(loop: dict) -> str:
    """The light kind a loop belongs to, in his words, or "" for one that is a card. A pull request or promise Odie
    works on (a playbook), and anything Odie drafted a reply for, is never light."""
    if loop["playbook"] or loop["card"].get("draft"):
        return ""
    if kind_of(loop) == SKILL:
        return SKILL
    if from_github(loop):
        if REVIEW_ASKED.search(f"{words_of(loop)} {loop['card'].get('gist') or ''}"):
            return ""  # someone waits for him
        return "GitHub news"
    if SHARE_VOTE.search(words_of(loop)):
        return "share votes"
    if kind_of(loop) in DAYS_TO_KNOW:
        return "birthdays"
    if is_receipt(loop):
        return "receipts"
    if only_on_calendar(loop):
        return "calendar entries"
    return ""


def day_of(at: str | None) -> date | None:
    try:
        return datetime.fromisoformat(at or "").date()
    except ValueError:
        return None


def names_in(title: str) -> set[str]:
    """The words of a bill's title that say whose it is: "Pay Northwind Bank card bill — ₹4,280" -> {"northwind"}."""
    found = set(re.findall(r"[a-z]{3,}", (title or "").lower()))
    return found - PLAIN_WORDS


def amount_of(loop: dict) -> tuple[float, str] | None:
    amount = loop["card"].get("amount")
    if not isinstance(amount, dict) or not amount.get("value"):
        return None
    try:
        return float(amount["value"]), str(amount.get("currency") or "")
    except (TypeError, ValueError):
        return None


def paid_before(loop: dict, finished: list[dict]) -> dict | None:
    """The bill he already marked paid that this one tells of again, from another source: both bills, the same amount,
    a name in common, and due days within PAID_WITHIN. It is not hidden, because he may have ticked it by mistake: it
    is a line that says so (note).
      "Pay Northwind card" ₹4,280.50 due 27 Dec from the calendar; he ticked the mail's, due 3 Jan -> that loop
      next month's ₹11,999 for the same plan -> None;  the same amount to another biller -> None"""
    if kind_of(loop) != "bill" or amount_of(loop) is None or day_of(loop.get("due_at")) is None:
        return None
    for old in finished:
        if old["closed_by"] not in ledger.BY_HIM or kind_of(old) != "bill" or amount_of(old) != amount_of(loop):
            continue
        old_day = day_of(old.get("due_at"))
        if old_day is None or abs(old_day - day_of(loop["due_at"])) > PAID_WITHIN:
            continue
        if names_in(old["title"]) & names_in(loop["title"]):
            return old
    return None


def back_at(loop: dict) -> datetime | None:
    """When a loop he put off comes back: when his Later said. One case is read anew: until 26 Dec 2026 a third Later
    meant Sunday 09:00 whatever the date, so a dated loop still waiting for a Sunday comes back the day before it is due.
      put off to Sun 27 Dec, due 1 Jan -> 31 Dec 09:00;  put off to Mon 14 Dec, due 2 Jan -> 14 Dec, as it said
      no date -> as his Later said;  never put off -> None"""
    until = loop.get("hidden_until")
    if not until:
        return None
    said = datetime.fromisoformat(until)
    due = day_of(loop.get("due_at"))
    if due is None or (said.weekday(), said.time()) != (SUNDAY, options.MORNING):
        return said
    return max(said, datetime.combine(due - timedelta(days=1), options.MORNING, said.tzinfo))


def put_off(loop: dict, now: datetime) -> bool:
    back = back_at(loop)
    return back is not None and back > now


def shows_on(loop: dict, now: datetime) -> date | None:
    """The day a loop comes back as a card, or None when that is now. Put off to 31 Dec -> 31 Dec; due 11 Jan, asked
    on 23 Dec -> 4 Jan; due in 7 days, or no date -> None."""
    if put_off(loop, now):
        return back_at(loop).date()
    due = day_of(loop.get("due_at"))
    if due is not None and due - now.date() > AHEAD:
        return due - AHEAD
    return None


def place(loop: dict, now: datetime, finished: list[dict] = ()) -> str:
    """Where a ready loop shows (this module's notes). finished: the loops he finished lately (ledger.finished), to
    know a bill he already paid."""
    if put_off(loop, now):
        return LATER  # his own Later, whatever it is about
    if family(loop) or paid_before(loop, finished):
        return KNOWN
    if not loop["playbook"] and shows_on(loop, now) is not None:
        return LATER
    return CARD


def plain_day(day: date) -> str:
    return f"{day.day} {day.strftime('%b')}"


def note(loop: dict, now: datetime, finished: list[dict] = ()) -> str:
    """The small line under a folded title.
      a bill he ticked already -> "You marked it paid on 20 Dec. This one says 27 Dec."
      not yet -> "Due 1 Jan. Shows on 31 Dec";  put off, no date -> "Shows on 28 Dec"
      good to know -> the check's own words"""
    if place(loop, now, finished) == LATER:
        back = shows_on(loop, now)
        said = f"Shows on {plain_day(back)}"
        if back == now.date():
            said = "Shows later today"
        due = day_of(loop.get("due_at"))
        if due is not None:
            said = f"Due {plain_day(due)}. {said}"
        return said
    paid = paid_before(loop, finished)
    if paid is not None:
        closed = day_of(paid["closed_at"])
        return f"You marked it paid on {plain_day(closed)}. This one says {plain_day(day_of(loop['due_at']))}."
    return loop.get("result") or ""
