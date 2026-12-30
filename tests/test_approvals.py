import asyncio
import json
from types import SimpleNamespace

import httpx
import pytest

from odie.app.main import create_app
from odie.app.runner import OdieRunner
from odie.store.db import Store


def _store(tmp_path):
    s = Store(tmp_path / "a.db")
    s.init_schema()
    return s


def test_store_approval_lifecycle(tmp_path):
    s = _store(tmp_path)
    aid = s.create_approval("chat-2026-10-01", "inv1", "req1", "gmail_send_draft", {"draft_id": "d1"},
                            summary="Send to Priya Nair · Re: 1:1", detail={"body": "Thursday works."}, provenance=[{"kind": "mail", "from": "priya@acme.example"}])
    p = s.pending_approvals()
    assert [r["id"] for r in p] == [aid] and json.loads(p[0]["detail_json"])["body"] == "Thursday works."
    assert s.decide_approval(aid, True) is True and s.decide_approval(aid, True) is False  # second tap is a no-op
    assert s.get_approval(aid)["status"] == "approved" and s.pending_approvals() == []
    old = s.create_approval("chat-2026-09-30", "inv0", "req0", "gmail_trash", {"message_id": "m1"}, summary="Trash", detail={}, provenance=[])
    s.execute("update approvals set created_at='2026-09-29T00:00:00.000Z' where id=?", (old,))
    expired = s.expire_approvals("2026-09-30T01:00:00.000Z")
    assert [r["id"] for r in expired] == [old] and s.get_approval(old)["status"] == "expired"


async def test_chat_stream_emits_approval_and_stores_row(isolated_settings, tmp_path):
    from google.genai import types
    s = _store(tmp_path)
    r = OdieRunner(s)
    sid = r.current_session_id("2026-10-01")
    fc = types.FunctionCall(id="req-1", name="adk_request_confirmation", args={
        "originalFunctionCall": {"id": "c1", "name": "gmail_send_draft", "args": {"draft_id": "d1"}}, "toolConfirmation": {"hint": ""}})
    ev = SimpleNamespace(author="odie", partial=False, invocation_id="inv-1", content=types.Content(role="model", parts=[types.Part(function_call=fc)]))

    async def fake_run(**kw):
        yield ev
    r.runner.run_async = fake_run
    live = []

    async def listen():
        async for e in r.bus.subscribe():
            live.append(e)
    t = asyncio.create_task(listen())
    await asyncio.sleep(0)
    out = [e async for e in r.chat("send it", session_id=sid)]
    await asyncio.sleep(0.01)
    t.cancel()
    kinds = [e["type"] for e in out]
    assert "approval" in kinds and kinds[-1] == "done"
    # also live: the app may have been in the background with the stream cut when the card was raised
    assert [e["type"] for e in live if e["type"] == "approval"] == ["approval"]
    card = next(e for e in out if e["type"] == "approval")
    row = s.get_approval(card["id"])
    assert row["status"] == "pending" and row["invocation_id"] == "inv-1" and row["request_id"] == "req-1" and row["session_id"] == sid
    assert row["call_id"] == "c1"  # the id of the tool call that is waiting for the tap
    await r.close()


def test_a_confirmation_names_the_call_it_waits_for(isolated_settings, tmp_path):
    from google.genai import types

    from odie.app.runner import approval_from_confirmation
    s = _store(tmp_path)
    wrapped = types.FunctionCall(id="req-1", name="adk_request_confirmation", args={
        "originalFunctionCall": {"id": "c1", "name": "run_shell", "args": {"command": "ls"}}})
    assert approval_from_confirmation(wrapped, "inv-1", "chat-1", s)["call_id"] == "c1"
    no_args = types.FunctionCall(id="req-2", name="adk_request_confirmation", args=None)
    assert approval_from_confirmation(no_args, "inv-1", "chat-1", s)["call_id"] is None
    empty = types.FunctionCall(id="req-3", name="adk_request_confirmation", args={"originalFunctionCall": None})
    assert approval_from_confirmation(empty, "inv-1", "chat-1", s)["call_id"] is None


async def test_a_confirmation_with_no_args_still_makes_a_card(isolated_settings, tmp_path):
    # Inside the chat stream: odd args from a provider must never raise there.
    from google.genai import types
    s = _store(tmp_path)
    r = OdieRunner(s)
    fc = types.FunctionCall(id="req-1", name="adk_request_confirmation", args=None)
    ev = SimpleNamespace(author="odie", partial=False, invocation_id="inv-1", content=types.Content(role="model", parts=[types.Part(function_call=fc)]))
    cards = r._approvals_in(ev, "chat-1")
    assert len(cards) == 1
    assert s.get_approval(cards[0]["id"])["call_id"] is None
    await r.close()


