"""Checks a board (the list of blocks show_blocks is given) before it is stored, so the model can fix its slips in the
same turn and the user never sees a broken board. The app's reader (web/src/blocks/parse.ts) is lenient: it draws what
it can and drops the rest. This check is strict on purpose: anything the reader would drop, cut or guess at is a
problem here, said in words a small model can act on.

Each problem is "<path>: <what is wrong>; <what is expected>". The path walks the JSON from the board: "1.tabs.0" is
the first tab of the second block, "0.groups.2.items.1" the second stop of the third day of the first block.

    check_board([{"type": "text", "text": "Hi"}])              -> []
    check_board([{"type": "sundial"}])                          -> ['0: unknown type "sundial"; pick one from the menu']
    check_board([{"type": "tabs", "tabs": [{"type": "kpis", ...}, ...]}])
        -> ['0.tabs.0: this is a block, not a tab; a tab is {"label": "...", "children": [blocks]}', ...]

The rules follow the catalogue (catalog.json) and the web reader's limits; tests/test_blocks_check.py holds one test
per rule. This file never changes a board: show_blocks stores it as given, once it has no problems.
"""
from __future__ import annotations

import json
import re
from datetime import date, datetime
from typing import Any

from odie.blocks import CHART_KINDS, kinds as catalogue_kinds

MAX_BLOCKS = 40  # a board is one screen of a reply

# Containers, and how deep each may sit (0 = the board itself, or a tab's own list; 1 = inside one container), as the
# web reader draws them (parse/containers.ts): a section or columns only at the top, a row or grid one level down.
CONTAINERS = {"row", "section", "grid", "columns", "tabs"}
DEEPEST = {"section": 0, "columns": 0, "tabs": 0, "row": 1, "grid": 1}
CHILDREN_LIMITS = {"row": (2, 3), "grid": (2, 6), "columns": (2, 3)}  # (fewest, most); a section takes any number
TABS_LIMITS = (2, 6)
TAB_LABEL_MAX = 30

# Blocks too big for a row (the web reader stacks a row that holds one).
WIDE = {"chart", "tiles", "timeline", "progress", "streak", "flip", "heatmap", "table", "list", "checklist",
        "calculator", "section", "grid", "columns", "tabs", "images"}

# Details (info): which blocks may go inside them, how many, and the title's length (parse/info.ts, from hermes-genui).
INFO_KINDS = {"images", "image", "text", "heading", "table", "chart", "kpis", "stat", "list", "link", "button",
              "actions", "badge", "callout", "source", "divider", "row", "section", "calendar_add", "person", "quote",
              "weather"}
# Blocks that never carry details of their own (an item inside one still can).
NO_OWN_INFO = {"row", "section", "grid", "columns", "tabs", "heading", "text", "divider", "badge"}
MAX_INFO_BLOCKS = 6
MAX_ITEMS_WITH_INFO = 12  # in one block
MAX_INFO_ON_BOARD = 24  # items and blocks with details, on the whole board
MAX_POINT_INFO = 12  # chart labels with details
INFO_TITLE_MAX = 60

# Chart kinds that read their labels from x, one value per label in each series' data.
X_KINDS = {"line", "bar", "area", "stacked", "hbar", "combo", "pie", "donut", "histogram", "funnel", "pareto",
           "radar", "control", "bullet", "treemap", "bubble"}
FORM_FIELD_KINDS = {"select", "radio", "checkbox", "text", "slider"}
CALLOUT_TONES = {"info", "tip", "warn"}
BADGE_TONES = {"good", "warn"}

# Blocks that have their own fence and never go through show_blocks.
OWN_FENCE = {"svg": "odie-svg"}


def check_board(blocks: Any) -> list[str]:
    """Every problem in a board; [] means it can be stored and drawn as it is. A board that isn't a list, or is empty
    or too long, is one problem on its own (nothing inside it is looked at).
      [{"type": "callout", "text": "Carry cash"}]   -> []
      []                                            -> ["blocks: empty; give at least one block"]
      [41 text blocks]                              -> ["blocks: 41 blocks; at most 40"]"""
    if not isinstance(blocks, list):
        return ["blocks: not a list; give a JSON list of blocks, e.g. [{\"type\": \"text\", \"text\": \"...\"}]"]
    if not blocks:
        return ["blocks: empty; give at least one block"]
    if len(blocks) > MAX_BLOCKS:
        return [f"blocks: {len(blocks)} blocks; at most {MAX_BLOCKS}"]
    problems: list[str] = []
    for i, block in enumerate(blocks):
        problems += _check_block(block, str(i), depth=0, in_info=False)
    with_info = count_details(blocks)
    if with_info > MAX_INFO_ON_BOARD:
        problems.append(f"blocks: details on {with_info} items; at most {MAX_INFO_ON_BOARD} on a board, only where a "
                        "tap helps")
    return problems


def count_details(node: Any) -> int:
    """How many items and blocks on a board carry details (an "info" list), as the web reader counts them for its cap
    of 24: every object anywhere in the board, never looking inside details themselves or a chart's point_info.
      [a timeline with 3 stops with info, a chart with info] -> 4
      [a list whose row has info holding a list whose row has info] -> 1 (the inner one is refused on its own)"""
    if isinstance(node, list):
        return sum(count_details(child) for child in node)
    if not isinstance(node, dict):
        return 0
    total = 0
    for key, value in node.items():
        if key in ("info", "point_info"):
            continue
        total += count_details(value)
    if isinstance(node.get("info"), list):
        total += 1
    return total


