"""Libra (libra-tts on the voice server), and the voice markup the chat model writes when a model with styles reads
replies aloud. Every call to the voice server goes through httpx.MockTransport; no test reaches a real one."""
import json

import httpx
import pytest

from odie import capabilities, voice, voice_libra
from odie.agent import prompt
from odie.cli_chat import Turn, show_event
from odie.store.db import Store


def _store(tmp_path, **settings):
    s = Store(tmp_path / "a.db")
    s.init_schema()
    if settings:
        s.set_setting("voice", settings)
    return s


def libra(seen: list | None = None, status: int = 200, body: bytes = b"RIFFwav"):
    """A fake Libra server: notes each speech request's JSON, answers with `body` (or an OpenAI-style 400)."""
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/health":
            return httpx.Response(200, json={"ok": True})
        if seen is not None:
            seen.append({"url": str(request.url), **json.loads(request.content)})
        if status == 400:
            return httpx.Response(400, json={"error": {"message": "unknown voice 'zoe'; one of nina, sofia"}})
        return httpx.Response(status, content=body)
    return httpx.MockTransport(handler)


# ── the markup ──

def test_people_never_see_the_markup():
    assert voice_libra.hidden("<tone:wry>You paid twice? <laugh> No harm.") == "You paid twice? No harm."
    assert voice_libra.hidden("Oh <laugh>, fine.") == "Oh, fine."
    assert voice_libra.hidden("<TONE:Calm>Breathe <Sigh>.") == "Breathe."


def test_other_angle_brackets_stay():
    text = "a <b>bold</b> move, x < 5 and <tone:grumpy> stays"
    assert voice_libra.hidden(text) == text


def test_libra_hears_the_tags_but_not_the_tone():
    assert voice_libra.for_libra("<tone:wry>You paid twice? <Laugh> No harm.") == "You paid twice? <laugh> No harm."


def test_the_tone_a_reply_asks_for():
    assert voice_libra.tone_of("<tone:wry>You paid twice?") == "wry"
    assert voice_libra.tone_of("<TONE:Calm>Breathe.") == "calm"
    assert voice_libra.tone_of("Plain answer.") is None
    assert voice_libra.tone_of("<tone:grumpy>Hi") is None


def test_which_tone_libra_speaks_in():
    calm = {"server_style": "calm"}
    assert voice_libra.tone_to_use("wry", "<tone:sad>x", calm) == "wry"  # the Mac passes the reply's tone
    assert voice_libra.tone_to_use(None, "<tone:sad>x", calm) == "sad"
    assert voice_libra.tone_to_use(None, "x", calm) == "calm"
    assert voice_libra.tone_to_use("grumpy", "x", {}) is None


def test_the_read_aloud_cleaner_keeps_markers_whole():
    from odie.app.routes import _speakable
    assert _speakable("**Hi** <laugh> `x`, <long pause> <throat-clearing> ok") == "Hi <laugh> x, <long pause> <throat-clearing> ok"
    assert _speakable("<tone:wry>> quoted _under_") == "<tone:wry> quoted under"


def test_streamed_words_hide_a_marker_split_across_pieces():
    hider = voice_libra.StreamHider()
    assert hider.feed("<to") == ""
    assert hider.feed("ne:wry>Hi <la") == "Hi"
    assert hider.feed("ugh> ok") == " ok"
    assert hider.feed(" x < 5 ") == " x < 5"
    assert hider.flush() == " "


def test_the_terminal_prints_no_markup():
    import io
    out, err = io.StringIO(), io.StringIO()
    turn = Turn()
    for piece in ["<tone:", "cheerful>Paid", "! <chu", "ckle> Done."]:
        show_event({"type": "token", "text": piece}, turn, out, err)
    show_event({"type": "text", "text": "<tone:cheerful>Paid! <chuckle> Done."}, turn, out, err)
    assert out.getvalue() == "Paid! Done.\n"


def test_a_notification_never_carries_the_markup(tmp_path, monkeypatch):
    from odie.push import send
    s = _store(tmp_path)
    s.add_subscription("https://push.example/1", "key", "auth", None)
    sent = []
    monkeypatch.setattr(send, "webpush", lambda subscription_info, data, **_: sent.append(json.loads(data)))
    monkeypatch.setattr(send, "load_or_create_vapid", lambda path: {"subject": "mailto:x@example.com", "private": "k"})
    monkeypatch.setattr(send, "_private_key_file", lambda vapid: "key.pem")
    send.send_to_all(s, "Odie", "<tone:warm>All done. <sigh> Finally.")
    assert sent[0]["body"] == "All done. Finally."


