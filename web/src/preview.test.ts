import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PAGE_SANDBOX, pageUrl, previewOf, readPageMessage, siteOf } from "./preview";

describe("which files open inside Odie", () => {
  it("web pages, PDFs and notes do; the rest are downloads", () => {
    expect(previewOf("Goa weekend.html")).toBe("page");
    expect(previewOf("invoice.PDF")).toBe("pdf");
    expect(previewOf("notes.md")).toBe("text");
    expect(previewOf("list.txt")).toBe("text");
    for (const name of ["budget.xlsx", "deck.pptx", "event.ics", "README"]) expect(previewOf(name)).toBeNull();
  });
});

describe("the frame for a made web page", () => {
  it("never makes the page Odie's own, and never lets it leave the frame", () => {
    expect(PAGE_SANDBOX).not.toContain("allow-same-origin");
    expect(PAGE_SANDBOX).not.toContain("allow-top-navigation");
    expect(PAGE_SANDBOX).not.toContain("allow-popups");
    expect(readFileSync("index.html", "utf8")).toContain(`content="frame-src 'self'"`);
  });

  it("asks for web loads only when told to", () => {
    expect(pageUrl({ id: "a1" })).toBe("/api/media/a1/page");
    expect(pageUrl({ id: "a1" }, "p/ss")).toBe("/api/media/a1/page?web=p%2Fss");
  });

  it("reads only the messages it knows", () => {
    expect(readPageMessage({ odiePage: true, kind: "link", href: "https://example.com/a" })).toEqual({ kind: "link", href: "https://example.com/a" });
    expect(readPageMessage({ odiePage: true, kind: "scroll", down: true })).toEqual({ kind: "scroll", down: true });
    expect(readPageMessage({ odiePage: true, kind: "held-back" })).toEqual({ kind: "held-back" });
    for (const bad of [null, "hello", 4, { kind: "escape" }, { odiePage: true, kind: "pay" },
      { odiePage: true, kind: "link", href: "javascript:alert(1)" }, { odiePage: true, kind: "link", href: 3 }]) {
      expect(readPageMessage(bad)).toBeNull();
    }
  });

  it("names the site a link leads to", () => {
    expect(siteOf("https://www.example.com/x?y")).toBe("www.example.com");
    expect(siteOf("https://bank.example@evil.example/x")).toBe("evil.example");
    expect(siteOf("mailto:asha@example.com")).toBe("");
    expect(siteOf("nonsense")).toBe("");
  });
});
