import { useEffect, useRef, useState } from "react";
import { loadPdfs } from "../lazy";
import type { Media } from "../media";
import type { PDFDocumentProxy, RenderTask } from "../pdf";
import { useNear } from "./useNear";
import { usePdf } from "./usePdf";

/** How sharp pages are drawn: at least twice the screen size, so they stay crisp when he pinches to zoom, and never
 * over three times (an iPhone drops drawings that take too much memory). */
function sharpness(): number {
  return Math.min(3, Math.max(2, window.devicePixelRatio || 1));
}

/** One page drawn on its canvas while `drawn`; the canvas is emptied after, which gives its memory back. */
export function PdfPage({ pdf, number, width, dots, drawn = true }: { pdf: PDFDocumentProxy; number: number; width: number; dots?: number; drawn?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const sheet = canvas.current;
    if (!sheet || !drawn || width <= 0) return;
    let wanted = true;
    let task: RenderTask | null = null;
    async function draw() {
      try {
        const reader = await loadPdfs();
        if (!wanted) return;
        task = await reader.drawPage(pdf, number, sheet!, width, dots ?? sharpness(), () => wanted);
        await task?.promise;
      } catch { /* stopped, or a page pdf.js can't draw: its sheet stays white */ }
    }
    void draw();
    return () => {
      wanted = false;
      task?.cancel();
      sheet.width = 0;
      sheet.height = 0;
    };
  }, [pdf, number, width, dots, drawn]);
  return <canvas ref={canvas} className="block w-full h-auto" />;
}

/** A page's sheet in the reader: its place is kept from the start, and it's drawn when it comes near the screen. */
function Sheet({ pdf, number, firstShape, width, onSeen }: { pdf: PDFDocumentProxy; number: number; firstShape: number; width: number; onSeen: (page: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const near = useNear(box, 900);
  const inMiddle = useInMiddle(box);
  const [shape, setShape] = useState(firstShape);
  useEffect(() => { if (inMiddle) onSeen(number); }, [inMiddle, number, onSeen]);
  useEffect(() => {
    if (!near || number === 1) return;
    let wanted = true;
    void loadPdfs().then((reader) => reader.pageShape(pdf, number)).then((own) => { if (wanted) setShape(own); }).catch(() => {});
    return () => { wanted = false; };
  }, [near, pdf, number]);
  return (
    <div ref={box} className="bg-white overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,.18)]" style={{ height: Math.round(width * shape) }} role="img" aria-label={`Page ${number}`}>
      <PdfPage pdf={pdf} number={number} width={width} drawn={near} />
    </div>
  );
}

/** Whether an element crosses the middle of the screen: the page he's reading. */
function useInMiddle(ref: React.RefObject<HTMLElement | null>): boolean {
  const [inMiddle, setInMiddle] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const watcher = new IntersectionObserver((seen) => setInMiddle(seen[seen.length - 1].isIntersecting), { rootMargin: "-50% 0px -50% 0px" });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [ref]);
  return inMiddle;
}

const EDGE = 12;  // around the pages
const WIDEST = 860;  // a page on a desk

/** Every page of a PDF, one under the other, with the page number floating at the bottom. */
export function PdfPages({ m }: { m: Media }) {
  const opened = usePdf(m);
  const scroller = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const [at, setAt] = useState(1);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setRoom(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);
  const width = Math.min(room - 2 * EDGE, WIDEST);
  return (
    <div className="relative flex-1 min-h-0">
      <div ref={scroller} className="h-full overflow-y-auto overscroll-contain bg-well [touch-action:pan-x_pan-y_pinch-zoom]">
        {opened.state === "opening" && <p className="p-5 text-muted flex items-center gap-2"><span className="spinner" />Opening…</p>}
        {opened.state === "failed" && <p className="p-5 text-muted">{opened.why}</p>}
        {opened.state === "open" && width > 0 && (
          <div className="mx-auto flex flex-col gap-3 py-3" style={{ width }}>
            {Array.from({ length: opened.pdf.numPages }, (_, i) => (
              <Sheet key={i} pdf={opened.pdf} number={i + 1} firstShape={opened.shape} width={width} onSeen={setAt} />
            ))}
          </div>
        )}
      </div>
      {opened.state === "open" && opened.pdf.numPages > 1 && (
        <div className="absolute left-1/2 -translate-x-1/2 bottom-3 px-3 py-1 rounded-full bg-black/80 text-white text-small tabular-nums pointer-events-none" aria-live="polite">{at} / {opened.pdf.numPages}</div>
      )}
    </div>
  );
}