def as_board(raw: Any) -> Any:
    """What the model sent, as a board: a list stays a list; one block on its own becomes a list of one; a JSON string
    (models often send the list as text) is read first. Anything else comes back as it is, for check_board to refuse.
      [{"type": "text", "text": "a"}]     -> the same list
      {"type": "text", "text": "a"}       -> [{"type": "text", "text": "a"}]
      '[{"type": "text", "text": "a"}]'   -> [{"type": "text", "text": "a"}]
      '[{"type": "text"'                  -> '[{"type": "text"' (not JSON: refused as not a list)"""
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            return raw
    if isinstance(raw, dict):
        return [raw]
    return raw


def _check_block(block: Any, path: str, depth: int, in_info: bool) -> list[str]:
    """One block's problems, its children's and its details' included. `depth` counts the containers above it (a tab's
    children are at the tab's own depth, as the web reader draws them); `in_info` is True inside details."""
    if not isinstance(block, dict):
        return [f"{path}: not a block; each block is an object like {{\"type\": \"text\", \"text\": \"...\"}}"]
    kind = block.get("type")
    if not isinstance(kind, str) or not kind:
        return [f'{path}: no "type"; every block needs one, e.g. {{"type": "table", ...}}']
    problem = _kind_problem(kind, path, depth, in_info)
    if problem:
        return [problem]
    if kind in CONTAINERS:
        problems = _check_container(block, kind, path, depth, in_info)
    else:
        problems = [f"{path}{where}: {why}" for where, why in _check_own_fields(block, kind)]
    problems += _check_details(block, kind, path, in_info)
    return problems


def _kind_problem(kind: str, path: str, depth: int, in_info: bool) -> str | None:
    """The problem with a block's type where it sits, or None when the type is known and allowed there.
      "sundial" anywhere                      -> 'unknown type "sundial"; pick one from the menu'
      "donut" (a chart kind)                  -> 'donut is a chart kind: write {"type": "chart", "kind": "donut", ...}'
      "svg"                                   -> 'svg has its own fence: write it in your reply in an ```odie-svg fence'
      "tabs" inside a section (depth 1)       -> "tabs go at the top level only"
      "section" inside a row (depth 1)        -> "a section goes at the top level only (or in a tab)"
      "row" at depth 2                        -> "nested too deep: a container holds blocks one level down only"
      "calculator" inside details             -> '"calculator" can't go in details; there: images, image, text, ...'
      "table" at the top                      -> None"""
    if kind in OWN_FENCE:
        return f"{path}: {kind} has its own fence: write it in your reply in an ```{OWN_FENCE[kind]} fence"
    if kind not in catalogue_kinds():
        if kind in CHART_KINDS:
            return f'{path}: {kind} is a chart kind: write {{"type": "chart", "kind": "{kind}", ...}}'
        return f'{path}: unknown type "{kind}"; pick one from the menu'
    if in_info and kind not in INFO_KINDS:
        return f"{path}: \"{kind}\" can't go in details; there: {', '.join(sorted(INFO_KINDS))}"
    if kind in CONTAINERS and depth > DEEPEST[kind]:
        if kind == "tabs":
            return f"{path}: tabs go at the top level only"
        if DEEPEST[kind] == 0:
            return f"{path}: a {kind} goes at the top level only (or in a tab)"
        return f"{path}: nested too deep: a container holds blocks one level down only"
    return None


def _check_container(block: dict, kind: str, path: str, depth: int, in_info: bool) -> list[str]:
    """A container's own problems and its children's. tabs: a list of {label, children}; the others: children."""
    if kind == "tabs":
        return _check_tabs(block, path, depth, in_info)
    children = block.get("children")
    if not isinstance(children, list) or not children:
        misnamed = _misnamed(block, ("items", "blocks", "content"))
        if misnamed:
            return [f'{path}: use "children", not "{misnamed}"']
        return [f'{path}: no "children"; a {kind} holds its blocks in "children": [...]']
    problems: list[str] = []
    if kind in CHILDREN_LIMITS:
        fewest, most = CHILDREN_LIMITS[kind]
        if not fewest <= len(children) <= most:
            problems.append(f"{path}.children: {len(children)} blocks; a {kind} holds {fewest}-{most}")
    for j, child in enumerate(children):
        here = f"{path}.children.{j}"
        if kind == "row" and isinstance(child, dict) and child.get("type") in WIDE:
            problems.append(f"{here}: a {child['type']} is too big for a row; put it in columns or on its own")
            continue
        if kind == "section" and isinstance(child, dict) and child.get("type") == "section":
            problems.append(f"{here}: a section can't hold another section")
            continue
        problems += _check_block(child, here, depth + 1, in_info)
    return problems


def _check_tabs(block: dict, path: str, depth: int, in_info: bool) -> list[str]:
    """A tabs block: 2-6 tabs, each {label (max 30), children: [blocks, but no tabs]}. A block put straight in the
    list, or a tab with its fields misnamed, is said so plainly (two slips seen on 13 Dec 2026).
      {"tabs": [{"label": "Rent", "children": [kpis]}, {"label": "Buy", "children": [kpis]}]} -> []
      {"tabs": [{"type": "kpis", ...}, ...]}   -> ['0.tabs.0: this is a block, not a tab; a tab is {"label": ...']
      {"tabs": [{"title": "Rent", "content": [...]}, ...]}
                                                -> ['0.tabs.0: use "label", not "title"', '0.tabs.0: use "children",
                                                    not "content"']"""
    tabs = block.get("tabs")
    if not isinstance(tabs, list) or not tabs:
        return [f'{path}: no "tabs"; write "tabs": [{{"label": "...", "children": [blocks]}}, ...]']
    problems: list[str] = []
    fewest, most = TABS_LIMITS
    if not fewest <= len(tabs) <= most:
        problems.append(f"{path}.tabs: {len(tabs)} tabs; tabs holds {fewest}-{most}")
    for j, tab in enumerate(tabs):
        here = f"{path}.tabs.{j}"
        if not isinstance(tab, dict):
            problems.append(f'{here}: not a tab; a tab is {{"label": "...", "children": [blocks]}}')
            continue
        if "type" in tab and "children" not in tab:
            problems.append(f'{here}: this is a block, not a tab; a tab is {{"label": "...", "children": [blocks]}}: '
                            "put the block in a tab's children")
            continue
        problems += _check_tab(tab, here, depth, in_info)
    return problems