async def test_resume_approval_replays_and_streams(isolated_settings, tmp_path):
    from google.genai import types
    s = _store(tmp_path)
    r = OdieRunner(s)
    aid = s.create_approval("chat-2026-10-01", "inv-1", "req-1", "gmail_send_draft", {"draft_id": "d1"}, summary="Send", detail={}, provenance=[])
    seen = {}

    async def fake_run(**kw):
        seen.update(kw)
        yield SimpleNamespace(author="odie", partial=False, invocation_id="inv-1", content=types.Content(role="model", parts=[types.Part(text="Sent it.")]))
    r.runner.run_async = fake_run
    got = []

    async def listen():
        async for e in r.bus.subscribe():
            got.append(e)
            if e["type"] == "approval_done":
                break
    t = asyncio.create_task(listen())
    await asyncio.sleep(0)
    res = await r.resume_approval(aid, True)
    await asyncio.wait_for(t, 2)
    assert seen["invocation_id"] == "inv-1" and seen["session_id"] == "chat-2026-10-01"
    fr = seen["new_message"].parts[0].function_response
    assert fr.id == "req-1" and fr.name == "adk_request_confirmation" and fr.response == {"confirmed": True}
    assert res["text"] == "Sent it." and s.get_approval(aid)["status"] == "approved" and s.get_approval(aid)["result_text"] == "Sent it."
    assert [e["type"] for e in got][-2:] == ["message", "approval_done"]
    assert got[-2]["kind"] == "reply"  # the app shows it as her reply, not as a reminder
    assert (await r.resume_approval(aid, True))["error"]  # already decided
    await r.close()


async def _resume_and_collect(r, aid, approve, events):
    """Resume the approval against a fake run that yields `events`; return everything published on the bus."""
    async def fake_run(**kw):
        for e in events:
            yield e
    r.runner.run_async = fake_run
    got = []

    async def listen():
        async for e in r.bus.subscribe():
            got.append(e)
            if e["type"] == "approval_done":
                break
    t = asyncio.create_task(listen())
    await asyncio.sleep(0)
    await r.resume_approval(aid, approve)
    await asyncio.wait_for(t, 2)
    return got


def _answer_event(*answers):
    from google.genai import types
    parts = [types.Part(function_response=types.FunctionResponse(id=i, name=n, response=resp)) for i, n, resp in answers]
    return SimpleNamespace(author="odie", partial=False, invocation_id="inv-1", content=types.Content(role="user", parts=parts))


async def test_resume_publishes_the_steps_result(isolated_settings, tmp_path):
    s = _store(tmp_path)
    r = OdieRunner(s)
    aid = s.create_approval("chat-2026-10-01", "inv-1", "req-1", "gmail_send_draft", {"draft_id": "d1"}, summary="Send", detail={},
                            provenance=[], call_id="c1")
    event = _answer_event(("c1", "gmail_send_draft", {"result": "Sent."}), ("c2", "run_shell", {"result": "a.txt"}),
                          ("c3", "web_search", {"result": "3 hits"}))
    got = await _resume_and_collect(r, aid, True, [event])
    steps = {e["id"]: e for e in got if e["type"] == "step"}
    decided_at = s.get_approval(aid)["decided_at"]
    assert decided_at
    assert steps["c1"] == {"type": "step", "session_id": "chat-2026-10-01", "inv": "inv-1", "id": "c1", "tool": "gmail_send_draft", "result": "Sent.",
                           "allowed": {"by": "you", "at": decided_at}}
    assert steps["c2"]["allowed"] == {"by": "pass"}  # another call keeps what the stream said
    assert "allowed" not in steps["c3"]
    await r.close()


async def test_rejection_publishes_no_output(isolated_settings, tmp_path):
    s = _store(tmp_path)
    r = OdieRunner(s)
    aid = s.create_approval("chat-2026-10-01", "inv-1", "req-1", "gmail_send_draft", {"draft_id": "d1"}, summary="Send", detail={},
                            provenance=[], call_id="c1")
    event = _answer_event(("c1", "gmail_send_draft", {"error": "This tool call is rejected."}))
    got = await _resume_and_collect(r, aid, False, [event])
    steps = [e for e in got if e["type"] == "step"]
    assert len(steps) == 1
    assert steps[0]["id"] == "c1" and steps[0]["result"] == ""
    assert steps[0]["allowed"] == {"by": "no", "at": s.get_approval(aid)["decided_at"]}
    await r.close()


