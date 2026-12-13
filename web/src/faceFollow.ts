// Odie's eyes follow you (components/Orb.tsx, face.css): the pupils of the alive faces lean toward the pointer or
// finger, and toward the caret while you type in the composer, then drift back to the middle 2.2 s after the last
// movement. One shared passive listener for every face, at most one update per animation frame, written as CSS
// variables (--px, --py) on each face: no React render per movement. The CSS uses them only while a face is idle or
// listening.

export const LEAN_MOST = 8;          // the largest lean, in the face's 200-unit drawing
export const LEAN_FULL_AT = 160;     // a point this many pixels away (or more) gets the full lean
export const BACK_TO_MIDDLE_MS = 2200;

type Point = { x: number; y: number };

/** How far the pupils lean, in the face's drawing units, toward a point on the screen: the full 8 units in the
 *  point's direction once it is 160 px or more from the face's middle, less when it is nearer, none when it is on it.
 *    face at (200, 300), point (400, 300) -> {x: 8, y: 0} (far to the right)
 *    face at (200, 300), point (200, 220) -> {x: 0, y: -4} (80 px above: half the lean)
 *    face at (200, 300), point (200, 300) -> {x: 0, y: 0} */
export function leanToward(face: Point, point: Point): Point {
  const dx = point.x - face.x;
  const dy = point.y - face.y;
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return { x: 0, y: 0 };
  const lean = Math.min(1, distance / LEAN_FULL_AT) * LEAN_MOST;
  return { x: (dx / distance) * lean, y: (dy / distance) * lean };
}

const CHAR_WIDTH = 7.5;  // about one character of the composer's text
const FIELD_PADDING = 12;

/** Roughly where the caret is in the composer, from the field's box and the text before the caret: along the caret's
 *  line by its length (one character about 7.5 px, never past the field's end), halfway down the field. Close enough
 *  for eyes to look at.
 *    field at left 20, 300 wide, top 700, 40 tall; "Hi" -> {x: 47, y: 720}
 *    the same field; "one\nlonger line" (the caret on the second line, 11 characters) -> {x: 114.5, y: 720}
 *    the same field; 200 characters on one line -> {x: 312, y: 720} (the field's end) */
export function caretPoint(field: { left: number; top: number; width: number; height: number }, beforeCaret: string): Point {
  const lines = beforeCaret.split("\n");
  const caretLine = lines[lines.length - 1];
  const along = Math.min(field.width - 8, FIELD_PADDING + caretLine.length * CHAR_WIDTH);
  return { x: field.left + along, y: field.top + field.height / 2 };
}

const faces = new Set<HTMLElement>();
let aim: Point | null = null;
let frame = 0;
let backTimer: ReturnType<typeof setTimeout> | null = null;

function lookAt(face: HTMLElement, lean: Point) {
  face.style.setProperty("--px", lean.x.toFixed(1));
  face.style.setProperty("--py", lean.y.toFixed(1));
}

function backToMiddle() {
  backTimer = null;
  faces.forEach((face) => lookAt(face, { x: 0, y: 0 }));
}

function update() {
  frame = 0;
  if (!aim) return;
  const point = aim;
  aim = null;
  faces.forEach((face) => {
    const box = face.getBoundingClientRect();
    if (box.width === 0) return;  // a face on a hidden screen
    const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    lookAt(face, leanToward(middle, point));
  });
  if (backTimer) clearTimeout(backTimer);
  backTimer = setTimeout(backToMiddle, BACK_TO_MIDDLE_MS);
}

function aimAt(point: Point) {
  aim = point;
  if (!frame) frame = requestAnimationFrame(update);
}

function onPointer(event: PointerEvent) {
  aimAt({ x: event.clientX, y: event.clientY });
}

// Typing or moving the caret in the composer: the eyes look at the caret.
function onCaret() {
  const field = document.activeElement;
  if (!(field instanceof HTMLTextAreaElement) || field.id !== "composer") return;
  const beforeCaret = field.value.slice(0, field.selectionStart ?? field.value.length);
  aimAt(caretPoint(field.getBoundingClientRect(), beforeCaret));
}

const PASSIVE = { passive: true };

function start() {
  window.addEventListener("pointermove", onPointer, PASSIVE);
  window.addEventListener("pointerdown", onPointer, PASSIVE);
  document.addEventListener("selectionchange", onCaret, PASSIVE);
  document.addEventListener("input", onCaret, PASSIVE);
}

function stop() {
  window.removeEventListener("pointermove", onPointer);
  window.removeEventListener("pointerdown", onPointer);
  document.removeEventListener("selectionchange", onCaret);
  document.removeEventListener("input", onCaret);
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  if (backTimer) clearTimeout(backTimer);
  backTimer = null;
}

/** This face's eyes follow from now on; the function returned lets it go. The listeners run while any face follows. */
export function followWithEyes(face: HTMLElement): () => void {
  faces.add(face);
  if (faces.size === 1) start();
  return () => {
    faces.delete(face);
    if (faces.size === 0) stop();
  };
}
