"""Pulse's folds (odie.loops.shelf): only what needs him is a card; "Good to know" and "Not yet" are lines. And what he
finished stays finished (odie.loops.consolidate), whatever number of things he clears in one go."""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest

from odie.loops import cards, consolidate, findings, ladder, learn, ledger, quiet, shelf
from odie.store.db import Store
from odie.watch import needs

NOW = datetime(2026, 11, 18, 10, 0, tzinfo=ZoneInfo("Asia/Kolkata"))  # a Wednesday
RUPEES = {"value": 4280.50, "currency": "INR"}


@pytest.fixture
def store(isolated_settings, tmp_path):
    s = Store(tmp_path / "a.db")
    s.init_schema()
    return s


@pytest.fixture
async def api(store, monkeypatch):
    from odie.app.main import create_app
    from tests.test_api import FakeRunner
    monkeypatch.setenv("ODIE_SCHEDULER", "0")
    app = create_app(runner=FakeRunner(), store=store)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c, \
            app.router.lifespan_context(app):
        yield c


def put(store, title, kind, ref="", at=NOW, due=None, refs=None, **card):
    ref = ref or f"mail:{abs(hash(title)) % 10**9}"
    return ledger.open_loop(store, "", at, title, kind, owner="you", state="ready", source="mail", ref=ref, fact=title,
                            refs=refs or [ref], due_at=due, card=card, result="why")


def refs_in(items):
    return [int(i["ref"].split(":")[1]) for i in items if i["ref"].startswith("loop:")]


LIGHT = [
    ("Acme Power postal ballot: vote by 18 Jan", "deadline", {}, "share votes"),
    ("Vote: Globex (e-voting opens Monday)", "deadline", {}, "share votes"),
    ("app #49: a bot left two comments", "pull request", {"sender": "notifications@github.com"}, "GitHub news"),
    ("Leo invited you to a repo", "invite", {"sender": "noreply@github.com"}, "GitHub news"),
    ("Learn to plan trips", "skill", {}, "skill"),
    ("Asha: birthday", "birthday", {}, "birthdays"),
    ("Broker payout: ₹65,000 to bank", "payment", {}, "receipts"),
]
NEEDS_HIM = [
    ("Pay electricity bill", "bill", {}),
    ("Reply to Asha", "reply owed", {}),
    ("Was this sign-in you?", "security", {"sender": "noreply@github.com"}),
    ("Renew the GitHub token", "deadline", {"sender": "noreply@github.com"}),
    ("Send the rent receipt to Ravi", "reply owed", {}),
    ("Vote for the society's new lift", "decision", {}),
    ("app #50: your review", "pull request", {"sender": "notifications@github.com", "gist": "Asha requested your review"}),
    ("Pay the receipt printer invoice", "bill", {}),
]


def test_only_what_needs_him_is_a_card_and_the_rest_is_one_fold(store):
    known = [put(store, title, kind, **card) for title, kind, card, _ in LIGHT]
    his = [put(store, title, kind, **card) for title, kind, card in NEEDS_HIM]
    assert [shelf.family(ledger.get(store, lid)) for lid in known] == [family for *_, family in LIGHT]
    assert sorted(refs_in(needs.cards(store, NOW))) == his
    assert sorted(refs_in(needs.good_to_know(store, NOW))) == known
    assert needs.not_yet(store, NOW) == []


def test_a_calendar_entry_alone_is_a_line_and_one_a_mail_tells_of_is_a_card(store):
    train = put(store, "Train to town", "travel", ref="event:e1")
    party = put(store, "School party: bring snacks", "event", ref="mail:m1", refs=["mail:m1", "event:e2"])
    assert refs_in(needs.good_to_know(store, NOW)) == [train]
    assert refs_in(needs.cards(store, NOW)) == [party]


def test_a_draft_or_a_playbook_is_always_a_card(store):
    reply = put(store, "app #49: a question", "issue", sender="notifications@github.com", draft={"body": "Yes"})
    assert refs_in(needs.cards(store, NOW)) == [reply]
    loop = {**ledger.get(store, reply), "card": {"sender": "notifications@github.com"}, "playbook": "github-pr"}
    assert shelf.place(loop, NOW) == shelf.CARD


def test_a_thing_due_far_ahead_waits_and_says_when_it_comes(store):
    lid = put(store, "Pay electricity bill", "bill", due="2026-12-04T09:00:00+05:30")
    assert needs.cards(store, NOW) == []
    [line] = needs.not_yet(store, NOW)
    assert line["note"] == "Due 4 Dec. Shows on 27 Nov" and line["other"]["label"] == "Paid"
    assert refs_in(needs.cards(store, NOW + timedelta(days=9))) == [lid]  # 27 Nov: a week before


def test_not_yet_is_in_the_order_things_come_back(store):
    far = put(store, "Pay water bill", "bill", due="2026-12-20T09:00:00+05:30")
    soon = put(store, "Choose a bag", "decision")
    cards.later(store, soon, (NOW + timedelta(days=1)).isoformat(), "", NOW)
    lines = needs.not_yet(store, NOW)
    assert refs_in(lines) == [soon, far] and lines[0]["note"] == "Shows on 19 Nov"


