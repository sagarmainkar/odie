import { motion } from "framer-motion";
import { useEffect, useRef, type ReactNode, type Ref } from "react";
import { mediaUrl, type Media } from "../media";
import { Icon } from "./Icon";
import { IconButton } from "./IconButton";
import { ShareFile } from "./ShareButton";
import { ToBody } from "./ToBody";
import { Tooltip } from "./Tooltip";

/** Escape closes a full view, and focus goes into it when it opens and back to where it was when it closes. */
export function useViewerKeys(onClose: () => void) {
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeButton.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") onClose(); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return closeButton;
}

type Props = {
  m: Media;
  onClose: () => void;
  /** The card grew into this view (useFullView), so it doesn't fade in as well. */
  lifted?: boolean;
  view?: Ref<HTMLDivElement>;
  /** On black, for a video. */
  dark?: boolean;
  children: ReactNode;
};

/** A file opened over the whole screen: Close, its name, Download and Share on top, the file under them. */
export function ViewerFrame({ m, onClose, lifted = false, view, dark = false, children }: Props) {
  const name = m.filename || m.title;
  const closeButton = useViewerKeys(onClose);
  const round = dark ? "bg-white/15 text-white" : "bg-well text-ink";
  return (
    <ToBody>
      <motion.div ref={view} initial={lifted ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
        role="dialog" aria-modal="true" aria-label={name} data-reader
        className={`fixed inset-0 z-50 flex flex-col safe-top safe-bottom ${dark ? "bg-black text-white" : "bg-ground"}`}>
        <div className={`flex items-center gap-2 px-3 sm:px-5 py-2 ${dark ? "" : "border-b border-line"}`}>
          <IconButton ref={closeButton} icon="x" label="Close" size={16} onClick={onClose} className={`shrink-0 w-9 h-9 rounded-full grid place-items-center ${round}`} />
          <b className="flex-1 min-w-0 truncate text-ui font-semibold">{name}</b>
          <Tooltip label="Download">
            <a href={mediaUrl(m)} download={name} aria-label={`Download ${name}`}
              className={`shrink-0 w-9 h-9 rounded-full grid place-items-center rotate-180 ${round}`}>
              <Icon name="up" size={16} />
            </a>
          </Tooltip>
          <ShareFile file={m} dark={dark} />
        </div>
        {children}
      </motion.div>
    </ToBody>
  );
}
