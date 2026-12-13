"""The block catalogue: every visual block the app can draw, what it's for, its fields and an example. The system
prompt carries a short menu of it (visuals_prompt), and the block_guide tool hands the model the fields and example of
the blocks it is about to draw (spec); the skill builder reads the whole catalogue to know which visuals a skill can
use. The app's #sample screen shows the blocks in use, in one recorded conversation (evals/sample)."""
from __future__ import annotations

import json
import os
from functools import cache
from pathlib import Path

CATALOG = Path(__file__).with_name("catalog.json")
# The short menu: how to draw, then one line per block on what it is for. Every catalogue kind is named in it.
MENU = Path(__file__).with_name("menu.txt")


def guide_from_env() -> str:
    """Which block guide the model gets, from ODIE_BLOCK_GUIDE in the environment (read once, at start):
    "menu" (the default) puts the short menu in the system prompt and offers block_guide for a block's fields;
    "full" puts the whole catalogue in the system prompt, as before 8 Dec 2026, and offers no block_guide.
      ODIE_BLOCK_GUIDE=full -> "full";  unset, "", "menu" or anything else -> "menu"."""
    asked = os.environ.get("ODIE_BLOCK_GUIDE", "").strip().lower()
    if asked == "full":
        return "full"
    return "menu"


GUIDE = guide_from_env()


def draw_from_env() -> str:
    """How the model draws, from ODIE_DRAW in the environment (read once, at start):
    "tool" (the default since 13 Dec 2026) offers show_blocks, which checks a board and hands back a tag for the reply
    (odie.blocks.boards); "fence" has the model write the ```odie-blocks fence itself, as before, and offers no tool.
      ODIE_DRAW=fence -> "fence";  unset, "", "tool" or anything else -> "tool"."""
    asked = os.environ.get("ODIE_DRAW", "").strip().lower()
    if asked == "fence":
        return "fence"
    return "tool"


DRAW = draw_from_env()

# The chart block's kinds (CHART_KINDS in web/src/components/chartData.ts). An ```odie-chart fence names its kind as
# "type", so these are allowed there though they aren't blocks. A chart's more_examples (one per kind) document the
# first eight; the kinds added on 13 Dec 2026 (from hermes-genui) have their own fields and example in the
# catalogue's chart_kinds, which block_guide hands over by the kind's name.
CHART_KINDS = {"line", "bar", "area", "stacked", "hbar", "combo", "pie", "donut",
               "scatter", "waterfall", "histogram", "range", "gauge", "bullet", "funnel", "pareto", "radar", "control",
               "bubble", "box", "treemap"}


@cache
def load_catalog() -> dict:
    return json.loads(CATALOG.read_text())


def kinds() -> set[str]:
    return {b["kind"] for b in load_catalog()["blocks"]}


def _group(block: dict) -> str:
    """Which part of the catalogue an entry belongs to: a ready-made block (the default), a container or an atom."""
    return block.get("group", "block")


def _entry_text(b: dict) -> list[str]:
    """A block or container in full: what it's for, when to use it, its fields and an example."""
    fence = b.get("fence", "odie-blocks")
    heading = f"### {b['kind']}" + ("" if fence == "odie-blocks" else f" (```{fence})")
    return [heading, f"For: {b['for']}", f"Use when: {b['use_when']}", f"Fields: {b['fields']}",
            "Example: " + json.dumps(b["example"], ensure_ascii=False), ""]


def _atom_line(b: dict) -> str:
    """An atom on one line (they are small, and the model needs only the shape): '- badge: A small pill. Fields: … {…}'"""
    return f"- {b['kind']}: {b['for']} Fields: {b['fields']} " + json.dumps(b["example"], ensure_ascii=False)


