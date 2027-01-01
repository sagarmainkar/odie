"""Moves a command makes that can be taken back (1 Jan 2027, the user's choice: fewer approval cards).

Every `mv` used to ask as deleting, though most only put a finished picture in the right folder. In Smart a move now
runs without a card when it can be undone exactly: one ordinary file (a picture, a sound, a film, a document, a note)
goes from one ordinary folder to another that is already there, and nothing is there by that name. What was moved is
noted in the audit log with the call's id, and the step in the chat offers Undo."""
from __future__ import annotations

import json
import os
import re
import shlex
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from odie.agent import shell_grant as rules
from odie.store.db import Store

MOVED = "shell_moved"          # the audit log's event for the moves of one call
MOVED_BACK = "shell_moved_back"  # and for their undo
MOST_FILES = 60

# What may move without a card: things a person looks at, listens to or reads. Never a script, a settings file or an
# app's own file: something else would run or read it where it lands.
ORDINARY_ENDINGS = (*rules.NOTE_ENDINGS, ".png", ".jpg", ".jpeg", ".heic", ".webp", ".gif", ".tiff", ".svg", ".pdf",
                    ".mp3", ".m4a", ".wav", ".aac", ".flac", ".mp4", ".mov", ".m4v", ".webm", ".srt", ".vtt", ".docx",
                    ".pptx", ".xlsx", ".epub")
# A loop over words written right there: for n in cover-1 cover-2; do … done
_LOOP = re.compile(r"\bfor\s+([A-Za-z_]\w*)\s+in\s+([^;\n]+?)\s*[;\n]\s*do\b(.*?)(?<![\w-])done\b", re.DOTALL)
_LOOP_HEAD = re.compile(r"\bfor\s+([A-Za-z_]\w*)\s+in\s+([^;\n]+?)\s*[;\n]\s*do\b")
_QUOTED_WORDS = re.compile(r"'[^']*\s[^']*'|\"[^\"$`\\]*\s[^\"$`\\]*\"")  # a quoted text of several words: never a command's name
_LOOP_WORD = re.compile(r"[\w.,:/^=+@%-]+")
_BODY_START = re.compile(r"^\s*(?:do|then|else)\s+")
_FOLDER_MOVE = re.compile(r"(?<![\w./-])(cd|pushd|popd|chdir)(?![\w./-])")
# Anything that could put a link or another folder where a file is about to land, or run text that does.
_MAKES_LINKS = re.compile(r"(?<![\w./-])(ln|tar|bsdtar|unzip|cpio|pax|rsync|ditto|install|mount|hdiutil|patch|sh|bash|zsh|"
                          r"dash|ksh|fish|eval|source|python3?|node|ruby|perl|osascript|xargs|gln|gmv)(?![\w./-])|"
                          r"(?<![\w./-])/(usr/)?(local/)?s?bin/|"
                          r"\bgit\b[^|;&\n]*\b(checkout|switch|worktree|clone|restore|stash|reset|pull|merge|am|apply)\b")


@dataclass(frozen=True)
class Move:
    start: int  # where its simple command starts in the shell text
    end: int
    source: str
    target: str


def loop_words(text: str) -> list[str] | None:
    """The words a loop goes over when each is plain text, or None: "a-1 '^NSEI'" -> ["a-1", "^NSEI"];
    "*.png" -> None; "$(ls)" -> None; "-rf x" -> None (a word a command could read as an option)."""
    try:
        words = shlex.split(text)
    except ValueError:
        return None
    if not words or any(not _LOOP_WORD.fullmatch(w) or w.startswith("-") for w in words):
        return None
    return words