def _check_tab(tab: dict, path: str, depth: int, in_info: bool) -> list[str]:
    """One tab's problems: its label and its children (read at the tab's own depth; no tabs inside)."""
    problems: list[str] = []
    label = tab.get("label")
    if not _text(label):
        misnamed = _misnamed(tab, ("title", "name"))
        if misnamed:
            problems.append(f'{path}: use "label", not "{misnamed}"')
        else:
            problems.append(f'{path}: no "label"; each tab needs a short label')
    elif len(label) > TAB_LABEL_MAX:
        problems.append(f"{path}.label: {len(label)} characters; at most {TAB_LABEL_MAX}")
    children = tab.get("children")
    if not isinstance(children, list) or not children:
        misnamed = _misnamed(tab, ("items", "blocks", "content"))
        if misnamed:
            problems.append(f'{path}: use "children", not "{misnamed}"')
        else:
            problems.append(f'{path}: no "children"; a tab holds its blocks in "children": [...]')
        return problems
    for k, child in enumerate(children):
        here = f"{path}.children.{k}"
        if isinstance(child, dict) and child.get("type") == "tabs":
            problems.append(f"{here}: tabs can't go inside a tab")
            continue
        problems += _check_block(child, here, depth, in_info)
    return problems


def _misnamed(obj: dict, names: tuple[str, ...]) -> str | None:
    """The first of `names` the object has as a list or text, the field it put where another belongs, or None.
      ({"title": "Rent"}, ("title", "name"))       -> "title"
      ({"content": [..]}, ("items", "content"))    -> "content"
      ({"label": "Rent"}, ("title", "name"))       -> None"""
    for name in names:
        value = obj.get(name)
        if isinstance(value, list) and value:
            return name
        if _text(value):
            return name
    return None


# --- details (info) ---------------------------------------------------------------------------------------------

def _check_details(block: dict, kind: str, path: str, in_info: bool) -> list[str]:
    """Problems with the details a block and its items carry (parse/info.ts). Items carry them in the blocks made of
    items (_detail_items); any other block on itself, except the ones that never do (NO_OWN_INFO); a chart's points
    in point_info. Never inside details.
      chart with "info": [text]                    -> []
      text with "info": [text]                     -> ["0.info: a text takes no details of its own; ..."]
      list whose 13 rows each have info            -> ["0: details on 13 items; at most 12 per block, ..."]"""
    problems: list[str] = []
    if "info" in block:
        if in_info:
            problems.append(f"{path}.info: no details inside details")
        elif kind in NO_OWN_INFO:
            problems.append(f"{path}.info: a {kind} takes no details of its own; put them on a block or an item in it")
        else:
            problems += _check_info(block, path)
    if "point_info" in block:
        problems += _check_point_info(block, kind, path, in_info)
    items = list(_detail_items(block, kind, path))
    with_info = [(item, here) for item, here in items if isinstance(item, dict) and "info" in item]
    if with_info and in_info:
        return problems + [f"{here}.info: no details inside details" for _, here in with_info]
    if len(with_info) > MAX_ITEMS_WITH_INFO:
        problems.append(f"{path}: details on {len(with_info)} items; at most {MAX_ITEMS_WITH_INFO} per block, "
                        "only where a tap helps")
    for item, here in with_info:
        problems += _check_info(item, here)
    return problems


# The blocks made of items that may each carry details, and the fields (first one first) their items sit in.
ITEM_LISTS = {"list": ("items", "rows"), "tiles": ("items",), "kpis": ("items",), "checklist": ("items",),
              "upnext": ("items", "events"), "calendar": ("events", "items"), "tasks": ("items", "tasks"),
              "images": ("images", "photos"), "table": ("rows",)}


def _detail_items(block: dict, kind: str, path: str):
    """The items of a block that may carry details, each with its path: a timeline's stops, and the items of the blocks
    in ITEM_LISTS (a table's rows written as objects, a checklist's items written as objects, each photo in images).
    A block whose items aren't objects yields them anyway; _check_details looks only at objects."""
    if kind == "timeline":
        for g, group in enumerate(_list(block.get("groups"))):
            if isinstance(group, dict):
                for i, item in enumerate(_list(group.get("items"))):
                    yield item, f"{path}.groups.{g}.items.{i}"
        return
    fields = ITEM_LISTS.get(kind, ())
    for field in fields:
        items = block.get(field)
        if isinstance(items, list):
            for i, item in enumerate(items):
                yield item, f"{path}.{field}.{i}"
            return


def _check_point_info(block: dict, kind: str, path: str, in_info: bool) -> list[str]:
    """A chart's point_info: {"<x label>": [blocks]}, up to 12 of its own x labels, each a list of details.
      x ["Day 1", "Day 2"], {"Day 1": [text]}     -> []
      x ["Day 1", "Day 2"], {"Day 9": [text]}     -> ['0.point_info.Day 9: no such x label; use one of "Day 1", "Day 2"']
      on a table                                  -> ["0.point_info: only a chart takes point_info"]"""
    where = f"{path}.point_info"
    if kind != "chart":
        return [f"{where}: only a chart takes point_info"]
    if in_info:
        return [f"{where}: no details inside details"]
    points = block.get("point_info")
    if not isinstance(points, dict) or not points:
        return [f'{where}: map x labels to details, e.g. {{"Day 1": [{{"type": "text", "text": "..."}}]}}']
    labels = [str(label) for label in _list(block.get("x"))]
    problems: list[str] = []
    if len(points) > MAX_POINT_INFO:
        problems.append(f"{where}: details on {len(points)} labels; at most {MAX_POINT_INFO}")
    for label, info in points.items():
        if label not in labels:
            shown = ", ".join(f'"{x}"' for x in labels[:6])
            problems.append(f"{where}.{label}: no such x label; use one of {shown}")
            continue
        problems += _check_info({"info": info}, f"{where}.{label}", own_path=True)
    return problems