# ── settings ──

def test_libra_is_an_engine_but_never_the_default(tmp_path):
    s = _store(tmp_path)
    assert "libra-tts" in voice.ENGINES and "libra-tts" not in voice.disabled()
    assert voice.get_tts(s)[0] != "libra-tts"
    assert voice.set_tts(s, "libra-tts") == ("libra-tts", "nina")
    assert voice.set_tts(s, "libra-tts", "omar") == ("libra-tts", "omar")
    assert voice.set_tts(s, "libra-tts", "nobody") == ("libra-tts", "omar")


def test_the_model_is_told_about_the_markup_only_while_libra_reads(tmp_path):
    s = _store(tmp_path)
    assert "libra_voice" not in capabilities.detect((), s)
    voice.set_tts(s, "libra-tts")
    caps = capabilities.detect((), s)
    assert "libra_voice" in caps
    rules = [r.id for r in prompt.placed(prompt.RULES, [], caps)]
    assert "libra-voice" in rules
    assert "<tone:NAME>" in prompt.LIBRA_RULE and "<laugh>" in prompt.LIBRA_RULE
    assert "libra-voice" not in [r.id for r in prompt.placed(prompt.RULES, [], frozenset())]


def test_podcast_hosts_with_libra():
    libra_voices = voice.engine_voices("libra-tts")
    assert [v["id"] for v in voice.server_hosts(libra_voices, "sofia")] == ["sofia", "omar"]
    assert [v["id"] for v in voice.server_hosts(libra_voices, "jon")] == ["nina", "jon"]
    assert [v["id"] for v in voice.server_hosts(libra_voices, "gone")] == ["nina", "omar"]


# ── speaking ──

async def test_libra_gets_the_tone_as_style_and_keeps_the_tags(tmp_path):
    s = _store(tmp_path, engine="libra", libra_voice="bob", libra_url="http://studio.local:12000", libra_speed="normal")
    seen = []
    audio = await voice.server_tts(s, "<tone:wry>You paid twice? <laugh> No harm.", "libra-tts", "bob", transport=libra(seen))
    assert audio == b"RIFFwav"
    assert seen == [{"url": "http://studio.local:12000/v1/audio/speech", "model": "libra-tts",
                     "input": "You paid twice? <laugh> No harm.", "voice": "bob", "response_format": "wav",
                     "trim": True, "style": "wry"}]


async def test_a_sentence_sent_alone_carries_its_replys_tone(tmp_path):
    s = _store(tmp_path, engine="libra", libra_style="calm")
    seen = []
    await voice.server_tts(s, "Then it rang. <gasp>", "libra-tts", "nina", tone="frightened", transport=libra(seen))
    assert seen[0]["style"] == "frightened"
    await voice.server_tts(s, "No tone here.", "libra-tts", "nina", transport=libra(seen))
    assert seen[1]["style"] == "calm"


async def test_no_tone_anywhere_sends_no_style(tmp_path):
    s = _store(tmp_path, engine="libra")
    seen = []
    await voice.server_tts(s, "Plain.", "libra-tts", "nina", transport=libra(seen))
    assert "style" not in seen[0]


async def test_a_server_that_isnt_there_says_how_to_start_it(tmp_path):
    s = _store(tmp_path, engine="libra")

    def down(request):
        raise httpx.ConnectError("refused")
    with pytest.raises(voice.VoiceUnavailable, match="voiced start"):
        await voice.server_tts(s, "Hi.", "libra-tts", "nina", transport=httpx.MockTransport(down))


async def test_a_refusal_says_the_servers_words(tmp_path):
    s = _store(tmp_path, engine="libra")
    with pytest.raises(voice.VoiceUnavailable, match="unknown voice 'zoe'"):
        await voice.server_tts(s, "Hi.", "libra-tts", "zoe", transport=libra(status=400))


