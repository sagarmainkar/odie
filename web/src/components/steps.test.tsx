// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Steps, stepsSummary, toolLabel } from "./Steps";
import { cutAtWord, stepsCount, type Tool } from "../steps";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("steps", () => {
  it("labels by tense", () => {
    expect(toolLabel({ name: "gmail_search", done: false })).toBe("Searching mail");
    expect(toolLabel({ name: "gmail_search", done: true })).toBe("Searched mail");
    expect(toolLabel({ name: "mystery", done: true })).toBe("Used mystery");          // never a raw id
    expect(toolLabel({ name: "GMAIL_FETCH_EMAILS", done: false })).toBe("Using gmail fetch emails");
    expect(toolLabel({ name: "load_skill", done: true })).toBe("Loaded a skill");
    expect(toolLabel({ name: "find_clips", done: false })).toBe("Finding clips");
    expect(toolLabel({ name: "find_clips", done: true })).toBe("Found clips");
  });
  it("says drawing calmly, and a board sent back to fix as a tidy-up, never an error", () => {
    expect(toolLabel({ name: "show_blocks", done: false })).toBe("Drawing");
    expect(toolLabel({ name: "show_blocks", done: true, result: 'Drawn. Now write your reply…\n::blocks{id="3f9a"}' })).toBe("Drew it");
    const sentBack: Tool = { name: "show_blocks", done: true, result: "Not drawn. Fix these and call show_blocks again:\n- 0: …" };
    expect(toolLabel(sentBack)).toBe("Tidied the drawing");
    expect(stepsSummary([sentBack, { name: "show_blocks", done: true, result: "Drawn." }])).toBe("Tidied the drawing, drew it");
  });
  it("summarises unique steps", () => {
    expect(stepsSummary([{ name: "gmail_search", done: true }, { name: "gmail_search", done: true }, { name: "calendar_list_events", done: true }]))
      .toBe("Searched mail, checked calendar");
  });
  it("counts the steps in words", () => {
    expect(stepsCount(1)).toBe("1 step");
    expect(stepsCount(4)).toBe("4 steps");
  });
  it("cuts a long summary at a word, never mid-word, and drops a dangling comma", () => {
    expect(cutAtWord("Checked trackers, looked back, checked the time", 30)).toBe("Checked trackers, looked back…");
    expect(cutAtWord("Searched the web, remembered that", 40)).toBe("Searched the web, remembered that");  // fits: whole
    expect(cutAtWord("Searched the web, remembered that", 20)).toBe("Searched the web…");
    expect(cutAtWord("Supercalifragilisticexpialidocious", 10)).toBe("Supercali…");  // one long word: cut it
  });
});

describe("the folded steps line", () => {
  const four: Tool[] = [
    { name: "list_trackers", done: true }, { name: "recall", done: true }, { name: "now", done: true }, { name: "web_search", done: true },
  ];
  it("puts the count first, then the summary cut at a word", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<Steps tools={four} running={false} />));
    unmount = () => act(() => root.unmount());
    const header = host.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    expect(header.textContent?.startsWith("4 steps ·")).toBe(true);  // the count comes before the summary
    const summary = header.querySelector("[role=status]")!.textContent ?? "";
    expect(summary).toBe("Checked trackers, looked back…");
    expect(stepsSummary(four).startsWith(summary.replace(/…$/, ""))).toBe(true);
    if (summary.endsWith("…")) expect(stepsSummary(four).charAt(summary.length - 1)).toMatch(/[ ,]/);  // the cut is at a word's end
  });
});

const at = new Date(2026, 10, 5, 10, 42).toISOString();  // 10:42 in this computer's own time zone
const listing = Array.from({ length: 38 }, (_, i) => `file-${i + 1}.txt`).join("\n");
const receipt: Tool[] = [
  { name: "run_shell", id: "c1", done: true, state: "done", args: { command: "ls -la ~/Downloads" }, result: listing, allowed: { by: "pass" } },
  { name: "run_shell", id: "c2", done: true, state: "done", args: { command: "mkdir -p ~/Downloads/old" }, result: "", allowed: { by: "you", at } },
  { name: "web_search", id: "c3", done: true, state: "done", args: { query: "clear Downloads" }, result: "r1\nr2\nr3\nr4\nr5" },
  { name: "run_shell", id: "c4", done: true, state: "no", args: { command: "rm -rf ~/Downloads/old" }, result: "", allowed: { by: "no", at } },
];