def fixed_names(shell: str) -> set[str]:
    """The names every loop of this command gives only plain words, and nothing else in it sets: their value is written
    in the command, so text with $name in it is as good as written out.
      `for u in /a /b; do curl "http://localhost:9000$u"; done` -> {"u"};  `for f in *.png; do …` -> set();
      `for u in /a; do u=$(cat x); …` -> set();  `for u in /a; do read u; …` -> set()."""
    fixed: set[str] = set()
    other: set[str] = set()
    for loop in _LOOP_HEAD.finditer(shell):
        if loop_words(loop.group(2)) is None:
            other.add(loop.group(1))
        else:
            fixed.add(loop.group(1))
    names = set()
    for name in fixed - other:
        heads = len(re.findall(rf"\bfor\s+{name}\b", shell))
        plain_heads = sum(1 for loop in _LOOP_HEAD.finditer(shell) if loop.group(1) == name)
        set_elsewhere = re.search(rf"(?<![\w$]){name}\+?=|\b(read|vared|getopts|typeset|local|declare|export|zparseopts|"
                                  rf"eval|source|let|printf?\s+-\w*v)\b[^;&|\n]*\b{name}\b|\$\{{{name}[^}}]", shell)
        if heads == plain_heads and set_elsewhere is None:
            names.add(name)
    return names


def written_out(text: str, name: str, value: str) -> str:
    """`$n.png` with n = "cover-1" -> `cover-1.png`; `${n}x` -> `cover-1x`; `$name` with n -> unchanged."""
    text = text.replace("${" + name + "}", value)
    return re.sub(rf"\${name}(?![\w])", lambda _: value, text)


def _in_workspace(path: str, workspace: str) -> bool:
    return path.startswith(workspace.rstrip("/") + "/")


def _ordinary_place(path: str, workspace: str, odie_dirs: tuple[str, ...]) -> bool:
    """Whether a file at this path sits where moves may run free: an ordinary folder under the home or Odie's workspace,
    the folder there already and reached through no link, no hidden part.
      "<home>/Pictures/a.png" -> True;  "<home>/Library/a.png", "<home>/.x/a.png", "/tmp/../etc/a.txt" -> False;
      "<home>/no-such-folder/a.png" -> False."""
    folder = os.path.dirname(path)
    if os.path.realpath(folder).lower() != folder.lower() or not os.path.isdir(folder):
        return False
    if _in_workspace(path, workspace):
        below = path[len(workspace.rstrip("/")) + 1:]
        return not any(part.startswith(".") for part in below.split("/"))
    return rules.in_ordinary_folder(path, os.path.realpath(os.path.expanduser("~")), odie_dirs)


def _real_folder(path: str) -> str:
    """The path with a link to the home itself followed (/var -> /private/var), its other links left to be refused."""
    home = os.path.normpath(os.path.expanduser("~"))
    real_home = os.path.realpath(home)
    if path == home or path.startswith(home + "/"):
        return real_home + path[len(home):]
    return path


def _one_move(words: list[str], here: str, workspace: str, odie_dirs: tuple[str, ...]) -> tuple[str, str] | None:
    """Where one `mv` takes its one file, as (from, to), or None when it can't be taken back exactly or isn't plain.
      ["mv", "~/out/a.png", "~/Pictures/"] -> ("<home>/out/a.png", "<home>/Pictures/a.png");
      ["mv", "a.png", "~/Pictures/b.png"] (b.png is there) -> None;  ["mv", "-f", "a", "b"] -> None;
      ["mv", "a", "b", "dir"] -> None;  ["mv", "run.sh", "~/work/x.sh"] -> None (not an ordinary file)."""
    args = [a for a in words[1:] if a not in ("-n", "-v")]
    if len(args) != 2 or any(a.startswith("-") for a in args):
        return None
    source = _real_folder(rules._spelled(args[0], here))
    target = _real_folder(rules._spelled(args[1], here))
    if os.path.isdir(target) and not os.path.islink(target):
        target = os.path.join(target, os.path.basename(source))
    elif args[1].endswith("/"):
        return None
    if Path(source).suffix.lower() not in ORDINARY_ENDINGS or Path(target).suffix.lower() != Path(source).suffix.lower():
        return None
    if rules.read_as_instructions(source) or rules.read_as_instructions(target):
        return None
    if os.path.islink(source) or os.path.isdir(source) or os.path.lexists(target):
        return None
    for path in (source, target):
        if not _ordinary_place(path, workspace, odie_dirs):
            return None
    return source, target


