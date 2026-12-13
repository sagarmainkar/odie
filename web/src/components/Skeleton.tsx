// Placeholder rows in the shape of what is loading (Pulse cards, the chat list, a chat's history), so the screen
// doesn't jump when the real rows come. They wait a beat before showing (a fast load never flashes them), breathe
// softly while they wait, and the real rows fade in over them (.skel-done on the content).

/** Pulse: cards with a tile, a title and a line, and a button row. */
export function CardSkeleton({ count = 2 }: { count?: number }) {
  return (
    <div className="skel-rows flex flex-col gap-2.5" aria-label="Loading" role="status">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="surface rounded-card px-4 py-3.5 flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <span className="skel-block w-9 h-9 rounded-tile shrink-0" />
            <span className="flex-1 flex flex-col gap-2 pt-1">
              <span className="skel-block h-3.5 w-3/5" />
              <span className="skel-block h-3 w-4/5" />
            </span>
          </div>
          <div className="flex gap-2 min-[430px]:pl-12"><span className="skel-block h-9 w-28 rounded-full" /><span className="skel-block h-9 w-16 rounded-full" /></div>
        </div>
      ))}
    </div>
  );
}

/** The chat list: a title and a date per row. */
export function RowSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div className="skel-rows flex flex-col" aria-label="Loading" role="status">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="px-3 py-2.5 flex flex-col gap-1.5">
          <span className="skel-block h-3.5" style={{ width: `${70 - (i % 3) * 15}%` }} />
          <span className="skel-block h-3 w-16" />
        </div>
      ))}
    </div>
  );
}

/** A chat's history: his short bubble on the right, a few lines of reply on the left, twice. */
export function ChatSkeleton() {
  return (
    <div className="skel-rows w-full self-stretch flex flex-col gap-5 pt-6" aria-label="Loading" role="status">
      {[0, 1].map((i) => (
        <div key={i} className="flex flex-col gap-3">
          <span className="skel-block self-end h-10 w-2/5 rounded-full" />
          <span className="flex flex-col gap-2">
            <span className="skel-block h-3.5 w-11/12" />
            <span className="skel-block h-3.5 w-4/5" />
            <span className="skel-block h-3.5 w-1/2" />
          </span>
        </div>
      ))}
    </div>
  );
}
