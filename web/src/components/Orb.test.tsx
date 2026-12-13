import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Orb } from "./Orb";

describe("Odie's face", () => {
  it("is a face with two eyes and a mouth, named by its state", () => {
    const html = renderToStaticMarkup(<Orb state="idle" size={40} />);
    expect(html).toContain('aria-label="idle"');
    expect(html).toContain("orb breathe");
    expect((html.match(/class="face-eye"/g) ?? []).length).toBe(2);
    expect(html).toContain('class="face-mouth"');
  });
  it("carries the state as a class the CSS animates: thinking rolls its eyes under the ring, approval raises a brow", () => {
    expect(renderToStaticMarkup(<Orb state="thinking" />)).toContain("orb is-thinking");
    expect(renderToStaticMarkup(<Orb state="thinking" />)).toContain('class="face-ring"');
    expect(renderToStaticMarkup(<Orb state="approval" />)).toContain("orb is-approval");
    expect(renderToStaticMarkup(<Orb state="speaking" halo />)).toContain("orb is-speaking orb-halo");
  });
});

describe("several faces on one page", () => {
  it("each draw with their own gradients, so a hidden one never blanks the others", () => {
    const html = renderToStaticMarkup(<><Orb state="thinking" /><Orb state="thinking" /></>);
    const ids = [...html.matchAll(/id="(odie-iris-[^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(html).toContain(`--iris:url(#${id})`);
    const shines = [...html.matchAll(/id="(odie-shine-[^"]+)"/g)].map((m) => m[1]);
    expect(new Set(shines).size).toBe(2);
    for (const id of shines) expect(html).toContain(`fill="url(#${id})"`);
  });
});