def _words_event(text, inv="inv-1"):
    from google.genai import types
    return SimpleNamespace(author="odie", partial=False, invocation_id=inv, content=types.Content(role="model", parts=[types.Part(text=text)]))


async def test_resume_posts_no_filler_when_the_model_said_nothing(isolated_settings, tmp_path):
    # The tool ran and the model added no words: no "Done." message, but the result is "" (not None) so the card counts as finished.
    s = _store(tmp_path)
    r = OdieRunner(s)
    aid = s.create_approval("chat-2026-10-01", "inv-1", "req-1", "gmail_send_draft", {"draft_id": "d1"}, summary="Send", detail={},
                            provenance=[], call_id="c1")
    event = _answer_event(("c1", "gmail_send_draft", {"result": "Sent."}))
    got = await _resume_and_collect(r, aid, True, [event])
    assert [e for e in got if e["type"] == "message"] == []
    assert s.get_approval(aid)["result_text"] == ""
    assert got[-1] == {"type": "approval_done", "id": aid, "status": "approved", "text": "",
                       "session_id": "chat-2026-10-01"}  # its thread: the live stream sends it only where that is picked
    rejected = s.create_approval("chat-2026-10-01", "inv-2", "req-2", "gmail_send_draft", {"draft_id": "d2"}, summary="Send", detail={},
                                 provenance=[], call_id="c9")
    got = await _resume_and_collect(r, rejected, False, [])
    assert [e for e in got if e["type"] == "message"] == []
    assert s.get_approval(rejected)["result_text"] == ""
    await r.close()


async def test_resume_posts_the_models_words_with_their_turn(isolated_settings, tmp_path):
    s = _store(tmp_path)
    r = OdieRunner(s)
    aid = s.create_approval("chat-2026-10-01", "inv-1", "req-1", "gmail_send_draft", {"draft_id": "d1"}, summary="Send", detail={},
                            provenance=[], call_id="c1")
    got = await _resume_and_collect(r, aid, True, [_words_event("Sent it to Asha.")])
    messages = [e for e in got if e["type"] == "message"]
    assert len(messages) == 1
    assert messages[0]["text"] == "Sent it to Asha." and messages[0]["kind"] == "reply"
    assert messages[0]["inv"] == "inv-1" and messages[0]["session_id"] == "chat-2026-10-01"
    assert s.get_approval(aid)["result_text"] == "Sent it to Asha."
    await r.close()


async def test_resume_joins_the_models_replies_with_a_blank_line_as_a_reload_does(isolated_settings, tmp_path):
    # Two replies after the tap are two history lines, folded by a blank line on reload; one reply's parts are one line.
    from google.genai import types
    s = _store(tmp_path)
    r = OdieRunner(s)
    aid = s.create_approval("chat-2026-10-01", "inv-1", "req-1", "run_shell", {"command": "rm old.txt"}, summary="Run", detail={},
                            provenance=[], call_id="c1")
    two_parts = SimpleNamespace(author="odie", partial=False, invocation_id="inv-1",
                                content=types.Content(role="model", parts=[types.Part(text="All "), types.Part(text="done.")]))
    got = await _resume_and_collect(r, aid, True, [_words_event("Removing it."), two_parts])
    messages = [e for e in got if e["type"] == "message"]
    assert [m["text"] for m in messages] == ["Removing it.\n\nAll done."]
    assert s.get_approval(aid)["result_text"] == "Removing it.\n\nAll done."
    await r.close()


async def test_resume_publishes_the_runs_step_starts_and_waits(isolated_settings, tmp_path):
    # The resumed run goes on to a second gated call that raises another card: the open chat sees the step start, the wait
    # and the new card live, and no reply message (the model said nothing yet).
    from google.genai import types
    s = _store(tmp_path)
    r = OdieRunner(s)
    aid = s.create_approval("chat-2026-10-01", "inv-1", "req-1", "gmail_send_draft", {"draft_id": "d1"}, summary="Send", detail={},
                            provenance=[], call_id="c1")
    call = types.FunctionCall(id="c2", name="run_shell", args={"command": "rm old.txt"})
    start = SimpleNamespace(author="odie", partial=False, invocation_id="inv-1", content=types.Content(role="model", parts=[types.Part(function_call=call)]))
    wait = _answer_event(("c2", "run_shell", {"error": "This tool call requires confirmation, please approve or reject."}))
    ask = types.FunctionCall(id="req-2", name="adk_request_confirmation", args={
        "originalFunctionCall": {"id": "c2", "name": "run_shell", "args": {"command": "rm old.txt"}}, "toolConfirmation": {"hint": ""}})
    card = SimpleNamespace(author="odie", partial=False, invocation_id="inv-1", content=types.Content(role="model", parts=[types.Part(function_call=ask)]))
    got = await _resume_and_collect(r, aid, True, [_answer_event(("c1", "gmail_send_draft", {"result": "Sent."})), start, wait, card])
    assert [e["on"] for e in got if e["type"] == "answering"] == [True, False]  # around the run
    got = [e for e in got if e["type"] != "answering"]
    kinds = [e["type"] for e in got]
    assert kinds == ["approval", "step", "step_start", "step_wait", "approval", "approval_done"]
    assert got[1]["inv"] == "inv-1"
    assert got[2] == {"type": "step_start", "session_id": "chat-2026-10-01", "inv": "inv-1", "id": "c2", "tool": "run_shell",
                      "args": {"command": "rm old.txt"}, "gated": True}
    assert got[3] == {"type": "step_wait", "session_id": "chat-2026-10-01", "inv": "inv-1", "id": "c2", "tool": "run_shell"}
    assert got[4]["status"] == "pending" and got[4]["tool"] == "run_shell"
    await r.close()


