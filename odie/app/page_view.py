"""A made web page (.html), shown live inside Odie: the page the app puts in its frame.

The page can hold anything a model wrote after reading a mail or a website, so it runs in a locked box:

- It has no address of its own (the "sandbox" policy): it can't read Odie's cookies, its data or the app around it.
- It can't reach the internet, so nothing on it can be sent out: no requests, pictures, forms or trips to another
  page (the app's own policy, frame-src in web/index.html, stops the last one).
- Two ways out are not covered by any policy, so the page has neither: video calls (RTCPeerConnection, which a frame
  inside the page would bring back) and <link> tags, which can call a site by name before anything is loaded. Their
  tags are renamed, and Trusted Types keep scripts from writing new ones. A browser without Trusted Types (Safari
  before 26) leaves a page that tries hard a narrow way out.
- "Load from the web" in the app opens the same page with https addresses allowed, when he wants its web pictures or
  libraries. That takes a pass (web_pass) only the app can ask for, so the page can't turn it on itself.
- A tap on a link asks the app, which names the site and waits for a second tap.

A small script goes in front of the page's own. It tells the app what the app can't see through the frame: a tapped
link, which way the page is scrolled, Escape, and that something from the web was held back."""
from __future__ import annotations

import re
import secrets
import time

PAGE_EXTENSIONS = ("html", "htm")
DOCTYPE = re.compile(rb"\A(?:\xef\xbb\xbf)?\s*<!doctype[^>]*>", re.IGNORECASE)

SHUT_TAGS = re.compile(rb"<(/?)(iframe|frame|object|embed|link)\b", re.IGNORECASE)
PASS_SECONDS = 300  # how long a "Load from the web" pass opens its page
_passes: dict[str, tuple[str, float]] = {}  # pass -> (the page's media id, when it ends)

# Only in a page closed to the web. The "default" Trusted Types policy sees every string a script turns into HTML and
# renames the same tags; it refuses a frame's own document (srcdoc) and document.write, which can hand a tag over in
# pieces. A library that makes its own policy gets plain strings back, which then go through this one.
LOCK = b"""
  for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "XSLTProcessor"]) delete window[name];
  const shut = /^(iframe|frame|object|embed|link)$/i;
  for (const [name, at] of [["createElement", 0], ["createElementNS", 1]]) {
    const make = Document.prototype[name];
    Document.prototype[name] = function (...given) {
      const tag = String(given[at]);
      given[at] = shut.test(tag.split(":").pop()) ? "x-" + tag.split(":").pop() : tag;
      return make.apply(this, given);
    };
  }
  if (window.trustedTypes) {
    trustedTypes.createPolicy("default", {
      createHTML: (html, type, sink) => (/srcdoc|write/i.test(sink) ? null
        : html.replace(/<(\\/?)(?:[\\w.-]+:)?(iframe|frame|object|embed|link)\\b/gi, "<$1x-$2")),
      createScript: (code) => code,
      createScriptURL: (url) => url,
    });
    const plain = (name) => ({ name, createHTML: String, createScript: String, createScriptURL: String });
    Object.defineProperty(trustedTypes, "createPolicy", { value: plain });
  }
  addEventListener("DOMContentLoaded", () => {
    if (document.querySelector('x-link[href^="http"], x-iframe[src^="http"]')) tell({ kind: "held-back" });
  });
"""

