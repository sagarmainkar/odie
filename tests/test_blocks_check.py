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

def test_details_go_on_items_or_on_a_block_of_its_own_but_never_on_a_container_or_text():
    stop = {"title": "Fushimi Inari", "info": [TEXT]}
    assert one({"type": "timeline", "groups": [{"label": "Day 1", "items": [stop]}]}) == []
    assert one({"type": "callout", "text": "x", "info": [TEXT]}) == []  # a block's own details (13 Dec 2026, parity)
    assert one({"type": "text", "text": "x", "info": [TEXT]}) == [
        "0.info: a text takes no details of its own; put them on a block or an item in it"]
    row = {"type": "row", "children": [TEXT, TEXT], "info": [TEXT]}
    assert one(row) == ["0.info: a row takes no details of its own; put them on a block or an item in it"]


@pytest.mark.parametrize("block", [
    {"type": "upnext", "items": [{"date": "2026-12-19", "title": "Kempty Falls", "info": [TEXT]}]},
    {"type": "calendar", "date": "2026-12-19", "events": [{"title": "Walk", "start": "07:00", "info": [TEXT]}]},
    {"type": "checklist", "items": [{"text": "Jacket", "info": [TEXT]}]},
    {"type": "tasks", "items": [{"title": "Book cab", "info": [TEXT]}]},
    {"type": "images", "images": [{"url": "https://x.example/a.jpg", "info": [TEXT]}]},
])
def test_the_new_item_kinds_carry_details(block):
    assert one(block) == []
    inner = json.loads(json.dumps(block))
    first_list = next(v for k, v in inner.items() if isinstance(v, list))
    first_list[0]["info"] = [{"type": "checklist", "items": ["x"]}]
    assert "can't go in details" in one(inner)[0]


def test_a_charts_points_carry_details_by_their_own_labels():
    chart = {"type": "chart", "kind": "line", "x": ["Day 1", "Day 2"], "series": [{"data": [4000, 5200]}],
             "point_info": {"Day 1": [{"type": "text", "text": "Taxi ₹2,500"}]}}
    assert one(chart) == []
    chart["point_info"] = {"Day 9": [TEXT], "Day 2": "Taxi"}
    assert one(chart) == ['0.point_info.Day 9: no such x label; use one of "Day 1", "Day 2"',
                          '0.point_info.Day 2: not a list of blocks; write [{"type": "text", "text": "..."}, ...]']
    assert one({"type": "table", "columns": ["A"], "rows": [["1"]], "point_info": {"A": [TEXT]}}) == [
        "0.point_info: only a chart takes point_info"]


def test_details_on_at_most_twenty_four_items_a_board():
    lists = [{"type": "list", "items": [{"title": f"R{n}", "info": [TEXT]} for n in range(12)]} for _ in range(2)]
    assert check_board(lists) == []
    lists.append({"type": "callout", "text": "x", "info": [TEXT]})
    assert check_board(lists) == ["blocks: details on 25 items; at most 24 on a board, only where a tap helps"]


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


def test_the_mussoorie_board_passes():
    """The board the web app's parity tests draw whole (web/src/blocks/testdata/mussoorie-board.json)."""
    reply = json.loads((REPO / "web" / "src" / "blocks" / "testdata" / "mussoorie-board.json").read_text())["reply"]
    [body] = re.findall(r"```odie-blocks\n(.*?)\n```", reply, re.S)
    assert check_board(json.loads(body)) == []


@pytest.mark.parametrize("block, problem", [
    ({"type": "upnext", "items": [{"date": "19 Dec", "title": "Falls"}]}, "0.items.0.date: a real day as YYYY-MM-DD"),
    ({"type": "upnext", "items": [{"date": "2026-12-19", "title": "x"}] * 13}, "0.items: 13 items; 1-12"),
    ({"type": "calendar", "date": "Saturday", "events": []}, "0.date: the day as YYYY-MM-DD"),
    ({"type": "calendar", "date": "2026-12-19", "events": [{"title": "Walk", "start": "morning"}]},
     '0.events.0.start: a time, "09:30"'),
    ({"type": "calendar", "date": "2026-12-19", "events": [{"title": "e", "start": "07:00"}] * 13},
     "0.events: 13 events; 0-12"),
    ({"type": "calendar_add", "title": "Keynote", "start": "2027-02-30"},
     "0.start: a real day YYYY-MM-DD, or day and time YYYY-MM-DDTHH:MM"),
    ({"type": "calendar_add", "title": "Keynote", "start": "2027-03-12T10:00", "end": "2027-03-12T09:00"},
     "0.end: the end comes before the start"),
    ({"type": "weather", "temp": "17°", "place": "Mussoorie"}, "0.temp: a number, in degrees"),
    ({"type": "person", "name": "Ada", "image": "http://x.example/a.jpg"}, "0.image: an https link, or leave it out"),
    ({"type": "quote", "text": "Lovely view"}, '0: a quote needs "source": the site or person it came from'),
    ({"type": "quote", "text": "Lovely", "source": "Maps", "rating": 9}, "0.rating: a number from 0 to 5, or leave it out"),
    ({"type": "suggestions", "items": [{"reason": "x"}]}, '0.items.0: a suggestion needs "text"'),
    ({"type": "tasks", "items": [{"title": "Book cab", "status": "started"}]},
     "0.items.0.status: one of todo | doing | blocked | done"),
    ({"type": "result", "title": "Reply"}, '0: a result needs "body"'),
    ({"type": "list", "items": [{"title": "Hotel", "bar": -2}]}, "0.items.0.bar: a number of 0 or more, drawn as a small bar"),
    ({"type": "list", "max": 0, "items": [{"title": "Hotel", "bar": 2}]}, "0.max: a number above 0: what a full bar means"),
    ({"type": "table", "columns": [str(n) for n in range(11)], "rows": [[str(n) for n in range(11)]]},
     "0.columns: 11 columns; at most 10"),
    ({"type": "images", "images": ["https://x.example/a.jpg"] * 13}, "0.images: 13 photos; 1-12"),
])
def test_the_kinds_brought_for_parity_have_what_they_need(block, problem):
    assert problem in one(block)


def test_the_kinds_brought_for_parity_take_the_names_the_reader_takes():
    assert one({"type": "upnext", "events": [{"date": "2026-12-19", "name": "Falls"}]}) == []
    assert one({"type": "calendar", "day": "2026-12-19", "items": [{"name": "Run", "time": "2026-12-19T07:30:00"}]}) == []
    assert one({"type": "weather", "temp": 17.4, "city": "Mussoorie"}) == []
    assert one({"type": "table", "columns": [str(n) for n in range(10)], "rows": [[str(n) for n in range(10)]]}) == []


def test_every_board_in_the_sample_chat_passes():
    chat = json.loads((REPO / "evals" / "sample" / "sample-chat.json").read_text())
    boards = [json.loads(m) for t in chat["turns"] for m in re.findall(r"```odie-blocks\n(.*?)\n```", t["reply"], re.S)]
    assert len(boards) >= 8
    for board in boards:
        assert check_board(board) == []
