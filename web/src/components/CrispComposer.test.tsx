// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { CrispComposerRow } from "./CrispComposer";

const slots = {
  plus: <button type="button">More options</button>,
  field: <textarea aria-label="Message" placeholder="Ask Odie anything" />,
  clear: null,
  mic: <button type="button">Dictate</button>,
  talk: <button type="button" aria-label="Talk" />,
  send: <button type="submit">Send</button>,
};

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(node));
  return { container: host, done: () => act(() => root.unmount()) };
}

describe("the Crisp composer", () => {
  it("never puts the effort chip inside the field, and names the level", async () => {
    const { container, done } = await render(<CrispComposerRow effort="high" onEffortTap={() => {}} {...slots} />);
    const chip = container.querySelector('[aria-label="Effort: High, change it"]')!;
    expect(chip.textContent).toBe(" Effort: High");
    const field = container.querySelector(".crisp-field");
    expect(field).not.toBeNull();
    expect(field!.contains(chip)).toBe(false);
    // its own row, above the field
    expect(chip.closest(".think-row")).not.toBeNull();
    expect(field!.querySelector("textarea")).not.toBeNull();
    await done();
  });

  it("keeps the chip's row folded shut (and out of reach) at Low", async () => {
    const { container, done } = await render(<CrispComposerRow effort="low" onEffortTap={() => {}} {...slots} />);
    const row = container.querySelector(".think-row");
    expect(row?.getAttribute("data-open")).toBe("false");
    expect(row?.hasAttribute("inert")).toBe(true);
    await done();
  });

  it("shows None too (thinking turned down), and a tap asks for the choices", async () => {
    let tapped = 0;
    const { container, done } = await render(<CrispComposerRow effort="none" onEffortTap={() => { tapped += 1; }} {...slots} />);
    expect(container.querySelector(".think-row")?.getAttribute("data-open")).toBe("true");
    const chip = container.querySelector<HTMLButtonElement>(".think-chip")!;
    expect(chip.textContent).toBe(" Effort: None");
    await act(async () => chip.click());
    expect(tapped).toBe(1);
    await done();
  });
});
