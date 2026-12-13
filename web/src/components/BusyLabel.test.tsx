// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { BusyLabel } from "./BusyLabel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function draw(busy: boolean) {
  const host = document.createElement("div");
  act(() => createRoot(host).render(<BusyLabel label="Forget it" busyWord="Forgetting…" busy={busy} />));
  return host;
}

describe("a busy button's label", () => {
  it("at rest shows its own words", () => {
    const host = draw(false);
    expect(host.textContent).toBe("Forget it");
    expect(host.querySelector(".busy-ring")).toBeNull();
  });
  it("while busy shows a ring, keeps its label's width, and still says the busy word to a screen reader", () => {
    const host = draw(true);
    expect(host.querySelector(".busy-ring")).not.toBeNull();
    expect(host.querySelector(".busy-swap")?.getAttribute("data-label")).toBe("Forget it");  // the invisible width-holder
    expect(host.textContent).toBe("Forgetting…");
  });
});
