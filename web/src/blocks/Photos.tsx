// images, drawn in the list as hermes-genui draws it (blocks/images/Images.tsx): a strip of photo cards, each with its
// caption and credit, or a grid from 4 photos up; a tap opens a photo large (PhotoLarge.tsx). A photo that fails to load
// hides itself; when none load the block goes. A photo with details has an ⓘ on a dark dot in its top-right corner (a
// tap on the photo still opens it large); in the strip they open once after it, in the grid as a row right after the
// photo's own row (ItemPeek.tsx), so on a phone, where the grid is one column, they open under the photo tapped. In a
// private chat the photos wait for a tap, as every web photo there does. (First in details, photos are a collage.)
import { useCallback, useContext, useState } from "react";
import { HeldImages } from "../components/ImageStrip";
import { PrivateReply } from "../privateReply";
import { InlineText } from "./InlineText";
import { ItemPeek, StripPeeks } from "./ItemPeek";
import type { Photo } from "./parse";
import { PhotoLarge } from "./PhotoLarge";
import { useDetails } from "./useDetails";

/** From this many photos the block is a grid that wraps, not a strip that scrolls sideways. */
const GRID_FROM = 4;

const MARK_ON_PHOTO = "det-mark-photo";

export function Photos({ title, images }: { title?: string; images: Photo[] }) {
  const held = useContext(PrivateReply);
  const [shownHeld, setShownHeld] = useState(!held);
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<Photo | null>(null);
  const close = useCallback(() => setOpen(null), []);
  if (!shownHeld) return <HeldImages urls={images.map((p) => p.url)} onShow={() => setShownHeld(true)} />;
  const shown = images.filter((p) => !failed.has(p.url));
  if (!shown.length) return null;
  const fail = (url: string) => setFailed((before) => new Set(before).add(url));
  const grid = shown.length >= GRID_FROM;
  let rowClass = "photo-strip flex gap-2.5 overflow-x-auto no-scrollbar snap-x pb-1";
  if (grid) rowClass = "photo-grid grid grid-cols-1 @sm:grid-cols-2 @2xl:grid-cols-3 gap-2.5";
  return (
    <figure className="@container my-2" data-block="images">
      {title && <figcaption className="text-small font-bold text-muted mb-2 px-0.5"><InlineText text={title} /></figcaption>}
      <StripPeeks has={shown.some((p) => p.info?.length)} inline={grid}>
        <div className={rowClass}>
          {shown.map((p) => <PhotoCard key={p.url} photo={p} grid={grid} onOpen={() => setOpen(p)} onFail={() => fail(p.url)} />)}
        </div>
      </StripPeeks>
      {open && <PhotoLarge photo={open} onClose={close} />}
    </figure>
  );
}

/** One photo card: the picture and its words open it large; with details, the ⓘ in its corner opens them. */
function PhotoCard({ photo: p, grid, onOpen, onFail }: { photo: Photo; grid: boolean; onOpen: () => void; onFail: () => void }) {
  const details = useDetails({ info: p.info, infoTitle: p.infoTitle, title: p.caption ?? "Photo", markClass: MARK_ON_PHOTO });
  let size = "w-[220px] shrink-0 snap-start";
  if (grid) size = "min-w-0";
  let picture = "block w-full h-[150px] object-cover bg-well";
  if (grid) picture = "block w-full aspect-[4/3] object-cover bg-well";
  const card = (
    <div className={`relative surface rounded-tile overflow-hidden ${size}`}>
      <button type="button" onClick={onOpen} aria-label={p.caption ?? "Open photo"} className="block w-full text-left cursor-zoom-in">
        <img src={p.url} alt={p.caption ?? ""} loading="lazy" referrerPolicy="no-referrer" onError={onFail} className={picture} />
        {(p.caption || p.source) && (
          <span className="flex flex-col gap-0.5 px-2.5 pt-2 pb-2.5">
            {p.caption && <span className="text-small leading-[17px] font-semibold line-clamp-2">{p.caption}</span>}
            {p.source && <span className="text-caption text-muted truncate">{p.source}</span>}
          </span>
        )}
      </button>
      {details.has && <span className="absolute top-2 right-2">{details.mark}</span>}
    </div>
  );
  if (!details.has) return card;
  return <>{card}<ItemPeek peek={details.peek} /></>;
}
