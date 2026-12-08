// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOVER_MS, LONG_PRESS_MS, PRESS_LINGER_MS } from "../tooltip";
import { IconButton } from "./IconButton";
import { Tooltip } from "./Tooltip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let unmount: (() => void) | null = null;
beforeEach(() => vi.useFakeTimers());
afterEach(() => { unmount?.(); unmount = null; document.body.innerHTML = ""; vi.useRealTimers(); });

async function draw(onClick = vi.fn()) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<Tooltip label="Refresh"><button aria-label="Refresh" onClick={onClick}>r</button></Tooltip>));
  unmount = () => act(() => root.unmount());
  return host.querySelector("button")!;
}

const tip = () => document.querySelector('[role="tooltip"]');
const pointer = (type: string, pointerType: string) => new PointerEvent(type, { bubbles: true, pointerType });
const wait = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
/** Focus as the Tab key gives it (jsdom, like a browser, treats focus after a pointer press as not from the keyboard). */
const tabTo = (el: HTMLElement) => act(async () => {
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));  // Tab pressed elsewhere
  el.focus();
});

// jsdom has no PointerEvent; a MouseEvent with pointerType is what React reads.
class FakePointerEvent extends MouseEvent {
  pointerType: string;
  constructor(type: string, init: MouseEventInit & { pointerType?: string }) {
    super(type, init);
    this.pointerType = init.pointerType ?? "mouse";
  }
}
vi.stubGlobal("PointerEvent", globalThis.PointerEvent ?? FakePointerEvent);

describe("the tooltip", () => {
  it("shows after the pointer rests on the control, and goes when it leaves", async () => {
    const button = await draw();
    await act(async () => { button.dispatchEvent(pointer("pointerover", "mouse")); });
    await wait(HOVER_MS - 50);
    expect(tip()).toBeNull();  // a pointer passing over shows nothing
    await wait(100);
    expect(tip()?.textContent).toBe("Refresh");
    expect(button.getAttribute("aria-describedby")).toBe(tip()!.id);
    expect(button.getAttribute("aria-label")).toBe("Refresh");
    await act(async () => { button.dispatchEvent(pointer("pointerout", "mouse")); });
    expect(tip()).toBeNull();
    expect(button.hasAttribute("aria-describedby")).toBe(false);
  });

  it("shows at once on keyboard focus, and goes on blur", async () => {
    const button = await draw();
    await tabTo(button);
    expect(tip()?.textContent).toBe("Refresh");
    await act(async () => { button.blur(); });
    expect(tip()).toBeNull();
  });

  it("goes on Escape", async () => {
    const button = await draw();
    await tabTo(button);
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(tip()).toBeNull();
  });

  it("goes on scroll", async () => {
    const button = await draw();
    await tabTo(button);
    await act(async () => { window.dispatchEvent(new Event("scroll")); });
    expect(tip()).toBeNull();
  });

  it("shows on a long-press, swallows the tap that ends it, then goes", async () => {
    const onClick = vi.fn();
    const button = await draw(onClick);
    await act(async () => { button.dispatchEvent(pointer("pointerdown", "touch")); });
    await wait(LONG_PRESS_MS + 10);
    expect(tip()?.textContent).toBe("Refresh");
    await act(async () => { button.dispatchEvent(pointer("pointerup", "touch")); });
    await act(async () => { button.dispatchEvent(pointer("pointerout", "touch")); });  // a lifted finger leaves too
    await act(async () => { button.click(); });
    expect(onClick).not.toHaveBeenCalled();
    expect(tip()).not.toBeNull();  // still there to read
    await wait(PRESS_LINGER_MS + 10);
    expect(tip()).toBeNull();
  });

  it("never gets in the way of a quick tap", async () => {
    const onClick = vi.fn();
    const button = await draw(onClick);
    await act(async () => { button.dispatchEvent(pointer("pointerdown", "touch")); });
    await wait(100);
    await act(async () => { button.dispatchEvent(pointer("pointerup", "touch")); });
    await act(async () => { button.click(); });
    expect(onClick).toHaveBeenCalledTimes(1);
    await wait(LONG_PRESS_MS + PRESS_LINGER_MS);
    expect(tip()).toBeNull();
  });
});

describe("the icon button", () => {
  it("is a button with words for screen readers and an icon hidden from them", () => {
    const html = renderToStaticMarkup(<IconButton icon="refresh" label="Refresh" onClick={() => {}} />);
    expect(html).toContain('aria-label="Refresh"');
    expect(html).toContain('type="button"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("title=");
  });

  it("is at least 36 px each way, whatever look it is given", () => {
    expect(renderToStaticMarkup(<IconButton icon="x" label="Close" />)).toContain("min-w-9 min-h-9");
    expect(renderToStaticMarkup(<IconButton icon="x" label="Close" className="pill w-11 px-0" />)).toContain("min-w-9 min-h-9 pill w-11 px-0");
  });

  it("shows its label, or its own tip, as the tooltip", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<IconButton icon="copy" label="Couldn't copy" tip="Couldn't copy: select the text instead" />));
    unmount = () => act(() => root.unmount());
    const button = host.querySelector("button")!;
    await tabTo(button);
    expect(tip()?.textContent).toBe("Couldn't copy: select the text instead");
    expect(button.getAttribute("aria-label")).toBe("Couldn't copy");
  });
});
