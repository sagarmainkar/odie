import { describe, expect, it } from "vitest";
import { drawsCrispSidebar, footItems, pulseLine, rowIsOpen, rowOpens } from "./crispSidebar";
import type { Thread } from "./threads";

const thread = (id: string): Thread => ({ id, title: id, renamed: false, date: "2026-12-13", messages: 2, started: 0, updated: 0, pinned: false, snippet: null });

describe("Crisp's wide sidebar", () => {
  it("is drawn only by Crisp, only on a wide screen, and never on Setup", () => {
    expect(drawsCrispSidebar("crisp", true, "chat")).toBe(true);
    expect(drawsCrispSidebar("crisp", true, "settings")).toBe(true);
    expect(drawsCrispSidebar("crisp", false, "chat")).toBe(false);
    expect(drawsCrispSidebar("glass", true, "chat")).toBe(false);
    expect(drawsCrispSidebar("paper", true, "today")).toBe(false);
    expect(drawsCrispSidebar("crisp", true, "setup")).toBe(false);
  });
  it("says under Today how many cards need him", () => {
    expect(pulseLine(null)).toBe("");
    expect(pulseLine(0)).toBe("All clear");
    expect(pulseLine(1)).toBe("1 needs you");
    expect(pulseLine(4)).toBe("4 need you");
  });
  it("opens the current chat from its own row, any other row as its thread", () => {
    expect(rowOpens(thread("chat-2026-12-13"), "chat-2026-12-13")).toBeNull();
    expect(rowOpens(thread("chat-2026-12-10"), "chat-2026-12-13")?.id).toBe("chat-2026-12-10");
    expect(rowOpens(thread("chat-2026-12-10"), null)?.id).toBe("chat-2026-12-10");
  });
  it("marks the open row only while Chat shows", () => {
    expect(rowIsOpen("chat", "t2", "t2", "t1")).toBe(true);
    expect(rowIsOpen("chat", "t2", "t1", "t1")).toBe(false);
    expect(rowIsOpen("chat", null, "t1", "t1")).toBe(true);
    expect(rowIsOpen("chat", null, "t2", "t1")).toBe(false);
    expect(rowIsOpen("today", "t2", "t2", null)).toBe(false);
  });
  it("puts every other screen along its foot", () => {
    expect(footItems(new Set(["mail", "money"])).map((i) => i.tab)).toEqual(["money", "brain", "settings"]);
    expect(footItems(new Set(["mail"])).map((i) => i.tab)).toEqual(["brain", "settings"]);
    expect(footItems(null).map((i) => i.tab)).toEqual(["money", "brain", "settings"]);
  });
});
