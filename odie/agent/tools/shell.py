"""run_shell: commands on this computer, each behind the user's tap unless they allowed shell for 30 min (shell_grant).
Runs as the logged-in user, cwd must be under their home, 60 s, 8 KB of output read incrementally (a runaway command is
killed, process group and all, the moment the cap is hit)."""
from __future__ import annotations

import asyncio
import os
import signal
from datetime import datetime
from pathlib import Path

from google.adk.tools import FunctionTool, ToolContext

from odie.agent.context import session_id_of

OUTPUT_CAP = 8000
TIMEOUT_S = 60
_HOME = str(Path.home())
SHELL_PATH = ":".join([f"{_HOME}/.lmstudio/bin", f"{_HOME}/.local/bin", f"{_HOME}/.cargo/bin", "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"])


def make_shell_tool(home: Path | None = None, store=None) -> FunctionTool:
    home = (home or Path.home()).resolve()

    async def run_shell(command: str, cwd: str | None = None, full_access: bool = False, tool_context: ToolContext = None) -> str:
        """Run a shell command on this computer (zsh). The user sees the exact command and directory and approves it first. Use for files, git, scripts, system questions. cwd defaults to their home and must stay under it. Output is capped at 8 KB and 60 seconds. Leave full_access out: set it true only to repeat a command whose result says it ran locked and that left something out; the user is then asked."""
        where = Path(cwd).expanduser().resolve() if cwd else home
        if home != where and home not in where.parents:
            return f"Not run: cwd {where} is outside {home}."
        if not where.is_dir():
            return f"Not run: {where} is not a directory."
        session_id = session_id_of(tool_context)
        confirmation = getattr(tool_context, "tool_confirmation", None)
        tapped = confirmation is not None and bool(getattr(confirmation, "confirmed", False))
        lock = None
        moves = []
        if store is not None:
            from odie.agent import shell_grant, shell_lock, shell_moves
            if not tapped:  # a tap runs it as it is; without one it runs in the lock that let it through (shell_grant)
                lock = shell_grant.lock_of(store, session_id, command, cwd, datetime.now(), full_access)
            if lock is None:
                moves = shell_moves.moves_of(command, cwd)  # read before it runs: what is where now
        argv = ["/bin/zsh", "-c", command]
        env = {**os.environ, "PATH": SHELL_PATH}
        locked = None
        if lock is not None:
            locked = shell_lock.prepared(command, lock)
            argv, env = locked.argv, locked.env
        try:
            proc = await asyncio.create_subprocess_exec(
                *argv, cwd=str(where), stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.STDOUT, start_new_session=True, env=env)
        except OSError as e:
            if locked is not None:
                locked.clean_up()
            return f"Could not run it: {e}"

        def kill_group() -> None:
            """Stop the command, pipelines and background children too. macOS can refuse to signal the group (EPERM)
            once its leader has exited; then the leader is stopped on its own, and a stop that finds nothing is fine:
            killpg works -> group stopped; killpg refused -> os.kill(leader); both find nothing -> nothing to do."""
            try:
                os.killpg(proc.pid, signal.SIGKILL)
                return
            except ProcessLookupError:
                return
            except PermissionError:
                pass
            try:
                os.kill(proc.pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass

        chunks: list[bytes] = []
        size = 0
        truncated = timed_out = False
        loop = asyncio.get_running_loop()
        deadline = loop.time() + TIMEOUT_S
        assert proc.stdout is not None
        try:
            try:
                while True:
                    left = deadline - loop.time()
                    if left <= 0:
                        timed_out = True
                        break
                    chunk = await asyncio.wait_for(proc.stdout.read(4096), left)
                    if not chunk:
                        break
                    chunks.append(chunk)
                    size += len(chunk)
                    if size > OUTPUT_CAP:
                        truncated = True
                        break
            except asyncio.TimeoutError:
                timed_out = True
            if truncated or timed_out:
                kill_group()
            try:
                await asyncio.wait_for(proc.wait(), 5)
            except asyncio.TimeoutError:
                kill_group()
        except asyncio.CancelledError:
            # The turn was stopped while the command ran: the command stops with it, children and all, so nothing it
            # was about to do happens after the stop (`sleep 7 && echo x > f` cancelled at 1 s -> no f).
            kill_group()
            raise
        finally:
            if locked is not None:
                locked.clean_up()
            if moves and session_id:
                shell_moves.note_moves(store, session_id, getattr(tool_context, "function_call_id", None) or "", moves)
        text = b"".join(chunks).decode(errors="replace")
        if timed_out:
            text += f"\n[stopped after {TIMEOUT_S} seconds]"
        if proc.returncode and not (truncated or timed_out):
            text = f"(exit {proc.returncode})\n{text}"
        if len(text) > OUTPUT_CAP:
            text = text[: OUTPUT_CAP - 1] + "…"
        if lock is not None:
            text = f"{text.rstrip()}\n{shell_lock.NOTE[lock]}".lstrip()
        return text

    # tool_context is declared above only so ADK hands it to the check (which conversation is asking); the model
    # never sees it. Without a store (tests, eval) every command asks.
    if store is None:
        return FunctionTool(run_shell, require_confirmation=True)
    from odie.agent.shell_grant import make_check
    return FunctionTool(run_shell, require_confirmation=make_check(store))