def _check_info(owner: dict, path: str, own_path: bool = False) -> list[str]:
    """One item's details: a list of 1-6 blocks of the kinds details take, and a title of at most 60 characters.
    `own_path`: `path` already names the list (a chart's point_info label), so ".info" isn't added."""
    info = owner.get("info")
    at = path if own_path else f"{path}.info"
    if not isinstance(info, list) or not info:
        return [f"{at}: not a list of blocks; write [{{\"type\": \"text\", \"text\": \"...\"}}, ...]"]
    problems: list[str] = []
    if len(info) > MAX_INFO_BLOCKS:
        problems.append(f"{at}: {len(info)} blocks; at most {MAX_INFO_BLOCKS}")
    title = owner.get("info_title")
    if title is not None and (not isinstance(title, str) or len(title) > INFO_TITLE_MAX):
        problems.append(f"{path}.info_title: a short title, at most {INFO_TITLE_MAX} characters")
    for k, block in enumerate(info):
        problems += _check_block(block, f"{at}.{k}", depth=0, in_info=True)
    return problems


# --- each block's own fields ------------------------------------------------------------------------------------

def _check_own_fields(block: dict, kind: str) -> list[tuple[str, str]]:
    """A block's own problems, as (where inside the block, why): ("", ...) for the block itself, (".rows.2", ...) for
    a part of it. Kinds with nothing to check (divider) have no checker."""
    checker = _CHECKERS.get(kind)
    if checker is None:
        return []
    return checker(block)


def _list(value: Any) -> list:
    """The value when it is a list, else an empty one (so a walk over a missing field finds nothing)."""
    if isinstance(value, list):
        return value
    return []


def _text(value: Any) -> bool:
    """Whether a value is text with something in it: "Rent" -> True; "  " or 3 or None -> False."""
    return isinstance(value, str) and bool(value.strip())


def _number(value: Any) -> bool:
    """Whether a value is a number (not a bool): 4.2 -> True; "4.2" or True -> False."""
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _value(value: Any) -> bool:
    """Whether a value can be shown as a figure: a number, or short text ("4.5★"). None or [] -> False."""
    return _number(value) or _text(value)


def _https(value: Any) -> bool:
    """Whether a link is a full https address: "https://a.org/x.jpg" -> True; "http://a.org" or "a.jpg" -> False."""
    return isinstance(value, str) and value.startswith("https://") and len(value) > len("https://")


def _web_link(value: Any) -> bool:
    """Whether a link is a full http or https address (a source may cite an http page)."""
    return isinstance(value, str) and (value.startswith("https://") or value.startswith("http://"))


def _items(block: dict, field: str, fewest: int, most: int, what: str) -> tuple[list, list[tuple[str, str]]]:
    """A block's list field and the problem with its length, if any: ([], [("", 'no "items"; ...')]) when missing."""
    value = block.get(field)
    if not isinstance(value, list) or not value:
        return [], [("", f'no "{field}"; give {fewest}-{most} {what} in "{field}": [...]')]
    if not fewest <= len(value) <= most:
        return value, [(f".{field}", f"{len(value)} {what}; {fewest}-{most}")]
    return value, []


def _need(item: Any, where: str, fields: dict[str, Any], what: str) -> list[tuple[str, str]]:
    """Problems for an item missing a field it must have. `fields` maps each field to its test (_text, _value…).
      ({"label": "Rent"}, ".items.0", {"label": _text, "value": _value}, "kpi") -> [(".items.0", 'a kpi needs "value"')]"""
    if not isinstance(item, dict):
        return [(where, f"not an object; each {what} is {{...}}")]
    missing = [name for name, test in fields.items() if not test(item.get(name))]
    return [(where, f'a {what} needs "{name}"') for name in missing]


def _photo(item: dict, where: str, field: str = "image") -> list[tuple[str, str]]:
    """A problem for a picture link that isn't https (the app shows only https pictures, ones a tool returned)."""
    if field in item and item[field] is not None and not _https(item[field]):
        return [(f"{where}.{field}", "an https link a tool returned, or leave it out")]
    return []


def _check_chart(block: dict) -> list[tuple[str, str]]:
    """A chart: a known kind, and series the kind can draw. Kinds read along x need one value per label in each
    series; scatter needs points with x and y; waterfall needs points; range needs low and high (or points); gauge
    one number.
      {"kind": "line", "x": ["Q1", "Q2"], "series": [{"data": [1, 2]}]}   -> []
      {"kind": "sankey", ...}                                              -> [("", 'unknown chart kind "sankey"; ...')]
      {"kind": "bar", "x": ["a", "b"], "series": [{"data": [1]}]}         -> [(".series.0.data", "1 values; x has 2 ...")]"""
    kind = block.get("kind", "line")
    if kind not in CHART_KINDS:
        return [("", f'unknown chart kind "{kind}"; kinds: {", ".join(sorted(CHART_KINDS))}')]
    series = block.get("series")
    if not isinstance(series, list) or not series:
        return [("", 'no "series"; give "series": [{"name": "...", "data": [numbers]}]')]
    if kind == "scatter":
        return _scatter_problems(series)
    if kind == "waterfall":
        return _points_problems(series, "waterfall", ("label",))
    if kind == "range":
        return _range_problems(block, series)
    if kind == "gauge":
        first = series[0] if isinstance(series[0], dict) else {}
        data = _list(first.get("data"))
        if not data or not _number(data[0]):
            return [(".series.0.data", "a gauge draws one number: \"data\": [value]")]
        return []
    if kind == "box":
        return [(f".series.{k}.data", "a box needs that group's numbers") for k, s in enumerate(series)
                if not isinstance(s, dict) or not any(_number(v) for v in _list(s.get("data")))]
    return _x_series_problems(block, series, kind)