def plain_moves(shell: str, cwd: str | None, workspace: str, odie_dirs: tuple[str, ...]) -> list[Move]:
    """The moves of a command's shell text that can be taken back exactly, loops over written words read as written out;
    a simple command counts only when every move it makes does.
      `mv ~/out/a.png ~/Pictures/ && ls`                               -> one move
      `cd ~/out && for n in a b; do mv $n.png ~/Pictures/; done`      -> two moves
      `mv ~/out/*.png ~/Pictures/`, `ln -s … && mv …`, `(cd x; mv …)` -> []"""
    if "mv" not in shell:
        return []
    bare = _QUOTED_WORDS.sub(" ", shell)  # a picture's description may say "install" or "cd"
    if _MAKES_LINKS.search(bare) or _MAKES_LINKS.search(rules.squeezed(bare)):
        return []
    workspace = os.path.realpath(os.path.expanduser(workspace))
    pieces = rules.piece_folders(shell, cwd)
    read_moves = sum(1 for start, end, _ in pieces if _FOLDER_MOVE.match(shell[start:end].strip()))
    if len(_FOLDER_MOVE.findall(rules.squeezed(bare))) != read_moves:
        return []  # a cd this reading can't follow: where each command runs isn't known
    known = fixed_names(shell)
    loops = [loop for loop in _LOOP.finditer(shell) if loop.group(1) in known and "for " not in loop.group(3)]
    found: list[Move] = []
    for start, end, here in pieces:
        text = _BODY_START.sub("", shell[start:end])
        if not re.match(r"\s*mv\s", text) or here is None:
            continue
        turns = [text]
        for loop in loops:
            if loop.start(3) <= start < loop.end(3) or loop.start(3) <= start + len(shell[start:end]) - len(text) < loop.end(3):
                turns = [written_out(text, loop.group(1), word) for word in loop_words(loop.group(2)) or []]
        made = []
        for turn in turns:
            words = None if "$" in turn.replace("$HOME", "") else rules.plain_words(turn)
            move = _one_move(words, here, workspace, odie_dirs) if words and words[0] == "mv" else None
            if move is None:
                made = []
                break
            made.append(Move(start, end, *move))
        found.extend(made)
    targets = [m.target.lower() for m in found]
    if len(set(targets)) != len(targets) or len(found) > MOST_FILES:
        return []  # two files for one name: the second would replace the first
    return found


def blanked(shell: str, shell_read: str, moves: list[Move]) -> str:
    """The text the rules read with the word `mv` of each plain move read as `ls`, a word no rule asks about (blanks
    would leave `$n.png` looking like the command); every other word is still read:
    `mv a.png ~/Pictures/; rm x` -> `ls a.png ~/Pictures/; rm x`."""
    out = list(shell_read)
    for start, end in {(m.start, m.end) for m in moves}:
        word = re.search(r"\bmv\b", shell[start:end])
        if word:
            out[start + word.start():start + word.end()] = "ls"
    return "".join(out)


def moves_of(command: str, cwd: str | None) -> list[Move]:
    """The moves of a whole command that can be taken back, with this install's folders (plain_moves); [] when it also
    runs code of its own, which could change what is moved."""
    shell, code = rules.split_heredocs(command)
    if code.strip():
        return []
    try:
        return plain_moves(shell, cwd, rules.scratch_places()[0], rules.odie_places())
    except (OSError, ValueError):
        return []


def note_moves(store: Store, session_id: str, call_id: str, moves: list[Move]) -> None:
    """After a command ran: note each planned move that really happened (the file left, and is there), with its size and
    time so an undo can tell it is still the same file."""
    happened = []
    for move in moves:
        if os.path.lexists(move.source) or os.path.islink(move.target) or not os.path.isfile(move.target):
            continue
        is_now = os.stat(move.target)
        happened.append({"from": move.source, "to": move.target, "size": is_now.st_size, "changed": is_now.st_mtime_ns})
    if happened and call_id:
        store.audit("agent", MOVED, tool="run_shell", args={"call_id": call_id, "files": happened},
                    result_summary=f"{len(happened)} moved", session_id=session_id)


