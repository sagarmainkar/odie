// @vitest-environment jsdom
// A command that moved files without a card says so under the reply's steps, with Undo (1 Jan 2027).
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Steps } from "./Steps";
import { fromHistory, movedLine, toolDone, type Moved, type Tool } from "../steps";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const moved: Moved = { count: 2, to: "Pictures", undone: false, chat: "chat-2027-01-01" };
const step: Tool = { name: "run_shell", id: "c1", done: true, state: "done", moved };

async function shown(tools: Tool[]) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  await act(async () => createRoot(host).render(<Steps tools={tools} running={false} />));
  return host;
}
const undoOf = (host: HTMLElement) => [...host.querySelectorAll("button")].find((b) => b.textContent === "Undo");

afterEach(() => { document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("a move and its undo", () => {
  it("says what moved", () => {
    expect(movedLine({ ...moved, count: 1 })).toBe("Moved 1 file to Pictures");
    expect(movedLine({ ...moved, to: "" })).toBe("Moved 2 files");
    expect(movedLine({ ...moved, undone: true })).toBe("Moved 2 files back");
  });
  it("keeps it from the live step and from history", () => {
    expect(toolDone([{ name: "run_shell", id: "c1", done: false }], { tool: "run_shell", id: "c1", result: "", moved })[0].moved).toEqual(moved);
    expect(fromHistory({ tools: [], steps: [{ name: "run_shell", id: "c1", args: {}, result: "", allowed: null, state: "done", moved }] })[0].moved).toEqual(moved);
  });
  it("is in sight with the steps folded, and one tap takes it back", async () => {
    const post = vi.fn(async () => new Response(JSON.stringify({ ok: true, count: 2 }), { status: 200 }));
    vi.stubGlobal("fetch", post);
    const host = await shown([step]);
    expect(host.textContent).toContain("Moved 2 files to Pictures");
    await act(async () => undoOf(host)!.click());
    const [url, init] = post.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toContain("/api/shell/move-back");
    expect(JSON.parse(String(init.body))).toEqual({ session_id: "chat-2027-01-01", call_id: "c1" });
    expect(host.textContent).toContain("Moved 2 files back");
    expect(undoOf(host)).toBeUndefined();
  });
  it("says why when it can't", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ detail: "a.png changed since, so nothing was moved back." }), { status: 409 }));
    const host = await shown([step]);
    await act(async () => undoOf(host)!.click());
    expect(host.textContent).toContain("a.png changed since, so nothing was moved back.");
    expect(undoOf(host)).toBeUndefined();
  });
  it("shows nothing for a command that moved nothing", async () => {
    const host = await shown([{ ...step, moved: undefined }]);
    expect(host.textContent).not.toContain("Moved");
  });
});
