// A button's words while its call runs (Pulse's cards): the button keeps the width its own label gave it, and the
// label gives way to a small ring spinner, so nothing beside or under it moves. The busy word ("Forgetting…") is still
// there for a screen reader (and for the button's text), just not drawn.
//   at rest:  [ Forget it ]      tapped:  [    (o)    ]  same width, "Forgetting…" read out
export function BusyLabel({ label, busyWord, busy }: { label: string; busyWord: string; busy: boolean }) {
  if (!busy) return <span className="truncate">{label}</span>;
  return (
    <span className="busy-swap" data-label={label}>
      <span className="busy-ring" aria-hidden="true" />
      <span className="sr-only">{busyWord}</span>
    </span>
  );
}
