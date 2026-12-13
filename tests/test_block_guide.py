"""The menu guide for visual blocks (8 Dec 2026): the system prompt carries a short menu, and block_guide hands the
model the fields and example of the blocks it is about to draw; ODIE_BLOCK_GUIDE=full puts the whole catalogue back in
the prompt and offers no block_guide."""
import re
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

from odie import blocks
from odie.agent.tools.blocks import ASK, NEXT, guide_text, make_block_tools
from odie.blocks import catalog_text, kinds, menu, spec, visuals_prompt

NOW = datetime(2026, 12, 8, 8, 0, tzinfo=ZoneInfo("Asia/Kolkata"))


@pytest.fixture(autouse=True)
def fence_drawing(monkeypatch):
    """These tests are about the guide; the model writes the fence itself here (ODIE_DRAW=fence), as before show_blocks.
    tests/test_show_blocks.py has the same guide with show_blocks."""
    monkeypatch.setattr(blocks, "DRAW", "fence")


@pytest.fixture
def full_guide(monkeypatch):
    monkeypatch.setattr(blocks, "GUIDE", "full")


def test_the_menu_is_the_default_guide(monkeypatch):
    monkeypatch.delenv("ODIE_BLOCK_GUIDE", raising=False)
    assert blocks.guide_from_env() == "menu"
    monkeypatch.setenv("ODIE_BLOCK_GUIDE", " Full ")
    assert blocks.guide_from_env() == "full"
    monkeypatch.setenv("ODIE_BLOCK_GUIDE", "tiny")
    assert blocks.guide_from_env() == "menu"


def test_the_menu_names_every_kind_in_the_catalogue():
    text = menu()
    for kind in kinds():
        assert re.search(rf"(^- |[ (]){kind}[:,.]", text, re.M), kind


def test_the_menu_keeps_the_rules_that_matter():
    text = menu()
    assert text.startswith(blocks.VISUALS_HEADING + "\n")
    assert "block_guide" in text and "```odie-blocks" in text
    assert "```odie-images" in text and "```odie-svg" in text and "```mermaid" in text
    assert "only https image URLs a tool returned" in text and "real facts" in text
    assert ":badge[" in text and ":icon[plane]" in text and "Icon names: mail," in text
    assert "one level deep" in text
    assert text.count("\n- ") >= 3  # the three judgment lines and the menu itself
    assert "### " not in text and "Example:" not in text  # no fields or examples: block_guide has them


def test_the_menu_stays_within_its_token_budget():
    """About 4 characters a token. The full catalogue was about 4,050; the menu aims at about 1,000-1,200 at most. About
    830 on 8 Dec 2026; about 945 on 13 Dec 2026, with details (info), tabs, columns and 13 more chart kinds named; about
    1,095 later on 13 Dec 2026, with upnext, calendar, weather, person, quote, calendar_add, tasks, result and
    suggestions named and the details line extended."""
    assert len(visuals_prompt()) / 4 <= 1200
    assert visuals_prompt() == menu()


def test_the_full_guide_puts_the_catalogue_back_in_the_prompt(full_guide):
    from odie.agent.prompt import Who, build_static_prompt
    prompt = build_static_prompt(NOW, None, "", who=Who())
    assert catalog_text() in prompt and "block_guide" not in prompt
    assert prompt.index(catalog_text()) < prompt.index("Today is")
    assert len(visuals_prompt()) / 4 <= 6700  # see test_blocks_catalog.py


def test_the_menu_is_in_the_system_prompt_and_the_same_every_time():
    """The menu is static text, so the system prompt stays byte-identical for the prompt cache."""
    from odie.agent.prompt import Who, build_static_prompt
    first = build_static_prompt(NOW, None, "", who=Who())
    assert menu() in first and catalog_text() not in first
    assert first.index(menu()) < first.index("Today is")
    assert build_static_prompt(NOW, None, "", who=Who()) == first


def test_spec_of_a_block():
    text = spec("callout")
    assert text.startswith('callout: write {"type": "callout", ...} in the ```odie-blocks list.')
    assert "Use when: A safety or money warning" in text and "Fields: tone: info | tip | warn" in text
    assert '\nExample: {"type": "callout"' in text


def test_spec_of_images_and_svg_says_their_own_fence():
    images = spec("images")
    assert images.startswith("images: in its own ```odie-images fence, not in the ```odie-blocks list.")
    assert "Example:\n```odie-images\n{" in images and images.endswith("\n```")
    svg = spec("svg")
    assert svg.startswith("svg: in its own ```odie-svg fence")
    assert "Example:\n```odie-svg\n<svg" in svg


def test_spec_of_the_calculator_says_how_its_values_are_shared():
    text = spec("calculator")
    assert "emi(principal, rate_pct, years)" in text  # the helpers
    assert "{round(emi(p, r, n) * n * 12)}" in text  # its input ids in the other blocks' text


def test_spec_of_a_container_says_how_deep_it_goes():
    assert "one level deep" in spec("section") and "one level deep" not in spec("badge")


def test_spec_of_an_unknown_kind_is_none():
    assert spec("rocket") is None and spec("donut") is None  # donut's fields are chart's own