async def test_read_aloud_falls_back_when_libra_is_off(tmp_path, monkeypatch):
    s = _store(tmp_path, engine="libra")
    heard = []

    async def libra_off(store, text, engine, voice_id, tone=None, transport=None, pace=None):
        raise voice.VoiceUnavailable("The voice server isn't answering.")

    async def phonon(text, voice_id, transport=None):
        heard.append(text)
        return b"wav"
    monkeypatch.setattr(voice, "server_tts", libra_off)
    monkeypatch.setattr(voice, "phonon_tts", phonon)
    monkeypatch.setattr(voice, "phonon_here", lambda: True)
    audio, media = await voice.speak(s, "<tone:wry>Paid twice? <laugh> No harm.")
    assert (audio, media) == (b"wav", "audio/wav")
    assert heard == ["Paid twice? No harm."]  # another voice never hears the markup


async def test_other_engines_never_hear_the_markup(tmp_path):
    s = _store(tmp_path, engine="kokoro")
    seen = []
    await voice.speak_wav(s, "<tone:wry>Paid twice? <laugh> No harm.", transport=libra(seen))
    assert [x["input"] for x in seen] == ["Paid twice? No harm."] and "style" not in seen[0]


# ── how quickly it talks ──

def _a_second_of_tone() -> bytes:
    """One second of a 440 Hz tone as a 24 kHz WAV, as Libra answers."""
    import io
    import math
    import struct
    import wave
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(24000)
        w.writeframes(b"".join(struct.pack("<h", int(8000 * math.sin(2 * math.pi * 440 * i / 24000))) for i in range(24000)))
    return out.getvalue()


def _seconds(wav: bytes) -> float:
    import io
    import wave
    with wave.open(io.BytesIO(wav)) as w:
        return w.getnframes() / w.getframerate()


def test_the_speed_in_settings():
    assert voice_libra.settings_speed({}) == "brisk"
    assert voice_libra.settings_speed({"server_speed": "quick"}) == "quick"
    assert voice_libra.settings_speed({"server_speed": "zoom"}) == "brisk"


async def test_brisk_is_a_tenth_quicker_and_a_readable_wav():
    import shutil
    if shutil.which("ffmpeg") is None:
        pytest.skip("no ffmpeg here")
    wav = _a_second_of_tone()
    quicker = await voice_libra.quicken(wav, "brisk")
    assert _seconds(quicker) == pytest.approx(1 / 1.1, abs=0.02)  # the header's lengths are right: wave reads it
    assert await voice_libra.quicken(wav, "normal") == wav


async def test_a_wav_ffmpeg_cant_read_is_given_back_as_it_was():
    assert await voice_libra.quicken(b"RIFFwav", "quick") == b"RIFFwav"


async def test_read_aloud_plays_at_the_settings_speed(tmp_path):
    import shutil
    if shutil.which("ffmpeg") is None:
        pytest.skip("no ffmpeg here")
    s = _store(tmp_path, engine="libra", libra_speed="quick")
    audio = await voice.server_tts(s, "Okay.", "libra-tts", "nina", transport=libra(body=_a_second_of_tone()))
    assert _seconds(audio) == pytest.approx(1 / 1.2, abs=0.02)


async def test_a_sentence_with_nothing_to_say_never_reaches_libra(tmp_path):
    s = _store(tmp_path, engine="libra")
    seen = []
    with pytest.raises(voice.VoiceUnavailable):
        await voice.server_tts(s, "—", "libra-tts", "nina", transport=libra(seen))
    assert seen == []
    assert voice_libra.has_words("<laugh>")


def test_the_model_is_told_to_sound_like_a_friend(tmp_path):
    rules = " ".join(r.text for r in prompt.RULES if r.id == "libra-voice")
    assert "not narrating" in rules and "warm, cheerful or excited" in rules


# The chat model sometimes writes the marker with Cyrillic lookalike letters ("tonе" with U+0435), seen live 28 Nov:
# the marker then showed in chat and was read aloud. Lookalikes count as the marker.
CYRILLIC_TONE = "<tonе:warm>"


def test_a_marker_in_lookalike_letters_is_hidden():
    assert voice_libra.hidden(f"{CYRILLIC_TONE}Ha, fair point.") == "Ha, fair point."


def test_a_marker_in_lookalike_letters_gives_its_tone():
    assert voice_libra.tone_of(f"{CYRILLIC_TONE}Ha.") == "warm"
    assert voice_libra.tone_of("<tоne:wаrm>Ha.") == "warm"  # Cyrillic о in tone, а in warm


