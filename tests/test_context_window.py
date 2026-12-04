import httpx

from odie.models import (HISTORY_LIMIT_UNKNOWN, Provider, Selection, clear_context, context_problem,
                         context_setting, context_window, history_limit_for, set_context)
from odie.store.db import Store


def _sel(pid: str, model: str, base: str) -> Selection:
    return Selection(Provider(pid, pid, base, None, True), model, "chat")


async def test_lm_studio_reports_the_loaded_context():
    def handler(req: httpx.Request) -> httpx.Response:
        assert req.url.path == "/api/v0/models/qwen3.8-27b-splash"
        return httpx.Response(200, json={"id": "qwen3.8-27b-splash", "max_context_length": 262144, "loaded_context_length": 75000})
    sel = _sel("lmstudio", "qwen3.8-27b-splash", "http://127.0.0.1:1234/v1")
    assert await context_window(sel, transport=httpx.MockTransport(handler)) == 75000


async def test_ollama_reports_the_model_context():
    def handler(req: httpx.Request) -> httpx.Response:
        assert req.url.path == "/api/show"
        return httpx.Response(200, json={"model_info": {"glm_dsa_moe.context_length": 1048576, "general.architecture": "glm"}})
    sel = _sel("ollama", "glm-5.3:cloud", "http://localhost:11434/v1")
    assert await context_window(sel, transport=httpx.MockTransport(handler)) == 1048576


async def test_unknown_or_unreachable_gives_none():
    boom = httpx.MockTransport(lambda req: httpx.Response(500))
    assert await context_window(_sel("lmstudio", "m", "http://127.0.0.1:1234/v1"), transport=boom) is None
    assert await context_window(_sel("custom1", "m", "https://example.org/v1"), transport=boom) is None


def test_the_history_limit_is_four_fifths_capped_at_300k():
    assert history_limit_for(75000) == 60000
    assert history_limit_for(1048576) == 300_000
    assert history_limit_for(None) == 50_000
    assert history_limit_for(4096) == 3276  # a small window must be followed, or the chat overflows before the cut


async def test_a_context_the_user_set_wins_over_what_the_provider_says(tmp_path):
    # the user typed 131072 for their server in Settings -> Providers; the server says 8192 and would be believed
    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"model_info": {"m.context_length": 8192}})
    store = Store(tmp_path / "ctx.db")
    store.init_schema()
    set_context(store, "lmstudio", 131072)
    sel = _sel("lmstudio", "m", "http://127.0.0.1:1234/v1")
    assert await context_window(sel, transport=httpx.MockTransport(handler), store=store) == 131072
    assert history_limit_for(await context_window(sel, transport=httpx.MockTransport(handler), store=store)) == 104857


async def test_nothing_set_still_asks_the_provider(tmp_path):
    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"model_info": {"m.context_length": 8192}})
    store = Store(tmp_path / "ctx.db")
    store.init_schema()
    sel = _sel("ollama", "m", "http://127.0.0.1:11434/v1")
    assert await context_window(sel, transport=httpx.MockTransport(handler), store=store) == 8192


async def test_a_set_context_is_used_even_when_the_provider_cannot_be_reached(tmp_path):
    boom = httpx.MockTransport(lambda req: httpx.Response(500))
    store = Store(tmp_path / "ctx.db")
    store.init_schema()
    set_context(store, "custom1", 65536)
    sel = _sel("custom1", "m", "https://example.org/v1")
    assert await context_window(sel, transport=boom, store=store) == 65536


def test_setting_and_clearing_a_providers_context(tmp_path):
    store = Store(tmp_path / "ctx.db")
    store.init_schema()
    assert context_setting(store) == {}
    set_context(store, "my-server", 131072)
    assert context_setting(store) == {"my-server": 131072}
    set_context(store, "other", 32768)
    assert context_setting(store) == {"my-server": 131072, "other": 32768}
    clear_context(store, "my-server")
    assert context_setting(store) == {"other": 32768}
    clear_context(store, "my-server")  # clearing what isn't set does nothing, and doesn't write
    assert context_setting(store) == {"other": 32768}


def test_what_counts_as_a_context_window():
    assert context_problem(131072) is None
    assert context_problem(1024) is None
    assert context_problem(512) == "A context window is a number of tokens, at least 1,024."
    assert context_problem(99_000_000) == "That's more context than any model has; check the number."
    assert HISTORY_LIMIT_UNKNOWN == 50_000  # the guess a chat gets before anything is set or said