class FakeRunner:
    bus = None

    async def chat(self, text, thinking=False, session_id=None):
        if False:
            yield None

    async def history(self, date, limit=None, before=None):
        return {"items": [], "total": 0, "start": 0}

    async def resume_approval(self, aid, approve):
        FakeRunner.decided = (aid, approve)
        return {"text": "ok"}

    async def post_message(self, text, session_id=None):
        pass

    async def close(self):
        pass


@pytest.fixture
async def client(isolated_settings, tmp_path):
    s = _store(tmp_path)
    app = create_app(runner=FakeRunner(), store=s)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
        async with app.router.lifespan_context(app):
            yield c, s


async def test_approval_routes(client):
    c, s = client
    aid = s.create_approval("chat-x", "inv", "req", "gmail_trash", {"message_id": "m1"}, summary="Trash newsletter", detail={}, provenance=[])
    assert (await c.get("/api/approvals")).json()[0]["id"] == aid
    r = await c.post(f"/api/approvals/{aid}/decide", json={"approve": False})
    await asyncio.sleep(0.05)  # the resume runs in its own task
    assert r.status_code == 200 and FakeRunner.decided == (aid, False)
    assert (await c.post("/api/approvals/999/decide", json={"approve": True})).status_code == 404


async def test_run_shell_tool_is_gated_and_bounded(tmp_path):
    from odie.agent.tools.shell import make_shell_tool
    tool = make_shell_tool(home=tmp_path)
    assert tool._require_confirmation is True
    out = await tool.func(command="printf 'hello'", cwd=str(tmp_path))
    assert out.strip().endswith("hello")
    out = await tool.func(command="pwd", cwd="/etc")
    assert "outside" in out.lower()
    big = await tool.func(command="python3 -c \"print('x'*20000)\"", cwd=str(tmp_path))
    assert len(big) <= 8300 and big.endswith("…")


async def test_decide_returns_at_once_while_the_turn_resumes_in_the_background(isolated_settings, tmp_path):
    import asyncio
    done = []
    go_on = asyncio.Event()

    class SlowRunner(FakeRunner):
        async def resume_approval(self, aid, approve):
            await go_on.wait()  # the resumed turn can take minutes for real: here it waits until the test lets it
            done.append(aid)
            return {"text": "ok"}

    s = _store(tmp_path)
    app = create_app(runner=SlowRunner(), store=s)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
        async with app.router.lifespan_context(app):
            aid = s.create_approval("chat-x", "inv", "req", "run_shell", {"command": "ls"}, summary="Run ls", detail={}, provenance=[])
            # 5 s only so a decide that waited for the held turn fails instead of hanging
            r = await asyncio.wait_for(c.post(f"/api/approvals/{aid}/decide", json={"approve": True}), 5)
            # the answer came while the turn is still held: decide never waits for it (no stopwatch, so a slow machine
            # can't fail it)
            assert r.status_code == 200 and r.json()["status"] == "approved" and done == []
            go_on.set()
            for _ in range(50):
                if done:
                    break
                await asyncio.sleep(0.02)
            assert done == [aid]  # and the turn still resumed
            s.decide_approval(aid, True)
            assert (await c.post(f"/api/approvals/{aid}/decide", json={"approve": True})).status_code == 409