let unmount: (() => void) | null = null;
afterEach(() => { unmount?.(); unmount = null; document.body.innerHTML = ""; });

async function openTrace(tools: Tool[], running = false) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<Steps tools={tools} running={running} />));
  unmount = () => act(() => root.unmount());
  const header = host.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
  if (header.getAttribute("aria-expanded") === "false") await act(async () => header.click());
  return host;
}

const stepsIn = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-step]")];
const buttonNamed = (el: HTMLElement, text: string) => [...el.querySelectorAll("button")].find((b) => b.textContent?.includes(text));
const argText = (step: HTMLElement) => step.querySelector<HTMLElement>("[data-arg] span")!;

describe("the opened receipt", () => {
  it("shows each step's argument line and who let it run", async () => {
    const host = await openTrace(receipt);
    const [pass, you, search, no] = stepsIn(host);
    expect(pass.textContent).toContain("ls -la ~/Downloads");
    expect(pass.textContent).toContain("ran on its own");
    expect(you.textContent).toContain("mkdir -p ~/Downloads/old");
    expect(you.textContent).toContain("You allowed · 10:42");
    expect(search.textContent).toContain('"clear Downloads"');
    expect(search.textContent).not.toMatch(/You allowed|pass|You said no/);  // no tap was needed: no pill
    expect(no.textContent).toContain("You said no");
    expect(no.textContent).toContain("Not run");
  });

  it("sets a shell command in mono and a search in the body font", async () => {
    const host = await openTrace(receipt);
    const [pass, , search] = stepsIn(host);
    expect(argText(pass).className).toContain("font-mono");
    expect(argText(search).className).not.toContain("font-mono");
  });

  it("cuts the argument line to one line, and a tap shows it whole", async () => {
    const host = await openTrace(receipt);
    const arg = buttonNamed(stepsIn(host)[0], "ls -la")!;
    expect(argText(stepsIn(host)[0]).className).toContain("truncate");
    await act(async () => arg.click());
    expect(argText(stepsIn(host)[0]).className).not.toContain("truncate");
    expect(arg.getAttribute("aria-expanded")).toBe("true");
    expect(stepsIn(host)[0].querySelector("pre")).toBeNull();  // the argument's tap is its own: the output stays shut
  });

  it("shows a spinner and Waiting for your tap on a step waiting for a tap", async () => {
    const waiting: Tool[] = [{ name: "run_shell", id: "c1", done: false, state: "wait", args: { command: "rm a.txt" } }];
    const host = await openTrace(waiting);
    const [step] = stepsIn(host);
    expect(step.querySelector('[aria-label="Waiting"]')).not.toBeNull();
    expect(step.textContent).toContain("Waiting for your tap");
    expect(step.querySelector("pre")).toBeNull();
  });

  it("a step whose answer never came says No result, with no spinner and no pill", async () => {
    const host = await openTrace([{ name: "run_shell", id: "c1", done: true, state: "lost", args: { command: "sleep 100" }, result: "" }]);
    const [step] = stepsIn(host);
    expect(step.textContent).toContain("No result");
    expect(step.querySelector(".animate-spin")).toBeNull();
    expect(step.textContent).not.toMatch(/You allowed|pass|You said no|Lapsed/);
  });

  it("a card that lapsed shows Not run and a Lapsed pill, with no spinner", async () => {
    const host = await openTrace([{ name: "run_shell", id: "c1", done: true, state: "no", args: { command: "ls" }, result: "", allowed: { by: "lapsed", at } }]);
    const [step] = stepsIn(host);
    expect(step.textContent).toContain("Not run");
    expect(step.textContent).toContain("Lapsed");
    expect(step.querySelector(".animate-spin")).toBeNull();
  });

  it("a step that made a file says so and offers no output (the card it made shows below)", async () => {
    const host = await openTrace([{ name: "speak", id: "c1", done: true, state: "done", args: { text: "good morning" }, result: "The memo is under your reply.", made: true }]);
    const [step] = stepsIn(host);
    expect(step.textContent).toContain("Made a file");
    expect(step.textContent).not.toContain("tap to see");
    expect(step.querySelector("[aria-expanded]:not([data-arg])")).toBeNull();  // nothing to open
  });

  it("a tap on a step shows the first 12 lines of its output and Show all; that shows everything", async () => {
    const host = await openTrace(receipt);
    const step = stepsIn(host)[0];
    expect(step.querySelector("pre")).toBeNull();
    expect(step.textContent).toContain("38 lines · tap to see them");
    await act(async () => buttonNamed(step, "Ran a command")!.click());
    const pre = step.querySelector("pre")!;
    expect(pre.textContent!.split("\n")).toHaveLength(12);
    expect(pre.textContent).toContain("file-12.txt");
    expect(pre.textContent).not.toContain("file-13.txt");
    const showAll = buttonNamed(step, "Show all 38 lines")!;
    await act(async () => showAll.click());
    expect(step.querySelector("pre")!.textContent!.split("\n")).toHaveLength(38);
    expect(buttonNamed(step, "Show all")).toBeUndefined();
  });

  it("the meta line opens the output too, and a short output has no Show all", async () => {
    const host = await openTrace(receipt);
    const search = stepsIn(host)[2];
    await act(async () => buttonNamed(search, "5 lines")!.click());
    expect(search.querySelector("pre")!.textContent).toBe("r1\nr2\nr3\nr4\nr5");
    expect(buttonNamed(search, "Show all")).toBeUndefined();
  });

  it("a step you said no to has no output region", async () => {
    const host = await openTrace(receipt);
    const no = stepsIn(host)[3];
    const header = buttonNamed(no, "Ran a command");
    if (header) await act(async () => header.click());
    expect(no.querySelector("pre")).toBeNull();
    expect(no.querySelector("[aria-expanded]:not([data-arg])")).toBeNull();  // nothing to open
  });

  it("a step with no output says so and opens nothing", async () => {
    const host = await openTrace(receipt);
    const you = stepsIn(host)[1];
    expect(you.textContent).toContain("No output");
    expect(you.querySelector("[aria-expanded]:not([data-arg])")).toBeNull();
  });

  it("still renders a tool it has no label for", async () => {
    const host = await openTrace([{ name: "GMAIL_FETCH_EMAILS", id: "c1", done: true, state: "done", args: { max: 3 }, result: "one" }]);
    const [step] = stepsIn(host);
    expect(step.textContent).toContain("Used gmail fetch emails");
    expect(step.textContent).toContain("max: 3");
  });

  it("renders old name-only history as just the label", async () => {
    const host = await openTrace([{ name: "now", done: true }]);
    const [step] = stepsIn(host);
    expect(step.textContent).toBe("Checked the time");
    expect(step.querySelectorAll("button")).toHaveLength(0);
  });
});