def test_a_marker_in_lookalike_letters_is_not_spoken():
    assert voice_libra.for_libra(f"{CYRILLIC_TONE}Ha <laugh> ok") == "Ha <laugh> ok"


def test_a_streamed_marker_in_lookalike_letters_is_held_and_hidden():
    hider = voice_libra.StreamHider()
    assert hider.feed("<tonе:wa") == ""
    assert hider.feed("rm>Hi there") == "Hi there"


def test_russian_words_are_left_alone():
    assert voice_libra.hidden("Привет <b>мир</b>") == "Привет <b>мир</b>"


def test_a_marker_with_a_colon_or_no_opening_bracket_is_hidden():
    """Seen live 29 Nov, after a chart: ":tone:calm>Verdict: still healthy" showed in chat."""
    assert voice_libra.hidden("```odie-blocks\n[]\n```\n\n:tone:calm>Verdict: fine.") == "```odie-blocks\n[]\n```\n\nVerdict: fine."
    assert voice_libra.hidden("tone:wry>Ha.") == "Ha."
    assert voice_libra.tone_of(":tone:calm>Verdict.") == "calm"


def test_words_that_merely_contain_tone_are_left_alone():
    assert voice_libra.hidden("The baritone:calm> stays") == "The baritone:calm> stays"
    assert voice_libra.hidden("Set the tone: calm and clear.") == "Set the tone: calm and clear."


def test_a_marker_written_with_a_space_after_its_bracket_goes_whole():
    """Seen live 8 Dec in Talk: the model wrote "< tone:warm>", only "tone:warm>" was taken out, and every reply
    began with "<"."""
    reply = "< tone:warm> Understood. < laugh> No more lecturing."
    assert voice_libra.hidden(reply) == "Understood. No more lecturing."
    assert voice_libra.tone_of(reply) == "warm"
    assert voice_libra.for_libra(reply) == "Understood. <laugh> No more lecturing."
    assert voice_libra.hidden("if a < b, tone it down") == "if a < b, tone it down"  # not a marker: left as it is


# ── tone changing inside a reply, pace, and the fuller set of sounds (8 Dec) ──

def test_a_pace_marker_is_hidden_like_the_others():
    assert voice_libra.hidden("<tone:tender><pace:slow><sigh> I'm sorry. <pace:normal>Tea?") == "I'm sorry. Tea?"
    assert voice_libra.hidden("Go! <pace:fast>Now.") == "Go! Now."


def test_a_pace_marker_with_a_slip_is_hidden_too():
    assert voice_libra.hidden("< pace:slow> Easy.") == "Easy."
    assert voice_libra.hidden("<PACE:Fast>Go.") == "Go."
    assert voice_libra.hidden("<pacе:slow>Easy.") == "Easy."  # Cyrillic е
    assert voice_libra.hidden(":pace:slow>Easy.") == "Easy."
    assert voice_libra.pace_of("< pacе:FAST>Go.") == "fast"


def test_words_about_pace_are_left_alone():
    text = "Pace yourself: a <b>bold</b> move, x < 5, <pace:crawl> and the pace: slow part"
    assert voice_libra.hidden(text) == text
    assert voice_libra.hidden("the space:slow> stays") == "the space:slow> stays"


def test_every_sound_is_hidden_and_kept_for_libra():
    for tag in voice_libra.TAGS:
        assert voice_libra.hidden(f"Oh <{tag}> well.") == "Oh well.", tag
        assert voice_libra.for_libra(f"Oh <{tag.upper()}> well.") == f"Oh <{tag}> well.", tag


def test_markers_side_by_side_in_streamed_words_leave_one_space():
    hider = voice_libra.StreamHider()
    shown = [hider.feed(piece) for piece in ["You're lucky. <pace:nor", "mal><tone:excited>Oh, and", " <laugh>, yes."]]
    assert "".join(shown) + hider.flush() == "You're lucky. Oh, and, yes."
    hider = voice_libra.StreamHider()
    shown = [hider.feed(piece) for piece in ["Okay. <pace:slow><to", "ne:sad>Breathe."]]
    assert "".join(shown) + hider.flush() == "Okay. Breathe."


def test_libra_never_hears_a_pace_marker_as_words():
    assert voice_libra.for_libra("<tone:sad><pace:slow><sigh> I'm sorry.") == "<sigh> I'm sorry."