async def test_allow_for_30_min_grants_the_conversation(client):
    from datetime import datetime

    from odie.agent import shell_grant
    c, s = client
    aid = s.create_approval("chat-z", "inv", "req", "run_shell", {"command": "ls"}, summary="Run ls", detail={}, provenance=[])
    r = await c.post(f"/api/approvals/{aid}/decide", json={"approve": True, "allow_minutes": 30})
    assert r.status_code == 200 and r.json()["allowed_until"]
    assert shell_grant.active("chat-z", datetime.now())
    other = s.create_approval("chat-z2", "inv", "req2", "gmail_trash", {}, summary="Trash", detail={}, provenance=[])
    r = await c.post(f"/api/approvals/{other}/decide", json={"approve": True, "allow_minutes": 30})
    assert "allowed_until" not in r.json() and not shell_grant.active("chat-z2", datetime.now())  # shell only


async def test_allow_for_30_min_approves_one_card_only(isolated_settings, tmp_path):
    """One tap = one card: other run_shell cards already waiting in the chat (parallel tool calls, raised before the pass
    existed) stay pending, whatever their command. The pass covers only commands asked from now on."""
    import asyncio
    decided = []

    class Recorder(FakeRunner):
        async def resume_approval(self, aid, approve):
            s.decide_approval(aid, approve)
            decided.append((aid, approve))
            return {"text": "ok"}

    s = _store(tmp_path)
    app = create_app(runner=Recorder(), store=s)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
        async with app.router.lifespan_context(app):
            mk = lambda sid, req, cmd: s.create_approval(sid, "inv", req, "run_shell", {"command": cmd}, summary=f"Run {cmd}",
                                                         detail={"command": cmd}, provenance=[])
            first, second = mk("chat-p", "r1", "df -h"), mk("chat-p", "r2", "du -sh ~/Downloads/* | sort -h | tail -5")
            hidden, elsewhere = mk("chat-p", "r3", "echo aWQgPiAvdG1wL3g= | base64 -d | zsh"), mk("chat-q", "r4", "ls")
            r = await c.post(f"/api/approvals/{first}/decide", json={"approve": True, "allow_minutes": 30})
            assert r.json()["allowed_until"] and "also_approved" not in r.json()
            for _ in range(50):
                if decided:
                    break
                await asyncio.sleep(0.02)
            await asyncio.sleep(0.05)
            assert decided == [(first, True)]  # the tapped card, and nothing the user didn't read
            for other in (second, hidden, elsewhere):
                assert s.get_approval(other)["status"] == "pending"


async def test_run_shell_survives_when_the_system_refuses_to_stop_the_group(tmp_path, monkeypatch):
    """On macOS, stopping a process group can be refused (EPERM) when its leader has already exited; the tool must still
    return what the command printed, and stop the leader itself instead (it crashed the tool before, 17 Nov 2026)."""
    import os

    from odie.agent.tools import shell
    stopped: list[int] = []

    def refuse(pid, sig):
        raise PermissionError(1, "Operation not permitted")

    monkeypatch.setattr(shell.os, "killpg", refuse)
    real_kill = os.kill

    def note_kill(pid, sig):
        stopped.append(pid)
        try:
            real_kill(pid, sig)
        except ProcessLookupError:
            pass

    monkeypatch.setattr(shell.os, "kill", note_kill)
    tool = shell.make_shell_tool(home=tmp_path)
    big = await tool.func(command="python3 -c \"print('x'*20000)\"", cwd=str(tmp_path))
    assert len(big) <= 8300 and big.endswith("…")  # the capped output came back: no crash
    assert len(stopped) == 1  # the leader was stopped directly


async def test_cancelling_run_shell_stops_the_command_and_its_children(tmp_path):
    """A stopped turn cancels the tool's task; the command must stop with it, pipelines and children too. Before 18 Nov
    2026 the command ran on after the cancel: `sleep 2 && echo leaked > marker` still wrote the marker."""
    import subprocess

    from odie.agent.tools.shell import make_shell_tool
    tool = make_shell_tool(home=tmp_path)
    marker = tmp_path / "marker"
    group_file = tmp_path / "group"
    command = f"echo $$ > {group_file}; sleep 2 && echo leaked > {marker}"
    task = asyncio.create_task(tool.func(command=command, cwd=str(tmp_path)))
    for _ in range(50):
        if group_file.exists() and group_file.read_text().strip():
            break
        await asyncio.sleep(0.05)
    group = int(group_file.read_text())
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    await asyncio.sleep(2.5)  # longer than the sleep: a command still running would have written the marker by now
    assert not marker.exists()
    found = await asyncio.to_thread(subprocess.run, ["pgrep", "-g", str(group)], capture_output=True, text=True,
                                    check=False)
    alive = found.stdout.split()
    assert alive == [], alive
