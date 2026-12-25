// PDFs drawn inside Odie with pdf.js. An iPhone shows only the first page of a PDF put in a page, so Odie draws the
// pages itself. The "legacy" build runs on older iPhones too. This file is fetched only when a PDF is on screen (lazy.ts).
import { getDocument, GlobalWorkerOptions, type PDFDocumentLoadingTask, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

export type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask };

/** Starts opening a PDF from Odie. Its parts come as they're needed (a long scan isn't fetched whole for its first page).
 * The decoders for scanned pictures and the character maps are served beside the app (vite.config.ts). */
export function openPdf(url: string): PDFDocumentLoadingTask {
  return getDocument({
    url, disableAutoFetch: true, disableStream: true, isEvalSupported: false, enableXfa: false,
    wasmUrl: "/pdf/wasm/", cMapUrl: "/pdf/cmaps/", cMapPacked: true,
  });
}

/** Starts drawing page `number` (from 1) into the canvas, `width` px wide on screen and `sharpness` times that in dots.
 * Fetching the page takes a moment; when it is no longer `wanted` by then, the canvas isn't touched (another drawing
 * may have it, and an emptied one must stay empty) and there is no task. */
export async function drawPage(pdf: PDFDocumentProxy, number: number, canvas: HTMLCanvasElement, width: number, sharpness: number, wanted: () => boolean): Promise<RenderTask | null> {
  const page = await pdf.getPage(number);
  if (!wanted()) return null;
  const natural = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: (width / natural.width) * sharpness });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  return page.render({ canvas, viewport });
}

/** Height over width of a page, for its empty sheet before it's drawn: A4 upright -> 1.414. */
export async function pageShape(pdf: PDFDocumentProxy, number: number): Promise<number> {
  const page = await pdf.getPage(number);
  const { width, height } = page.getViewport({ scale: 1 });
  return height / width;
}
