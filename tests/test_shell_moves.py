"""Moves that can be taken back (1 Jan 2027): in Smart, moving an ordinary file to an ordinary folder where nothing is
replaced runs without a card, and its step has an Undo that puts every file back or none. All under a made-up home."""
from __future__ import annotations

import dataclasses
import os
from types import SimpleNamespace

import httpx
import pytest

from odie import approvals_mode, config
from odie.agent import shell_grant as g
from odie.agent import shell_moves as m
from odie.agent.tools.shell import make_shell_tool
from odie.store.db import Store

CHAT = "chat-2027-01-01"


@pytest.fixture
def home(tmp_path, monkeypatch):
    home = (tmp_path / "home").resolve()
    for folder in ("out", "Pictures", ".odie/data/workspace", ".config", "Library/LaunchAgents", "work"):
        (home / folder).mkdir(parents=True)
    for name in ("a.png", "a.log", "b.png", "b.log", "run.sh", "notes.md"):
        (home / "out" / name).write_text(name)
    (home / "Pictures" / "old.png").write_text("old")
    (home / "link").symlink_to(home / "Library/LaunchAgents")
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("ODIE_HOME", str(home / ".odie"))
    settings = dataclasses.replace(config.settings, data_dir=home / ".odie/data", config_dir=home / ".odie")
    monkeypatch.setattr(config, "settings", settings)
    return home


@pytest.fixture
def store(tmp_path):
    s = Store(tmp_path / "store.db")
    s.init_schema()
    approvals_mode.set_mode(s, approvals_mode.SMART)
    return s


def ctx(call_id="c1"):
    return SimpleNamespace(session=SimpleNamespace(id=CHAT), function_call_id=call_id, tool_confirmation=None)


async def run(store, home, command, call_id="c1"):
    return await make_shell_tool(home=home, store=store).func(command=command, tool_context=ctx(call_id))


FREE = [
    "mv ~/out/a.png ~/Pictures/",
    "mv ~/out/a.png ~/Pictures",
    "mv -n ~/out/a.png ~/Pictures/cover.png 2>/dev/null",
    "cd ~/out && mv a.png ~/Pictures/ && mv a.log ~/Pictures/ && ls",
    "cd ~/out && for n in a b; do mv $n.png ~/Pictures/ && mv ${n}.log ~/Pictures/ && cp ~/Pictures/$n.png ~/.odie/data/workspace/; done; ls",
    "mv ~/out/a.png ~/.odie/data/workspace/",
    "mv ~/out/a.png ~/Pictures/; nohup ~/out/run.sh \"a man may install a cd, then\" &",
]
ASKS = [
    "mv ~/out/a.png ~/Pictures/old.png",              # replaces a file
    "mv -f ~/out/a.png ~/Pictures/",
    "mv ~/out/a.png ~/out/b.png",
    "mv ~/out/*.png ~/Pictures/",                     # which files isn't written
    "mv ~/out/run.sh ~/work/",                        # a script
    "mv ~/out/notes.md ~/work/CLAUDE.md",             # read as orders
    "mv ~/out/notes.md ~/work/run.sh",
    "mv ~/out/a.png ~/.config/",
    "mv ~/out/a.png ~/link/",                         # a link into LaunchAgents
    "mv ~/out/a.png ~/no-such/",
    "mv ~/out ~/work/",                               # a folder
    "mv ~/out/a.png ~/Pictures/x.png; mv ~/out/b.png ~/Pictures/x.png",  # two for one name
    "ln -s ~/.config ~/work/c; mv ~/out/a.png ~/work/c/",
    "X=~/.config; mv ~/out/a.png $X/",
    "for n in $(ls ~/out); do mv ~/out/$n ~/Pictures/; done",
    "for d in a; do cd ~/.config; mv ~/out/$d.png .; done",
    "(cd ~/.config; mv ~/out/a.png .)",
    "mv ~/out/a.png ~/Pictures/ && rm ~/out/b.png",   # the move is fine, the delete asks
    "sh -c 'mv ~/out/a.png ~/Pictures/'",
    "sudo mv ~/out/a.png ~/Pictures/",
]


