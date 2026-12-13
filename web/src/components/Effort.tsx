// This chat's effort, from None to Max (thinking.ts). The + menu has one Effort row that opens the six choices in its
// place; the chip by the composer shows the level whenever it isn't Low, and a tap on it opens the same choices.
//   + menu:  [brain] Effort ............ High >   -> tap ->   < Effort / None / Low / Medium / High (tick) / Extra high / Max
//   chip:    [brain] Effort: High                  -> tap ->   the + menu, at the six choices
import { Tile } from "./Tile";
import { Icon as Glyph } from "./Icon";
import { LEVELS, LEVEL_NAMES, chipShows, chipText, type Level } from "../thinking";

const ROW = "w-full flex items-center gap-3 p-2 rounded-2xl text-body font-semibold text-left active:bg-well disabled:opacity-50";

/** By the composer in Glass and Newspaper while the level isn't Low, so it shows without opening the + menu. A tap opens
 *  the six choices. Low: nothing. It sits inside the field's row, so it shows the level's name alone beside the brain
 *  ("Extra high" fits a phone; "Effort: Extra high" was cut short); a screen reader still hears "Effort: Extra high". */
export function EffortChip({ level, onTap }: { level: Level; onTap: () => void }) {
  if (!chipShows(level)) return null;
  const words = chipText(level);
  return (
    <button type="button" onClick={onTap} aria-label={`${words}, change it`} className="pill pill-flat h-[42px] text-ui min-w-0">
      <Glyph name="brain" size={16} /> <span className="truncate">{LEVEL_NAMES[level]}</span>
    </button>
  );
}

/** The + menu's Effort row: the level on the right; a tap opens the six choices. disabled: before Odie said what it is. */
export function EffortRow({ level, disabled, onOpen }: { level: Level; disabled: boolean; onOpen: () => void }) {
  return (
    <button type="button" role="menuitem" aria-haspopup="menu" onClick={onOpen} disabled={disabled} className={ROW}>
      <Tile icon="brain" color="blue" small /><span className="flex-1">Effort</span>
      <span className="text-ui font-medium text-muted">{LEVEL_NAMES[level]}</span>
      <Glyph name="next" size={16} className="text-muted" />
    </button>
  );
}

/** The six choices, in the + menu's own style: a back row, then one row per level with a tick on the chosen one.
 *  disabled: while a change is saved. */
export function EffortChoices({ level, disabled, onPick, onBack }: {
  level: Level; disabled: boolean; onPick: (level: Level) => void; onBack: () => void;
}) {
  return (
    <div role="group" aria-label="Effort">
      <button type="button" onClick={onBack} aria-label="Back to the menu" className={`${ROW} text-muted`}>
        <Glyph name="back" size={16} /><span className="flex-1">Effort</span>
      </button>
      {LEVELS.map((choice) => {
        const chosen = choice === level;
        return (
          <button key={choice} type="button" role="menuitemradio" aria-checked={chosen} onClick={() => onPick(choice)}
            disabled={disabled} className={ROW}>
            <span className="flex-1 pl-1">{LEVEL_NAMES[choice]}</span>
            {chosen && <Glyph name="check" size={16} />}
          </button>
        );
      })}
    </div>
  );
}