def catalog_text() -> str:
    """The catalogue as short Markdown for a model writing a skill: ready-made blocks, then containers, atoms and the
    inline syntax."""
    c = load_catalog()
    out = [c["about"], ""]
    for b in c["blocks"]:
        if _group(b) == "block":
            out += _entry_text(b)
    out += ["## Containers", c["containers"], ""]
    for b in c["blocks"]:
        if _group(b) == "container":
            out += _entry_text(b)
    out += ["## Atoms", c["atoms"]]
    out += [_atom_line(b) for b in c["blocks"] if _group(b) == "atom"]
    out += ["", "## Details", _info_text(), ""]
    out += ["## More chart kinds", "Each is a chart block with its own fields:"]
    out += [f"- {k['kind']}: {k['fields']}" for k in c.get("chart_kinds", [])]
    out += ["", "## Inline", c["inline"], c["shared_values"], ""]
    out.append("Icon names: " + ", ".join(c["icons"]))
    return "\n".join(out)


VISUALS_HEADING = "Visual blocks (the app draws these; write them right in your reply, no skill to load):"


VISUALS_HEADING_TOOL = "Visual blocks (the app draws these; draw them with show_blocks, no skill to load):"
# How to draw, when the model draws through show_blocks (DRAW "tool"): the menu's first two lines become these.
HOW_TOOL = ('How: pick blocks from this menu, call block_guide once with their names (block_guide(["timeline", '
            '"callout"])) for their fields and an example, then call show_blocks once with all the blocks as one list, '
            'in order, exactly as the guide shows. "Not drawn" means fix what it lists and call it again. It answers '
            'with a ::blocks{id="..."} line: write your reply, a sentence or two of text with that line on its own '
            "where the board goes, exactly as given.")
# The same for the full guide, which has no block_guide.
HOW_TOOL_FULL = ('Draw them with show_blocks: one call with all the blocks as one list, in order. "Not drawn" means '
                 'fix what it lists and call it again. It answers with a ::blocks{id="..."} line: put that line on its '
                 "own in your reply, exactly as given, where the board goes.")


def menu() -> str:
    """The menu as the system prompt carries it in the menu guide: menu.txt (the heading, how to draw, three judgment
    lines, one line per block), then the inline syntax and the icon names, which plain reply text uses with no
    block_guide call. When the model draws through show_blocks (DRAW "tool"), the heading and the How line say so
    (VISUALS_HEADING_TOOL, HOW_TOOL); with ODIE_DRAW=fence, menu.txt as it is. About 830 tokens (8 Dec 2026), about
    990 (13 Dec 2026); tests/test_block_guide.py holds it to 1,200."""
    c = load_catalog()
    text = MENU.read_text(encoding="utf-8").strip()
    if DRAW == "tool":
        _heading, _how, rest = text.split("\n", 2)
        text = "\n".join([VISUALS_HEADING_TOOL, HOW_TOOL, rest])
    lines = [text, "Inline: " + c["inline"], "Icon names: " + ", ".join(c["icons"])]
    return "\n".join(lines)


def list_name() -> str:
    """Where a block's JSON goes, as a spec says it: "the show_blocks list" when the model draws through the tool,
    "the ```odie-blocks list" when it writes the fence (ODIE_DRAW=fence)."""
    if DRAW == "tool":
        return "the show_blocks list"
    return "the ```odie-blocks list"


def _entry(kind: str) -> dict | None:
    """The catalogue's entry for a kind: "timeline" -> its entry; "radar" -> None."""
    for b in load_catalog()["blocks"]:
        if b["kind"] == kind:
            return b
    return None


def _example(b: dict) -> str:
    return json.dumps(b["example"], ensure_ascii=False)


def _chart_kind(kind: str) -> dict | None:
    """The catalogue's entry for a chart kind with fields of its own (chart_kinds): "gauge" -> its entry;
    "line" (its fields are chart's own) or "radar2" -> None."""
    for k in load_catalog().get("chart_kinds", []):
        if k["kind"] == kind:
            return k
    return None


def _info_text() -> str:
    """Details (info) as block_guide hands them over: which items carry them, when, the fields and an example."""
    info = load_catalog()["info"]
    return "\n".join([f"info: {info['for']}", f"Use when: {info['use_when']}", f"Fields: {info['fields']}",
                      "Example: " + _example(info)])


