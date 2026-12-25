/** Files that open inside Odie instead of only downloading: which ones, and what a shown web page tells the app. */
import { kindOf } from "./files";
import type { Media } from "./media";
import { opensInReader } from "./reader";

export type PreviewKind = "page" | "pdf" | "text";

/**
 * Decides how a made file opens inside Odie, by its name; null means it is only a download.
 * "Goa weekend.html" -> "page" (live, in a locked frame); "invoice.pdf" -> "pdf"; "notes.md", "list.txt" -> "text";
 * "budget.xlsx", "event.ics" -> null.
 */
export function previewOf(filename: string): PreviewKind | null {
  const kind = kindOf(filename);
  if (kind === "web") return "page";
  if (kind === "pdf") return "pdf";
  if (opensInReader(filename)) return "text";
  return null;
}

/** The address of a made web page for the app's frame (odie/app/page_view.py). `webPass` (askWebPass) opens it with
 * https loads allowed; without one it is closed to the web. */
export function pageUrl(m: Pick<Media, "id">, webPass = ""): string {
  const base = `/api/media/${m.id}/page`;
  return webPass ? `${base}?web=${encodeURIComponent(webPass)}` : base;
}

/** Asks Odie for the pass behind "Load from the web"; "" when it couldn't be had. The page itself can't ask. */
export async function askWebPass(m: Pick<Media, "id">): Promise<string> {
  try {
    const r = await fetch(`${pageUrl(m)}/web`, { method: "POST" });
    if (!r.ok) return "";
    const got = (await r.json()) as { pass?: string };
    return got.pass ?? "";
  } catch {
    return "";
  }
}

/** What the frame may do: run its scripts and its own forms. Never "allow-same-origin": with it the page would be
 * Odie's own page and could read everything in it. */
export const PAGE_SANDBOX = "allow-scripts allow-forms";

export type PageMessage =
  | { kind: "link"; href: string }
  | { kind: "scroll"; down: boolean }
  | { kind: "escape" }
  | { kind: "held-back" };

/**
 * Reads a message from the frame. The page's own scripts can send anything, so only the four known kinds pass, and a
 * link only when it is a web address.
 *   { odiePage: true, kind: "link", href: "https://example.com/a" } -> that link
 *   { odiePage: true, kind: "link", href: "javascript:alert(1)" }   -> null
 *   "hello", null, { kind: "scroll" } (not marked odiePage)         -> null
 */
export function readPageMessage(data: unknown): PageMessage | null {
  if (typeof data !== "object" || data === null) return null;
  const said = data as { odiePage?: unknown; kind?: unknown; href?: unknown; down?: unknown };
  if (said.odiePage !== true) return null;
  if (said.kind === "escape") return { kind: "escape" };
  if (said.kind === "held-back") return { kind: "held-back" };
  if (said.kind === "scroll") return { kind: "scroll", down: said.down === true };
  if (said.kind === "link" && typeof said.href === "string" && siteOf(said.href)) return { kind: "link", href: said.href };
  return null;
}

/** The site a web address leads to, for "Open example.com?"; "" for anything that isn't http or https.
 *  "https://www.example.com/x" -> "www.example.com"; "mailto:a@example.com" -> ""; "nonsense" -> "" */
export function siteOf(href: string): string {
  try {
    const url = new URL(href);
    return /^https?:$/.test(url.protocol) ? url.host : "";
  } catch {
    return "";
  }
}
