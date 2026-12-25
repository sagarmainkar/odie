import { useEffect, useState } from "react";
import { loadPdfs } from "../lazy";
import { mediaUrl, type Media } from "../media";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "../pdf";

export type OpenedPdf = { state: "opening" } | { state: "open"; pdf: PDFDocumentProxy; shape: number } | { state: "failed"; why: string };

/** A PDF from Odie, opened while `wanted` and closed again after. `shape` is its first page's height over width. */
export function usePdf(m: Media, wanted = true): OpenedPdf {
  const [opened, setOpened] = useState<OpenedPdf>({ state: "opening" });
  const url = mediaUrl(m);
  useEffect(() => {
    if (!wanted) return;
    let stillWanted = true;
    let task: PDFDocumentLoadingTask | null = null;
    async function open() {
      try {
        const reader = await loadPdfs();
        if (!stillWanted) return;
        task = reader.openPdf(url);
        const pdf = await task.promise;
        const shape = await reader.pageShape(pdf, 1);
        if (stillWanted) setOpened({ state: "open", pdf, shape });
      } catch (error) {
        if (stillWanted) setOpened({ state: "failed", why: whyNot(error) });
      }
    }
    void open();
    return () => {
      stillWanted = false;
      void task?.destroy();
      setOpened({ state: "opening" });
    };
  }, [url, wanted]);
  return opened;
}

/** Why a PDF didn't open, in words. pdf.js names its errors:
 *  PasswordException -> it needs a password; InvalidPDFException -> it's damaged; ResponseException 404 -> it's gone;
 *  anything else -> try again. */
export function whyNot(error: unknown): string {
  const { name, status } = (error ?? {}) as { name?: string; status?: number };
  if (name === "PasswordException") return "This PDF has a password. Download it to open it.";
  if (name === "InvalidPDFException") return "This PDF is damaged and can't be shown.";
  if (status === 404) return "This file isn't on Odie any more.";
  return "Couldn't open the PDF. Close it and try again, or download it.";
}