def test_a_dated_card_put_off_comes_back_the_day_before_however_often(store):
    lid = put(store, "Pay invoice", "bill", due="2026-11-25T09:00:00+05:30")
    for _ in range(4):
        assert needs.later(store, f"loop:{lid}", NOW) == "2026-11-24T09:00:00+05:30"
    ledger.update(store, lid, NOW, hidden_until="2026-11-22T09:00:00+05:30")  # as the old third Later left it: Sunday
    assert needs.cards(store, datetime(2026, 11, 22, 10, 0, tzinfo=NOW.tzinfo)) == []
    assert refs_in(needs.cards(store, datetime(2026, 11, 24, 9, 0, tzinfo=NOW.tzinfo))) == [lid]


def test_one_day_off_is_one_day_off_even_with_a_date(store):
    lid = put(store, "Send the proof", "deadline", due="2026-11-25T09:00:00+05:30")
    ledger.update(store, lid, NOW, hidden_until="2026-11-19T09:00:00+05:30")
    assert refs_in(needs.cards(store, NOW + timedelta(days=1))) == [lid]


def test_sundays_still_care_leaves_a_card_whose_date_is_ahead(store):
    old = NOW - timedelta(days=10)
    dated = put(store, "Send the form", "deadline", at=old, due="2026-11-25T09:00:00+05:30")
    undated = put(store, "Choose a bag", "decision", at=old)
    for lid in (dated, undated):
        ledger.update(store, lid, old, shown_at=old.isoformat())
    sunday = datetime(2026, 11, 22, 10, 0, tzinfo=NOW.tzinfo)
    assert not cards.waits_for_sunday(ledger.get(store, dated), sunday)
    assert cards.waits_for_sunday(ledger.get(store, undated), sunday)


def test_a_bill_he_already_paid_is_a_line_that_says_so(store):
    paid = put(store, "Pay Northwind Bank Rewards Card XX19", "bill", due="2026-11-28T09:00:00+05:30", amount=RUPEES)
    ledger.done(store, paid, NOW)
    again = put(store, "Pay Northwind Bank card bill", "bill", ref="event:e1", due="2026-11-21T09:00:00+05:30", amount=RUPEES)
    assert needs.cards(store, NOW) == []
    [line] = needs.good_to_know(store, NOW)
    assert line["ref"] == f"loop:{again}" and line["note"] == "You marked it paid on 18 Nov. This one says 21 Nov."


@pytest.mark.parametrize("title, due, amount", [
    ("Pay Northwind Bank card bill", "2026-12-18T09:00:00+05:30", RUPEES),  # next month's
    ("Pay Globex card bill", "2026-11-21T09:00:00+05:30", RUPEES),  # another biller
    ("Pay Northwind Bank card bill", "2026-11-21T09:00:00+05:30", {"value": 900, "currency": "INR"}),
])
def test_another_bill_is_never_taken_for_the_paid_one(store, title, due, amount):
    paid = put(store, "Pay Northwind Bank Rewards Card XX19", "bill", due="2026-11-20T09:00:00+05:30", amount=RUPEES)
    ledger.done(store, paid, NOW)
    other = ledger.get(store, put(store, title, "bill", ref="event:e1", due=due, amount=amount))
    assert shelf.paid_before(other, ledger.finished(store, "", NOW)) is None


def test_clear_closes_only_good_to_know(store):
    vote = put(store, "Acme postal ballot", "deadline")
    bill = put(store, "Pay electricity bill", "bill")
    assert cards.clear_known(store, "", NOW, [vote, bill, vote, 999]) == [vote]
    assert ledger.get(store, bill)["state"] == "ready"
    assert ledger.get(store, vote)["closed_by"] == ledger.CLOSED_BY_USER
    assert cards.clear_known(store, "", NOW, [vote]) == []


async def test_the_pulse_answer_has_the_folds_and_clear_can_be_undone(api, store):
    vote = put(store, "Acme postal ballot", "deadline", at=datetime.now().astimezone())
    got = (await api.get("/api/needs_you")).json()
    assert got["items"] == [] and refs_in(got["known"]) == [vote] and got["not_yet"] == []
    assert (await api.post("/api/needs_you/clear", json={"loops": [vote]})).json() == {"ok": True, "cleared": [vote]}
    assert (await api.get("/api/needs_you")).json()["known"] == []
    assert (await api.post(f"/api/loops/{vote}/reopen")).status_code == 200
    assert refs_in((await api.get("/api/needs_you")).json()["known"]) == [vote]


