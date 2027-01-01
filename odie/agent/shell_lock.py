"""The lock for commands that only look (1 Jan 2027, the user's choice: fewer approval cards).

Most cards were for commands that read something the word rules can't judge: Odie's own log, a folder reached by a
pattern, a small program over public data. Instead of asking, Smart runs such a command in a macOS sandbox
(/usr/bin/sandbox-exec), where the kernel, not the words, decides what it can do. Two locks:
  LOOK: reads ordinary files and Odie's logs, lists any folder; no internet and no other app or service;
  WEB:  the internet, but never this computer, and nothing of the user's readable (odie.workers.sandbox's profile).
In neither can it change or delete a file (LOOK may write in /tmp and Odie's workspace, as commands may without a
lock), read a hidden or secret file, Odie's settings or database, or see Odie's keys in its environment.

What needs more than that isn't run at all: it fails inside, its result says it ran locked, and the model may call
again with full_access, which shows the card as before. A computer without the sandbox keeps every card."""
from __future__ import annotations

import os
import re
import shutil
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from odie.agent.shell_grant import split_heredocs, squeezed
from odie.workers import sandbox

LOOK = "look"
WEB = "web"

# The reasons a lock answers: each says "the words can't show this is harmless", and the lock makes it harmless. Every
# other reason (deleting, sending, installing, secrets, running later, Odie's own command) is something the user decides.
SETTLED_BY_LOCK = frozenset({"touches Odie's own files", "reaches a hidden file by a pattern", "runs text as commands",
                             "writes a file from code", "sends data out (an address built from other text)"})
# Programs that talk to another program or service to do their work: they can't inside a lock, so their card comes at
# once instead of after a failed try.
_NEEDS_MORE = re.compile(
    r"(?:^|[;&|({`\n]|\$\(|\b(?:do|then|else|if|while|until|xargs|nohup|time|exec|env|command)\s)\s*(?:-\S+\s+)*(?:\S*/)?"
    r"(tmux|screen|tailscale|docker|podman|orb|brew|defaults|osascript|shortcuts|open|launchctl|gh|ssh|scp|rsync|npm|npx|"
    r"pnpm|yarn|bun|uv|uvx|pip3?|claude|codex|hermes|ollama|lms|security|networksetup|systemsetup|pmset|mdfind|mdls|say|"
    r"screencapture|pbcopy|pbpaste)(?=\s|$|[;&|)])|"
    r"\bgit\b[^|;&\n]*\s(fetch|pull|push|clone|ls-remote|commit|add|checkout|switch|merge|stash|apply)\b|\.app/Contents/")
_THIS_COMPUTER = re.compile(r"\blocalhost\b|\b127\.0\.0\.1\b|\b0\.0\.0\.0\b|\[::1\]")
# Odie's database, settings and keys named outright: no lock opens them, so the card comes at once.
_ODIES_OWN_DATA = re.compile(r"\b(assistant|sessions|odie-index)\.db\b|\.odie/(?!logs/|app/|skills/)(?!(data/)?workspace/)"
                             r"(?!memories\.md)[^\s;&|'\")]*\.(json|db|env|yaml|toml|pem|key)\b|\.odie/[^\s;&|'\")]*\.\.",
                             re.IGNORECASE)
_USES_THE_WEB = re.compile(r"\b(curl|wget)\b|https?://")
# What the WEB profile's own list of services lacks: macOS's curl checks some certificates through this one.
_CERTIFICATES = "com.apple.TrustEvaluationAgent"
_LOOK_SERVICES = ("com.apple.system.opendirectoryd.libinfo", "com.apple.system.logger", "com.apple.logd")
# Files other tools read as instructions or as what to install, which nothing in a lock may write, in any case.
_INSTRUCTION_FILES = (r"(claude|agents|gemini|conventions)[^/]*\.md", r"[^/]*instructions[^/]*\.md", r"[^/]*rules[^/]*",
                      r"llms[^/]*\.txt", r"[^/]*(requirements|constraints)[^/]*\.(txt|in)", r"brewfile[^/]*",
                      r"[^/]*\.lock")