def _x_series_problems(block: dict, series: list, kind: str) -> list[tuple[str, str]]:
    """Problems for a chart read along x: labels in x, and in each series one number (or null) per label."""
    x = block.get("x")
    if not isinstance(x, list) or not x:
        return [("", f'no "x"; a {kind} chart names its labels in "x": [...]')]
    problems: list[tuple[str, str]] = []
    for k, s in enumerate(series):
        where = f".series.{k}"
        if not isinstance(s, dict) or not isinstance(s.get("data"), list):
            problems.append((where, 'each series is {"name": "...", "data": [numbers]}'))
            continue
        data = s["data"]
        if len(data) != len(x):
            problems.append((f"{where}.data", f"{len(data)} values; x has {len(x)} labels, give one value per label"))
        elif not all(v is None or _number(v) for v in data):
            problems.append((f"{where}.data", "numbers only (null for a gap), no text or units"))
    return problems


def _scatter_problems(series: list) -> list[tuple[str, str]]:
    """Problems for a scatter: each series has points, each with numbers x and y."""
    problems: list[tuple[str, str]] = []
    for k, s in enumerate(series):
        points = _list(s.get("points")) if isinstance(s, dict) else []
        if not points:
            problems.append((f".series.{k}", 'a scatter series is {"name": "...", "points": [{"x": n, "y": n}]}'))
            continue
        for p, point in enumerate(points):
            if not isinstance(point, dict) or not _number(point.get("x")) or not _number(point.get("y")):
                problems.append((f".series.{k}.points.{p}", "a point needs numbers x and y"))
    return problems


def _points_problems(series: list, kind: str, fields: tuple[str, ...]) -> list[tuple[str, str]]:
    """Problems for a chart drawn from points (waterfall): the first series has points, each with a label."""
    first = series[0] if isinstance(series[0], dict) else {}
    points = _list(first.get("points"))
    if not points:
        return [(".series.0", f'a {kind} series is {{"points": [{{"label": "...", "value": n}}]}}')]
    problems: list[tuple[str, str]] = []
    for p, point in enumerate(points):
        if not isinstance(point, dict) or not all(_text(point.get(f)) for f in fields):
            problems.append((f".series.0.points.{p}", f"a point needs {' and '.join(fields)}"))
    return problems


def _range_problems(block: dict, series: list) -> list[tuple[str, str]]:
    """Problems for a range chart: low and high lists one per x label, or points with label, low and high."""
    first = series[0] if isinstance(series[0], dict) else {}
    if isinstance(first.get("points"), list) and first["points"]:
        return _points_problems(series, "range", ("label",))
    x = block.get("x")
    low, high = first.get("low"), first.get("high")
    if not isinstance(x, list) or not x:
        return [("", 'no "x"; a range chart names its rows in "x", with "low" and "high" in its series')]
    if not isinstance(low, list) or not isinstance(high, list):
        return [(".series.0", 'a range series is {"name": "...", "low": [..], "high": [..]}, one of each per x')]
    if len(low) != len(x) or len(high) != len(x):
        return [(".series.0", f"low and high need one value per x label ({len(x)})")]
    return []


def _check_kpis(block: dict) -> list[tuple[str, str]]:
    items, problems = _items(block, "items", 1, 4, "kpis")
    for i, item in enumerate(items):
        problems += _need(item, f".items.{i}", {"label": _text, "value": _value}, "kpi")
    return problems


def _check_actions(block: dict) -> list[tuple[str, str]]:
    items, problems = _items(block, "items", 1, 3, "actions")
    for i, item in enumerate(items):
        problems += _need(item, f".items.{i}", {"label": _text, "run": _text}, "action")
    return problems


def _check_source(block: dict) -> list[tuple[str, str]]:
    problems = _need(block, "", {"text": _text}, "source")
    if block.get("url") is not None and not _web_link(block["url"]):
        problems.append((".url", "a full http(s) link, or leave it out"))
    return problems


def _check_tiles(block: dict) -> list[tuple[str, str]]:
    items, problems = _items(block, "items", 2, 8, "tiles")
    for i, item in enumerate(items):
        problems += _need(item, f".items.{i}", {"title": _text}, "tile")
        if isinstance(item, dict):
            problems += _photo(item, f".items.{i}")
    return problems


def _check_progress(block: dict) -> list[tuple[str, str]]:
    problems = _need(block, "", {"value": _number}, "progress")
    goal = block.get("goal")
    if not _number(goal) or goal <= 0:
        problems.append((".goal", "a number above 0"))
    return problems


def _check_streak(block: dict) -> list[tuple[str, str]]:
    return _need(block, "", {"count": _number}, "streak")


def _check_flip(block: dict) -> list[tuple[str, str]]:
    cards, problems = _items(block, "cards", 2, 12, "cards")
    for i, card in enumerate(cards):
        problems += _need(card, f".cards.{i}", {"front": _text, "back": _text}, "card")
        if isinstance(card, dict):
            problems += _photo(card, f".cards.{i}")
    return problems


