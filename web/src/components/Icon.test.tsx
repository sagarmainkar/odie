// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import catalog from "../../../odie/blocks/catalog.json";
import { ICON_NAMES, isIconName, strokeFor } from "../icons";
import { Icon } from "./Icon";

describe("the app's icons", () => {
  it("draws every icon name the blocks catalogue offers", () => {
    for (const name of catalog.icons) {
      expect(isIconName(name), name).toBe(true);
      expect(renderToStaticMarkup(<Icon name={name as never} />), name).toContain("<svg");
    }
  });

  it("draws every name it knows", () => {
    for (const name of ICON_NAMES) expect(renderToStaticMarkup(<Icon name={name} />), name).toMatch(/<svg[^>]*><(path|circle|rect|line|polyline|polygon)/);
  });

  it("draws the same 1.5 px line at every size", () => {
    expect(strokeFor(24)).toBe(1.5);
    expect(strokeFor(16)).toBe(2.25);
    expect(strokeFor(12)).toBe(3);
    const small = renderToStaticMarkup(<Icon name="mail" size={16} />);
    expect(small).toContain('width="16"');
    expect(small).toContain('stroke-width="2.25"');
    expect(small).toContain('stroke="currentColor"');
  });

  it("is hidden from screen readers unless it has a label", () => {
    expect(renderToStaticMarkup(<Icon name="bell" />)).toContain('aria-hidden="true"');
    const named = renderToStaticMarkup(<Icon name="bell" label="Reminder" />);
    expect(named).toContain('aria-label="Reminder"');
    expect(named).toContain('role="img"');
    expect(named).not.toContain("aria-hidden");
  });

  it("knows a model's unknown word is not an icon", () => {
    expect(isIconName("rocket")).toBe(false);
    expect(isIconName("toString")).toBe(false);
    expect(isIconName(3)).toBe(false);
  });
});