def test_spec_of_details_says_which_items_carry_them_and_how():
    text = spec("info")
    assert text.startswith("info: Details behind a small ⓘ, shown on tap")
    assert "timeline stops, list rows, table rows ({cells, info}), upnext items, calendar events" in text
    assert "1-6 blocks" in text and "No info inside info" in text and "info_title (optional, max 60)" in text
    assert "calendar_add, person, quote, weather" in text and "point_info" in text
    assert "12 items with info in a block, 24 in a reply" in text
    assert 'columns ["", ""]: label and value lines' in text  # the facts table
    assert '"info": [{"type": "images"' in text  # the example puts details on a stop


def test_spec_of_a_chart_kind_with_its_own_fields():
    text = spec("gauge")
    assert text.startswith('gauge: a chart kind: write {"type": "chart", "kind": "gauge", ...} in the ```odie-blocks list.')
    assert "target: a goal mark" in text and '\nExample: {"type": "chart", "kind": "gauge"' in text
    assert spec("line") is None  # the first eight kinds are chart's own


def test_every_chart_kind_with_its_own_fields_is_a_chart_kind():
    from odie.blocks import CHART_KINDS, load_catalog
    own = [k["kind"] for k in load_catalog()["chart_kinds"]]
    assert set(own) == CHART_KINDS - {"line", "bar", "area", "stacked", "hbar", "combo", "pie", "donut"}
    for k in load_catalog()["chart_kinds"]:
        assert k["example"]["type"] == "chart" and k["example"]["kind"] == k["kind"]


def test_the_menu_names_details_tabs_columns_and_every_chart_kind():
    from odie.blocks import CHART_KINDS
    text = menu()
    assert "may carry info: up to 6 small blocks shown on tap" in text and 'block_guide(["info"])' in text
    assert "tabs: 2-6 labelled views, top level only" in text and "columns: 2-3 big blocks side by side" in text
    for kind in CHART_KINDS:
        assert re.search(rf"[ (]{kind}[,;).]", text), kind


def test_block_guide_gives_each_block_asked_in_order_then_the_next_step():
    text = guide_text(["timeline", "callout"])
    assert text.index("timeline: write") < text.index("callout: write")
    assert "Icon names (only these): mail," in text  # a timeline stop takes an icon
    assert text.endswith(NEXT)
    assert NEXT.startswith("Now write them in your reply as one JSON list in an ```odie-blocks fence")
    assert len(text) / 4 <= 450


def test_block_guide_gives_a_block_once():
    text = guide_text(["table", "Table ", "table"])
    assert text.count("table: write") == 1
    assert "Icon names" not in text  # a table takes no icon


def test_block_guide_names_an_unknown_block():
    text = guide_text(["rocket", "callout"])
    assert 'No block named "rocket". Pick names from the menu in your instructions.' in text
    assert "callout: write" in text and text.endswith(NEXT)


def test_block_guide_turns_a_chart_kind_into_a_chart():
    text = guide_text(["donut", "chart"])
    assert '{"type": "chart", "kind": "donut", ...}' in text
    assert text.count("chart: write") == 1  # the chart's spec once, though asked for twice


def test_block_guide_with_no_names_asks_for_them():
    assert guide_text([]) == ASK and guide_text(None) == ASK
    assert "menu" in ASK
    assert guide_text("timeline").startswith("timeline: write")  # a lone name, not in a list


async def test_the_tool_itself_runs_and_never_asks():
    [tool] = make_block_tools()
    assert tool.name == "block_guide"
    assert getattr(tool, "_require_confirmation", False) is False
    out = await tool.run_async(args={"blocks": ["checklist"]}, tool_context=None)
    assert out.startswith("checklist: write")
    declared = tool._get_declaration().model_dump(exclude_none=True, mode="json")
    assert declared["parameters_json_schema"]["properties"]["blocks"]["type"] == "array"


def _agent_tool_names(tmp_path) -> set[str]:
    from odie.agent.agent import build_agent
    from odie.store.db import Store
    store = Store(tmp_path / "a.db")
    store.init_schema()
    return {t.name for t in build_agent(store).tools if hasattr(t, "name")}


def test_the_chat_agent_has_block_guide_in_the_menu_guide(isolated_settings, tmp_path):
    assert "block_guide" in _agent_tool_names(tmp_path)


def test_the_full_guide_offers_no_block_guide(isolated_settings, tmp_path, full_guide):
    assert "block_guide" not in _agent_tool_names(tmp_path)


def test_the_nudge_and_the_promise_follow_the_guide(monkeypatch):
    from odie.agent import visual_nudge
    from odie.app import runner
    assert "block_guide" in visual_nudge.nudge_line() and "block_guide" in runner.promise_text()
    monkeypatch.setattr(blocks, "GUIDE", "full")
    assert visual_nudge.nudge_line() == visual_nudge.NUDGE_FULL and "block_guide" not in visual_nudge.NUDGE_FULL
    assert runner.promise_text() == runner.PROMISE_TEXT_FULL and "block_guide" not in runner.PROMISE_TEXT_FULL


def test_block_guide_serves_the_kinds_brought_from_hermes_genui():
    """upnext, calendar, weather, calendar_add, person, quote, suggestions, tasks and result (13 Dec 2026): each named in
    the menu, each with its fields and an example from block_guide."""
    text = menu()
    for kind in ["upnext", "calendar", "weather", "calendar_add", "person", "quote", "suggestions", "tasks", "result"]:
        assert re.search(rf"[ -]{kind}:", text), kind
        entry = spec(kind)
        assert entry is not None and f'"type": "{kind}"' in entry, kind