def spec(kind: str) -> str | None:
    """How to write one block, as block_guide hands it to the model: where it goes, when to use it, its fields and an
    example. None for a kind the catalogue doesn't have.
      spec("callout") -> 'callout: write {"type": "callout", ...} in the ```odie-blocks list.\nUse when: …
                          \nFields: …\nExample: {"type": "callout", …}'
      spec("images")  -> 'images: in its own ```odie-images fence, not in the ```odie-blocks list. …' (the example
                          inside that fence)
      spec("calculator") -> as callout, then how its input ids work in the other blocks' text
      spec("info")    -> 'info: Details behind a small ⓘ: …' (the items that carry details, their fields, an example)
      spec("gauge")   -> 'gauge: a chart kind: write {"type": "chart", "kind": "gauge", ...} …' (its own fields)
      spec("weather") -> None"""
    if kind == "info":
        return _info_text()
    chart_kind = _chart_kind(kind)
    if chart_kind is not None:
        head = f'{kind}: a chart kind: write {{"type": "chart", "kind": "{kind}", ...}} in {list_name()}.'
        return "\n".join([head, f"Fields: {chart_kind['fields']}", "Example: " + _example(chart_kind)])
    b = _entry(kind)
    if b is None:
        return None
    c = load_catalog()
    fence = b.get("fence", "odie-blocks")
    if fence == "odie-blocks":
        head = f'{kind}: write {{"type": "{kind}", ...}} in {list_name()}.'
        example = "Example: " + _example(b)
    else:
        head = f"{kind}: in its own ```{fence} fence, not in the ```odie-blocks list. {b['for']}"
        body = b["example"] if isinstance(b["example"], str) else _example(b)
        example = f"Example:\n```{fence}\n{body}\n```"
    lines = [head, f"Use when: {b['use_when']}", f"Fields: {b['fields']}", example]
    if _group(b) == "container":
        lines.append(c["containers"])
    if kind == "calculator":
        lines.append(c["shared_values"])
    return "\n".join(lines)


def icons_line() -> str:
    """The icon names, for block_guide when a block it hands over takes an icon:
    "Icon names (only these): mail, rupee, …"."""
    return "Icon names (only these): " + ", ".join(load_catalog()["icons"]) + "."


def takes_an_icon(kind: str) -> bool:
    """Whether a block has an icon field, so block_guide lists the icon names with it:
      "timeline" (its stops have an icon) -> True;  "tiles", "list" -> True;  "table", "badge", "radar" -> False."""
    b = _entry(kind)
    if b is None:
        return False
    return "icon" in b["fields"]


def visuals_prompt() -> str:
    """The visual blocks as they sit in the system prompt, the same on every request (read once, then from the
    provider's cache). In the menu guide (GUIDE, the default since 8 Dec 2026) it is the short menu: the model picks
    blocks there and asks block_guide for their fields, which cut this part of the prompt from about 4,050 tokens to
    about 830 (the same change on a sister project made small local models draw more reliably). In the full guide (ODIE_BLOCK_GUIDE=full) it is a heading, one line on when to draw, then catalog_text(),
    about 4,050 tokens. It used to be the visuals skill, loaded mid-turn, which changed what the model had already
    read and broke every provider's prompt cache (2026-10-12)."""
    if GUIDE == "menu":
        return menu()
    if DRAW == "tool":
        return (f"{VISUALS_HEADING_TOOL}\nUse a block only when it reads better than prose, with a sentence or two of "
                f"text. Write the JSON exactly as shown. Use only real facts (from tools or the user). {HOW_TOOL_FULL}"
                "\n\n" + catalog_text())
    return (f"{VISUALS_HEADING}\nUse a block only when it reads better than prose, with a sentence or two of text. Write "
            "the JSON exactly as shown. Use only real facts (from tools or the user).\n\n" + catalog_text())
