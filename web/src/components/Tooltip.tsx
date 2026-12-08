// The app's one tooltip: a short line of words beside a control (usually an icon-only button) saying what it does.
// It shows after a pointer rests on the control (HOVER_MS), at once when the keyboard moves focus to it, and on a phone
// when a finger is held on it (LONG_PRESS_MS). It hides when the pointer leaves, on Escape, on scroll, and on blur.
// A quick tap is never delayed or swallowed: only the tap that ended a long-press is, since that one was asking.
//
//   <Tooltip label="Refresh"><button aria-label="Refresh" …>…</button></Tooltip>
//
// The control keeps its own aria-label; while the tooltip shows, the control points at it with aria-describedby.
// The tooltip is drawn into the page's body (position: fixed), so a card's overflow never clips it; tooltip.ts picks
// the side and keeps it inside the window.
import { cloneElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, MouseEvent, PointerEvent, ReactElement } from "react";
import { createPortal } from "react-dom";
import { HOVER_MS, LONG_PRESS_MS, PRESS_LINGER_MS, placeTip } from "../tooltip";

type Props = {
  label: string;
  /** One element that can take focus (a button or a link); its own handlers keep working. */
  children: ReactElement<{ "aria-describedby"?: string }>;
};

/** Whether focus arrived from the keyboard (Tab), not from a click or a tap. A clicked button gets focus too, and its
 *  tooltip should not pop up under the pointer then. Worked examples: Tab onto the Refresh button -> true;
 *  click it -> false. A browser that can't tell says true, so keyboard users never miss the words. */
function cameFromKeyboard(el: Element): boolean {
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
}

export function Tooltip({ label, children }: Props) {
  const id = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const pressShown = useRef(false);  // the tooltip came from a long-press: swallow the tap that ends it
  const [open, setOpen] = useState(false);

  const clearTimer = () => window.clearTimeout(timer.current);
  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setOpen(false);
  }, []);
  const showAfter = (ms: number, then?: () => void) => {
    clearTimer();
    timer.current = window.setTimeout(() => {
      setOpen(true);
      then?.();
    }, ms);
  };

  // While it shows: Escape, a scroll anywhere, or the window changing size hides it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") hide(); };
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [open, hide]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Placed before the browser paints it, so it never flashes in the wrong spot.
  useLayoutEffect(() => {
    const control = wrap.current?.firstElementChild;
    const el = tip.current;
    if (!open || !control || !el) return;
    const anchor = control.getBoundingClientRect();
    const size = { width: el.offsetWidth, height: el.offsetHeight };
    const place = placeTip(anchor, size, { width: window.innerWidth, height: window.innerHeight });
    el.style.top = `${place.top}px`;
    el.style.left = `${place.left}px`;
    el.dataset.side = place.side;
  }, [open, label]);

  function onPointerEnter(e: PointerEvent) {
    if (e.pointerType === "touch") return;  // a finger has no hover; long-press handles it
    showAfter(HOVER_MS);
  }

  function onPointerDown(e: PointerEvent) {
    pressShown.current = false;
    if (e.pointerType !== "touch") {
      hide();  // pressing the button with a mouse answers the question the tooltip was for
      return;
    }
    showAfter(LONG_PRESS_MS, () => { pressShown.current = true; });
  }

  function onPointerUp(e: PointerEvent) {
    if (e.pointerType !== "touch") return;
    clearTimer();  // an ordinary tap: the tooltip never shows, and the tap goes through as always
    if (pressShown.current) {
      timer.current = window.setTimeout(() => setOpen(false), PRESS_LINGER_MS);  // time to read it, then gone
    }
  }

  function onPointerLeave(e: PointerEvent) {
    if (e.pointerType === "touch") return;  // a lifted finger "leaves" too; the linger above closes that one
    hide();
  }

  function onClickCapture(e: MouseEvent) {
    if (!pressShown.current) return;
    pressShown.current = false;
    e.preventDefault();
    e.stopPropagation();
  }

  function onContextMenu(e: MouseEvent) {
    if (pressShown.current) e.preventDefault();  // the phone's own long-press menu would cover the words
  }

  function onFocus(e: FocusEvent) {
    if (cameFromKeyboard(e.target)) {
      clearTimer();
      setOpen(true);
    }
  }

  const control = cloneElement(children, { "aria-describedby": open ? id : undefined });
  return (
    <span ref={wrap} className="contents" onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave} onPointerDown={onPointerDown}
      onPointerUp={onPointerUp} onPointerCancel={hide} onClickCapture={onClickCapture} onContextMenu={onContextMenu}
      onFocus={onFocus} onBlur={hide}>
      {control}
      {open && createPortal(<div ref={tip} id={id} role="tooltip" className="tooltip">{label}</div>, document.body)}
    </span>
  );
}
