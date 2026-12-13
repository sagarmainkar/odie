// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Sky } from "../sky";
import { SkyTint, SkyWeather, SunLine } from "./PulseSky";

const CLEAR: Sky = { known: true, sunrise: "06:42", sunset: "18:05", temp: 24, words: "Clear", kind: "clear" };
const at = (hm: string) => new Date(`2026-12-13T${hm}:00`);

describe("Pulse's sky", () => {
  it("tints the header only when on (Crisp), with the hour's colour", () => {
    const on = renderToStaticMarkup(<SkyTint on sky={CLEAR} now={at("12:23")}><b>hi</b></SkyTint>);
    expect(on).toContain("pulse-sky");
    expect(on).toMatch(/--sky-tint:#[0-9a-f]{6}/);
    const off = renderToStaticMarkup(<SkyTint on={false} sky={CLEAR} now={at("12:23")}><b>hi</b></SkyTint>);
    expect(off).toBe("<b>hi</b>");
  });
  it("shows the temperature and the words, with the sun by day and the moon by night", () => {
    const day = renderToStaticMarkup(<SkyWeather sky={CLEAR} now={at("12:00")} />);
    expect(day).toContain("24°");
    expect(day).toContain("Clear");
    expect(day).toContain("lucide-sun");
    const night = renderToStaticMarkup(<SkyWeather sky={CLEAR} now={at("22:00")} />);
    expect(night).toContain("lucide-moon");
  });
  it("draws the sun line with a filled sun by day and a hollow one by night", () => {
    expect(renderToStaticMarkup(<SunLine sky={CLEAR} now={at("12:00")} />)).toContain('data-up="true"');
    const night = renderToStaticMarkup(<SunLine sky={CLEAR} now={at("22:00")} />);
    expect(night).toContain('data-up="false"');
    expect(night).not.toContain("sun-halo");
  });
  it("shows no weather and no sun line when the sky is not known", () => {
    expect(renderToStaticMarkup(<SkyWeather sky={{ known: false }} now={at("12:00")} />)).toBe("");
    expect(renderToStaticMarkup(<SunLine sky={{ known: false }} now={at("12:00")} />)).toBe("");
  });
});