def test_clearing_votes_quiets_votes_and_never_a_real_deadline(store):
    votes = [put(store, f"Acme {n} postal ballot", "deadline") for n in range(6)]
    cards.clear_known(store, "", NOW, votes)
    assert learn.tally(store, "", NOW) == {"share votes": {"acted": 0, "of": 6}}
    assert [k["kind"] for k in learn.learn(store, "", NOW)] == ["share votes"]
    vote, tax = put(store, "Globex postal ballot", "deadline"), put(store, "Pay advance tax", "deadline")
    assert quiet.digest_only(store, ledger.get(store, vote))
    assert not quiet.digest_only(store, ledger.get(store, tax))
    assert [c["title"] for c in needs.good_to_know(store, NOW)] == ["Fewer cards for share votes"]


def test_no_thanks_to_a_skill_idea_is_not_using_it(store):
    no, taught = put(store, "Learn to plan trips", "skill"), put(store, "Learn to pack", "skill")
    ledger.done(store, no, NOW)
    ledger.update(store, no, NOW, tapped="done")
    for tap in ("move", "done"):
        ledger.update(store, taught, NOW, tapped=tap)
    assert learn.outcome(store, ledger.get(store, no), NOW) == "ignored"
    assert learn.outcome(store, ledger.get(store, taught), NOW) == "acted"


def test_lines_are_not_in_the_morning_hello_and_never_ring(store):
    old = NOW - timedelta(days=4)
    put(store, "Acme postal ballot", "deadline", at=old, due="2026-11-19T09:00:00+05:30")
    put(store, "Reply to Asha", "reply owed", at=old)
    paid = put(store, "Pay Northwind Bank card", "bill", due="2026-11-20T09:00:00+05:30", amount=RUPEES)
    ledger.done(store, paid, NOW)
    put(store, "Pay Northwind card bill", "bill", ref="event:e1", due="2026-11-19T09:00:00+05:30", amount=RUPEES)
    assert ladder.hello_lines(store, "", NOW) == ["Reply to Asha (waiting on you 4 days)"]
    rung = []
    ladder.run(store, NOW, lambda pid: lambda title, body: rung.append(title))
    assert rung == []
    put(store, "Pay water bill", "bill", due="2026-11-19T09:00:00+05:30")
    ladder.run(store, NOW, lambda pid: lambda title, body: rung.append(title))
    assert len(rung) == 1  # a bill that needs him still rings the day before


# --- what he finished stays finished ---

def found(title, ref="mail:new", refs=(), why=""):
    return {"title": title, "why": why, "done": "", "refs": [ref, *refs], "card": {}}


def test_a_finished_thing_is_remembered_after_he_clears_many(store):
    card = put(store, "Pay Northwind Bank Rewards Card XX19 — ₹4,280.50 due", "bill")
    app = put(store, "Register on GatekeeperApp (society app)", "task")
    issue = put(store, "app #7: raw tags", "issue", refs=["mail:i1", "thread:t7"])
    others = [put(store, f"Thing number {n}", "task") for n in range(60)]
    for n, lid in enumerate([card, app, issue, *others]):
        ledger.done(store, lid, NOW + timedelta(seconds=n))
    finished = ledger.finished(store, "", NOW + timedelta(hours=1))
    assert not {card, app, issue} & {lp["id"] for lp in finished[:consolidate.FINISHED_SHOWN]}  # what used to be shown
    asked = [found("Pay Northwind Bank card bill — ₹4,280.50 due", "event:e1"),
             found("Install GatekeeperApp for gate approvals"),
             found("app #7: another comment", refs=["thread:t7"])]
    shown = consolidate.finished_for(asked, finished)
    assert {card, app, issue} <= {lp["id"] for lp in shown}
    assert len(shown) <= consolidate.FINISHED_SHOWN + 3 * consolidate.FINISHED_ALIKE
    assert [lp["id"] for lp in shown] == [lp["id"] for lp in finished if lp in shown]  # newest first, as before


def test_an_unlike_finished_thing_is_not_added(store):
    lid = put(store, "Reply to Ravi", "reply owed")
    assert consolidate.likeness(found("Reply to Asha"), ledger.get(store, lid)) == 0


def twice(first, second, **both):
    base = {"ref": "mail:m1", "due": None, "card": {}}
    return findings.one_thing({**base, "title": first, "from_thread": True, **both},
                              {**base, "title": second, "from_thread": False})


def test_one_mail_told_two_ways_is_one_thing():
    assert twice("Reply to u/Quiet-Fox-63 on r/Cooking post", "Reply to u/Quiet-Fox-63 on Reddit: how it went")
    assert twice("Review example-app#137 (board width)", "Review example-app#137: board fills wide host")


def test_two_things_in_one_mail_stay_two():
    assert not twice("Pay Amex card", "Pay Visa card")
    assert not twice("School PTM Saturday", "Pay school term fee")
    assert not twice("Reply to u/Quiet-Fox-63 on a post", "Reply to u/Quiet-Fox-63 on Reddit", from_thread=False)
    fee = {"ref": "mail:m1", "due": None, "from_thread": True, "title": "Term 1 fee for Asha", "card": {"amount": {"value": 9000}}}
    assert not findings.one_thing(fee, {**fee, "title": "Term 1 fee for Ravi", "from_thread": False,
                                        "card": {"amount": {"value": 7000}}})
