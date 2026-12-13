// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EffortChip, EffortChoices, EffortRow } from "./Effort";
import type { Level } from "../thinking";

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(node));
  return { container: host, done: () => act(() => root.unmount()) };
}

describe("the effort chip by the composer (Glass and Newspaper)", () => {
  it("names the level while it isn't Low", () => {
    const html = renderToStaticMarkup(<EffortChip level="high" onTap={() => {}} />);
    expect(html).toContain(">High</span>");
    expect(html).toContain('aria-label="Effort: High, change it"');
    expect(renderToStaticMarkup(<EffortChip level="xhigh" onTap={() => {}} />)).toContain(">Extra high</span>");
  });

  it("is nothing at Low", () => {
    expect(renderToStaticMarkup(<EffortChip level="low" onTap={() => {}} />)).toBe("");
  });
});

describe("the + menu's Effort row", () => {
  it("says the level and opens the choices", async () => {
    let opened = 0;
    const { container, done } = await render(<EffortRow level="max" disabled={false} onOpen={() => { opened += 1; }} />);
    const row = container.querySelector("button")!;
    expect(row.textContent).toContain("Effort");
    expect(row.textContent).toContain("Max");
    await act(async () => row.click());
    expect(opened).toBe(1);
    await done();
  });
});

describe("the six choices", () => {
  it("lists None to Max in order with a tick on the chosen one", async () => {
    const { container, done } = await render(<EffortChoices level="high" disabled={false} onPick={() => {}} onBack={() => {}} />);
    const choices = [...container.querySelectorAll('[role="menuitemradio"]')];
    expect(choices.map((c) => c.textContent)).toEqual(["None", "Low", "Medium", "High", "Extra high", "Max"]);
    const ticked = choices.filter((c) => c.getAttribute("aria-checked") === "true");
    expect(ticked.map((c) => c.textContent)).toEqual(["High"]);
    expect(ticked[0].querySelector("svg")).not.toBeNull();  // the tick
    await done();
  });

  it("picks a level, goes back, and holds while a change is saved", async () => {
    const picked: Level[] = [];
    let back = 0;
    const { container, done } = await render(
      <EffortChoices level="low" disabled={false} onPick={(l) => picked.push(l)} onBack={() => { back += 1; }} />);
    const xhigh = [...container.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find((c) => c.textContent === "Extra high")!;
    await act(async () => xhigh.click());
    expect(picked).toEqual(["xhigh"]);
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Back to the menu"]')!.click());
    expect(back).toBe(1);
    await done();
    const held = renderToStaticMarkup(<EffortChoices level="low" disabled={true} onPick={() => {}} onBack={() => {}} />);
    expect(held.match(/disabled=""/g)?.length).toBe(6);
  });
});
