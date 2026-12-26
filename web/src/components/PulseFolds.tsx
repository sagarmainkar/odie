import { useState, type ReactNode } from "react";
import type { Need, NeedAction } from "../needs";
import { pulseTaps, useListChanged } from "../tapGuard";
import { Icon } from "./Icon";

const names = (items: Need[]) => items.slice(0, 3).map((n) => n.title).join(", ");

/** Whether a folded line shows its own move as a small button: "Teach" and "Undo" do; "Tell me more" doesn't (a tap on
 *  the line asks that), and neither does opening the thing's draft or mail (that is a card's business). */
export function lineMove(n: Need): NeedAction | null {
  if (n.main.action === "learn_undo" || n.main.action === "notice_undo" || n.main.label === "Teach") return n.main;
  return null;
}

/** The loops a "Clear all" clears: the numbers in "loop:3". A notice ("learn:1") isn't one: its OK is its own. */
export function loopNumbers(items: Need[]): number[] {
  return items.filter((n) => /^loop:\d+$/.test(n.ref)).map((n) => Number(n.ref.slice("loop:".length)));
}

/** Pulse's two folds under "Needs you" (odie/loops/shelf.py). "Good to know": what nobody waits for, one line each, ✓
 *  on each and Clear all, with Undo right after. "Not yet": what he put off or is due further ahead, with the day it
 *  comes back, and its own "Paid" or "Done" for a thing he settles early. A tap on a line asks Odie about it. Nothing
 *  in a fold -> it isn't drawn. open: start unfolded (tests). */
export function PulseFolds({ known, notYet, onAct, onAsk, onClear, onUndo, open = false }: {
  known: Need[]; notYet: Need[]; onAct: (n: Need, a: NeedAction) => Promise<void> | void; onAsk: (n: Need) => void;
  onClear: (items: Need[]) => Promise<number[]>; onUndo: (loops: number[]) => Promise<void> | void; open?: boolean;
}) {
  const [cleared, setCleared] = useState<number[]>([]);  // the loops his last ✓ or Clear all closed, for Undo
  const [busy, setBusy] = useState(false);
  useListChanged([...known, ...notYet].map((n) => n.ref).join(" "));
  const once = async (run: () => Promise<void>) => {
    if (busy || !pulseTaps.ok()) return;
    setBusy(true);
    try { await run(); } finally { setBusy(false); }
  };
  const clear = (items: Need[]) => once(async () => { setCleared(await onClear(items)); });
  const undo = () => once(async () => { await onUndo(cleared); setCleared([]); });
  const act = (n: Need, a: NeedAction) => once(async () => { await onAct(n, a); });
  return (
    <>
      {known.length > 0 && (
        <Fold name="Good to know" items={known} open={open}>
          {known.map((n) => {
            const move = lineMove(n);
            return (
              <Line key={n.ref} need={n} onAsk={onAsk}>
                {move && <button type="button" disabled={busy} onClick={() => void act(n, move)} className="pill h-9 px-3 text-small shrink-0">{move.label}</button>}
                <button type="button" disabled={busy} onClick={() => void clear([n])} aria-label={`Clear: ${n.title}`}
                  className="h-9 w-9 shrink-0 grid place-items-center rounded-full bg-well text-muted disabled:opacity-60"><Icon name="check" size={16} /></button>
              </Line>
            );
          })}
          {known.length > 1 && (
            <div className="flex justify-end py-2.5 border-t border-line">
              <button type="button" disabled={busy} onClick={() => void clear(known)} className="pill h-9 px-3.5 text-small disabled:opacity-60">Clear all</button>
            </div>
          )}
        </Fold>
      )}
      {cleared.length > 0 && (
        <div role="status" className="flex items-center gap-2 px-1 text-small text-muted">
          <span className="flex-1">Cleared {cleared.length}</span>
          <button type="button" disabled={busy} onClick={() => void undo()} className="min-h-9 px-2 font-semibold text-accent">Undo</button>
        </div>
      )}
      {notYet.length > 0 && (
        <Fold name="Not yet" items={notYet} open={open}>
          {notYet.map((n) => (
            <Line key={n.ref} need={n} onAsk={onAsk}>
              <button type="button" disabled={busy} onClick={() => void act(n, n.other)} className="pill h-9 px-3 text-small shrink-0 disabled:opacity-60">{n.other.label}</button>
            </Line>
          ))}
        </Fold>
      )}
    </>
  );
}

function Fold({ name, items, open: first, children }: { name: string; items: Need[]; open: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(first);
  return (
    <section className="surface rounded-card px-4" aria-label={name}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full flex items-center gap-3 py-3 text-left">
        <span className="flex-1 min-w-0">
          <span className="block text-body leading-[21px] font-semibold">{name} <span className="text-muted font-normal">· {items.length}</span></span>
          {!open && <span className="block truncate text-small leading-[18px] text-muted">{names(items)}</span>}
        </span>
        <span className={`flex text-dim transition-transform duration-200 ${open ? "rotate-90" : ""}`}><Icon name="next" size={16} /></span>
      </button>
      {open && children}
    </section>
  );
}

function Line({ need, onAsk, children }: { need: Need; onAsk: (n: Need) => void; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 py-2.5 border-t border-line">
      <button type="button" onClick={() => { if (pulseTaps.ok()) onAsk(need); }} className="flex-1 min-w-0 text-left">
        <span className="block text-ui leading-[19px] text-ink break-words">{need.title}</span>
        {need.note && <span className="block text-small leading-[17px] text-muted mt-0.5 line-clamp-2">{need.note}</span>}
      </button>
      {children}
    </div>
  );
}
