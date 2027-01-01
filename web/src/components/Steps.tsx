import { useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import { useStyle } from "../theme";
import { postJSON } from "../api";
import { allowedPill, argLine, cutAtWord, metaLine, movedLine, outputHead, stepsCount, stepsLine, type Moved, type Tool } from "../steps";

export type { Tool };

// Past tense once a tool finished, present tense while it runs.
const TOOL_LABEL: Record<string, [string, string]> = {
  gmail_search: ["Searching mail", "Searched mail"], gmail_read: ["Reading the email", "Read the email"], gmail_read_thread: ["Reading the thread", "Read the thread"],
  gmail_label: ["Labelling", "Labelled"], gmail_create_draft: ["Drafting", "Drafted"], search_notes: ["Searching your notes", "Searched your notes"], search_everything: ["Searching your notes and photos", "Searched your notes and photos"],
  read_note: ["Reading a note", "Read a note"], task_add: ["Adding to your threads", "Added to your threads"], task_update: ["Updating a thread", "Updated a thread"],
  task_list: ["Checking threads", "Checked threads"], now: ["Checking the time", "Checked the time"], calendar_list_events: ["Checking calendar", "Checked calendar"],
  calendar_find_free: ["Looking for a slot", "Looked for a slot"], life_admin: ["Checking your ledger", "Checked your ledger"],
  fetch_memory: ["Recalling", "Recalled a memory"], recall: ["Looking back", "Looked back"], update_memory: ["Remembering", "Remembered that"],
  run_shell: ["Running a command", "Ran a command"], web_search: ["Searching the web", "Searched the web"], web_fetch: ["Reading a page", "Read a page"],
  gmail_send_draft: ["Sending", "Sent the email"], gmail_trash: ["Moving to Trash", "Moved to Trash"], calendar_create_event: ["Creating an event", "Created an event"],
  calendar_respond: ["Replying to the invite", "Replied to the invite"], market_history: ["Checking markets", "Checked markets"],
  speak: ["Recording", "Recorded"], browser_open: ["Opening the page", "Opened a page"], browser_click: ["Clicking", "Clicked"],
  browser_type: ["Typing", "Typed"], browser_scroll: ["Scrolling", "Scrolled"], browser_sign_in: ["Asking you to sign in", "Asked you to sign in"], find_images: ["Finding photos", "Found photos"], find_clips: ["Finding clips", "Found clips"],
  make_file: ["Making the file", "Made a file"], attach_file: ["Attaching", "Attached a file"],
  block_guide: ["Checking how to draw", "Checked how to draw"], show_blocks: ["Drawing", "Drew it"],
  make_slides: ["Making the slides", "Made the slides"], make_document: ["Writing the document", "Wrote the document"],
  load_skill: ["Loading a skill", "Loaded a skill"], unload_skill: ["Putting a skill away", "Put a skill away"],
  odie_features: ["Checking what I can do", "Checked what I can do"], related_notes: ["Finding related notes", "Found related notes"],
  quarterly_financials: ["Reading the results", "Read the results"], build_report: ["Building the report", "Built the report"],
  track: ["Starting a tracker", "Started a tracker"], list_trackers: ["Checking trackers", "Checked trackers"], stop_tracker: ["Stopping a tracker", "Stopped a tracker"],
  skill_guide: ["Reading the skill guide", "Read the skill guide"], read_skill: ["Reading a skill", "Read a skill"],
  draft_skill: ["Drafting a skill", "Drafted a skill"], install_skill: ["Installing a skill", "Installed a skill"],
};

/** A tool's step in words: its own label, else its name made readable, so a raw id never shows.
 *    {name: "web_search", done: true}           -> "Searched the web"
 *    {name: "GMAIL_FETCH_EMAILS", done: false}  -> "Using gmail fetch emails"
 *    {name: "GMAIL_FETCH_EMAILS", done: true}   -> "Used gmail fetch emails" */
export function toolLabel(t: Tool): string {
  if (t.name === "show_blocks" && t.done && sentBack(t)) return "Tidied the drawing";
  const known = TOOL_LABEL[t.name];
  if (known) return known[t.done ? 1 : 0];
  const words = t.name.replace(/[_-]+/g, " ").trim().toLowerCase();
  return `${t.done ? "Used" : "Using"} ${words}`;
}

/** Whether show_blocks sent a board back to be fixed ("Not drawn. Fix these…"): the model fixes it and draws again,
 *  so the step reads as a calm tidy-up, never as an error.
 *    {name: "show_blocks", result: "Not drawn. Fix these…"} -> true;  {…, result: "Drawn. Now write…"} -> false */
function sentBack(t: Tool): boolean {
  return (t.result ?? "").startsWith("Not drawn");
}

/** "Searched mail, checked calendar": each distinct step once, in the order it happened. */
export function stepsSummary(tools: Tool[]): string {
  const labels = [...new Set(tools.map((t) => toolLabel({ ...t, done: true })))];
  return labels.map((l, i) => (i ? l.charAt(0).toLowerCase() + l.slice(1) : l)).join(", ");
}

// How many characters of summary fit after "12 steps · " on a 390px phone at 13.5px semibold (measured in the browser).
const SUMMARY_FITS = 30;

/** The pill's colours by who let the step run: your tap in the brand's tint, a pass in green, a refusal in red, a
 * lapsed card muted.
 *    allowed {by: "you"} -> brand tint (even when it never ran);  allowed {by: "pass"}, "chat" or "lock" -> green;
 *    allowed {by: "lapsed"} -> muted;  allowed {by: "no"}, or state "no" alone -> red */
function pillTone(t: Tool): string {
  const by = t.allowed?.by;
  if (by === "you") return "bg-ember-tint text-ember-text";
  if (by === "lapsed") return "bg-well text-muted";
  if (by === "pass" || by === "chat" || by === "lock") return "bg-good-tint text-good";
  return "bg-bad-tint text-bad";
}

/** Whether a step has output to open: it ran (not refused), printed something, and made no file.
 *    run_shell, result "a.txt\nb.txt"   -> yes (a tap shows the two lines)
 *    run_shell, result ""                -> no  (its meta line says No output)
 *    run_shell, state "no"               -> no  (it never ran)
 *    speak, made a file                  -> no  (the file's own card shows what it made)
 *    now, no result (old history)        -> no */
function hasOutput(t: Tool): boolean {
  if (t.state === "no") return false;
  if (t.made) return false;
  return outputHead(t.result ?? "").head !== "";
}

/** The tick, or a spinner while the step runs or waits for your tap, or a cross when it never ran, or an empty ring
 * when its answer never came. */
function StepMark({ t, spinning }: { t: Tool; spinning: boolean }) {
  if (spinning) {
    const waiting = t.state === "wait";
    return <span role="img" aria-label={waiting ? "Waiting" : "Running"} className="size-3.5 shrink-0 rounded-full border-[1.5px] border-line-2 border-t-ink-2 animate-spin" />;
  }
  if (t.state === "lost") return <span role="img" aria-label="No result" className="size-3.5 shrink-0 rounded-full border-[1.5px] border-line-2" />;
  const refused = t.state === "no";
  const tone = refused ? "bg-bad-tint text-bad" : "bg-good-tint text-good";
  return <span className={`grid size-3.5 shrink-0 place-items-center rounded-full ${tone}`}><Icon name={refused ? "x" : "check"} size={12} /></span>;
}

/** One step of the opened trace, as a receipt: what it was, who let it run, what it was asked, and (on a tap) what it
 * printed. Old history knows only the name, so then it is the label alone. */
function StepRow({ t, spinning, delay }: { t: Tool; spinning: boolean; delay: number }) {
  const [argWhole, setArgWhole] = useState(false);
  const [outOpen, setOutOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const arg = argLine(t);
  const meta = metaLine(t);
  const pill = allowedPill(t);
  const openable = hasOutput(t);
  const result = t.result ?? "";
  const { head, rest } = outputHead(result);
  const whole = outputHead(result, Number.POSITIVE_INFINITY).head;
  const total = whole.split("\n").length;
  const shown = showAll ? whole : head;
  const mono = t.name === "run_shell";
  const toggleOutput = () => setOutOpen(!outOpen);

  const headline = (
    <>
      <StepMark t={t} spinning={spinning} />
      <span className={`min-w-0 truncate font-semibold ${t.state === "no" ? "text-muted" : "text-ink"}`}>{toolLabel(t)}</span>
      {pill && <span className={`ml-auto shrink-0 rounded-full px-[7px] py-[2px] text-tiny font-semibold whitespace-nowrap ${pillTone(t)}`}>{pill}</span>}
    </>
  );
  const headClass = "flex min-h-7 items-center gap-2 text-left text-small";
  return (
    <div data-step className="trace-row flex flex-col gap-[3px] py-1" style={{ animationDelay: `${delay}ms` }}>
      {openable
        ? <button type="button" aria-expanded={outOpen} onClick={toggleOutput} className={`${headClass} w-full transition-opacity active:opacity-60`}>{headline}</button>
        : <div className={`${headClass} w-full`}>{headline}</div>}
      {arg && (
        <button type="button" data-arg aria-expanded={argWhole} onClick={() => setArgWhole(!argWhole)}
          className="block w-full rounded-inner bg-well px-2 py-[5px] text-left text-caption leading-[1.45] text-ink-2">
          {/* the font sits on the span: the app's own rule gives every button the body font */}
          <span className={`block ${mono ? "font-mono" : ""} ${argWhole ? "whitespace-pre-wrap break-all" : "truncate"}`}>{arg}</span>
        </button>
      )}
      {meta && !outOpen && (openable
        ? <button type="button" onClick={toggleOutput} className="w-fit text-left text-caption text-muted transition-opacity active:opacity-60">{meta}</button>
        : <span className="text-caption text-muted">{meta}</span>)}
      {outOpen && (
        <div className="trace-row rounded-inner border border-line bg-surface-2 px-[9px] py-[7px]">
          <pre className="m-0 overflow-x-auto font-mono text-caption leading-[1.5] text-ink-2">{shown}</pre>
          {!showAll && rest > 0 && (
            <button type="button" onClick={() => setShowAll(true)} className="mt-1 block text-caption font-semibold text-ember-text">Show all {total} lines</button>
          )}
        </div>
      )}
    </div>
  );
}

/** "Moved 4 files to Pictures · Undo", in sight under a reply's steps: the command ran without a card, so taking it
 * back is one tap. When the server can't (a file changed since), its words take the line's place. */
function MovedRow({ moved, callId }: { moved: Moved; callId: string }) {
  const [undone, setUndone] = useState(moved.undone);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState("");
  async function undo() {
    setBusy(true);
    try {
      await postJSON("/api/shell/move-back", { session_id: moved.chat, call_id: callId });
      setUndone(true);
    } catch (e) {
      setRefused(e instanceof Error ? e.message : "That didn't work.");
    }
    setBusy(false);
  }
  const line = refused || movedLine({ ...moved, undone });
  return (
    <div className="flex min-h-9 max-w-full items-center gap-2 px-1 text-small text-ink-2">
      <span role="status" className="min-w-0">{line}</span>
      {!undone && !refused && (
        <button type="button" disabled={busy} onClick={undo} className="min-h-9 shrink-0 px-2 font-semibold text-accent disabled:opacity-50">Undo</button>
      )}
    </div>
  );
}

/** What the assistant did, as a trace (after Beautiful UI's ThinkingState, MIT, © 2026 Shane Levine): a shimmering
 * header while it works, steps fading in along a thin line (spinner, then a tick), and once done a quiet summary that
 * opens to show them again. `more`: something else the reply made, joined to the same line once it is done
 * ("26 steps · 8 screenshots"), that opens its own detail under the line. */
export function Steps({ tools, running, more, worked }: {
  tools: Tool[]; running: boolean; more?: { label: string; detail: ReactNode };
  /** Seconds from the first step to the reply's first words, when the app timed them. */
  worked?: number;
}) {
  const [manual, setManual] = useState<boolean | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const crisp = useStyle() === "crisp";
  if (!tools.length) return null;
  const current = [...tools].reverse().find((t) => !t.done);
  const working = running && !!current;
  const open = manual ?? working;  // open while it works, folds itself when done; a tap decides from then on
  // While it works: the step running now. Once done: the count, then what it did, cut at a word to fit one line; with
  // something joined beside it, the count alone, so both fit on a phone's line.
  const joined = more && !working ? more : null;
  let title = working ? `${toolLabel(current!)}…` : cutAtWord(stepsSummary(tools), SUMMARY_FITS);
  if (joined) title = stepsCount(tools.length);
  // Crisp: the line is a small well chip, what it did over the count (or the step running now over "Working"), and
  // the opened list sits in a well under it.
  const count = stepsCount(tools.length);
  let chipSub = stepsLine(tools.length, worked);
  if (working) chipSub = `Working · ${count}`;
  const chip = (
    <button type="button" onClick={() => setManual(!open)} aria-expanded={open}
      className="steps-chip press flex w-fit max-w-full min-h-9 items-center gap-2.5 text-left">
      <Icon name="spark" size={16} filled className={`shrink-0 text-muted ${working ? "breathe" : ""}`} />
      <span className="flex min-w-0 flex-col">
        <span role="status" className="truncate text-ui leading-[18px] font-medium text-ink">{working ? `${toolLabel(current!)}…` : cutAtWord(stepsSummary(tools), SUMMARY_FITS)}</span>
        <span className="truncate text-caption leading-4 text-muted">{chipSub}</span>
      </span>
      <span className="flex shrink-0 text-muted fold-chevron" style={{ transform: open ? "rotate(90deg)" : "none" }}>
        <Icon name="next" size={12} />
      </span>
    </button>
  );
  return (
    <div className="flex flex-col py-0.5">
      <div className="flex max-w-full items-center gap-1.5">
      {crisp ? chip : (
      <button type="button" onClick={() => setManual(!open)} aria-expanded={open}
        className="-mx-1.5 flex w-fit max-w-full min-h-9 items-center gap-2 rounded-inner px-1.5 py-1 text-left active:bg-well">
        <Icon name="spark" size={16} filled className={`shrink-0 ${working ? "text-ink-2" : "text-dim"}`} />
        {!working && !joined && <span className="shrink-0 text-caption text-dim">{stepsLine(tools.length, worked)} ·</span>}
        <span role="status" className={`min-w-0 truncate text-ui font-semibold ${working ? "shimmer-text" : "text-ink-2 trace-fade"}`}>{title}</span>
        <span className="flex shrink-0 text-dim transition-transform duration-300" style={{ transform: open ? "rotate(180deg)" : "none" }}>
          <Icon name="expand" size={12} />
        </span>
      </button>
      )}
      {joined && (
        <>
          <span aria-hidden="true" className="text-dim">·</span>
          <button type="button" onClick={() => setMoreOpen(!moreOpen)} aria-expanded={moreOpen}
            className="flex min-h-9 min-w-0 items-center gap-1 rounded-inner px-1.5 text-left text-ui font-semibold text-ink-2 active:bg-well">
            <span className="truncate">{joined.label}</span>
            <span className="flex shrink-0 text-dim transition-transform duration-200 motion-reduce:transition-none" style={{ transform: moreOpen ? "rotate(90deg)" : "none" }}>
              <Icon name="next" size={12} />
            </span>
          </button>
        </>
      )}
      </div>
      <div className="steps-fold grid" style={{ gridTemplateRows: open ? "1fr" : "0fr", opacity: open ? 1 : 0 }}>
        <div className="overflow-hidden">
          <div className={crisp ? "steps-list relative mt-1.5" : "relative mt-0.5 ml-[6px] pl-4"}>
            <span aria-hidden="true" className="absolute left-[2px] top-1 bottom-2 w-px bg-line-2" />
            <div className="flex flex-col py-1">
              {tools.map((t, i) => (
                <StepRow key={t.id ?? i} t={t} spinning={(running && !t.done) || t.state === "wait"} delay={Math.min(i, 6) * 60} />
              ))}
            </div>
          </div>
        </div>
      </div>
      {tools.map((t) => (t.moved && t.id ? <MovedRow key={`moved-${t.id}`} moved={t.moved} callId={t.id} /> : null))}
      {joined && moreOpen && <div className="mt-1.5 flex flex-col gap-2.5">{joined.detail}</div>}
    </div>
  );
}
