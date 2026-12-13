import { useRef, useState, type ReactNode, type PointerEvent } from "react";
import type { IconName } from "../icons";
import { wantsLessMotion } from "../motion";
import { swipeAction, swipeIntent } from "../swipe";
import { Icon } from "./Icon";

/** One side's move: the card's own button word, so the strip says what the button says. */
export type SwipeSide = { label: string; icon: IconName; run: () => void };

/** A Pulse card that a finger can drag sideways (swipe.ts decides): left reveals and runs `later`, right `done`. Only
 *  touch, only a sideways start (the page keeps vertical scrolling), never while `still` (a button's call is running),
 *  and only towards a side the card has. Released short, it springs back; far enough, it slides out and runs the move,
 *  and the list's own exit closes the gap. */
export function SwipeCard({ className, later, done, still, ready, children }: {
  className: string; later?: SwipeSide; done?: SwipeSide; still: boolean; ready: () => boolean; children: ReactNode;
}) {
  const [dx, setDx] = useState(0);
  const [moving, setMoving] = useState<"drag" | "back" | "out" | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const touch = useRef<{ id: number; x: number; y: number; mode: "wait" | "swipe" | "off"; lastX: number; lastT: number; v: number } | null>(null);
  const swiped = useRef(false);

  // How far the card may follow the finger: not towards a side it has no move for.
  function allowed(raw: number): number {
    if (raw < 0 && !later) return 0;
    if (raw > 0 && !done) return 0;
    return raw;
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== "touch" || still || (!later && !done)) return;
    if (!ready()) return;  // the cards just moved: the finger may have landed on one it didn't mean (tapGuard.ts)
    touch.current = { id: e.pointerId, x: e.clientX, y: e.clientY, mode: "wait", lastX: e.clientX, lastT: e.timeStamp, v: 0 };
    swiped.current = false;
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const t = touch.current;
    if (!t || t.id !== e.pointerId || t.mode === "off") return;
    const rawX = e.clientX - t.x;
    const rawY = e.clientY - t.y;
    if (t.mode === "wait") {
      const intent = swipeIntent(rawX, rawY);
      if (intent === "wait") return;
      if (intent === "scroll") { t.mode = "off"; return; }
      t.mode = "swipe";
      card.current?.setPointerCapture(e.pointerId);
      setMoving("drag");
    }
    const dt = e.timeStamp - t.lastT;
    if (dt > 0) t.v = (e.clientX - t.lastX) / dt;
    t.lastX = e.clientX;
    t.lastT = e.timeStamp;
    setDx(allowed(rawX));
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    const t = touch.current;
    touch.current = null;
    if (!t || t.mode !== "swipe") return;
    swiped.current = true;  // the click that follows the release is not a tap on a button
    const width = card.current?.offsetWidth ?? 0;
    const moved = allowed(e.clientX - t.x);
    let action = swipeAction({ dx: moved, dy: e.clientY - t.y, velocity: t.v, width });
    if (action === "later" && !later) action = "none";
    if (action === "done" && !done) action = "none";
    if (action === "none") { setMoving("back"); setDx(0); return; }
    const side = action === "later" ? later! : done!;
    if (wantsLessMotion(window)) { side.run(); return; }  // reduced motion: the card just goes
    setMoving("out");
    setDx(action === "later" ? -width : width);
    window.setTimeout(() => {
      side.run();
      // A move that turns out not to close the card (it was refused) brings it back rather than leave it off-screen.
      window.setTimeout(() => { setMoving("back"); setDx(0); }, 600);
    }, 180);
  }
  function cancel() {
    touch.current = null;
    setMoving("back");
    setDx(0);
  }

  let revealed: SwipeSide | undefined;
  if (dx < 0) revealed = later;
  if (dx > 0) revealed = done;
  const style = { transform: dx ? `translateX(${dx}px)` : undefined };
  return (
    <div className="swipe-wrap" data-moving={moving ?? undefined}>
      {revealed && (
        <div className="swipe-strip" data-side={dx < 0 ? "right" : "left"} aria-hidden="true">
          <Icon name={revealed.icon} size={16} /><span>{revealed.label}</span>
        </div>
      )}
      <div ref={card} className={`swipe-card ${className}`} style={style}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
        onClickCapture={(e) => { if (swiped.current) { e.stopPropagation(); e.preventDefault(); swiped.current = false; } }}
        onTransitionEnd={() => { if (moving === "back") setMoving(null); }}>
        {children}
      </div>
    </div>
  );
}