# localStorage throws in a page with no address, which would stop a to-do page at its first line: it gets one that
# lasts as long as the page is open.
HELPER = b"""<script>(() => {
  const tell = (message) => parent.postMessage({ odiePage: true, ...message }, "*");
  /*lock*/
  try { void window.localStorage; } catch {
    for (const name of ["localStorage", "sessionStorage"]) {
      const kept = new Map();
      const store = {
        getItem: (key) => kept.get(String(key)) ?? null,
        setItem: (key, value) => { kept.set(String(key), String(value)); },
        removeItem: (key) => { kept.delete(String(key)); },
        clear: () => kept.clear(),
        key: (index) => [...kept.keys()][index] ?? null,
        get length() { return kept.size; },
      };
      Object.defineProperty(window, name, { value: store, configurable: true });
    }
  }
  addEventListener("click", (event) => {
    const link = event.target.closest?.("a[href]");
    if (!link || event.defaultPrevented) return;
    const written = link.getAttribute("href").trim();
    if (written.startsWith("#") || written.startsWith("javascript:")) return;
    event.preventDefault();
    if (/^https?:/i.test(written)) tell({ kind: "link", href: link.href });
  });
  let last = 0;
  addEventListener("scroll", (event) => {
    const box = event.target === document ? document.scrollingElement : event.target;
    const top = box.scrollTop;
    const atEnd = top + box.clientHeight >= box.scrollHeight - 24;
    if (Math.abs(top - last) < 6 && !atEnd) return;
    tell({ kind: "scroll", down: top > last && top > 20 && !atEnd });
    last = top;
  }, { capture: true, passive: true });
  addEventListener("keydown", (event) => { if (event.key === "Escape") tell({ kind: "escape" }); });
  addEventListener("securitypolicyviolation", (event) => {
    if (/^https?:/.test(event.blockedURI)) tell({ kind: "held-back" });
  });
})();</script>"""


def is_page(filename: str) -> bool:
    """Whether a made file is a web page the app can show live, by its extension.
    "Goa weekend.html" -> True; "old.HTM" -> True; "notes.md" -> False; "html" (no extension) -> False."""
    stem, dot, extension = filename.rpartition(".")
    if not dot:
        return False
    return extension.lower() in PAGE_EXTENSIONS


def prepared(page: bytes, from_web: bool) -> bytes:
    """The page as the frame gets it: the helper script first, after its doctype (before it, the browser would draw the
    page by the rules of the 1990s), and in a page closed to the web, the lock and no frames or links.
      closed:   b"<!doctype html><p>Hi<iframe>" -> b"<!doctype html><script>...</script><p>Hi<x-iframe>"
      from_web: the same page, with its <iframe> as written."""
    doctype = DOCTYPE.match(page)
    start = doctype.end() if doctype else 0
    if from_web:
        return page[:start] + HELPER.replace(b"/*lock*/", b"") + page[start:]
    return page[:start] + HELPER.replace(b"/*lock*/", LOCK) + without_shut_tags(page[start:])


def without_shut_tags(page: bytes) -> bytes:
    """The page's frames and links made harmless: the browser doesn't know "x-link", so it does nothing for it.
    b'<link rel="preconnect" href="...">' -> b'<x-link rel="preconnect" href="...">'."""
    return SHUT_TAGS.sub(rb"<\1x-\2", page)


def web_pass(mid: str) -> str:
    """A pass for "Load from the web" on one page, good for PASS_SECONDS. The app asks for it with a POST; the page
    can't, since it can make no requests."""
    now = time.monotonic()
    for old in [key for key, (_, ends) in _passes.items() if ends < now]:
        del _passes[old]
    key = secrets.token_urlsafe(16)
    _passes[key] = (mid, now + PASS_SECONDS)
    return key


def may_load_from_web(mid: str, key: str) -> bool:
    """Whether a request for a page may open it with web loads on: only with a live pass for that same page.
    the app's fresh pass for page a -> True for a, False for page b;  "1", "" or a pass that ended -> False."""
    held = _passes.get(key)
    if held is None:
        return False
    page, ends = held
    return page == mid and time.monotonic() < ends


def policy(from_web: bool) -> str:
    """The page's Content-Security-Policy. `from_web` False: only what is inside the file itself. True: https
    addresses too. Either way it has no address of its own, sends no forms, and only Odie may frame it."""
    web = " https:" if from_web else ""
    connect = "https:" if from_web else "'none'"
    rules = [
        "sandbox allow-scripts allow-forms",
        "default-src 'none'",
        f"script-src 'unsafe-inline' 'unsafe-eval' blob: data:{web}",
        f"style-src 'unsafe-inline' data:{web}",
        f"img-src data: blob:{web}",
        f"font-src data:{web}",
        f"media-src data: blob:{web}",
        "worker-src blob:",
        f"connect-src {connect}",
        "form-action 'none'",
        "base-uri 'none'",
        "frame-ancestors 'self'",
    ]
    if not from_web:
        rules += ["require-trusted-types-for 'script'", "trusted-types default"]
    return "; ".join(rules)