def _check_heatmap(block: dict) -> list[tuple[str, str]]:
    """A heat map: rows and cols labels (at most 12 each), and values with one row of numbers per row label, one
    number per column."""
    rows, cols, values = block.get("rows"), block.get("cols"), block.get("values")
    if not isinstance(rows, list) or not rows or not isinstance(cols, list) or not cols:
        return [("", 'a heatmap needs "rows" and "cols" labels and "values": [[numbers per col] per row]')]
    problems: list[tuple[str, str]] = []
    if len(rows) > 12 or len(cols) > 12:
        problems.append(("", "at most 12 rows and 12 cols"))
    if not isinstance(values, list) or len(values) != len(rows):
        return problems + [(".values", f"one list per row label ({len(rows)})")]
    for r, row in enumerate(values):
        if not isinstance(row, list) or len(row) != len(cols):
            problems.append((f".values.{r}", f"one number per col ({len(cols)})"))
    return problems


def _check_timeline(block: dict) -> list[tuple[str, str]]:
    groups, problems = _items(block, "groups", 1, 14, "groups")
    for g, group in enumerate(groups):
        where = f".groups.{g}"
        if not isinstance(group, dict):
            problems.append((where, 'each group is {"label": "Day 1 · Fri 9 Oct", "items": [stops]}'))
            continue
        stops = group.get("items")
        if not isinstance(stops, list) or not stops:
            problems.append((where, 'no "items"; a group holds its stops in "items": [...]'))
            continue
        if len(stops) > 12:
            problems.append((f"{where}.items", f"{len(stops)} stops; at most 12 a group"))
        for i, stop in enumerate(stops):
            problems += _need(stop, f"{where}.items.{i}", {"title": _text}, "stop")
    return problems


def _check_table(block: dict) -> list[tuple[str, str]]:
    """A table: up to 8 column names, up to 30 rows, each row one cell per column: a list of cells, an object with
    "cells" (and its details), or an object keyed by column name.
      columns ["Phone", "Price"], rows [["Pixel", "₹44,999"]]   -> []
      columns ["Phone", "Price"], rows [["Pixel"]]               -> [(".rows.0", "1 cells; columns has 2 ...")]"""
    columns = block.get("columns")
    if not isinstance(columns, list) or not columns:
        return [("", 'no "columns"; give the column names in "columns": [...]')]
    problems: list[tuple[str, str]] = []
    if len(columns) > 10:
        problems.append((".columns", f"{len(columns)} columns; at most 10"))
    rows = block.get("rows")
    if not isinstance(rows, list) or not rows:
        return problems + [("", 'no "rows"; give the rows in "rows": [[one cell per column], ...]')]
    if len(rows) > 30:
        problems.append((".rows", f"{len(rows)} rows; at most 30"))
    for i, row in enumerate(rows):
        cells = _cells_of(row, columns)
        if cells is None:
            problems.append((f".rows.{i}", "a row is a list of cells, or {\"cells\": [...], \"info\": [...]}"))
        elif len(cells) != len(columns):
            problems.append((f".rows.{i}", f"{len(cells)} cells; columns has {len(columns)}, give one cell per column"))
    return problems


def _cells_of(row: Any, columns: list) -> list | None:
    """A table row's cells: the list itself, an object's "cells", or an object's values for the column names it has
    (a keyed row); None when it is none of these.
      ["Pixel", "₹44,999"]                         -> the same list
      {"cells": ["Pixel", "₹44,999"], "info": [..]} -> ["Pixel", "₹44,999"]
      {"Phone": "Pixel", "Price": "₹44,999"}        -> ["Pixel", "₹44,999"]
      "Pixel"                                      -> None"""
    if isinstance(row, list):
        return row
    if not isinstance(row, dict):
        return None
    if isinstance(row.get("cells"), list):
        return row["cells"]
    keyed = [row[name] for name in columns if isinstance(name, str) and name in row]
    if not keyed:
        return None
    return keyed


def _check_list(block: dict) -> list[tuple[str, str]]:
    items, problems = _items(block, "items", 1, 12, "items")
    for i, item in enumerate(items):
        problems += _need(item, f".items.{i}", {"title": _text}, "list item")
        if isinstance(item, dict):
            problems += _photo(item, f".items.{i}")
            if item.get("url") is not None and not _https(item["url"]):
                problems.append((f".items.{i}.url", "an https link, or leave it out"))
            bar = item.get("bar")
            if bar is not None and (not _number(bar) or bar < 0):
                problems.append((f".items.{i}.bar", "a number of 0 or more, drawn as a small bar"))
    top = block.get("max")
    if top is not None and (not _number(top) or top <= 0):
        problems.append((".max", "a number above 0: what a full bar means"))
    return problems


def _check_checklist(block: dict) -> list[tuple[str, str]]:
    items, problems = _items(block, "items", 1, 40, "items")
    for i, item in enumerate(items):
        if not _text(item) and not (isinstance(item, dict) and _text(item.get("text"))):
            problems.append((f".items.{i}", 'an item is text, or {"text": "...", "group": "..."}'))
    return problems


def _check_calculator(block: dict) -> list[tuple[str, str]]:
    inputs, problems = _items(block, "inputs", 1, 6, "inputs")
    for i, item in enumerate(inputs):
        problems += _need(item, f".inputs.{i}", {"id": _text, "label": _text}, "input")
    outputs, more = _items(block, "outputs", 1, 6, "outputs")
    problems += more
    for i, item in enumerate(outputs):
        problems += _need(item, f".outputs.{i}", {"label": _text, "formula": _text}, "output")
    return problems


def _check_form(block: dict) -> list[tuple[str, str]]:
    problems = _need(block, "", {"id": _text}, "form")
    fields, more = _items(block, "fields", 1, 12, "fields")
    problems += more
    for i, field in enumerate(fields):
        problems += _need(field, f".fields.{i}", {"id": _text, "label": _text}, "field")
        if isinstance(field, dict) and field.get("kind") not in FORM_FIELD_KINDS:
            problems.append((f".fields.{i}.kind", f"one of {', '.join(sorted(FORM_FIELD_KINDS))}"))
    return problems


