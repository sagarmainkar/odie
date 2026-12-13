"""The model's drawing tools (odie.blocks).

block_guide: the fields and example of the visual blocks the model is about to draw (the menu guide). The system
prompt carries only a short menu of the blocks; the model picks from it and calls block_guide once with their names.

    block_guide(["timeline", "callout"]) -> timeline's spec, a blank line, callout's spec, the icon names (a timeline
                                            stop takes an icon), then the next step.

show_blocks (ODIE_DRAW=tool, the default): the model hands over the blocks; odie.blocks.check reads them strictly and
either refuses them with what to fix, or saves them (odie.blocks.boards) and answers with the tag to paste. The model
fixes its own slips before the user sees anything. With ODIE_DRAW=fence the model writes the ```odie-blocks fence in its
reply itself, as before.

    show_blocks([{"type": "callout", "text": "Carry cash"}]) -> 'Drawn. … ::blocks{id="3f9a0c1d2e4b"}'
    show_blocks([{"type": "sundial"}])                       -> 'Not drawn. Fix these and call show_blocks again:\n- 0:
                                                                 unknown type "sundial"; pick one from the menu'

Neither asks for the user's tap: one reads the catalogue, the other only stores what the model drew."""
from __future__ import annotations

from google.adk.tools import FunctionTool, ToolContext

from odie import blocks as catalogue
from odie.agent.context import session_id_of
from odie.blocks import CHART_KINDS, icons_line, spec, takes_an_icon
from odie.blocks import boards
from odie.blocks.check import as_board, check_board
from odie.store.db import Store

NEXT = ("Now write them in your reply as one JSON list in an ```odie-blocks fence (images and svg each in their own "
        "fence), exactly as the examples show, with a sentence or two of text.")
NEXT_TOOL = ("Now call show_blocks once with them as one list, in order, exactly as the examples show (svg goes in "
             "its own fence in your reply).")
DRAWN = ("Drawn. Now write your reply: a sentence or two of text, and this line on its own where the board goes, "
         "exactly as it is (don't call show_blocks again for it):\n")
NOT_DRAWN = "Not drawn. Fix these and call show_blocks again:\n"
MAX_PROBLEMS = 12  # a refusal lists at most this many; the next call finds the rest
MAX_GUIDES = 2  # and brings how to write at most this many of the blocks it refused
ASK = ("Give the names of the blocks you will draw, from the menu in your instructions, "
       'e.g. block_guide(["timeline", "callout"]).')


def asked_names(blocks: object) -> list[str]:
    """The block names asked for, each once, in the order asked, trimmed and in lower case; a lone name counts as one.
      ["table", "Table ", "chart"] -> ["table", "chart"];  "timeline" -> ["timeline"];  None or [] -> []"""
    if isinstance(blocks, str):
        blocks = [blocks]
    if not isinstance(blocks, list):
        return []
    names: list[str] = []
    for raw in blocks:
        name = str(raw).strip().lower()
        if name and name not in names:
            names.append(name)
    return names


def unknown_name(name: str) -> str:
    """The line for a name the catalogue has no block for. A chart kind says how to write it as a chart:
      "donut" -> 'donut is a chart kind, not a block: write {"type": "chart", "kind": "donut", ...} (chart's fields
                  below).'
      "radar" -> 'No block named "radar". Pick names from the menu in your instructions.'"""
    if name in CHART_KINDS:
        return (f'{name} is a chart kind, not a block: write {{"type": "chart", "kind": "{name}", ...}} '
                "(chart's fields below).")
    return f'No block named "{name}". Pick names from the menu in your instructions.'


def guide_text(blocks: object) -> str:
    """What block_guide returns: each named block's spec in the order asked, each once; a line for a name with no
    block (a chart kind brings chart's spec with it); the icon names once, when a block given takes an icon; then
    the next step. No names: ask for them.
      ["timeline", "callout"] -> timeline's spec, callout's spec, the icon names, NEXT
      ["donut"]               -> the chart-kind line, chart's spec, NEXT
      []                      -> ASK"""
    names = asked_names(blocks)
    if not names:
        return ASK
    parts: list[str] = []
    given: list[str] = []
    for name in names:
        found = spec(name)
        if found is not None:
            if name not in given:
                given.append(name)
                parts.append(found)
            continue
        parts.append(unknown_name(name))
        if name in CHART_KINDS and "chart" not in given:
            given.append("chart")
            parts.append(spec("chart"))
    if any(takes_an_icon(kind) for kind in given):
        parts.append(icons_line())
    parts.append(next_step())
    return "\n\n".join(parts)


def next_step() -> str:
    """What block_guide says to do next: call show_blocks (DRAW "tool", NEXT_TOOL), or write the fence (DRAW "fence",
    NEXT)."""
    if catalogue.DRAW == "tool":
        return NEXT_TOOL
    return NEXT