@pytest.mark.parametrize("command", FREE)
def test_a_move_that_can_be_taken_back_runs_free(home, store, command):
    assert g._reasons_for(store, command, None, smart=True) == []  # free as it is, not in a lock
    assert g.make_check(store)(command=command, tool_context=ctx()) is False


@pytest.mark.parametrize("command", ASKS)
def test_any_other_move_asks(home, store, command):
    assert g.make_check(store)(command=command, tool_context=ctx()) is True


def test_careful_asks_for_every_move(home, store):
    approvals_mode.set_mode(store, approvals_mode.CAREFUL)
    assert g.make_check(store)(command=FREE[0], tool_context=ctx()) is True


async def test_undo_puts_every_file_back_once(home, store):
    await run(store, home, FREE[4])
    assert sorted(p.name for p in (home / "Pictures").iterdir()) == ["a.log", "a.png", "b.log", "b.png", "old.png"]
    assert m.moved_in_chat(store, CHAT) == {"c1": {"count": 4, "to": "Pictures", "undone": False, "chat": CHAT}}
    assert m.undone_line(store, CHAT) == ""
    assert m.move_back(store, CHAT, "c1") == 4
    assert (home / "out/a.png").read_text() == "a.png"
    assert [p.name for p in (home / "Pictures").iterdir()] == ["old.png"]
    assert m.moved_in_chat(store, CHAT)["c1"]["undone"] is True
    assert "a.png" in m.undone_line(store, CHAT)
    with pytest.raises(m.CannotMoveBack, match="already"):
        m.move_back(store, CHAT, "c1")


@pytest.mark.parametrize("change, words", [
    (lambda h: (h / "Pictures/a.png").write_text("edited since"), "changed since"),
    (lambda h: (h / "Pictures/a.png").unlink(), "isn't there"),
    (lambda h: (h / "out/a.png").write_text("new one"), "old place"),
])
async def test_undo_never_replaces_and_is_all_or_nothing(home, store, change, words):
    await run(store, home, FREE[3])
    change(home)
    with pytest.raises(m.CannotMoveBack, match=words):
        m.move_back(store, CHAT, "c1")
    assert (home / "Pictures/a.log").exists()
    assert not (home / "out/a.log").exists()


async def test_a_move_that_failed_or_another_chat_has_nothing_to_undo(home, store):
    await run(store, home, "mv ~/out/gone.png ~/Pictures/ 2>/dev/null")
    assert m.moved_in_chat(store, CHAT) == {}
    await run(store, home, FREE[0], "c2")
    with pytest.raises(m.CannotMoveBack, match="nothing"):
        m.move_back(store, "chat-2027-01-02", "c2")


async def test_the_step_carries_what_moved(home, store):
    from odie.app.runner import marked_shell_step, step_after_tap, steps_with_allowed
    await run(store, home, FREE[0], "c7")
    moved = {"count": 1, "to": "Pictures", "undone": False, "chat": CHAT}
    done = marked_shell_step(store, CHAT, {"type": "tool_done", "tool": "run_shell", "id": "c7", "result": ""})
    assert done["moved"] == moved
    assert step_after_tap(done, {"session_id": CHAT, "call_id": "c7", "decided_at": "x"}, True)["moved"] == moved
    lines = [{"steps": [{"name": "run_shell", "id": "c7", "args": {}, "state": "done", "allowed": {"by": "pass"}}]}]
    assert steps_with_allowed(store, CHAT, lines)[0]["steps"][0]["moved"] == moved


async def test_the_undo_button(home, store):
    from fastapi import FastAPI

    from odie.app.routes import router
    app = FastAPI()
    app.include_router(router, prefix="" if router.prefix else "/api")
    app.state.store = store
    await run(store, home, FREE[0], "c9")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as client:
        ok = await client.post("/api/shell/move-back", json={"session_id": CHAT, "call_id": "c9"})
        assert ok.json() == {"ok": True, "count": 1}
        again = await client.post("/api/shell/move-back", json={"session_id": CHAT, "call_id": "c9"})
        assert (again.status_code, again.json()["detail"]) == (409, "That was already undone.")
        other = await client.post("/api/shell/move-back", json={"session_id": "voice-1", "call_id": "c9"})
        assert other.status_code == 404
    assert os.path.exists(home / "out/a.png")