def _check_callout(block: dict) -> list[tuple[str, str]]:
    problems = _need(block, "", {"text": _text}, "callout")
    if block.get("tone") is not None and block["tone"] not in CALLOUT_TONES:
        problems.append((".tone", f"one of {', '.join(sorted(CALLOUT_TONES))}"))
    return problems


def _check_images(block: dict) -> list[tuple[str, str]]:
    """images: 1-12 photos, each an https link (written as {url, caption, source} or as the link alone)."""
    field, images, problems = _items_any(block, ("images", "photos"), 1, 12, "photos")
    for i, photo in enumerate(images):
        link = photo
        if isinstance(photo, dict):
            link = photo.get("url") or photo.get("src")
        if not _https(link):
            problems.append((f".{field}.{i}.url", "an https link a tool returned"))
    return problems


def _items_any(block: dict, fields: tuple[str, ...], fewest: int, most: int,
               what: str) -> tuple[str, list, list[tuple[str, str]]]:
    """Like _items, for a block whose list may be under another name the web reader also takes (upnext's "events",
    tasks' "tasks"): the field found, its list and the problem with its length. The first name is the one asked for.
      ({"events": [a, b]}, ("items", "events"), 1, 12, "items") -> ("events", [a, b], [])
      ({}, ("items", "events"), 1, 12, "items")                 -> ("items", [], [("", 'no "items"; give 1-12 ...')])"""
    for field in fields:
        value = block.get(field)
        if isinstance(value, list) and value:
            items, problems = _items(block, field, fewest, most, what)
            return field, items, problems
    items, problems = _items(block, fields[0], fewest, most, what)
    return fields[0], items, problems


def _first_text(item: dict, fields: tuple[str, ...]) -> Any:
    """The first of an item's fields that holds text, as the web reader takes it ({"name": "Run"}, ("title", "name")
    -> "Run"); None when none does."""
    for field in fields:
        if _text(item.get(field)):
            return item[field]
    return None


_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_DAY_TIME = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$")
_CLOCK = re.compile(r"(?:T|^)(\d{1,2}):(\d{2})")


def is_day(value: Any) -> bool:
    """Whether a value is a real calendar day as YYYY-MM-DD: "2026-12-19" -> True; "2026-02-30" or "19 Dec" -> False."""
    if not isinstance(value, str) or not _DAY.match(value[:10]):
        return False
    try:
        date.fromisoformat(value[:10])
    except ValueError:
        return False
    return True


def is_when(value: Any) -> bool:
    """Whether a value is a real day, or a real day and time, as calendar_add takes them (calendar.ts isWhen):
    "2027-03-12" -> True; "2027-03-12T10:00" -> True; "2027-03-12T25:00", "next Friday" -> False."""
    if not isinstance(value, str):
        return False
    if _DAY.match(value):
        return is_day(value)
    if not _DAY_TIME.match(value):
        return False
    try:
        datetime.fromisoformat(value)
    except ValueError:
        return False
    return True


def _clock(value: Any) -> bool:
    """Whether a calendar event's start reads as a time: "9:30", "09:30" or "2026-12-19T07:30:00" -> True; "noon" ->
    False."""
    return isinstance(value, str) and _CLOCK.search(value) is not None


def _check_upnext(block: dict) -> list[tuple[str, str]]:
    field, items, problems = _items_any(block, ("items", "events"), 1, 12, "items")
    for i, item in enumerate(items):
        where = f".{field}.{i}"
        if not isinstance(item, dict):
            problems.append((where, 'each item is {"date": "YYYY-MM-DD", "title": "..."}'))
            continue
        if not _first_text(item, ("title", "name")):
            problems.append((where, 'an item needs "title"'))
        if not is_day(item.get("date")):
            problems.append((f"{where}.date", "a real day as YYYY-MM-DD"))
    return problems


def _check_calendar(block: dict) -> list[tuple[str, str]]:
    problems: list[tuple[str, str]] = []
    if not is_day(block.get("date", block.get("day"))):
        problems.append((".date", "the day as YYYY-MM-DD"))
    events = block.get("events", block.get("items"))
    if events is not None:
        field, events, more = _items_any(block, ("events", "items"), 0, 12, "events")
        problems += more
        for i, event in enumerate(events):
            where = f".{field}.{i}"
            if not isinstance(event, dict) or not _first_text(event, ("title", "name")):
                problems.append((where, 'an event needs "title"'))
                continue
            if not _clock(event.get("start", event.get("time"))):
                problems.append((f"{where}.start", 'a time, "09:30"'))
    week = block.get("week")
    if week is not None and (not isinstance(week, list) or len(week) > 7):
        problems.append((".week", 'up to 7 days: [{"date": "YYYY-MM-DD", "count": n}]'))
    return problems


def _check_calendar_add(block: dict) -> list[tuple[str, str]]:
    problems: list[tuple[str, str]] = []
    if not _first_text(block, ("title", "name", "summary")):
        problems.append(("", 'a calendar_add needs "title"'))
    start = block.get("start", block.get("starts", block.get("date")))
    if not is_when(start):
        problems.append((".start", "a real day YYYY-MM-DD, or day and time YYYY-MM-DDTHH:MM"))
        return problems
    end = block.get("end", block.get("ends"))
    if end is None:
        return problems
    if not is_when(end):
        problems.append((".end", "YYYY-MM-DD or YYYY-MM-DDTHH:MM, or leave it out"))
    elif _ends_before(start, end):
        problems.append((".end", "the end comes before the start"))
    return problems


def _ends_before(start: str, end: str) -> bool:
    """Whether an end comes before its start; with a time on one and not the other, only the days count.
      ("2027-03-12T10:00", "2027-03-12T09:00") -> True;  ("2027-03-12T10:00", "2027-03-12") -> False"""
    if len(start) != len(end):
        return end[:10] < start[:10]
    return end < start


