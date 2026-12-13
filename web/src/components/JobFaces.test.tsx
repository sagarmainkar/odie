// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Running } from "../running";
import { JobFaces } from "./JobFaces";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function job(id: string, over: Partial<Running> = {}): Running {
  return { id, kind: "worker", title: `Job ${id}`, state: "working", doing: "", doing_tool: "web_search",
    started_at: new Date(Date.now() - 4 * 60000).toISOString(), steps: [{ tool: "web_search" }], can_stop: true, ...over };
}

let root: Root | null = null;
async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(node));
  return host;
}
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const faces = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>(".job-face-button")];

describe("the faces", () => {
  it("draws one face per job, at most three, then +N", async () => {
    const host = await render(<JobFaces jobs={["a", "b", "c", "d", "e"].map((id) => job(id))} />);
    expect(faces(host)).toHaveLength(3);
    expect(host.querySelector(".job-face-more")?.textContent).toBe("+2");
  });

  it("is nothing when nothing runs", async () => {
    const host = await render(<JobFaces jobs={[]} />);
    expect(faces(host)).toHaveLength(0);
    expect(host.querySelector(".job-face-more")).toBeNull();
  });

  it("rolls its eyes while working and breathes while waiting", async () => {
    const host = await render(<JobFaces jobs={[job("a"), job("b", { state: "waiting", doing_tool: "" })]} />);
    const [working, waiting] = faces(host);
    expect(working.querySelector(".orb")?.className).toContain("is-thinking");
    expect(waiting.querySelector(".orb")?.className).toContain("breathe");
    expect(waiting.getAttribute("aria-label")).toBe("Job b: Waiting its turn");
  });
});

describe("the popover", () => {
  it("says what the job is doing, with its last steps and Stop", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const host = await render(<JobFaces jobs={[job("job-1", { steps: [{ tool: "web_search" }, { tool: "run_shell" }], doing_tool: "run_shell" })]} />);
    await act(async () => faces(host)[0].click());
    const pop = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(pop.getAttribute("aria-label")).toBe("Job job-1");
    expect(pop.textContent).toContain("Working · 4 min");
    expect(pop.textContent).toContain("Running a command");
    const steps = [...pop.querySelectorAll("li")];
    expect(steps.map((s) => s.getAttribute("data-current"))).toEqual(["false", "true"]);
    expect(document.activeElement).toBe(pop);  // focus went in
    const stop = [...pop.querySelectorAll("button")].find((b) => b.textContent === "Stop")!;
    await act(async () => stop.click());
    const stopCall = fetch.mock.calls.find((c) => String(c[0]).includes("/api/jobs/job-1/stop"));
    expect(stopCall?.[1]?.method).toBe("POST");
    expect(stop.textContent).toBe("Stopping…");
  });

  it("has no Stop for a maker", async () => {
    const host = await render(<JobFaces jobs={[job("video:tides", { kind: "maker", doing: "Making the video", doing_tool: "", can_stop: false, steps: [] })]} />);
    await act(async () => faces(host)[0].click());
    const pop = document.querySelector('[role="dialog"]')!;
    expect(pop.textContent).toContain("Making the video");
    expect([...pop.querySelectorAll("button")].some((b) => b.textContent === "Stop")).toBe(false);
  });

  it("closes itself when the job ends, and on Escape or a tap outside", async () => {
    const host = await render(<JobFaces jobs={[job("a"), job("b")]} />);
    await act(async () => faces(host)[0].click());
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    await act(async () => root!.render(<JobFaces jobs={[job("b")]} />));  // a ended
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const faceB = () => host.querySelector<HTMLButtonElement>('[aria-label^="Job b"]')!;
    await act(async () => faceB().click());
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => faceB().click());
    await act(async () => document.querySelector<HTMLElement>('[data-testid="job-popover-outside"]')!.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("lists every job from +N, each opening its own, with a way back", async () => {
    const host = await render(<JobFaces jobs={["a", "b", "c", "d"].map((id) => job(id))} />);
    await act(async () => host.querySelector<HTMLButtonElement>(".job-face-more")!.click());
    const pop = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
    const rows = [...pop().querySelectorAll("button")];
    expect(rows.map((r) => r.textContent?.startsWith("Job"))).toEqual([true, true, true, true]);
    await act(async () => rows[3].click());
    expect(pop().getAttribute("aria-label")).toBe("Job d");
    await act(async () => pop().querySelector<HTMLButtonElement>('[aria-label="All jobs"]')!.click());
    expect(pop().getAttribute("aria-label")).toBe("Working in the background");
  });
});
