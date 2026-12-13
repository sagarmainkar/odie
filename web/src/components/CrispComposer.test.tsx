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
  it("never puts the Think harder chip inside the field", async () => {
    const { container, done } = await render(<CrispComposerRow thinking onThinkTap={() => {}} {...slots} />);
    const chip = container.querySelector('[aria-label="Think harder is on for this chat"]')!;
    const field = container.querySelector(".crisp-field");
    expect(field).not.toBeNull();
    expect(field!.contains(chip)).toBe(false);
    // its own row, above the field
    expect(chip.closest(".think-row")).not.toBeNull();
    expect(field!.querySelector("textarea")).not.toBeNull();
    await done();
  });

  it("keeps the chip's row folded shut (and out of reach) while Think harder is off", async () => {
    const { container, done } = await render(<CrispComposerRow thinking={false} onThinkTap={() => {}} {...slots} />);
    const row = container.querySelector(".think-row");
    expect(row?.getAttribute("data-open")).toBe("false");
    expect(row?.hasAttribute("inert")).toBe(true);
    await done();
  });
});
