"""The board check show_blocks runs (odie.blocks.check): one test per rule, the slips seen in live tests on 13 Dec 2026
among them (two blocks put straight in a tabs list, a tab with its fields misnamed, a tile picture that isn't https, a
chart kind that doesn't exist), and every example the model is shown passing."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from odie.blocks import load_catalog
from odie.blocks.check import as_board, check_board

REPO = Path(__file__).resolve().parent.parent
KPIS = {"type": "kpis", "items": [{"label": "Rent", "value": 45000, "unit": "₹"}]}
TEXT = {"type": "text", "text": "Save first."}


def one(block: dict) -> list[str]:
    return check_board([block])


# --- the slips seen live ---

def test_two_blocks_put_straight_in_a_tabs_list_are_named_as_blocks():
    board = [{"type": "tabs", "tabs": [KPIS, TEXT]}]
    assert check_board(board) == [
        '0.tabs.0: this is a block, not a tab; a tab is {"label": "...", "children": [blocks]}: put the block in a '
        "tab's children",
        '0.tabs.1: this is a block, not a tab; a tab is {"label": "...", "children": [blocks]}: put the block in a '
        "tab's children"]


def test_a_tab_with_its_fields_misnamed_says_which_name_to_use():
    board = [{"type": "tabs", "tabs": [{"title": "Rent", "content": [KPIS]}, {"label": "Buy", "blocks": [TEXT]}]}]
    assert check_board(board) == ['0.tabs.0: use "label", not "title"', '0.tabs.0: use "children", not "content"',
                                  '0.tabs.1: use "children", not "blocks"']


def test_a_tile_picture_must_be_https():
    board = [{"type": "tiles", "items": [{"title": "Kyoto", "image": "http://example.org/k.jpg"},
                                         {"title": "Nara", "image": "nara.jpg"}, {"title": "Uji"}]}]
    assert check_board(board) == ["0.items.0.image: an https link a tool returned, or leave it out",
                                  "0.items.1.image: an https link a tool returned, or leave it out"]


def test_an_unknown_chart_kind_lists_the_kinds():
    [problem] = one({"type": "chart", "kind": "sankey", "x": ["a"], "series": [{"data": [1]}]})
    assert problem.startswith('0: unknown chart kind "sankey"; kinds: ') and "waterfall" in problem


# --- the board itself ---

@pytest.mark.parametrize("board, problem", [
    ({"type": "text", "text": "a"}, "blocks: not a list"),
    ([], "blocks: empty; give at least one block"),
    ([TEXT] * 41, "blocks: 41 blocks; at most 40"),
])
def test_the_board_is_a_list_of_one_to_forty_blocks(board, problem):
    assert check_board(board)[0].startswith(problem)


def test_what_the_model_sends_is_read_as_a_board():
    assert as_board(TEXT) == [TEXT]  # one block on its own
    assert as_board(json.dumps([TEXT])) == [TEXT]  # the list sent as text
    assert check_board(as_board('[{"type": "text"')) == [
        'blocks: not a list; give a JSON list of blocks, e.g. [{"type": "text", "text": "..."}]']


@pytest.mark.parametrize("block, problem", [
    ("hello", '0: not a block; each block is an object like {"type": "text", "text": "..."}'),
    ({"text": "hi"}, '0: no "type"; every block needs one, e.g. {"type": "table", ...}'),
    ({"type": "sundial"}, '0: unknown type "sundial"; pick one from the menu'),
    ({"type": "donut", "x": ["a"]}, '0: donut is a chart kind: write {"type": "chart", "kind": "donut", ...}'),
    ({"type": "svg", "svg": "<svg/>"}, "0: svg has its own fence: write it in your reply in an ```odie-svg fence"),
])
def test_each_block_has_a_known_type(block, problem):
    assert check_board([block]) == [problem]


# --- containers ---

def test_tabs_go_at_the_top_level_only():
    tabs = {"type": "tabs", "tabs": [{"label": "A", "children": [TEXT]}, {"label": "B", "children": [TEXT]}]}
    assert check_board([tabs]) == []
    assert check_board([{"type": "section", "title": "S", "children": [tabs]}]) == [
        "0.children.0: tabs go at the top level only"]
    inner = {"type": "tabs", "tabs": [{"label": "A", "children": [tabs]}, {"label": "B", "children": [TEXT]}]}
    assert check_board([inner]) == ["0.tabs.0.children.0: tabs can't go inside a tab"]


def test_tabs_hold_two_to_six_labelled_tabs():
    one_tab = {"type": "tabs", "tabs": [{"label": "A", "children": [TEXT]}]}
    assert check_board([one_tab]) == ["0.tabs: 1 tabs; tabs holds 2-6"]
    long_label = {"type": "tabs", "tabs": [{"label": "x" * 31, "children": [TEXT]}, {"label": "B", "children": [TEXT]}]}
    assert check_board([long_label]) == ["0.tabs.0.label: 31 characters; at most 30"]
    empty = {"type": "tabs", "tabs": [{"label": "A", "children": []}, {"label": "B", "children": [TEXT]}]}
    assert check_board([empty]) == ['0.tabs.0: no "children"; a tab holds its blocks in "children": [...]']


def test_a_tab_holds_what_the_top_level_holds():
    section = {"type": "section", "title": "Costs", "children": [TEXT]}
    tabs = {"type": "tabs", "tabs": [{"label": "A", "children": [section]}, {"label": "B", "children": [TEXT]}]}
    assert check_board([tabs]) == []


def test_containers_nest_one_level_only():
    row = {"type": "row", "children": [TEXT, TEXT]}
    assert check_board([{"type": "section", "title": "S", "children": [row]}]) == []
    grid = {"type": "grid", "children": [row, TEXT]}
    assert check_board([{"type": "section", "title": "S", "children": [grid]}]) == [
        "0.children.0.children.0: nested too deep: a container holds blocks one level down only"]
    columns = {"type": "columns", "children": [TEXT, TEXT]}
    assert check_board([{"type": "grid", "children": [columns, TEXT]}]) == [
        "0.children.0: a columns goes at the top level only (or in a tab)"]
    section = {"type": "section", "title": "Inner", "children": [TEXT]}
    assert check_board([{"type": "section", "title": "S", "children": [section]}]) == [
        "0.children.0: a section can't hold another section"]


def test_container_child_counts_and_a_row_holds_small_blocks_only():
    assert check_board([{"type": "row", "children": [TEXT]}]) == ["0.children: 1 blocks; a row holds 2-3"]
    assert check_board([{"type": "grid", "children": [TEXT] * 7}]) == ["0.children: 7 blocks; a grid holds 2-6"]
    assert check_board([{"type": "columns", "children": [TEXT] * 4}]) == ["0.children: 4 blocks; a columns holds 2-3"]
    table = {"type": "table", "columns": ["A"], "rows": [["1"]]}
    assert check_board([{"type": "row", "children": [table, TEXT]}]) == [
        "0.children.0: a table is too big for a row; put it in columns or on its own"]
    assert check_board([{"type": "row", "items": [TEXT, TEXT]}]) == ['0: use "children", not "items"']


# --- each block's own fields ---

def test_a_chart_needs_one_value_per_label():
    block = {"type": "chart", "kind": "bar", "x": ["Jan", "Feb"], "series": [{"name": "Sales", "data": [1]}]}
    assert one(block) == ["0.series.0.data: 1 values; x has 2 labels, give one value per label"]
    block["series"][0]["data"] = [1, "2k"]
    assert one(block) == ["0.series.0.data: numbers only (null for a gap), no text or units"]
    block["series"][0]["data"] = [1, None]
    assert one(block) == []
    assert one({"type": "chart", "kind": "line", "series": [{"data": [1]}]}) == [
        '0: no "x"; a line chart names its labels in "x": [...]']


def test_charts_with_their_own_shape():
    assert one({"type": "chart", "kind": "scatter", "series": [{"points": [{"x": 1, "y": "a"}]}]}) == [
        "0.series.0.points.0: a point needs numbers x and y"]
    assert one({"type": "chart", "kind": "gauge", "series": [{"data": ["72%"]}]}) == [
        '0.series.0.data: a gauge draws one number: "data": [value]']
    assert one({"type": "chart", "kind": "waterfall", "series": [{"points": [{"value": 3}]}]}) == [
        "0.series.0.points.0: a point needs label"]
    assert one({"type": "chart", "kind": "range", "x": ["A", "B"], "series": [{"low": [1], "high": [2, 3]}]}) == [
        "0.series.0: low and high need one value per x label (2)"]


def test_a_table_row_has_one_cell_per_column():
    block = {"type": "table", "columns": ["Phone", "Price"], "rows": [["Pixel", "₹44,999"], ["Galaxy"]]}
    assert one(block) == ["0.rows.1: 1 cells; columns has 2, give one cell per column"]
    block["rows"] = [{"cells": ["Pixel", "₹44,999"], "info": [TEXT]}, {"Phone": "Galaxy", "Price": "₹42,999"}]
    assert one(block) == []


@pytest.mark.parametrize("block, problem", [
    ({"type": "timeline", "groups": [{"label": "Day 1", "items": [{"time": "09:00"}]}]},
     '0.groups.0.items.0: a stop needs "title"'),
    ({"type": "kpis", "items": [KPIS["items"][0]] * 5}, "0.items: 5 kpis; 1-4"),
    ({"type": "kpis", "items": [{"label": "Rent"}]}, '0.items.0: a kpi needs "value"'),
    ({"type": "list", "items": [{"title": "Cafe", "url": "http://x.org"}]}, "0.items.0.url: an https link, or leave it out"),
    ({"type": "images", "images": [{"url": "http://x.org/a.jpg"}]}, "0.images.0.url: an https link a tool returned"),
    ({"type": "image", "url": "a.jpg"}, "0.url: an https link a tool returned"),
    ({"type": "link", "text": "Map", "url": "http://maps.example"}, "0.url: an https link"),
    ({"type": "button", "label": "Go"}, '0: a button needs "run" (a message to send) or "url" (an https link)'),
    ({"type": "callout", "tone": "danger", "text": "x"}, "0.tone: one of info, tip, warn"),
    ({"type": "progress", "value": 3, "goal": 0}, "0.goal: a number above 0"),
    ({"type": "flip", "cards": [{"front": "Q", "back": "A"}]}, "0.cards: 1 cards; 2-12"),
    ({"type": "form", "id": "f", "fields": [{"id": "a", "label": "A", "kind": "dropdown"}]},
     "0.fields.0.kind: one of checkbox, radio, select, slider, text"),
    ({"type": "heatmap", "rows": ["Mon"], "cols": ["W1", "W2"], "values": [[1]]}, "0.values.0: one number per col (2)"),
])
def test_each_block_has_what_it_needs(block, problem):
    assert problem in one(block)


# --- details (info) ---

def test_details_go_on_items_and_charts_only():
    stop = {"title": "Fushimi Inari", "info": [TEXT]}
    assert one({"type": "timeline", "groups": [{"label": "Day 1", "items": [stop]}]}) == []
    assert one({"type": "callout", "text": "x", "info": [TEXT]}) == [
        "0.info: details go on a timeline stop, a list or table row, a tile, a kpi or a chart; not on a callout"]


def test_details_hold_up_to_six_small_blocks_and_no_details():
    item = {"title": "Cafe", "info": [TEXT] * 7}
    assert one({"type": "list", "items": [item]}) == ["0.items.0.info: 7 blocks; at most 6"]
    calc = {"type": "calculator", "inputs": [{"id": "a", "label": "A"}], "outputs": [{"label": "B", "formula": "a"}]}
    item = {"title": "Cafe", "info": [calc]}
    [problem] = one({"type": "list", "items": [item]})
    assert problem.startswith("0.items.0.info.0: \"calculator\" can't go in details; there: actions, badge")
    inner = {"type": "list", "items": [{"title": "Inner", "info": [TEXT]}]}
    item = {"title": "Cafe", "info": [inner]}
    assert one({"type": "list", "items": [item]}) == ["0.items.0.info.0.items.0.info: no details inside details"]
    item = {"title": "Cafe", "info": [TEXT], "info_title": "x" * 61}
    assert one({"type": "list", "items": [item]}) == ["0.items.0.info_title: a short title, at most 60 characters"]


def test_details_on_at_most_twelve_items_a_block():
    items = [{"title": f"Stop {n}", "info": [TEXT]} for n in range(13)]
    [problem] = one({"type": "timeline", "groups": [{"label": "Day 1", "items": items[:12]},
                                                    {"label": "Day 2", "items": items[12:]}]})
    assert problem == "0: details on 13 items; at most 12 per block, only where a tap helps"


# --- what the model is shown passes ---

def test_every_example_the_model_is_shown_passes():
    catalog = load_catalog()
    for entry in catalog["blocks"]:
        if entry.get("fence", "odie-blocks") != "odie-blocks":
            continue
        assert check_board([entry["example"]]) == [], entry["kind"]
        for more in entry.get("more_examples") or []:
            assert check_board([more]) == [], entry["kind"]
    assert check_board([catalog["info"]["example"]]) == []
    for entry in catalog["chart_kinds"]:
        assert check_board([entry["example"]]) == [], entry["kind"]


def test_every_board_in_the_sample_chat_passes():
    chat = json.loads((REPO / "evals" / "sample" / "sample-chat.json").read_text())
    boards = [json.loads(m) for t in chat["turns"] for m in re.findall(r"```odie-blocks\n(.*?)\n```", t["reply"], re.S)]
    assert len(boards) >= 8
    for board in boards:
        assert check_board(board) == []