def _check_weather(block: dict) -> list[tuple[str, str]]:
    problems: list[tuple[str, str]] = []
    if not _number(block.get("temp")):
        problems.append((".temp", "a number, in degrees"))
    if not _first_text(block, ("place", "city")):
        problems.append(("", 'a weather needs "place"'))
    for field in ("high", "low"):
        if block.get(field) is not None and not _number(block[field]):
            problems.append((f".{field}", "a number, or leave it out"))
    return problems


def _check_person(block: dict) -> list[tuple[str, str]]:
    problems = _need(block, "", {"name": _text}, "person")
    for field in ("image", "photo", "url"):
        if block.get(field) is not None and not _https(block[field]):
            problems.append((f".{field}", "an https link, or leave it out"))
    return problems


def _check_quote(block: dict) -> list[tuple[str, str]]:
    problems: list[tuple[str, str]] = []
    if not _first_text(block, ("text", "quote")):
        problems.append(("", 'a quote needs "text"'))
    if not _text(block.get("source")):
        problems.append(("", 'a quote needs "source": the site or person it came from'))
    rating = block.get("rating")
    if rating is not None and (not _number(rating) or not 0 <= rating <= 5):
        problems.append((".rating", "a number from 0 to 5, or leave it out"))
    if block.get("url") is not None and not _https(block["url"]):
        problems.append((".url", "an https link, or leave it out"))
    return problems


def _check_suggestions(block: dict) -> list[tuple[str, str]]:
    field, items, problems = _items_any(block, ("items", "suggestions"), 1, 20, "suggestions")
    for i, item in enumerate(items):
        if not isinstance(item, dict) or not _first_text(item, ("text", "title")):
            problems.append((f".{field}.{i}", 'a suggestion needs "text"'))
    return problems


TASK_STATUSES = ("todo", "doing", "blocked", "done")
TASK_PRIORITIES = ("low", "med", "high")


def _check_tasks(block: dict) -> list[tuple[str, str]]:
    field, items, problems = _items_any(block, ("items", "tasks"), 1, 40, "tasks")
    for i, item in enumerate(items):
        where = f".{field}.{i}"
        if not isinstance(item, dict) or not _first_text(item, ("title", "text")):
            problems.append((where, 'a task needs "title"'))
            continue
        if item.get("status") is not None and str(item["status"]).strip().lower() not in TASK_STATUSES:
            problems.append((f"{where}.status", f"one of {' | '.join(TASK_STATUSES)}"))
        if item.get("priority") is not None and str(item["priority"]).strip().lower() not in TASK_PRIORITIES:
            problems.append((f"{where}.priority", f"one of {' | '.join(TASK_PRIORITIES)}"))
    return problems


def _check_result(block: dict) -> list[tuple[str, str]]:
    problems: list[tuple[str, str]] = []
    if not _first_text(block, ("body", "text")):
        problems.append(("", 'a result needs "body"'))
    sources = block.get("sources")
    if sources is None:
        return problems
    if not isinstance(sources, list) or len(sources) > 6:
        return problems + [(".sources", 'up to 6: [{"label": "...", "url": "https://..."}]')]
    for i, source in enumerate(sources):
        if not isinstance(source, dict) or not _first_text(source, ("label", "name")):
            problems.append((f".sources.{i}", 'a source needs "label"'))
        elif source.get("url") is not None and not _https(source["url"]):
            problems.append((f".sources.{i}.url", "an https link, or leave it out"))
    return problems


def _check_badge(block: dict) -> list[tuple[str, str]]:
    problems = _need(block, "", {"text": _text}, "badge")
    if block.get("tone") is not None and block["tone"] not in BADGE_TONES:
        problems.append((".tone", "good or warn, or leave it out"))
    return problems


def _check_button(block: dict) -> list[tuple[str, str]]:
    problems = _need(block, "", {"label": _text}, "button")
    if not _text(block.get("run")) and not _https(block.get("url")):
        problems.append(("", 'a button needs "run" (a message to send) or "url" (an https link)'))
    return problems


def _check_link(block: dict) -> list[tuple[str, str]]:
    problems = _need(block, "", {"text": _text}, "link")
    if not _https(block.get("url")):
        problems.append((".url", "an https link"))
    return problems


def _check_image(block: dict) -> list[tuple[str, str]]:
    if not _https(block.get("url")):
        return [(".url", "an https link a tool returned")]
    return []


def _check_text_only(block: dict) -> list[tuple[str, str]]:
    return _need(block, "", {"text": _text}, block["type"])


def _check_stat(block: dict) -> list[tuple[str, str]]:
    return _need(block, "", {"label": _text, "value": _value}, "stat")


def _check_bar(block: dict) -> list[tuple[str, str]]:
    return _need(block, "", {"label": _text, "value": _number}, "bar")


_CHECKERS = {
    "chart": _check_chart, "kpis": _check_kpis, "actions": _check_actions, "source": _check_source,
    "tiles": _check_tiles, "progress": _check_progress, "streak": _check_streak, "flip": _check_flip,
    "heatmap": _check_heatmap, "timeline": _check_timeline, "table": _check_table, "list": _check_list,
    "checklist": _check_checklist, "calculator": _check_calculator, "form": _check_form, "callout": _check_callout,
    "images": _check_images, "heading": _check_text_only, "text": _check_text_only, "badge": _check_badge,
    "button": _check_button, "link": _check_link, "image": _check_image, "stat": _check_stat, "bar": _check_bar,
    "upnext": _check_upnext, "calendar": _check_calendar, "calendar_add": _check_calendar_add,
    "weather": _check_weather, "person": _check_person, "quote": _check_quote, "suggestions": _check_suggestions,
    "tasks": _check_tasks, "result": _check_result,
}
