import { describe, expect, it } from "vitest";
import { copyText } from "../copy";
import { drawnText } from "./drawnText";
import { couldBeMarker, hideVoiceMarkup } from "./voiceMarkup";
import { linesIn, speechOf, toneOf } from "../talk/sentences";
import { PACES, TAGS, TONES } from "./voiceMarkup";

describe("hideVoiceMarkup", () => {
  it("takes out the tone marker and sound tags with the spaces before them", () => {
    expect(hideVoiceMarkup("<tone:wry>You paid twice? <laugh> No harm.")).toBe("You paid twice? No harm.");
    expect(hideVoiceMarkup("Oh <laugh>, fine.")).toBe("Oh, fine.");
    expect(hideVoiceMarkup("<sigh> Long day. <short pause> Rest now.")).toBe(" Long day. Rest now.");
  });

  it("takes a marker written with a space after its bracket out whole (seen live 8 Dec: every Talk reply began with <)", () => {
    expect(hideVoiceMarkup("< tone:warm> Understood. < laugh> No more.")).toBe(" Understood. No more.");
    expect(toneOf("< tone:warm> Understood.")).toBe("warm");
    expect(linesIn(speechOf("< tone:warm> Understood.")).map((l) => [l.text, l.tone])).toEqual([["Understood.", "warm"]]);
    expect(hideVoiceMarkup("if a < b, tone it down")).toBe("if a < b, tone it down");
  });

  it("reads markers in any case", () => {
    expect(hideVoiceMarkup("<TONE:Calm>Breathe <Sigh>.")).toBe("Breathe.");
  });

  it("leaves everything else alone", () => {
    const html = "a <b>bold</b> move, x < 5 and <tone:grumpy> stays";
    expect(hideVoiceMarkup(html)).toBe(html);
    const code = "```py\nif a:\n    print(1)\n```";
    expect(hideVoiceMarkup(code)).toBe(code);
  });

  it("holds back a marker still on its way while streaming", () => {
    expect(hideVoiceMarkup("<to")).toBe("");
    expect(hideVoiceMarkup("Hello <la")).toBe("Hello ");
    expect(hideVoiceMarkup("x < 5")).toBe("x < 5");
  });
});

describe("couldBeMarker", () => {
  it("knows the start of a marker", () => {
    expect(couldBeMarker("<tone:w")).toBe(true);
    expect(couldBeMarker("<long p")).toBe(true);
    expect(couldBeMarker("<div")).toBe(false);
    expect(couldBeMarker("< 5")).toBe(false);
  });
});

describe("where it applies", () => {
  it("the chat never draws the markup", () => {
    expect(drawnText("<tone:cheerful>Done! <chuckle> All paid.")).toBe("Done! All paid.");
  });

  it("copying a reply leaves the markup behind", async () => {
    let copied = "";
    const clipboard = { writeText: async (text: string) => { copied = text; } };
    await copyText("<tone:warm>See you soon. <laugh>", { clipboard });
    expect(copied).toBe("See you soon.");
  });
});

describe("markers written with Cyrillic lookalike letters", () => {
  // seen live 28 Nov: the model wrote "tonе" with a Cyrillic е, and the marker showed in the chat
  const cyrillic = "<tonе:warm>";

  it("are hidden", () => {
    expect(hideVoiceMarkup(`${cyrillic}Ha, fair point.`)).toBe("Ha, fair point.");
  });

  it("are held back while streaming", () => {
    expect(hideVoiceMarkup("Hi <tonе:wa")).toBe("Hi ");
  });

  it("give their tone and leave Talk's words", () => {
    expect(toneOf(`${cyrillic}Ha.`)).toBe("warm");
    expect(linesIn(speechOf(`${cyrillic}Ha.`)).map((l) => l.text)).toEqual(["Ha."]);
  });

  it("leave Russian words alone", () => {
    expect(hideVoiceMarkup("Привет <b>мир</b>")).toBe("Привет <b>мир</b>");
  });
});

describe("markers with a colon or no opening bracket", () => {
  // seen live 29 Nov, after a chart: ":tone:calm>Verdict: still healthy" showed in the chat
  it("are hidden and give their tone", () => {
    expect(hideVoiceMarkup(":tone:calm>Verdict: fine.")).toBe("Verdict: fine.");
    expect(hideVoiceMarkup("tone:wry>Ha.")).toBe("Ha.");
    expect(toneOf(":tone:calm>Verdict.")).toBe("calm");
  });

  it("leave words that merely contain tone alone", () => {
    expect(hideVoiceMarkup("The baritone:calm> stays")).toBe("The baritone:calm> stays");
    expect(hideVoiceMarkup("Set the tone: calm and clear.")).toBe("Set the tone: calm and clear.");
  });
});

describe("pace markers and the fuller set of sounds (8 Dec)", () => {
  it("hides a pace marker, keeping the words either side apart", () => {
    expect(hideVoiceMarkup("<tone:tender><pace:slow><sigh> I'm sorry. <pace:normal>Tea?")).toBe(" I'm sorry. Tea?");
    expect(hideVoiceMarkup("Okay. <pace:slow>Breathe.")).toBe("Okay. Breathe.");
    expect(hideVoiceMarkup("Hi <tone:sad> there")).toBe("Hi there");
    expect(hideVoiceMarkup("lucky. <pace:normal><tone:excited>Oh, and")).toBe("lucky. Oh, and");
    expect(hideVoiceMarkup("Ha! <giggle> <tone:sad>But")).toBe("Ha! But");
    expect(drawnText("<tone:warm>Ha! <giggle> <tone:sad>But Bruno.")).toBe("Ha! But Bruno.");
  });

  it("hides a pace marker written with a slip", () => {
    expect(hideVoiceMarkup("< pace:slow>Easy.")).toBe("Easy.");
    expect(hideVoiceMarkup("<PACE:Fast>Go.")).toBe("Go.");
    expect(hideVoiceMarkup("<pacе:slow>Easy.")).toBe("Easy.");  // Cyrillic е
    expect(hideVoiceMarkup(":pace:slow>Easy.")).toBe("Easy.");
  });

  it("leaves words about pace alone", () => {
    const text = "Pace yourself: x < 5, <pace:crawl> and the space:slow> part";
    expect(hideVoiceMarkup(text)).toBe(text);
  });

  it("holds back a pace marker still on its way", () => {
    expect(hideVoiceMarkup("Okay. <pace:sl")).toBe("Okay. ");
    expect(couldBeMarker("<pace:sl")).toBe(true);
    expect(couldBeMarker("<pa")).toBe(true);
  });

  it("hides every sound Libra knows", () => {
    for (const tag of TAGS) expect(hideVoiceMarkup(`Oh <${tag}>, well.`)).toBe("Oh, well.");
  });

  it("copying never carries a pace", async () => {
    let copied = "";
    const clipboard = { writeText: async (text: string) => { copied = text; } };
    await copyText("<tone:tender><pace:slow>Sleep well. <yawn>", { clipboard });
    expect(copied).toBe("Sleep well.");
  });

  it("knows the same markers as odie/voice_libra.py", () => {
    expect(TONES).toContain("tender");
    expect(PACES).toEqual(["slow", "normal", "fast"]);
    expect(TAGS).toContain("giggle");
  });
});