def show_text(store: Store, session_id: str, raw: object) -> str:
    """What show_blocks answers: the board's problems, or, when it has none, DRAWN and the tag of the board it saved.
      [{"type": "callout", "text": "Carry cash"}] -> DRAWN + '::blocks{id="3f9a0c1d2e4b"}' (saved for session_id)
      [{"type": "tabs", "tabs": [{"type": "kpis", ...}]}] -> NOT_DRAWN + "- 0.tabs: 1 tabs; ..." and so on, with how to
                                                            write tabs; nothing saved"""
    board = as_board(raw)
    problems = check_board(board)
    if problems:
        return refusal(problems, board)
    board_id = boards.save(store, session_id, board)
    return DRAWN + boards.tag_for(board_id)


def refusal(problems: list[str], board: object) -> str:
    """The refusal: the first MAX_PROBLEMS problems, one per line, then how to write the blocks they are about (at most
    MAX_GUIDES; a block whose kind isn't known brings none)."""
    shown = problems[:MAX_PROBLEMS]
    text = NOT_DRAWN + "\n".join(f"- {p}" for p in shown)
    if len(problems) > len(shown):
        text += f"\n- ({len(problems) - len(shown)} more; fix these first)"
    guides = []
    for kind in refused_kinds(shown, board)[:MAX_GUIDES]:
        found = spec(kind)
        if found:
            guides.append(found)
    if guides:
        text += "\n\nHow to write " + ("it" if len(guides) == 1 else "them") + ":\n" + "\n\n".join(guides)
    return text


def refused_kinds(problems: list[str], board: object) -> list[str]:
    """The block types the problems are about, each once, in order: the innermost block with a known "type" on each
    problem's path. A chart kind used as a type points at chart.
      (["1.tabs.0: this is a block, not a tab; ..."], [text, tabs]) -> ["tabs"] (not the block put in the tab's place)
      (["0.groups.0.items.2: a stop needs \"title\""], [timeline])  -> ["timeline"]
      (["0: unknown type \"sundial\"; ..."], [{"type": "sundial"}])  -> []"""
    known = catalogue.kinds() | {"info"}
    found: list[str] = []
    for problem in problems:
        path = problem.split(":", 1)[0]
        kind = _innermost_kind(path, board)
        if kind in CHART_KINDS and kind not in known:
            kind = "chart"
        if kind in known and kind not in found:
            found.append(kind)
    return found


def _innermost_kind(path: str, board: object) -> str | None:
    """The "type" of the deepest block on a path through the board: ("0.tabs.1", [tabs]) -> "tabs";
    ("0.info.1", [{"type": "chart", "info": [..]}]) -> the type of info's second block, if it has one, else "chart"."""
    node = board
    kind = None
    previous = ""
    for step in path.split("."):
        if isinstance(node, list) and step.isdigit() and int(step) < len(node):
            node = node[int(step)]
        elif isinstance(node, dict) and step in node:
            node = node[step]
        else:
            break
        in_a_tab_list = previous == "tabs"  # a tab, or a block put where a tab goes: the problem is the tabs block's
        if isinstance(node, dict) and isinstance(node.get("type"), str) and not in_a_tab_list:
            kind = node["type"]
        previous = step
    return kind


def make_block_tools(store: Store | None = None, guide: bool = True) -> list[FunctionTool]:
    """The drawing tools: block_guide when `guide` (the menu guide), and show_blocks when the model draws through the
    tool (DRAW "tool") and there is a store to save boards in.
      menu guide, ODIE_DRAW unset, a store -> [block_guide, show_blocks]
      full guide (guide=False), a store    -> [show_blocks]
      ODIE_DRAW=fence                      -> [block_guide] (menu guide) or [] (full guide)"""
    tools: list[FunctionTool] = []
    if guide:
        tools.append(FunctionTool(_block_guide_tool()))
    if catalogue.DRAW == "tool" and store is not None:
        tools.append(FunctionTool(_show_blocks_tool(store)))
    return tools


def _block_guide_tool():
    if catalogue.DRAW == "tool":
        def block_guide(blocks: list[str]) -> str:
            """The fields and an example for each visual block you are about to draw. Pick the blocks from the menu in
            your instructions and call this once with their names, e.g. ["timeline", "callout"]; then draw them with
            show_blocks, exactly as the examples show."""
            return guide_text(blocks)
        return block_guide

    def block_guide(blocks: list[str]) -> str:
        """The fields and an example for each visual block you are about to draw. Pick the blocks from the menu in
        your instructions and call this once with their names, e.g. ["timeline", "callout"]; then write the blocks in
        your reply in an ```odie-blocks fence, exactly as the examples show."""
        return guide_text(blocks)
    return block_guide


def _show_blocks_tool(store: Store):
    def show_blocks(blocks: list[dict], tool_context: ToolContext | None = None) -> str:
        """Draw visual blocks in your reply. Give all the blocks as one list, in order, each written as the menu and
        block_guide show, e.g. [{"type": "timeline", ...}, {"type": "callout", ...}]. The list is checked: "Not drawn"
        lists what to fix, so fix it and call again. When it is drawn you get a ::blocks{id="..."} line: put it on its
        own line in your reply, exactly as given, where the board goes."""
        session_id = session_id_of(tool_context) or ""
        return show_text(store, session_id, blocks)
    return show_blocks
