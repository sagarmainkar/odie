import { describe, expect, it } from "vitest";
import { copyText } from "../copy";
import { drawnText } from "./drawnText";
import { couldBeMarker, hideVoiceMarkup } from "./voiceMarkup";
import { speechOf, toneOf } from "../talk/sentences";

describe("hideVoiceMarkup", () => {
  it("takes out the tone marker and sound tags with the spaces before them", () => {
    expect(hideVoiceMarkup("<tone:wry>You paid twice? <laugh> No harm.")).toBe("You paid twice? No harm.");
    expect(hideVoiceMarkup("Oh <laugh>, fine.")).toBe("Oh, fine.");
    expect(hideVoiceMarkup("<sigh> Long day. <short pause> Rest now.")).toBe(" Long day. Rest now.");
  });

  it("takes a marker written with a space after its bracket out whole (seen live 8 Dec: every Talk reply began with <)", () => {
    expect(hideVoiceMarkup("< tone:warm> Understood. < laugh> No more.")).toBe(" Understood. No more.");
    expect(toneOf("< tone:warm> Understood.")).toBe("warm");
    expect(speechOf("< tone:warm> Understood.")).toBe(" Understood.");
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
    expect(speechOf(`${cyrillic}Ha.`)).toBe("Ha.");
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
