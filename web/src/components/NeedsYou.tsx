import { AnimatePresence, motion } from "framer-motion";
import { BusyLabel } from "./BusyLabel";
import { CardSkeleton } from "./Skeleton";
import { SwipeCard, type SwipeSide } from "./SwipeCard";
import { useRef, useState, type ReactNode } from "react";
import { badgeTone, busyWord, buttonsOf, knowsAction, menuItems, splitReady, swipesAway, tileColour, type Need, type NeedAction, type WatchNote } from "../needs";
import { mediaUrl } from "../media";
import { Tile } from "./Tile";
import { Icon } from "./Icon";
import type { IconName } from "../icons";
import { Tooltip } from "./Tooltip";
import { WatchClosed, type WatchClosedItem } from "./WatchClosed";
import type { JobDone, LoopDone } from "../pulse";
import { fresh } from "../freshness";
import { pulseTaps, useListChanged } from "../tapGuard";
import { cardTapped } from "../morph";

const ask = (q: string, card: Element | null) => {
  if (!pulseTaps.ok()) return;  // the card under the finger may have just moved there
  cardTapped(card);  // so the card grows into the chat (morph.ts)
  location.hash = `#chat?q=${encodeURIComponent(q)}`;
};

/** A Pulse's "Needs you": one card per thing to act on (a loop of Odie's ledger: whatever the watch found, one card per
 * real thing), Odie's jobs, and the user's own reminders. Each card has its move, Done and (mostly) Later. A loop's card
 * also has "Why?" (its evidence, each line with its time), shown in place, and a small "⋯" menu: Split (when two
 * things were wrongly made one, he picks the lines that belong to the other and they become a card of their own),
 * Less like this (his Quiet rule) and Forget this (asked first: the loop and its evidence are deleted). A
 * tested pull request's card has "Show failures" when tests fail. What was done folds into one "done today" line: the
 * watch's notes (with any files), what it closed and Odie's loops closed (with Reopen), and jobs that finished.
 * folds: what isn't a card ("Good to know", "Not yet": PulseFolds), under the cards.
 * open: start unfolded (tests). */