def test_a_streamed_pace_marker_is_held_and_hidden():
    hider = voice_libra.StreamHider()
    assert hider.feed("Okay. <pa") == "Okay."
    assert hider.feed("ce:slow>Breathe") == " Breathe"
    assert voice_libra.could_be_marker("<pace:sl")


def test_the_pace_libra_is_asked_for():
    assert voice_libra.pace_to_use("slow", "") == "slow"
    assert voice_libra.pace_to_use(None, "<pace:fast>Go!") == "fast"
    assert voice_libra.pace_to_use("normal", "<pace:fast>Go!") is None
    assert voice_libra.pace_to_use("crawl", "") is None
    assert voice_libra.pace_to_use(None, "Plain.") is None


def test_a_reply_is_said_in_stretches_each_in_the_tone_in_force():
    reply = "<tone:warm>Ha! <laugh> <tone:sad>But Bruno… <pace:slow>I'm sorry. <pace:normal>Tea?"
    said = [(p.text, p.tone, p.pace) for p in voice_libra.stretches(reply)]
    assert said == [("Ha! <laugh>", "warm", None), ("But Bruno…", "sad", None), ("I'm sorry.", "sad", "slow"),
                    ("Tea?", "sad", None)]


def test_the_first_tone_opens_the_reply_and_plain_text_keeps_the_callers():
    said = [(p.text, p.tone) for p in voice_libra.stretches("Okay. <tone:excited>Wow!")]
    assert said == [("Okay.", "excited"), ("Wow!", "excited")] or said == [("Okay. Wow!", "excited")]
    assert [(p.text, p.tone) for p in voice_libra.stretches("Plain.", tone="calm")] == [("Plain.", "calm")]
    assert voice_libra.stretches("<tone:sad> <pace:slow>") == []


async def test_read_aloud_of_a_whole_reply_changes_tone_where_it_is_written(tmp_path):
    s = _store(tmp_path, engine="libra", server_speed="normal")
    seen = []
    one = _a_second_of_tone()
    audio = await voice.server_tts(s, "<tone:cheerful>Got it! <giggle> <tone:tender><pace:slow>But I'm sorry.",
                                   "libra-tts", "nina", transport=libra(seen, body=one))
    assert [(x["input"], x.get("style"), x.get("pace")) for x in seen] == [
        ("Got it! <giggle>", "cheerful", None), ("But I'm sorry.", "tender", "slow")]
    assert _seconds(audio) == pytest.approx(2 + voice.STRETCH_GAP_MS / 1000, abs=0.01)  # both, one after the other


async def test_a_talk_sentence_carries_the_tone_and_pace_in_force(tmp_path):
    s = _store(tmp_path, engine="libra", server_speed="normal")
    seen = []
    await voice.server_tts(s, "I'm sorry. <sigh>", "libra-tts", "nina", tone="tender", pace="slow", transport=libra(seen))
    assert (seen[0]["style"], seen[0]["pace"], seen[0]["input"]) == ("tender", "slow", "I'm sorry. <sigh>")
    await voice.server_tts(s, "Back to it.", "libra-tts", "nina", tone="warm", pace="normal", transport=libra(seen))
    assert "pace" not in seen[1]


async def test_libra_is_never_sent_a_pace_without_a_style(tmp_path):
    """Libra refuses a pace without a style (400 "pace needs a style"): with no tone anywhere, the pace is dropped."""
    s = _store(tmp_path, engine="libra", server_speed="normal")
    seen = []
    await voice.server_tts(s, "<pace:fast>Quick one.", "libra-tts", "nina", transport=libra(seen))
    assert "style" not in seen[0] and "pace" not in seen[0]


async def test_other_engines_never_hear_any_markup(tmp_path):
    s = _store(tmp_path, engine="kokoro")
    seen = []
    reply = "<tone:warm>Ha! <giggle> <tone:sad><pace:slow>< sigh> I'm sorry. <pacе:normal>Tea?"
    await voice.speak_wav(s, reply, transport=libra(seen))
    assert [x["input"] for x in seen] == ["Ha! I'm sorry. Tea?"]
    assert "style" not in seen[0] and "pace" not in seen[0]


