import { kindOf, size, typeLabel, type FileKind } from "../files";
import { mediaUrl, type Media } from "../media";
import { previewOf } from "../preview";
import { FileRow } from "./FileRow";
import { PageCard } from "./PageCard";
import { ShareFile } from "./ShareButton";
import { Tile, type TileColor } from "./Tile";
import { Icon, type IconName } from "./Icon";

const LOOK: Record<FileKind, [IconName, TileColor]> = {
  slides: ["chart", "orange"], doc: ["note", "blue"], pdf: ["note", "pink"], sheet: ["chart", "green"], web: ["globe", "violet"], calendar: ["cal", "pink"],
  data: ["terminal", "ink"], text: ["note", "yellow"], picture: ["photo", "orange"], video: ["play", "pink"], audio: ["speaker", "violet"], other: ["copy", "ink"],
};

/** A file the assistant attached. A web page shows itself in a window, a PDF or notes take a slim row, and all of them
 * open full screen inside Odie. Anything else is its type, name and size, and the download. */
export function FileCard({ m }: { m: Media }) {
  const name = m.filename || m.title;
  const opensAs = previewOf(name);
  if (opensAs === "page") return <PageCard m={m} />;
  if (opensAs) return <FileRow m={m} kind={opensAs} />;
  const kind = kindOf(name);
  const [icon, color] = LOOK[kind];
  return (
    <div data-media="file" className="surface rounded-tile flex items-center gap-2 pl-3.5 pr-3 py-3 w-full max-w-[380px]">
      <a href={mediaUrl(m)} download={name} aria-label={`Download ${name}, ${typeLabel(kind)}, ${size(m.size)}`}
        className="flex-1 min-w-0 flex items-center gap-3 active:opacity-70">
        <Tile icon={icon} color={color} small />
        <span className="flex-1 min-w-0">
          <b className="block text-ui font-semibold leading-5 truncate">{name}</b>
          <span className="block text-small text-muted">{typeLabel(kind)} · {size(m.size)}</span>
        </span>
        <span className="shrink-0 w-9 h-9 rounded-full bg-well grid place-items-center text-ink-2 rotate-180"><Icon name="up" size={16} /></span>
      </a>
      <ShareFile file={m} />
    </div>
  );
}
