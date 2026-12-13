/** An on/off switch. */
export function Switch({ on, disabled, onChange, label }: { on: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className="shrink-0 w-11 h-10 flex items-center disabled:opacity-50">
      {/* the track is 26px tall; the button around it is 40px, so a thumb finds it */}
      {/* on: the accent, its thumb in the accent's own ink (white by day, dark on the light violet at night) */}
      <span data-on={on} className={`switch-track relative w-11 h-[26px] rounded-full transition-colors ${on ? "bg-accent" : "bg-dim"}`}>
        <span className={`switch-thumb absolute top-[3px] w-5 h-5 rounded-full transition-all ${on ? "left-[21px] bg-on-accent" : "left-[3px] bg-white"}`} />
      </span>
    </button>
  );
}