describe("screenshots joined to the steps line", () => {
  let host: HTMLDivElement | null = null;
  afterEach(() => { host?.remove(); host = null; });
  it("shows '26 steps · 8 screenshots' on one line, each part opening its own detail", () => {
    host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const tools: Tool[] = Array.from({ length: 26 }, () => ({ name: "browser_open", done: true }));
    act(() => root.render(<Steps tools={tools} running={false} more={{ label: "8 screenshots", detail: <p data-shots>the strip</p> }} />));
    const buttons = host.querySelectorAll("button[aria-expanded]");
    expect(buttons).toHaveLength(2);
    expect(buttons[0].textContent).toContain("26 steps");
    expect(buttons[1].textContent).toBe("8 screenshots");
    expect(host.querySelector("[data-shots]")).toBeNull();
    act(() => (buttons[1] as HTMLButtonElement).click());
    expect(host.querySelector("[data-shots]")?.textContent).toBe("the strip");
    expect(buttons[0].getAttribute("aria-expanded")).toBe("false");  // the steps stay folded
    act(() => root.unmount());
  });
  it("keeps the running step alone while Odie works", () => {
    host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(<Steps tools={[{ name: "web_search", done: false }]} running more={{ label: "8 screenshots", detail: null }} />));
    expect(host.textContent).not.toContain("screenshots");
    act(() => root.unmount());
  });
});