def _noted(store: Store, session_id: str, event: str, since: str = "") -> dict[str, dict]:
    """The audit log's notes of one kind in a chat, by call id, oldest first; `since`: only those from that time on."""
    rows = store.query("select args_json from audit_log where session_id=? and event=? and ts>=? order by id",
                       (session_id, event, since))
    out = {}
    for row in rows:
        try:
            args = json.loads(row["args_json"] or "{}")
        except ValueError:
            continue
        if isinstance(args, dict) and args.get("call_id"):
            out[args["call_id"]] = args
    return out


def moved_in_chat(store: Store, session_id: str) -> dict[str, dict]:
    """What each call of a chat moved, as its step shows it: {"c7": {"count": 4, "to": "Pictures", "undone": False,
    "chat": <its session>}}; `to` is the folder's name, or "" when the files went to several."""
    back = _noted(store, session_id, MOVED_BACK)
    out = {}
    for call_id, args in _noted(store, session_id, MOVED).items():
        files = args.get("files") or []
        folders = {os.path.basename(os.path.dirname(f["to"])) for f in files}
        to = folders.pop() if len(folders) == 1 else ""
        out[call_id] = {"count": len(files), "to": to, "undone": call_id in back, "chat": session_id}
    return out


class CannotMoveBack(Exception):
    """Why an undo did nothing, in words for the user."""


def move_back(store: Store, session_id: str, call_id: str) -> int:
    """Undo one call's moves: every file goes back where it was, or none does. Refused when it was undone before, a file
    is gone or changed since, or its old place is taken: nothing is ever replaced. Returns how many went back."""
    noted = _noted(store, session_id, MOVED).get(call_id)
    if noted is None:
        raise CannotMoveBack("There is nothing to undo here.")
    if call_id in _noted(store, session_id, MOVED_BACK):
        raise CannotMoveBack("That was already undone.")
    files = noted["files"]
    for file in files:
        name = os.path.basename(file["to"])
        if os.path.islink(file["to"]) or not os.path.isfile(file["to"]):
            raise CannotMoveBack(f"{name} isn't there any more, so nothing was moved back.")
        is_now = os.stat(file["to"])
        if (is_now.st_size, is_now.st_mtime_ns) != (file["size"], file["changed"]):
            raise CannotMoveBack(f"{name} changed since, so nothing was moved back.")
        if os.path.lexists(file["from"]):
            raise CannotMoveBack(f"Another {os.path.basename(file['from'])} is in the old place, so nothing was moved back.")
        if not os.path.isdir(os.path.dirname(file["from"])):
            raise CannotMoveBack("The old folder is gone, so nothing was moved back.")
    done: list[dict] = []
    try:
        for file in reversed(files):
            os.rename(file["to"], file["from"])
            done.append(file)
    except OSError as e:
        for file in done:
            os.rename(file["from"], file["to"])
        raise CannotMoveBack("This Mac refused the move, so nothing was moved back.") from e
    store.audit("user", MOVED_BACK, tool="run_shell", args={"call_id": call_id}, result_summary=f"{len(files)} moved back",
                session_id=session_id)
    return len(files)


def undone_line(store: Store, session_id: str) -> str:
    """One line for the model about this chat's last undo of the past day, so it doesn't count on files that went back;
    "" when there was none: "The user undid a move: cover.png is back in out." """
    a_day_ago = (datetime.now(UTC) - timedelta(days=1)).strftime("%Y-%m-%d")
    back = list(_noted(store, session_id, MOVED_BACK, since=a_day_ago))
    if not back:
        return ""
    files = (_noted(store, session_id, MOVED).get(back[-1]) or {}).get("files") or []
    if not files:
        return ""
    names = ", ".join(os.path.basename(f["from"]) for f in files[:4])
    if len(files) > 4:
        names += f" and {len(files) - 4} more"
    return f"The user undid a move: {names} went back to {os.path.dirname(files[0]['from'])}."
