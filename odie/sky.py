"""The sky over Pulse (GET /api/sky): today's sunrise and sunset at the saved location, the temperature now and the
sky in plain words, for the web app's quiet tint and sun line. It asks Open-Meteo the way the morning hello does
(odie.morning.weather: the same URL, the point rounded to 2 decimals, the same timeout), and keeps each answer for 30
minutes per rounded point. The coordinates go only to Open-Meteo: never into a log line or the reply."""
from __future__ import annotations

import logging
import time

import httpx

from odie import location
from odie.morning import weather

log = logging.getLogger("odie.sky")
KEEP_SECONDS = 30 * 60
UNKNOWN: dict = {"known": False}
# WMO weather code bands, inclusive: (first code, last code, the kind the web app picks its icon and grey from).
KIND_BANDS = [
    (0, 2, "clear"),
    (3, 3, "cloud"),
    (45, 48, "fog"),
    (51, 67, "rain"),
    (71, 77, "snow"),
    (80, 82, "rain"),
    (85, 86, "snow"),
    (95, 99, "storm"),
]
# What was last answered for each rounded point: (lat, lon) -> (time.monotonic() when asked, the answer).
_kept: dict[tuple[float, float], tuple[float, dict]] = {}


def sky_kind(code: int) -> str:
    """The short word for a WMO weather code: the first band that holds it, else "clear" (a code no band names, so no
    grey). 0 -> "clear"; 2 -> "clear"; 3 -> "cloud"; 63 -> "rain"; 81 -> "rain"; 75 -> "snow"; 96 -> "storm";
    10 -> "clear"."""
    for first, last, kind in KIND_BANDS:
        if first <= code <= last:
            return kind
    return "clear"


def wall_clock(iso: str) -> str:
    """The "HH:MM" of one of Open-Meteo's local times (timezone=auto gives the place's own clock, with no offset).
    "2026-12-13T06:42" -> "06:42"; "2026-12-13T18:05" -> "18:05"."""
    return iso.split("T", 1)[1][:5]


def sky_params(lat: float, lon: float) -> dict:
    """The morning hello's query (weather.forecast_params: the point rounded to 2 decimals, the place's own timezone,
    one day) with what the sky needs as well: whether it is day now, and today's sunrise and sunset."""
    params = weather.forecast_params(lat, lon)
    params["current"] = "temperature_2m,weather_code,is_day"
    params["daily"] = "sunrise,sunset,weather_code"
    return params


def answer_from(body: dict) -> dict:
    """Open-Meteo's answer as the reply: {"known", "sunrise", "sunset", "temp", "words", "kind", "day"}. Raises
    KeyError, IndexError or TypeError on a body missing a part (the caller answers {"known": False}).
    {"current": {"temperature_2m": 23.6, "weather_code": 0, "is_day": 1}, "daily": {"sunrise": ["2026-12-13T06:42"],
    "sunset": ["2026-12-13T18:05"]}} -> {"known": True, "sunrise": "06:42", "sunset": "18:05", "temp": 24,
    "words": "Clear", "kind": "clear", "day": True}"""
    current = body["current"]
    daily = body["daily"]
    code = weather.sky_code(body)
    words = ""
    kind = "clear"
    if code is not None:
        words = weather.weather_words(code)
        kind = sky_kind(code)
    return {
        "known": True,
        "sunrise": wall_clock(daily["sunrise"][0]),
        "sunset": wall_clock(daily["sunset"][0]),
        "temp": weather.whole_degrees(current["temperature_2m"]),
        "words": words,
        "kind": kind,
        "day": bool(current.get("is_day", 1)),
    }


def is_fresh(asked_at: float, now: float) -> bool:
    """Whether an answer kept from `asked_at` may still be given at `now` (both time.monotonic()): younger than 30
    minutes. Asked 10 minutes ago -> True; 31 minutes ago -> False."""
    return now - asked_at < KEEP_SECONDS


async def sky_now(store, transport=None) -> dict:
    """The sky at the saved location, or {"known": False} when the location is not switched on, no point is saved
    (nothing is asked of the network), or Open-Meteo can't be reached or read. An answer younger than 30 minutes for
    the same rounded point is given again without asking."""
    setting = location.get(store)
    if not weather.location_is_on(setting):
        return UNKNOWN
    lat = setting.get("lat")
    lon = setting.get("lon")
    if lat is None or lon is None:
        return UNKNOWN
    point = (round(lat, 2), round(lon, 2))
    kept = _kept.get(point)
    if kept and is_fresh(kept[0], time.monotonic()):
        return kept[1]
    try:
        async with httpx.AsyncClient(timeout=weather.FORECAST_TIMEOUT, transport=transport,
                                     headers={"User-Agent": location.USER_AGENT}) as client:
            response = await client.get(weather.FORECAST_URL, params=sky_params(lat, lon))
        if response.status_code != 200:
            log.info("the sky lookup answered %s", response.status_code)
            return UNKNOWN
        answer = answer_from(response.json())
    except (httpx.HTTPError, ValueError, KeyError, TypeError, IndexError, AttributeError) as error:
        # Only the kind of failure: an httpx error's words can carry the request's URL, and with it the point.
        log.info("the sky lookup failed: %s", type(error).__name__)
        return UNKNOWN
    _kept[point] = (time.monotonic(), answer)
    return answer
