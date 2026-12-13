"""Pulse's sky (odie.sky, GET /api/sky): sunrise, sunset, the temperature and the sky in words at the saved location,
from Open-Meteo, kept 30 minutes per rounded point. Coordinates are made up; nothing reaches the network."""
import logging
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from odie import location, sky
from odie.app.main import create_app
from odie.store.db import Store

TZ = timezone(timedelta(hours=5, minutes=30))
NOW = datetime(2026, 12, 13, 7, 30, tzinfo=TZ)
OPEN_METEO_SHAPE = {
    "current": {"time": "2026-12-13T07:30", "temperature_2m": 23.6, "weather_code": 0, "is_day": 1},
    "daily": {"sunrise": ["2026-12-13T06:42"], "sunset": ["2026-12-13T18:05"], "weather_code": [1]},
}
KNOWN = {"known": True, "sunrise": "06:42", "sunset": "18:05", "temp": 24, "words": "Clear", "kind": "clear", "day": True}


@pytest.fixture(autouse=True)
def nothing_kept():
    sky._kept.clear()
    yield
    sky._kept.clear()


def saved_store(tmp_path, lat=12.3456, lon=78.9012):
    s = Store(tmp_path / "a.db")
    s.init_schema()
    location.record(s, lat, lon, "Harbour Town, Eastmarch", NOW)
    return s


def counting(body, status=200):
    """A mock Open-Meteo that answers `body` and counts the requests: (transport, the list of requests)."""
    seen = []

    def answer(request):
        seen.append(request)
        return httpx.Response(status, json=body)
    return httpx.MockTransport(answer), seen


async def test_the_sky_reads_open_meteo(isolated_settings, tmp_path):
    s = saved_store(tmp_path)
    transport, seen = counting(OPEN_METEO_SHAPE)
    assert await sky.sky_now(s, transport) == KNOWN
    request = seen[0]
    assert request.url.host == "api.open-meteo.com" and request.url.path == "/v1/forecast"
    assert request.url.params["latitude"] == "12.35"  # rounded to 2 decimals, as the morning hello sends it
    assert request.url.params["longitude"] == "78.9"
    assert request.url.params["current"] == "temperature_2m,weather_code,is_day"
    assert request.url.params["daily"] == "sunrise,sunset,weather_code"
    assert request.url.params["timezone"] == "auto" and request.url.params["forecast_days"] == "1"
    assert request.headers["user-agent"] == location.USER_AGENT


async def test_night_rain_is_rain_and_not_day(isolated_settings, tmp_path):
    s = saved_store(tmp_path)
    body = {**OPEN_METEO_SHAPE, "current": {"temperature_2m": 18.2, "weather_code": 63, "is_day": 0}}
    transport, _ = counting(body)
    got = await sky.sky_now(s, transport)
    assert got["words"] == "Rain" and got["kind"] == "rain" and got["temp"] == 18 and got["day"] is False


async def test_an_answer_is_kept_for_30_minutes_per_rounded_point(isolated_settings, tmp_path, monkeypatch):
    s = saved_store(tmp_path)
    transport, seen = counting(OPEN_METEO_SHAPE)
    clock = {"now": 1000.0}
    monkeypatch.setattr(sky.time, "monotonic", lambda: clock["now"])
    await sky.sky_now(s, transport)
    clock["now"] += 29 * 60
    assert await sky.sky_now(s, transport) == KNOWN
    assert len(seen) == 1  # kept: Open-Meteo was asked once
    location.record(s, 12.3451, 78.9049, "Harbour Town, Eastmarch", NOW)  # a few metres away: the same rounded point
    await sky.sky_now(s, transport)
    assert len(seen) == 1
    clock["now"] += 2 * 60  # 31 minutes since it asked
    await sky.sky_now(s, transport)
    assert len(seen) == 2
    location.record(s, 13.5, 79.5, "Northvale, Westshire", NOW)  # somewhere else: asked again at once
    await sky.sky_now(s, transport)
    assert len(seen) == 3


async def test_no_location_is_not_known_and_sends_nothing(isolated_settings, tmp_path):
    def never(request):
        raise AssertionError("no network without a location switched on and a point")

    s = Store(tmp_path / "a.db")
    s.init_schema()
    assert await sky.sky_now(s, httpx.MockTransport(never)) == {"known": False}
    coordinates = {"place": "Harbour Town", "lat": 12.3456, "lon": 78.9012}
    s.set_setting(location.KEY, {**coordinates, "on": False})
    assert await sky.sky_now(s, httpx.MockTransport(never)) == {"known": False}
    s.set_setting(location.KEY, {**coordinates, "on": True, "lat": None})
    assert await sky.sky_now(s, httpx.MockTransport(never)) == {"known": False}


async def test_a_failed_lookup_is_not_known_and_logs_no_point(isolated_settings, tmp_path, caplog):
    s = saved_store(tmp_path)

    def timeout(request):
        raise httpx.ConnectTimeout(f"too slow for {request.url}")

    caplog.set_level(logging.INFO, logger="odie.sky")
    transport, _ = counting({}, status=500)
    assert await sky.sky_now(s, transport) == {"known": False}
    assert await sky.sky_now(s, httpx.MockTransport(timeout)) == {"known": False}
    odd = {"current": {"temperature_2m": 20}, "daily": {"sunrise": [], "sunset": []}}
    transport, _ = counting(odd)
    assert await sky.sky_now(s, transport) == {"known": False}
    assert caplog.records  # each failure was noted
    assert "12.3" not in caplog.text and "78.9" not in caplog.text


def test_sky_kind():
    assert sky.sky_kind(0) == "clear" and sky.sky_kind(2) == "clear"
    assert sky.sky_kind(3) == "cloud"
    assert sky.sky_kind(45) == "fog"
    assert sky.sky_kind(53) == "rain" and sky.sky_kind(63) == "rain" and sky.sky_kind(81) == "rain"
    assert sky.sky_kind(73) == "snow" and sky.sky_kind(86) == "snow"
    assert sky.sky_kind(95) == "storm"
    assert sky.sky_kind(10) == "clear"


def test_wall_clock():
    assert sky.wall_clock("2026-12-13T06:42") == "06:42"
    assert sky.wall_clock("2026-12-13T18:05") == "18:05"


async def test_the_route_answers_without_coordinates(isolated_settings, tmp_path, monkeypatch):
    s = saved_store(tmp_path)
    transport, _ = counting(OPEN_METEO_SHAPE)
    real_client = httpx.AsyncClient

    def mocked_client(**kwargs):
        return real_client(**{**kwargs, "transport": transport})  # the route's own client reaches the mock
    monkeypatch.setattr(sky.httpx, "AsyncClient", mocked_client)

    class QuietRunner:
        async def close(self):
            pass

        def invalidate_prompt(self):
            pass

    app = create_app(runner=QuietRunner(), store=s)
    async with (real_client(transport=httpx.ASGITransport(app=app), base_url="http://t") as client,
                app.router.lifespan_context(app)):
        reply = await client.get("/api/sky")
    assert reply.status_code == 200
    assert reply.json() == KNOWN
    assert "12.3" not in reply.text and "78.9" not in reply.text
