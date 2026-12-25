import { motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState, type Ref } from "react";
import { size } from "../files";
import { mediaUrl, type Media } from "../media";
import { askWebPass, PAGE_SANDBOX, pageUrl, readPageMessage, siteOf } from "../preview";
import { Icon } from "./Icon";
import { IconButton } from "./IconButton";
import { ShareFile } from "./ShareButton";
import { ToBody } from "./ToBody";
import { Tooltip } from "./Tooltip";
import { useFullView } from "./useFullView";
import { useNear } from "./useNear";
import { useViewerKeys } from "./ViewerFrame";
import { useWidth } from "./useWidth";

const PHONE = 390;  // the page is laid out at this width in the chat, then scaled to the card
const WINDOW = 240;  // how much of it the card shows, in px on screen

/** A web page Odie made: a window onto the page in the chat, and the whole screen when tapped. In the chat it is
 * only looked at (a tap opens it, a drag scrolls the chat); full screen it is live. */
export function PageCard({ m }: { m: Media }) {
  const name = m.filename || m.title;
  const full = useFullView();
  return (
    <div ref={full.card} data-media="page" className="surface rounded-tile w-full max-w-[460px] overflow-hidden">
      <button type="button" onClick={full.show} aria-label={`Open ${name} full screen`} className="block w-full text-left active:opacity-80">
        <PageWindow m={m} />
      </button>
      <div className="flex items-center gap-1 pl-3.5 pr-2 py-2 border-t border-line">
        <span className="flex-1 min-w-0">
          <b className="block text-ui font-semibold leading-5 truncate">{name}</b>
          <span className="block text-small text-muted">Web page · {size(m.size)}</span>
        </span>
        <ShareFile file={m} />
        <IconButton icon="enlarge" label="Full screen" size={16} onClick={full.show} />
      </div>
      {full.open && <PageViewer m={m} view={full.view} lifted={full.lifted} onClose={full.close} />}
    </div>
  );
}

/** The top of the page as the chat shows it. It is drawn only near the screen, and nothing in it takes a tap. */
function PageWindow({ m }: { m: Media }) {
  const box = useRef<HTMLDivElement>(null);
  const near = useNear(box);
  const width = useWidth(box);
  const scale = width > 0 ? width / PHONE : 1;
  return (
    <div ref={box} className="relative overflow-hidden bg-white" style={{ height: WINDOW }}>
      {near && (
        <iframe src={pageUrl(m)} sandbox={PAGE_SANDBOX} title="" tabIndex={-1} aria-hidden="true" referrerPolicy="no-referrer"
          className="absolute left-0 top-0 border-0 pointer-events-none origin-top-left"
          style={{ width: PHONE, height: WINDOW / scale, transform: `scale(${scale})` }} />
      )}
    </div>
  );
}

/** The page over the whole screen, live. Its buttons float at the bottom and step aside while he scrolls down. */
function PageViewer({ m, view, lifted, onClose }: { m: Media; view: Ref<HTMLDivElement>; lifted: boolean; onClose: () => void }) {
  const name = m.filename || m.title;
  const frame = useRef<HTMLIFrameElement>(null);
  const closeButton = useViewerKeys(onClose);
  const [aside, setAside] = useState(false);
  const [heldBack, setHeldBack] = useState(false);
  const [webPass, setWebPass] = useState("");
  const [link, setLink] = useState("");
  const hear = useCallback((event: MessageEvent) => {
    if (event.source !== frame.current?.contentWindow) return;
    const said = readPageMessage(event.data);
    if (said?.kind === "escape") onClose();
    if (said?.kind === "scroll") setAside(said.down);
    if (said?.kind === "held-back") setHeldBack(true);
    if (said?.kind === "link") setLink(said.href);
  }, [onClose]);
  useEffect(() => {
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, [hear]);
  const round = "w-11 h-11 rounded-full grid place-items-center text-white active:bg-white/20";
  const hidden = aside && !link;
  return (
    <ToBody>
      <motion.div ref={view} initial={lifted ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}
        role="dialog" aria-modal="true" aria-label={name} data-page-view className="fixed inset-0 z-50 bg-ground pt-[env(safe-area-inset-top)]">
        <iframe ref={frame} key={webPass} src={pageUrl(m, webPass)} sandbox={PAGE_SANDBOX} title={name} referrerPolicy="no-referrer"
          className="block w-full h-full border-0 bg-white" />
        <div className={`absolute right-3 left-3 bottom-[max(14px,env(safe-area-inset-bottom))] flex flex-wrap justify-end gap-2 pointer-events-none transition duration-200 ${hidden ? "opacity-0 translate-y-4" : ""}`}
          inert={hidden}>
          {link && (
            <div className="page-bar !rounded-card">
              {/* the whole name, however long: a cut one could pass for another site */}
              <a href={link} target="_blank" rel="noreferrer" onClick={() => setLink("")} className="min-h-11 px-4 py-1.5 flex items-center text-ui font-semibold min-w-0"><span className="min-w-0 break-all">Open {siteOf(link)}</span></a>
              <button type="button" onClick={() => setLink("")} aria-label="Don't open the link" className={`${round} shrink-0`}><Icon name="x" size={16} /></button>
            </div>
          )}
          {heldBack && !webPass && !link && (
            <div className="page-bar">
              <button type="button" onClick={() => void askWebPass(m).then(setWebPass)} className="h-11 px-4 text-ui font-semibold">Load from the web</button>
            </div>
          )}
          <div className="page-bar">
            <ShareFile file={m} dark />
            <Tooltip label="Download">
              <a href={mediaUrl(m)} download={name} aria-label={`Download ${name}`} className={`${round} rotate-180`}><Icon name="up" size={16} /></a>
            </Tooltip>
            <button ref={closeButton} type="button" onClick={onClose} aria-label="Close" className={round}><Icon name="x" size={16} /></button>
          </div>
        </div>
      </motion.div>
    </ToBody>
  );
}
