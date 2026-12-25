import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { kindOf, size, typeLabel } from "../files";
import { mediaUrl, type Media } from "../media";
import type { PreviewKind } from "../preview";
import { readerFormat } from "../reader";
import { PdfPage, PdfPages } from "./PdfView";
import { ReportReader } from "./ReportReader";
import { ShareFile } from "./ShareButton";
import { useFullView } from "./useFullView";
import { useNear } from "./useNear";
import { usePdf } from "./usePdf";
import { ViewerFrame } from "./ViewerFrame";

const THUMB = "relative shrink-0 w-11 h-[54px] rounded-inner border border-line bg-[var(--t-surface-2)] overflow-hidden";

/** A PDF or notes on one slim row: a small picture of the first page, the name, the size. A tap opens it. */
export function FileRow({ m, kind }: { m: Media; kind: Exclude<PreviewKind, "page"> }) {
  const name = m.filename || m.title;
  const full = useFullView();
  const row = useRef<HTMLButtonElement>(null);
  const near = useNear(row);
  const [pages, setPages] = useState(0);
  const about = [typeLabel(kindOf(name)), pagesWord(pages), size(m.size)].filter(Boolean).join(" · ");
  return (
    <div ref={full.card} data-media="file" className="surface rounded-tile flex items-center gap-2 pr-3 w-full max-w-[460px]">
      <button ref={row} type="button" onClick={full.show} aria-label={`Open ${name}, ${about}`}
        className="flex-1 min-w-0 flex items-center gap-3 pl-2.5 py-2.5 text-left active:opacity-70">
        {kind === "pdf" ? <PdfThumb m={m} near={near} onPages={setPages} /> : <TextThumb m={m} near={near} />}
        <span className="flex-1 min-w-0">
          <b className="block text-ui font-semibold leading-5 truncate">{name}</b>
          <span className="block text-small text-muted">{about}</span>
        </span>
      </button>
      <ShareFile file={m} />
      {full.open && kind === "pdf" && <ViewerFrame m={m} view={full.view} lifted={full.lifted} onClose={full.close}><PdfPages m={m} /></ViewerFrame>}
      {full.open && kind === "text" && <ReportReader m={m} view={full.view} lifted={full.lifted} onClose={full.close} />}
    </div>
  );
}

/** 0 (not known yet) -> ""; 1 -> "1 page"; 3 -> "3 pages". */
export function pagesWord(pages: number): string {
  if (pages === 0) return "";
  return pages === 1 ? "1 page" : `${pages} pages`;
}

/** The PDF's first page, small. Once it has been seen the picture stays, so scrolling back doesn't fetch it again. */
function PdfThumb({ m, near, onPages }: { m: Media; near: boolean; onPages: (pages: number) => void }) {
  const [wanted, setWanted] = useState(near);
  useEffect(() => { if (near) setWanted(true); }, [near]);
  const opened = usePdf(m, wanted);
  const pages = opened.state === "open" ? opened.pdf.numPages : 0;
  useEffect(() => { if (pages) onPages(pages); }, [pages, onPages]);
  return (
    <span className={`${THUMB} !bg-white`} aria-hidden="true">
      {opened.state === "open" && <PdfPage pdf={opened.pdf} number={1} width={44} dots={3} />}
    </span>
  );
}

const THUMB_LETTERS = 700;  // more than fits on the small page
const SMALL_PAGE = 300;  // the width the notes are laid out at before they're scaled down to the thumb

/** The first lines of the notes, small, as they look when opened. */
function TextThumb({ m, near }: { m: Media; near: boolean }) {
  const [text, setText] = useState("");
  const url = mediaUrl(m);
  useEffect(() => {
    if (!near || text) return;
    let wanted = true;
    fetch(url, { headers: { Range: "bytes=0-3999" } })
      .then((r) => (r.ok ? r.text() : ""))
      .then((got) => { if (wanted) setText(got.slice(0, THUMB_LETTERS)); })
      .catch(() => {});  // the thumb stays empty; opening the file says what's wrong
    return () => { wanted = false; };
  }, [near, text, url]);
  const formatted = readerFormat(m.filename || m.title) === "markdown";
  return (
    <span className={THUMB} aria-hidden="true">
      <span className="md block absolute left-0 top-0 origin-top-left p-5 pointer-events-none" style={{ width: SMALL_PAGE, transform: `scale(${44 / SMALL_PAGE})` }} inert>
        {formatted
          ? <ReactMarkdown remarkPlugins={[remarkGfm]} allowedElements={["h1", "h2", "h3", "p", "strong", "em", "ul", "ol", "li"]} unwrapDisallowed>{text}</ReactMarkdown>
          : <span className="whitespace-pre-wrap">{text}</span>}
      </span>
    </span>
  );
}
