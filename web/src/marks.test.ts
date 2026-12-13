import { describe, expect, it } from "vitest";
import { bandPattern, chatMark, showsBand } from "./marks";

describe("chatMark", () => {
  it("picks a topic's icon from the title's words", () => {
    expect(chatMark("Weekend in Coorg")).toBe("plane");
    expect(chatMark("Flights to Goa")).toBe("plane");
    expect(chatMark("Electricity bill")).toBe("card");
    expect(chatMark("Paid ₹1,800 for the gas")).toBe("card");
    expect(chatMark("Mum's birthday dinner")).toBe("food");
    expect(chatMark("Script for prime numbers")).toBe("terminal");
    expect(chatMark("Python error in the importer")).toBe("terminal");
    expect(chatMark("Monsoon reading list")).toBe("book");
    expect(chatMark("Gym plan")).toBe("heart");
    expect(chatMark("Dentist on Friday")).toBe("heart");
    expect(chatMark("Passport renewal")).toBe("note");
    expect(chatMark("Reply to the school's email")).toBe("mail");
    expect(chatMark("Team meeting notes")).toBe("cal");
    expect(chatMark("Plumber for the flat")).toBe("home");
    expect(chatMark("Order a new kettle")).toBe("bag");
    expect(chatMark("A playlist for the drive")).toBe("music");
    expect(chatMark("Movie for tonight")).toBe("film");
  });
  it("matches whole words only, plain or plural", () => {
    expect(chatMark("Brunch on Sunday")).toBe("chat");  // not "run"
    expect(chatMark("Taxi to the airport")).toBe("plane");  // "airport", not "tax"
    expect(chatMark("Taxes for this year")).toBe("card");
    expect(chatMark("BILLS")).toBe("card");
  });
  it("is the plain chat bubble for anything else", () => {
    expect(chatMark("What is a black hole?")).toBe("chat");
    expect(chatMark("")).toBe("chat");
  });
});

describe("bandPattern", () => {
  it("is always the same for the same chat, and uses all three", () => {
    expect(bandPattern("chat-2026-12-13")).toBe(bandPattern("chat-2026-12-13"));
    const seen = new Set(["a", "b", "c", "d", "e", "f"].map((id) => bandPattern(`chat-2026-12-0${id}`)));
    expect(seen.size).toBe(3);
    expect(bandPattern("")).toBe("arcs");
  });
});

describe("showsBand", () => {
  it("shows on an opened chat with a title and messages, in Crisp", () => {
    expect(showsBand(true, "Weekend in Coorg", 12)).toBe(true);
    expect(showsBand(true, undefined, 12)).toBe(false);
    expect(showsBand(true, "  ", 12)).toBe(false);
    expect(showsBand(true, "Weekend in Coorg", 0)).toBe(false);
    expect(showsBand(false, "Weekend in Coorg", 12)).toBe(false);
  });
});
