"""The second and third buttons of a Pulse card, in the card's own words (13 Dec 2026, the owner's ask: "options
more in context", short, and giving nothing away).

Every card keeps the same three buttons: its one move, "it's handled" and "not now" (odie.watch.needs). This module
only chooses the words for the last two, and the time "not now" brings the card back. What each button does stays
where it was. The words are written by code from the kind of card, never by a model, and they never carry an amount,
a name or an account: those stay in the card's text. They are one or two short words on purpose: three buttons share
one row on a phone, and a longer word cuts the first button's label short.

  an electricity bill due Friday, seen on Monday  ->  [Pay it] [Paid] [Thursday]
  a mail that wants an answer, no date            ->  [Show the draft] [No reply] [Tomorrow]
  a parcel                                        ->  [Tell me more] [Received] [Tomorrow]
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta

DONE = "Done"  # the word when the kind of card has none of its own
NO_REPLY = "No reply"  # for a mail that wanted an answer
# "It's handled" by the kind of loop: the first row with one of its words in the loop's kind gives the label.
HANDLED_BY_KIND = (
    (("bill", "invoice", "payment"), "Paid"),
    (("reply",), NO_REPLY),
    (("order", "delivery", "parcel"), "Received"),
    (("event", "exam", "meeting", "invite"), "Got it"),
    (("decision",), "Decided"),
    (("security", "sign-in"), "Checked"),
    (("skill",), "No thanks"),
)
# ... and by the card's pile, when its kind said nothing.
HANDLED_BY_PILE = {"bills": "Paid", "orders": "Received", "events": "Got it"}
# ... and for one of his own tasks, by its icon.
HANDLED_BY_ICON = {"rupee": "Paid", "ticket": "Received", "cal": "Got it"}

MORNING = time(9, 0)  # a card put off to another day comes back at this hour (the owner's choice, 18 Nov 2026)
EVENING = time(18, 0)  # "Tonight" brings it back at this hour
EVENING_OFFERED_BEFORE = 16  # "Tonight" is offered only before this hour; later in the day it is "Tomorrow"
WEEK = 7
WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


def handled_label(kind: str, pile: str = "") -> str:
    """The second button's word for a loop's card, from its kind and then its pile.
      ("bill", "bills")           -> "Paid"
      ("reply owed", "personal")  -> "No reply"
      ("school exam", "events")   -> "Got it"
      ("", "orders")              -> "Received"
      ("reminder", "alerts")      -> "Done" (nothing more fitting to say)"""
    words = (kind or "").lower()
    for family, label in HANDLED_BY_KIND:
        if any(word in words for word in family):
            return label
    return HANDLED_BY_PILE.get(pile, DONE)


def handled_label_for_task(icon: str, owes_a_reply: bool = False) -> str:
    """The second button's word for one of his own tasks, from its icon; a reply owed from mail says so.
      ("rupee") -> "Paid";  ("mail", owes_a_reply=True) -> "No reply";  ("bell") -> "Done" """
    if owes_a_reply:
        return NO_REPLY
    return HANDLED_BY_ICON.get(icon, DONE)


def day_of(due_at: str | None) -> date | None:
    """The day a card is due, or None when it has no date or one that can't be read.
      "2026-12-18T10:00:00+05:30" -> 18 Dec 2026;  "2026-12-18" -> 18 Dec 2026;  "" -> None;  "soon" -> None"""
    if not due_at:
        return None
    try:
        return datetime.fromisoformat(due_at).date()
    except ValueError:
        return None


def put_off(due_at: str | None, now: datetime) -> tuple[str, str]:
    """The third button: its word, and when the card comes back (ISO, on the user's clock). A card with a date comes
    back the morning before it is due; one due today or tomorrow, this evening; anything else tomorrow morning.
    Asked on Monday 14 Dec at 10:00:
      due Friday 18 Dec      -> ("Thursday", "2026-12-17T09:00:00+05:30")   the day before, by its weekday
      due Wednesday 16 Dec   -> ("Tomorrow", "2026-12-15T09:00:00+05:30")   the day before is tomorrow
      due 30 Dec             -> ("29 Dec", "2026-12-29T09:00:00+05:30")     over a week away: the date, not a weekday
      due Tuesday 15 Dec     -> ("Tonight", "2026-12-14T18:00:00+05:30")
      due today, or overdue  -> ("Tonight", "2026-12-14T18:00:00+05:30")
      no date                -> ("Tomorrow", "2026-12-15T09:00:00+05:30")
    Asked at 17:00 instead, the two "Tonight" rows are ("Tomorrow", "2026-12-15T09:00:00+05:30")."""
    today = now.date()
    tomorrow = today + timedelta(days=1)
    tomorrow_morning = ("Tomorrow", at(tomorrow, MORNING, now))
    due_day = day_of(due_at)
    if due_day is None:
        return tomorrow_morning
    days_left = (due_day - today).days
    if days_left <= 1:
        if now.hour < EVENING_OFFERED_BEFORE:
            return "Tonight", at(today, EVENING, now)
        return tomorrow_morning
    day_before = due_day - timedelta(days=1)
    if day_before == tomorrow:
        return tomorrow_morning
    if days_left <= WEEK:
        return WEEKDAYS[day_before.weekday()], at(day_before, MORNING, now)
    return f"{day_before.day} {day_before.strftime('%b')}", at(day_before, MORNING, now)


def at(day: date, hour: time, now: datetime) -> str:
    """A day and an hour on the user's clock as ISO: (15 Dec, 09:00) -> "2026-12-15T09:00:00+05:30"."""
    return datetime.combine(day, hour, now.tzinfo).isoformat(timespec="seconds")
