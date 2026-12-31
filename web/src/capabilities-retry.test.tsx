// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The list of what the install can do is asked for again when it didn't arrive (seen 31 Dec: an iPhone lost the answer
// and showed the wrong Talk button until the app was opened again).
const getJSON = vi.hoisted(() => vi.fn());
vi.mock("./api", () => ({ getJSON }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let box: HTMLElement;

async function wait(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

async function open() {
  vi.resetModules();  // a fresh page: nothing kept from the test before
  const { useCaps } = await import("./capabilities");
  function Shows() {
    const caps = useCaps();
    return <p>{caps === null ? "not known" : [...caps].join(",")}</p>;
  }
  await act(async () => { root.render(<><Shows /><Shows /></>); });
}

function comeBack() {
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("useCaps when the list doesn't arrive", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    getJSON.mockReset();
    box = document.createElement("div");
    root = createRoot(box);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
  });

  it("asks again after a failed call, once for the whole page", async () => {
    getJSON.mockRejectedValueOnce(new Error("Load failed")).mockResolvedValue({ caps: ["local_talk"] });
    await open();
    expect(box.textContent).toBe("not knownnot known");
    await wait(2000);
    expect(box.textContent).toBe("local_talklocal_talk");
    expect(getJSON).toHaveBeenCalledTimes(2);
  });

  it("gives up on a call that never answers and asks again", async () => {
    getJSON.mockReturnValueOnce(new Promise(() => {})).mockResolvedValue({ caps: ["local_talk"] });
    await open();
    await wait(9000);
    expect(getJSON).toHaveBeenCalledTimes(1);
    await wait(3000);
    expect(box.textContent).toBe("local_talklocal_talk");
  });

  it("asks at once when the app is opened again", async () => {
    getJSON.mockRejectedValue(new Error("Load failed"));
    await open();
    await wait(60_000);
    getJSON.mockResolvedValue({ caps: ["mail"] });
    await act(async () => { comeBack(); });
    expect(box.textContent).toBe("mailmail");
  });

  it("waits longer each time, and stops asking once it knows or the screen is gone", async () => {
    getJSON.mockRejectedValue(new Error("Load failed"));
    await open();
    await wait(60_000);
    const inAMinute = getJSON.mock.calls.length;
    expect(inAMinute).toBeLessThanOrEqual(6);
    getJSON.mockResolvedValue({ caps: ["mail"] });
    await wait(60_000);
    const known = getJSON.mock.calls.length;
    await act(async () => { comeBack(); });
    await wait(300_000);
    expect(getJSON).toHaveBeenCalledTimes(known);
  });

  it("asks nothing more after the screen is gone", async () => {
    getJSON.mockRejectedValue(new Error("Load failed"));
    await open();
    await act(async () => root.unmount());
    const before = getJSON.mock.calls.length;
    comeBack();
    await wait(300_000);
    expect(getJSON).toHaveBeenCalledTimes(before);
  });
});