export function NeedsYou({ items, footer, closed, notes = [], loopsDone = [], jobsDone = [], onAct, onReopen, onReopenLoop, onSplit, onMenu, open = false, empty, folds }: {
  items: Need[] | null; footer: string; closed: WatchClosedItem[]; notes?: WatchNote[]; loopsDone?: LoopDone[]; jobsDone?: JobDone[];
  onAct: (need: Need, act: NeedAction) => Promise<void> | void; onReopen: (id: number) => void; onReopenLoop?: (id: number) => void;
  onSplit?: (loopId: number, eventIds: number[]) => Promise<void> | void;
  onMenu?: (need: Need, act: NeedAction) => Promise<void> | void;  // Less like this, Forget this
  open?: boolean; empty?: string; folds?: ReactNode;
}) {
  const [showClosed, setShowClosed] = useState(open);
  const [unfolded, setUnfolded] = useState<Record<string, "why" | "output" | "menu" | "split" | "forget" | undefined>>({});
  const [picked, setPicked] = useState<Record<string, number[]>>({});  // ref -> the Why? lines picked for Split
  const [wholeStep, setWholeStep] = useState<Record<string, boolean>>({});  // "<ref>:<i>" -> the step's command shown whole
  const [needsNewer, setNeedsNewer] = useState<Record<string, boolean>>({});  // ref -> a tapped button this app doesn't know
  const [busy, setBusy] = useState<Record<string, string>>({});  // ref -> the tapped button's action while its call runs
  const running = useRef(new Set<string>());  // the same, at once: a double tap's second click comes before a redraw
  useListChanged((items ?? []).map((n) => n.ref).join(" "));
  useListChanged(`${closed.map((c) => c.id).join(" ")} | ${loopsDone.map((l) => l.id).join(" ")}`);  // Reopen rows move up too
  const toggle = (ref: string, what: "why" | "output" | "menu" | "split" | "forget") => setUnfolded((u) => ({ ...u, [ref]: u[ref] === what ? undefined : what }));
  const pick = (ref: string, id: number) => setPicked((m) => {
    const now = m[ref] ?? [];
    return { ...m, [ref]: now.includes(id) ? now.filter((x) => x !== id) : [...now, id] };
  });
  // Split, for the card it was drawn with: the picked lines become a card of their own. Busy like Merge: the card
  // stays in place until the server answers and the list is re-read.
  const split = async (n: Need, loopId: number) => {
    const ids = picked[n.ref] ?? [];
    if (!onSplit || !pulseTaps.ok() || running.current.has(n.ref) || !splitReady(ids.length, n.evidence?.length ?? 0)) return;
    running.current.add(n.ref);
    setBusy((m) => ({ ...m, [n.ref]: "split" }));
    try {
      await onSplit(loopId, ids);
      setUnfolded((u) => ({ ...u, [n.ref]: undefined }));
      setPicked((m) => ({ ...m, [n.ref]: [] }));
    } finally {
      running.current.delete(n.ref);
      setBusy((m) => {
        const rest = { ...m };
        delete rest[n.ref];
        return rest;
      });
    }
  };
  // The card's small menu: Split opens its chooser, Forget asks first; Less like this goes at once (his rule shows in
  // Pulse's Quiet list, where he can delete it). Busy like Merge until the server answers and the list is re-read.
  const menuTap = (n: Need, m: NeedAction) => {
    if (!pulseTaps.ok()) return;
    if (m.action === "split") { toggle(n.ref, "split"); return; }
    if (m.action === "forget") { toggle(n.ref, "forget"); return; }
    void menuRun(n, m);
  };
  const menuRun = async (n: Need, m: NeedAction | undefined) => {
    if (!m || !onMenu || running.current.has(n.ref)) return;
    running.current.add(n.ref);
    setBusy((b) => ({ ...b, [n.ref]: m.action }));
    try {
      await onMenu(n, m);
      setUnfolded((u) => ({ ...u, [n.ref]: undefined }));
    } finally {
      running.current.delete(n.ref);
      setBusy((b) => {
        const rest = { ...b };
        delete rest[n.ref];
        return rest;
      });
    }
  };
  // A tap, on the card `n` this button was drawn with (by its ref, never its place). Ignored just after the cards
  // moved, or while this card's call runs. "Show failures" unfolds the output here; an action this app doesn't know
  // says the card needs the new version; Merge, Use this, Allow, Retry and Keep it keep the card in place and busy
  // until the server answers and the list is re-read; the rest go to the screen at once (Today's act).
  const tap = async (n: Need, a: NeedAction) => {
    if (!pulseTaps.ok()) return;
    if (running.current.has(n.ref)) return;
    if (a.action === "show_output") { toggle(n.ref, "output"); return; }
    if (!knowsAction(a.action)) { setNeedsNewer((m) => ({ ...m, [n.ref]: true })); return; }
    if (!busyWord(a.action)) { void onAct(n, a); return; }
    running.current.add(n.ref);
    setBusy((m) => ({ ...m, [n.ref]: a.action }));
    try {
      await onAct(n, a);
    } finally {
      running.current.delete(n.ref);
      setBusy((m) => {
        const rest = { ...m };
        delete rest[n.ref];
        return rest;
      });
    }
  };
  // A card's button pressed: a chat button also remembers its card, so the card grows into the chat (morph.ts).
  const press = (n: Need, a: NeedAction, button: Element) => {
    if (a.action === "chat") cardTapped(button.closest("[data-card]"));
    void tap(n, a);
  };
  // A card's swipe side from one of its buttons: the same word, and the same tap. A card without that button
  // has no side: no Later button -> no swipe left; a Done that keeps the card while it runs -> no swipe right.
  const swipeSide = (a: NeedAction | undefined, icon: IconName, n: Need): SwipeSide | undefined => {
    if (!a || !swipesAway(a)) return undefined;
    const button = a;
    return { label: button.label, icon, run: () => void tap(n, button) };
  };
  const doneCount = closed.length + notes.length + loopsDone.length + jobsDone.length;
  return (
    <section className="flex flex-col gap-2.5" aria-label="Needs you">
      <div className="section-head flex items-baseline gap-2 px-1">
        <div className="text-heading font-bold tracking-[-0.015em] flex-1">Needs you</div>
        {footer && <div className="text-caption text-dim truncate max-w-[65%]">{footer}</div>}
      </div>
      {items === null && <CardSkeleton />}
      {items !== null && items.length === 0 && (
        // Nothing waiting: one small row, not a big box (the screen's face is at its top right).
        <div className="surface rounded-tile px-3.5 py-3 flex items-center gap-3">
          <span className="w-8 h-8 shrink-0 rounded-full grid place-items-center bg-good-tint text-good" aria-hidden="true"><Icon name="check" size={16} /></span>
          <span className="flex-1 min-w-0 text-small leading-[18px] text-muted"><b className="font-semibold text-ink">All clear.</b> {empty ?? "I check your mail every 30 minutes and tell you when something needs you."}</span>
        </div>
      )}
      <AnimatePresence initial={false}>
        {(items ?? []).map((n) => (
          <motion.div key={n.ref} data-card={n.ref} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0, marginBottom: -10 }}
            transition={{ duration: 0.3, ease: [0.19, 1, 0.22, 1] }} style={{ overflow: "hidden" }} aria-busy={!!busy[n.ref]} className="rounded-card">
            <SwipeCard className="surface rounded-card px-4 py-3.5 flex flex-col gap-3" still={!!busy[n.ref]} ready={pulseTaps.ok}
              later={swipeSide(n.later, "clock", n)} done={swipeSide(n.other, "check", n)}>
            <button type="button" onClick={(e) => ask(n.ask, e.currentTarget.closest("[data-card]"))} className="flex items-start gap-3 text-left">
              <Tile icon={n.icon} color={tileColour(n.icon)} />
              <span className="flex-1 min-w-0">
                <span className="block text-body leading-[21px] font-semibold break-words">{n.title}</span>
                {n.why && <span className="text-small leading-[18px] text-muted mt-0.5 line-clamp-2">{n.why}</span>}
                {n.brief && !n.lines?.length && <span className="text-small leading-[18px] text-ink-2 mt-1 line-clamp-3">{n.brief}</span>}
                {n.badge && <span className={`chip ${badgeTone(n.badge) === "warn" ? "chip-warn" : "chip-soft"} mt-1.5 inline-flex`}>{n.badge}</span>}
              </span>
            </button>
            {!!n.lines?.length && (
              <ol className="min-[430px]:ml-12 flex flex-col gap-1 rounded-tile bg-well px-3 py-2" aria-label="Proposed lines">
                {n.lines.map((line, i) => (
                  <li key={i} className="flex gap-2 text-small leading-[18px] text-ink-2"><span className="text-dim tabular-nums w-3 shrink-0">{i + 1}</span><span className="break-words min-w-0">{line}</span></li>
                ))}
              </ol>
            )}
            {n.uses && <div className="min-[430px]:ml-12 text-small leading-[18px] text-muted">{n.uses}</div>}
            {!!n.may_read?.length && (
              <div className="min-[430px]:ml-12 text-small leading-[18px] text-muted break-all">
                May read: {n.may_read.join(", ")} · read as plain files; hidden files and git history aren't available
              </div>
            )}
            {!!n.steps?.length && (
              <ul className="min-[430px]:ml-12 flex flex-col gap-2" aria-label="Steps it needed">
                {n.steps.map((st, i) => (
                  <li key={i} className="min-w-0">
                    <div className={`text-small leading-[18px] font-semibold ${st.allowed ? "text-ink-2" : "text-warn-ink"}`}>{st.words}</div>
                    <code className={`block mt-0.5 rounded-tile bg-well px-2.5 py-1.5 text-caption leading-4 font-mono text-muted break-all ${wholeStep[`${n.ref}:${i}`] ? "whitespace-pre-wrap" : "line-clamp-3"}`}>{st.raw}</code>
                    {st.raw.length > 120 && (
                      <button type="button" onClick={() => setWholeStep((w) => ({ ...w, [`${n.ref}:${i}`]: !w[`${n.ref}:${i}`] }))}
                        className="mt-0.5 text-small font-semibold text-ember-text underline underline-offset-2">{wholeStep[`${n.ref}:${i}`] ? "Show less" : "Show all"}</button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {(!!n.evidence?.length || !!n.more?.length) && (
              <div className="flex items-center gap-3 -my-1.5 min-[430px]:ml-12">
                {!!n.evidence?.length && (
                  <button type="button" onClick={() => toggle(n.ref, "why")} aria-expanded={unfolded[n.ref] === "why"}
                    className="why-link min-h-9 min-w-9 text-small font-semibold text-accent">Why?</button>
                )}
                {!!n.more?.length && (
                  <button type="button" onClick={() => toggle(n.ref, "menu")} aria-expanded={unfolded[n.ref] === "menu"}
                    aria-label="More" className="min-w-9 min-h-9 rounded-full grid place-items-center text-body font-semibold text-muted active:bg-well">⋯</button>
                )}
              </div>
            )}
            {unfolded[n.ref] === "why" && (
              <ul className="min-[430px]:ml-12 flex flex-col gap-1 text-small leading-[18px] text-muted" aria-label="Why">
                {(n.evidence ?? []).map((e, i) => <li key={i} className="break-words"><span className="tabular-nums">{e.at.slice(11, 16)}</span> {e.fact}</li>)}
              </ul>
            )}
            {unfolded[n.ref] === "menu" && (
              <div className="min-[430px]:ml-12 flex flex-wrap gap-2" role="menu">
                {menuItems(n.more, n.evidence?.length ?? 0).map((m) => (
                  <button key={m.action} type="button" role="menuitem" onClick={() => menuTap(n, m)} disabled={!!busy[n.ref]}
                    className="pill h-9 px-3 text-small disabled:opacity-60">{m.action === "less_like_this" ? m.label : `${m.label}…`}</button>
                ))}
                {menuItems(n.more, n.evidence?.length ?? 0).length === 0 && <span className="text-small text-muted">Nothing to split: it has one line of evidence.</span>}
              </div>
            )}
            {unfolded[n.ref] === "forget" && (
              <div className="min-[430px]:ml-12 flex flex-col gap-2" role="alertdialog" aria-label="Forget this">
                <div className="text-small text-muted">Forget this card and everything Odie kept about it? It can't be brought back.</div>
                <div className="flex gap-2">
                  <button type="button" disabled={!!busy[n.ref]} onClick={() => void menuRun(n, n.more?.find((m) => m.action === "forget"))}
                    className="pill pill-solid h-9 px-3 text-small shadow-none disabled:opacity-60"><BusyLabel label="Forget it" busyWord="Forgetting…" busy={busy[n.ref] === "forget"} /></button>
                  <button type="button" onClick={() => toggle(n.ref, "forget")} className="pill h-9 px-3 text-small">Cancel</button>
                </div>
              </div>
            )}
            {unfolded[n.ref] === "split" && (
              <div className="min-[430px]:ml-12 flex flex-col gap-2" aria-label="Split">
                <div className="text-small text-muted">Pick the lines that belong to another thing. They become a card of their own.</div>
                <ul className="flex flex-col gap-1">
                  {(n.evidence ?? []).filter((e) => e.id !== undefined).map((e) => (
                    <li key={e.id}>
                      <label className="flex items-start gap-2 text-small leading-[18px] text-ink-2">
                        <input type="checkbox" className="mt-0.5" checked={(picked[n.ref] ?? []).includes(e.id as number)}
                          onChange={() => pick(n.ref, e.id as number)} />
                        <span className="break-words"><span className="tabular-nums text-muted">{e.at.slice(11, 16)}</span> {e.fact}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2">
                  <button type="button" disabled={!!busy[n.ref] || !splitReady((picked[n.ref] ?? []).length, n.evidence?.length ?? 0)}
                    onClick={() => void split(n, Number(n.more?.find((m) => m.action === "split")?.value))}
                    className="pill pill-solid h-9 px-3 text-small shadow-none disabled:opacity-60"><BusyLabel label="Make it a separate card" busyWord="Splitting…" busy={busy[n.ref] === "split"} /></button>
                  <button type="button" onClick={() => toggle(n.ref, "split")} className="pill h-9 px-3 text-small">Cancel</button>
                </div>
              </div>
            )}
            {unfolded[n.ref] === "output" && n.output && (
              <pre className="min-[430px]:ml-12 max-h-[240px] overflow-auto rounded-tile bg-well px-3 py-2 text-caption leading-4 font-mono whitespace-pre-wrap break-words" aria-label="Failures">{n.output}</pre>
            )}
            {needsNewer[n.ref] && (
              <div role="status" className="min-[430px]:ml-12 text-ui text-muted">
                This needs the new version · <button type="button" onClick={() => fresh.tap()} className="font-semibold text-ink underline underline-offset-2">Reload</button>
              </div>
            )}
            {/* The move first and solid, then "it's handled" and "not now" in the card's own words ("Paid", "Thursday"),
                always on one row: a long move ends in "…" (its whole label is its title), the other two keep their
                size. The gap and the move's padding are a touch tight so "Show the draft" still fits beside
                "No reply" and "Tomorrow" on a 390px phone. Under the tile only on a wide phone or larger (430px up). */}
            <div className="flex gap-1.5 min-[430px]:pl-12" data-buttons="one-row">
              {buttonsOf(n).map((a, i) => {
                const working = busy[n.ref] === a.action;  // this button's call is running: a spinner in its own width
                return (
                  <Tooltip key={a.action + i} label={a.label}>
                    <button type="button" onClick={(e) => press(n, a, e.currentTarget)} disabled={!!busy[n.ref]}
                      className={`${i === 0 ? "pill pill-solid h-9 px-3.5 text-ui shadow-none min-w-0 shrink max-w-[60%]" : "pill h-9 px-3 text-ui shrink-0"} disabled:opacity-60`}><BusyLabel label={a.label} busyWord={busyWord(a.action)} busy={working} /></button>
                  </Tooltip>
                );
              })}
            </div>
            </SwipeCard>
          </motion.div>
        ))}
      </AnimatePresence>
      {folds}
      {doneCount > 0 && (
        <div className="surface rounded-tile px-3 py-1">
          <button type="button" onClick={() => setShowClosed(!showClosed)} aria-expanded={showClosed}
            className="w-full flex items-center gap-2 py-2 text-left text-ui text-good font-semibold">
            <span className="flex-1">✓ {doneCount} done today</span>
            <span className="text-dim" aria-hidden="true">{showClosed ? "‹" : "›"}</span>
          </button>
          {showClosed && notes.map((n) => (
            <div key={n.at + n.message} className="flex items-start gap-3 py-2.5 px-1 border-t border-line">
              <span className="w-9 h-9 shrink-0 rounded-full grid place-items-center bg-good-tint text-good" aria-hidden="true">
                <Icon name="check" size={16} />
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-ui leading-[1.35] text-ink-2 break-words">{n.message}</div>
                {n.media.map((m) => (
                  <a key={m.id} href={mediaUrl(m)} download={m.filename} className="pill h-9 px-3 text-small mt-1.5 inline-flex">{m.filename || m.title}</a>
                ))}
              </div>
            </div>
          ))}
          {showClosed && <WatchClosed items={closed} onReopen={(id) => { if (pulseTaps.ok()) onReopen(id); }} />}
          {showClosed && <WatchClosed items={loopsDone} onReopen={(id) => { if (pulseTaps.ok()) onReopenLoop?.(id); }} />}
          {showClosed && <WatchClosed items={jobsDone} />}
        </div>
      )}
    </section>
  );
}
