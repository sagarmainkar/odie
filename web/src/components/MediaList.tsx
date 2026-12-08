import { useState } from "react";
import type { Media } from "../media";
import { groupMedia, liveShot, site, watchTab } from "../screenshots";
import { DeckCard } from "./DeckCard";
import { FileCard } from "./FileCard";
import { LiveView } from "./LiveView";
import { AudioCard, PictureCard, VideoCard } from "./InlineMedia";
import { Podcast } from "./Podcast";
import { LiveBrowser, OpenLive, ScreenshotStrip } from "./Screenshots";
import { TrackerSignInCard } from "./TrackerSignInCard";
import { PayCard, TurnCard } from "./TurnCard";
import { VoiceMemo } from "./VoiceMemo";

/** What tools made for this reply, drawn by kind. `live`: the reply is still being written, so the browser's latest
 * page shows large; afterwards its pages fold into a strip. `watchable` (signed-in browsing is on) with `tab` (the
 * chat's browser tab): Watch while Odie browses, "Open the page live" afterwards. `who`: the assistant's name for the
 * live view's bar. `shotsInSteps`: the finished reply's screenshots are in its steps line (folds.ts), so only "Open the page
 * live" stays here. */
export function MediaList({ items, live = false, autoplay, tab: chatTab, watchable = false, who, shotsInSteps = false }: { items: Media[]; live?: boolean; autoplay?: string; tab?: string; watchable?: boolean; who?: string; shotsInSteps?: boolean }) {
  const { shots, rest } = groupMedia(items);
  const now = liveShot(items, live);
  const last = shots.length ? shots[shots.length - 1] : null;
  const tab = watchTab(shots, chatTab, watchable);
  // The live view is kept here, not in the live preview: it stays open when the answer finishes and the preview
  // becomes a strip.
  const [watching, setWatching] = useState(false);
  const openLive = tab ? () => setWatching(true) : undefined;
  return (
    <div className="flex flex-col gap-2.5">
      {now && <LiveBrowser shot={now} count={shots.length} onWatch={openLive} />}
      {!now && shots.length > 0 && !shotsInSteps && <ScreenshotStrip shots={shots} onOpenLive={openLive} />}
      {!now && shotsInSteps && openLive && <OpenLive onOpen={openLive} />}
      {watching && tab && <LiveView tab={tab} site={site(last?.url ?? "")} chat={false} watch who={who} onClose={() => setWatching(false)} />}
      {rest.map((m) => (m.kind === "memo" ? <VoiceMemo key={m.id} m={m} autoPlay={m.id === autoplay} /> : m.kind === "podcast" ? <Podcast key={m.id} m={m} />
        : m.kind === "file" && m.deck ? <DeckCard key={m.id} m={m} /> : m.kind === "file" ? <FileCard key={m.id} m={m} />
        : m.kind === "picture" ? <PictureCard key={m.id} m={m} /> : m.kind === "video" ? <VideoCard key={m.id} m={m} /> : m.kind === "audio" ? <AudioCard key={m.id} m={m} />
        : m.kind === "turn" ? <TurnCard key={m.id} m={m} /> : m.kind === "link" ? <PayCard key={m.id} m={m} /> : m.kind === "tracker" ? <TrackerSignInCard key={m.id} m={m} /> : null))}
    </div>
  );
}
