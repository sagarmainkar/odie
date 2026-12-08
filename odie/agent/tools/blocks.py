"""block_guide: the fields and example of the visual blocks the model is about to draw (the menu guide, odie.blocks).
The system prompt carries only a short menu of the blocks; the model picks from it, calls block_guide once with their
names, then writes them in its reply in an ```odie-blocks fence, as before. It only reads the catalogue, so it never
asks for the user's tap.

    block_guide(["timeline", "callout"]) -> timeline's spec, a blank line, callout's spec, the icon names (a timeline
                                            stop takes an icon), then the next step."""
from __future__ import annotations

from google.adk.tools import FunctionTool

from odie.blocks import CHART_KINDS, icons_line, spec, takes_an_icon

NEXT = ("Now write them in your reply as one JSON list in an ```odie-blocks fence (images and svg each in their own "
        "fence), exactly as the examples show, with a sentence or two of text.")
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
    parts.append(NEXT)
    return "\n\n".join(parts)


def make_block_tools() -> list[FunctionTool]:
    def block_guide(blocks: list[str]) -> str:
        """The fields and an example for each visual block you are about to draw. Pick the blocks from the menu in
        your instructions and call this once with their names, e.g. ["timeline", "callout"]; then write the blocks in
        your reply in an ```odie-blocks fence, exactly as the examples show."""
        return guide_text(blocks)

    return [FunctionTool(block_guide)]