_SECRET_FILES = (r"\.env[^/]*", r"\.(netrc|npmrc|pypirc)", r"[^/]*\.(pem|key|p12|pfx|keystore|jks|ppk|kdbx)", r"id_[^/]*",
                 r"secrets?\.[^/]*", r"credentials[^/]*")

NOTE = {
    LOOK: "[ran locked: it could read, but not change files outside /tmp and the workspace, go online, or open hidden and "
          "secret files. Only if that left something out, call run_shell again with full_access=true; the user is asked.]",
    WEB: "[ran locked: it could go online, but not read or change anything on this computer. Only if that left something "
         "out, call run_shell again with full_access=true; the user is asked.]",
}


def lock_for(command: str, reasons: list[str]) -> str | None:
    """Which lock a command that would ask can run in instead, or None when only the user can decide.
      reading Odie's log ("touches Odie's own files")                    -> "look"
      `for y in …; do curl "https://x/?d=$y" | python3 -c …; done`      -> "web"
      `rm old.txt` ("deletes or stops something"), alone or with others  -> None
      `tmux ls | xargs …`, `curl http://localhost:9000/$p`               -> None (it can't work in a lock)
      `sqlite3 ~/.odie/data/assistant.db …`                              -> None (no lock opens Odie's database)
      no reasons                                                         -> None (it runs as it is)
      a computer without the sandbox                                     -> None"""
    if not reasons or not sandbox.available():
        return None
    if any(why not in SETTLED_BY_LOCK for why in reasons):
        return None
    shell, _code = split_heredocs(command)
    if _NEEDS_MORE.search(shell) or _THIS_COMPUTER.search(command):
        return None
    if _ODIES_OWN_DATA.search(command) or _ODIES_OWN_DATA.search(squeezed(command)):
        return None
    if _USES_THE_WEB.search(command):
        return WEB
    return LOOK


def any_case(pattern: str) -> str:
    """A profile regex that matches its letters in either case (the Mac's disk ignores case, the sandbox doesn't):
    "rules" -> "[Rr][Uu][Ll][Ee][Ss]";  r"\\.md" -> r"\\.[Mm][Dd]"."""
    return "".join(f"[{c.upper()}{c.lower()}]" if c.isalpha() else c for c in pattern)


def _odie_home() -> Path:
    return Path(os.environ.get("ODIE_HOME") or "~/.odie").expanduser().resolve()


def _workspace() -> Path:
    from odie import config
    return (Path(config.settings.data_dir).expanduser() / "workspace").resolve()


def _subpaths(places: list[str]) -> str:
    return " ".join(f"(subpath {sandbox._quoted(p)})" for p in places)