async def test_read_aloud_by_another_voice_never_hears_a_pace(tmp_path, monkeypatch):
    s = _store(tmp_path, engine="libra")
    heard = []

    async def libra_off(store, text, engine, voice_id, tone=None, transport=None, pace=None):
        raise voice.VoiceUnavailable("The voice server isn't answering.")

    async def phonon(text, voice_id, transport=None):
        heard.append(text)
        return b"wav"
    monkeypatch.setattr(voice, "server_tts", libra_off)
    monkeypatch.setattr(voice, "phonon_tts", phonon)
    monkeypatch.setattr(voice, "phonon_here", lambda: True)
    await voice.speak(s, "<tone:wry><pace:fast>Paid twice? <snicker> <pace:normal>No harm.", pace="fast")
    assert heard == ["Paid twice? No harm."]


def test_the_tts_route_takes_a_pace():
    from odie.app.routes import TtsIn
    assert TtsIn(text="Hi.", tone="sad", pace="slow").pace == "slow"
    from odie.app.routes import _speakable
    assert _speakable("**Sorry** <pace:slow> `x`") == "Sorry <pace:slow> x"


def test_a_thread_snippet_never_carries_the_markup():
    from odie.threads import _clean
    assert _clean("<tone:warm>Ha! <giggle> <pace:slow>Okay.") == "Ha! Okay."


def test_a_notification_never_carries_a_pace(tmp_path, monkeypatch):
    from odie.push import send
    s = _store(tmp_path)
    s.add_subscription("https://push.example/1", "key", "auth", None)
    sent = []
    monkeypatch.setattr(send, "webpush", lambda subscription_info, data, **_: sent.append(json.loads(data)))
    monkeypatch.setattr(send, "load_or_create_vapid", lambda path: {"subject": "mailto:x@example.com", "private": "k"})
    monkeypatch.setattr(send, "_private_key_file", lambda vapid: "key.pem")
    send.send_to_all(s, "Odie", "<tone:tender><pace:slow><sigh> All done. <yawn> Night.")
    assert sent[0]["body"] == "All done. Night."


def test_the_terminal_prints_no_pace_or_new_sounds():
    import io
    out, err = io.StringIO(), io.StringIO()
    turn = Turn()
    for piece in ["<tone:tender><pa", "ce:slow><si", "gh> Sorry. <gig", "gle> <tone:wry>Ok."]:
        show_event({"type": "token", "text": piece}, turn, out, err)
    show_event({"type": "text", "text": "<tone:tender><pace:slow><sigh> Sorry. <giggle> <tone:wry>Ok."}, turn, out, err)
    assert out.getvalue() == "Sorry. Ok.\n"


def test_the_model_is_offered_the_sounds_libra_performs():
    assert set(voice_libra.CHAT_TAGS) <= set(voice_libra.TAGS)
    for tag in ["giggle", "cry", "yawn", "laugh", "sigh"]:
        assert f"<{tag}>" in prompt.LIBRA_RULE
    assert "at most three" not in prompt.LIBRA_RULE
    assert "<pace:slow>" in prompt.LIBRA_RULE and "<pace:normal>" in prompt.LIBRA_RULE


def test_the_rules_examples_use_only_real_markers_and_hide_whole():
    """Every <…> in the rule (bar the <tone:NAME> pattern) is a marker Libra knows, so the examples teach nothing that
    would show in chat or be read out."""
    import re
    written = re.findall(r"<[^<>]+>", prompt.LIBRA_RULE.replace("<tone:NAME>", ""))
    assert written
    for marker in written:
        assert voice_libra.hidden(f"a {marker} b") == "a b", marker


def test_the_rule_stays_compact():
    """It is in the system prompt of every request while Libra reads: 783 characters before 8 Dec."""
    assert len(prompt.LIBRA_RULE) < 1300
    assert "{" not in prompt.LIBRA_RULE  # the rules are .format()ed


def _ts_list(source: str, name: str) -> list[str]:
    import re
    found = re.search(rf"export const {name} = \[(.*?)\];", source, re.S)
    assert found, name
    return re.findall(r'"([^"]+)"', found.group(1))


def test_the_web_knows_the_same_markers():
    from pathlib import Path
    source = (Path(__file__).parent.parent / "web" / "src" / "blocks" / "voiceMarkup.ts").read_text()
    assert _ts_list(source, "TONES") == voice_libra.TONES
    assert _ts_list(source, "TAGS") == voice_libra.TAGS
    assert _ts_list(source, "PACES") == voice_libra.PACES
