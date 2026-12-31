"""The second and third buttons of a Pulse card in the card's own words (odie.watch.options, 13 Dec 2026)."""
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

from odie.loops import cards, ledger
from odie.store.db import Store
from odie.watch import needs, options

IST = ZoneInfo("Asia/Kolkata")
MONDAY = datetime(2026, 12, 14, 10, 0, tzinfo=IST)


@pytest.fixture
def store(isolated_settings, tmp_path):
    s = Store(tmp_path / "a.db")
    s.init_schema()
    return s


@pytest.mark.parametrize(("kind", "pile", "word"), [
    ("bill", "bills", "Paid"),
    ("reply owed", "personal", "No reply"),
    ("order", "orders", "Received"),
    ("school exam", "events", "Got it"),
    ("decision", "alerts", "Decided"),
    ("security check", "alerts", "Checked"),
    ("skill", "alerts", "No thanks"),
    ("", "orders", "Received"),  # the kind says nothing: the pile does
    ("reminder", "alerts", "Done"),
    ("deadline", "", "Done"),
])
def test_the_handled_word_follows_the_kind_then_the_pile(kind, pile, word):
    assert options.handled_label(kind, pile) == word


def test_a_task_gets_its_handled_word_from_its_icon():
    assert options.handled_label_for_task("rupee") == "Paid"
    assert options.handled_label_for_task("mail", owes_a_reply=True) == "No reply"
    assert options.handled_label_for_task("bell") == "Done"


@pytest.mark.parametrize(("due", "word", "until"), [
    ("2026-12-18T10:00:00+05:30", "Thursday", "2026-12-17T09:00:00+05:30"),  # due Friday: the morning before
    ("2026-12-16", "Tomorrow", "2026-12-15T09:00:00+05:30"),  # the day before is tomorrow
    ("2026-12-30", "29 Dec", "2026-12-29T09:00:00+05:30"),  # over a week away: the date
    ("2026-12-15T09:00:00+05:30", "Tonight", "2026-12-14T18:00:00+05:30"),  # due tomorrow
    ("2026-12-14T20:00:00+05:30", "Tonight", "2026-12-14T18:00:00+05:30"),  # due today
    ("2026-12-01", "Tonight", "2026-12-14T18:00:00+05:30"),  # overdue
    (None, "Tomorrow", "2026-12-15T09:00:00+05:30"),
    ("", "Tomorrow", "2026-12-15T09:00:00+05:30"),
    ("soon", "Tomorrow", "2026-12-15T09:00:00+05:30"),  # a date that can't be read
])
def test_put_off_brings_a_card_back_before_it_is_due(due, word, until):
    assert options.put_off(due, MONDAY) == (word, until)


def test_late_in_the_day_tonight_becomes_tomorrow():
    five_pm = MONDAY.replace(hour=17)
    assert options.put_off("2026-12-15", five_pm) == ("Tomorrow", "2026-12-15T09:00:00+05:30")
    assert options.put_off("2026-12-01", five_pm) == ("Tomorrow", "2026-12-15T09:00:00+05:30")


def test_no_label_carries_an_amount_a_name_or_more_than_two_short_words():
    # The owner's ask: in context, but giving nothing away. Labels are fixed words chosen by kind, never the card's text.
    words = [label for _family, label in options.HANDLED_BY_KIND]
    words += list(options.HANDLED_BY_PILE.values()) + list(options.HANDLED_BY_ICON.values()) + [options.DONE]
    for due in ("2026-12-18", "2026-12-30", "2026-12-15", None):
        words.append(options.put_off(due, MONDAY)[0])
    for word in words:
        assert len(word.split()) <= 2 and len(word) <= 9  # three buttons share a phone's row
        assert "₹" not in word and "@" not in word


def bill_due_friday(store) -> int:
    return ledger.open_loop(store, "", MONDAY, "Electricity bill", "bill", owner="you", refs=["mail:b1"], state="ready",
                            result="₹2,480 due Friday", card={"pile": "bills"}, due_at="2026-12-18T10:00:00+05:30",
                            source="mail", ref="mail:b1", fact="Electricity bill")


def test_a_bills_card_says_paid_and_the_day_before_it_is_due(store):
    lid = bill_due_friday(store)
    [c] = needs.cards(store, MONDAY)
    assert c["other"] == {"label": "Paid", "action": "loop_done", "value": lid}
    assert c["later"] == {"label": "Thursday", "action": "later", "value": f"loop:{lid}"}
    assert "2,480" not in c["other"]["label"] + c["later"]["label"] + c["main"]["label"]  # the amount stays in the text


def test_the_button_does_what_it_says(store):
    # "Thursday" on the card -> the card is hidden until Thursday 09:00, and is back then.
    lid = bill_due_friday(store)
    assert needs.later(store, f"loop:{lid}", MONDAY) == "2026-12-17T09:00:00+05:30"
    wednesday = datetime(2026, 12, 16, 12, 0, tzinfo=IST)
    thursday = datetime(2026, 12, 17, 9, 0, tzinfo=IST)
    assert needs.cards(store, wednesday) == []
    [back] = needs.cards(store, thursday)
    assert back["later"]["label"] == "Tonight"  # due tomorrow now


def test_the_third_put_off_of_a_dated_card_still_follows_its_date(store):
    lid = bill_due_friday(store)
    for _ in range(cards.LATERS_TO_SUNDAY - 1):
        ledger.note_later(store, lid, MONDAY, "2026-12-14T09:00:00+05:30")
    loop = ledger.get(store, lid)
    assert cards.put_off_word(loop, MONDAY, put_off_before=cards.LATERS_TO_SUNDAY - 1) == "Thursday"
    assert needs.later(store, f"loop:{lid}", MONDAY) == "2026-12-17T09:00:00+05:30"


def test_the_third_put_off_with_no_date_says_sunday_because_that_is_where_it_goes(store):
    lid = ledger.open_loop(store, "", MONDAY, "Choose a school bag", "decision", owner="you", state="ready",
                           source="mail", ref="mail:b1", fact="asked", refs=["mail:b1"])
    loop = ledger.get(store, lid)
    assert cards.put_off_word(loop, MONDAY, put_off_before=0) == "Tomorrow"
    assert cards.put_off_word(loop, MONDAY, put_off_before=cards.LATERS_TO_SUNDAY - 1) == "Sunday"
    for _ in range(cards.LATERS_TO_SUNDAY - 1):
        ledger.note_later(store, lid, MONDAY, "2026-12-14T09:00:00+05:30")  # put off twice, back already
    [c] = needs.cards(store, MONDAY)
    assert c["later"]["label"] == "Sunday"
    assert needs.later(store, f"loop:{lid}", MONDAY) == "2026-12-20T09:00:00+05:30"


def test_a_task_put_off_follows_its_date_too(store):
    tid = store.add_task("Pay electricity bill", "reminder", due_at="2026-12-18T09:00:00+05:30")
    [c] = needs.cards(store, MONDAY)
    assert [c["other"]["label"], c["later"]["label"]] == ["Paid", "Thursday"]
    assert needs.later(store, f"task:{tid}", MONDAY) == "2026-12-17T09:00:00+05:30"


def test_a_pull_request_keeps_done(store):
    lid = ledger.open_loop(store, "", MONDAY, "Review the parser fix", "pull request", owner="you", refs=["pr:1"],
                           state="ready", playbook="pr", source="github", ref="pr:1", fact="opened")
    assert cards.handled_word(ledger.get(store, lid)) == "Done"