def look_profile(scratch: Path, home: Path | None = None) -> str:
    """The LOOK lock's rules; a later rule wins. Everything is denied first; then reading the system, the tools and the
    user's ordinary folders is allowed; then hidden places, ~/Library, Odie's own folders and secret file names are
    taken back; then Odie's logs, code, skills, memories and workspace are given; folders can be listed anywhere."""
    if home is None:
        home = Path.home()
    home = home.resolve()
    home_regex = sandbox.regex_quoted(str(home))
    odie = _odie_home()
    workspace = _workspace()
    workspace_regex = sandbox.regex_quoted(str(workspace))
    reads = [*sandbox.SYSTEM_READS, *sandbox.BREW_PREFIXES, "/Applications", "/private/tmp", str(home)]
    odie_reads = [str(odie / name) for name in ("logs", "app", "skills", "memories.md")]
    services = " ".join(f"(global-name {sandbox._quoted(name)})" for name in _LOOK_SERVICES)
    secrets = " ".join(f'(regex #"/{any_case(name)}$")' for name in _SECRET_FILES)
    instructions = " ".join(f'(regex #"/{any_case(name)}$")' for name in _INSTRUCTION_FILES)
    denied_exec = " ".join(f"(literal {sandbox._quoted(p)})" for p in sandbox.EXEC_DENIED if not p.endswith("/lsof"))
    lines = [
        "(version 1)",
        "(deny default)",
        "(allow process-fork)",
        "(allow process-exec)",
        f"(deny process-exec {denied_exec})",
        # ps is a setuid program, which no sandbox may start; it only lists, so it alone runs outside.
        '(allow process-exec (literal "/bin/ps") (with no-sandbox))',
        "(allow process-info*)",
        "(allow signal (target same-sandbox))",
        "(allow sysctl-read)",
        "(allow file-ioctl)",
        "(allow file-read-metadata)",
        '(allow file-read* (literal "/") (literal "/private") (literal "/private/var"))',
        f"(allow file-read* {_subpaths(reads)})",
        *sandbox.prefix_denials(sandbox.BREW_PREFIXES),
        f'(deny file-read* (regex #"^{home_regex}/(.*/)?\\.[^/]"))',
        # a project's own git history and Python tools sit in hidden folders
        f'(allow file-read* (regex #"^{home_regex}/[^./][^/]*/(.*/)?\\.(git|venv)(/|$)"))',
        f"(deny file-read* {_subpaths([str(home / 'Library'), *sandbox.odie_places(), str(odie)])})",
        f"(allow file-read* {_subpaths([*odie_reads, str(workspace)])})",
        f'(deny file-read* (regex #"^{workspace_regex}/(.*/)?\\.[^/]"))',
        f"(deny file-read* {secrets})",
        f"(allow file-read* {_subpaths([*sandbox.toolchain_reads(home), str(scratch)])})",
        *sandbox.literal_reads(sandbox.local_bin_reads(home)),
        "(allow file-read-metadata)",
        "(allow file-read-data (vnode-type DIRECTORY))",
        f"(allow file-write* {_subpaths(['/private/tmp', str(workspace)])})",
        f'(deny file-write* (regex #"^{workspace_regex}/(.*/)?\\.[^/]") {instructions})',
        f"(allow file-write* (subpath {sandbox._quoted(str(scratch))}) (literal \"/dev/null\") (literal \"/dev/tty\") "
        "(regex #\"^/dev/fd/\"))",
        # A link made here could lead a later command, one that runs without a lock, to a private file.
        "(deny file-write-create (vnode-type SYMLINK))",
        '(deny file-read* file-write* (regex #"^/dev/(tty|pty)[a-z0-9]+$"))',  # the user's open terminals
        f"(allow mach-lookup {services})",
    ]
    return "\n".join(lines)


def web_profile(scratch: Path, home: Path | None = None) -> str:
    """The WEB lock's rules: a pull request test's profile (the internet, never this computer, nothing of the user's
    readable), which also lets macOS's curl check certificates."""
    profile = sandbox.profile(scratch, (), sandbox.INTERNET, home)
    return f"{profile}\n(allow mach-lookup (global-name {sandbox._quoted(_CERTIFICATES)}))"


@dataclass
class Locked:
    """How to start one locked command: the program and its arguments, its environment, and the folder to remove after."""
    argv: list[str]
    env: dict[str, str]
    scratch: Path = field(default_factory=Path)

    def clean_up(self) -> None:
        shutil.rmtree(self.scratch, ignore_errors=True)


def prepared(command: str, lock: str) -> Locked:
    """A command made ready to run in a lock: zsh without the user's start files, a temp folder of its own, and an
    environment with no key of Odie's in it (its own holds every provider's)."""
    from odie.agent.tools.shell import SHELL_PATH
    scratch = Path(tempfile.mkdtemp(prefix="odie-look-")).resolve()
    profile = look_profile(scratch) if lock == LOOK else web_profile(scratch)
    env = {name: os.environ[name] for name in sandbox.KEPT_ENV if name in os.environ}
    env.update(HOME=str(Path.home()), PATH=sandbox.developer_path(SHELL_PATH), TMPDIR=str(scratch), CURL_HOME=str(scratch),
               GIT_CONFIG_GLOBAL="/dev/null", GIT_TERMINAL_PROMPT="0", GIT_OPTIONAL_LOCKS="0", PYTHONDONTWRITEBYTECODE="1")
    env.update(sandbox.developer_env())
    return Locked([sandbox.SANDBOX_EXEC, "-p", profile, "/bin/zsh", "-f", "-c", command], env, scratch)
