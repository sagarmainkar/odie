import { useContext, useState } from "react";
import { useDetails } from "./useDetails";
import { InCard } from "./InCard";
import { InlineText } from "./InlineText";
import { plainInline } from "./inlineSyntax";
import type { Highlight, ItemInfo } from "./parse";
import { bigNumber, changeOf, isChangeColumn, miniBar } from "./tableCells";
import { cellNumber, isNumberColumn, nextSort, sortedOrder, type SortState } from "./tableSort";

type Props = { columns: string[]; rows: string[][]; highlight?: Highlight; caption?: string; rowInfo?: ItemInfo[] };

// Mini bars need a few rows to compare; with 2 the coloured numbers say it all.
const MINI_BARS_FROM = 3;

/** Options compared side by side. Tap a header to sort (up, down, back); the highlighted row or column is tinted
 *  and badged "Best"; a wide table scrolls sideways inside its card, never the page, with its first column (the
 *  row's name) pinned, so 9 columns stay readable on a phone. In a change column (tableCells.ts, isChangeColumn) rises
 *  are green and falls orange, with a mini bar from 3 rows up; a big amount is shortened, every digit kept in its
 *  title. A row with details has an ⓘ after its first cell, and a tap on the row opens them, in a row of their own
 *  under it that stays at the card's left edge while the table scrolls sideways (as hermes-genui draws them). */
export function Table({ columns, rows, highlight, caption, rowInfo }: Props) {
  const inCard = useContext(InCard);
  const [sort, setSort] = useState<SortState>(null);
  const order = sortedOrder(rows, sort);
  const bestRow = highlight && "row" in highlight ? highlight.row : -1;
  const bestColumn = highlight && "column" in highlight ? highlight.column : -1;
  const numeric = columns.map((_, c) => isNumberColumn(rows, c));
  const change = columns.map((_, c) => isChangeColumn(rows, c));
  const largest = columns.map((_, c) => largestChange(rows, c));
  const withBars = rows.length >= MINI_BARS_FROM;
  const frame = inCard ? "my-2" : "surface rounded-tile my-2 overflow-hidden";

  return (
    <div className={`${frame} @container table-block`}>
      {caption && <div className={`${inCard ? "" : "px-4"} pt-3 text-small font-bold text-muted`}><InlineText text={caption} /></div>}
      <div className="overflow-x-auto overscroll-x-contain [-webkit-overflow-scrolling:touch]">
        <table className="min-w-full border-collapse text-ui leading-[20px] [overflow-wrap:normal]">
          <thead>
            <tr>
              {columns.map((name, c) => (
                <th key={c} aria-sort={ariaSort(sort, c)} className={`p-0 border-b border-line ${c === 0 ? "tbl-pin" : ""} ${c === bestColumn ? "bg-ember-tint" : ""}`}>
                  <button type="button" onClick={() => setSort(nextSort(sort, c))}
                    className={`w-full flex items-center gap-1 py-2.5 ${cellPadding(c, columns.length, inCard)} text-caption font-bold text-muted whitespace-nowrap ${numeric[c] ? "justify-end" : ""}`}>
                    <span>{name}</span>
                    <SortArrow sort={sort} column={c} />
                    {c === bestColumn && <span className="chip chip-inline chip-good">Best</span>}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="stagger [&>tr:last-child>td]:border-b-0">
            {order.map((r) => (
              <TableRow key={r} cells={rows[r]} details={rowInfo?.[r]} best={r === bestRow} look={{ columns: columns.length, inCard, numeric, change, largest, withBars, bestColumn }} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type RowLook = {
  columns: number; inCard: boolean; numeric: boolean[]; change: boolean[]; largest: number[]; withBars: boolean; bestColumn: number;
};

/** One row: its cells as the table's columns style them, "Best" after the first cell of the highlighted row, and the
 *  ⓘ after the first cell when the row carries details; a tap on the row opens them too, in a row under it. */
function TableRow({ cells, details: own, best, look }: { cells: string[]; details?: ItemInfo; best: boolean; look: RowLook }) {
  const name = cells[0] ?? "Row";
  const details = useDetails({ info: own?.info, infoTitle: own?.infoTitle, title: plainInline(name) });
  const rowClass = [best ? "bg-ember-tint tbl-best" : "", details.has ? "cursor-pointer tbl-open" : ""].join(" ");
  let onTap: (() => void) | undefined;
  if (details.has) onTap = details.open;
  return (
    <>
    <tr className={rowClass} onClick={onTap}>
      {cells.map((cell, c) => {
        const big = bigNumber(cell);
        const direction = look.change[c] ? changeOf(cell) : null;
        const className = cellClass(cell, c, look.columns, look.inCard, look.numeric[c], c === look.bestColumn, direction);
        const first = c === 0;
        return (
          <td key={c} className={className} title={big?.full}>
            {look.change[c] && look.withBars && <MiniBar value={cellNumber(cell) ?? 0} largest={look.largest[c]} />}
            {first && details.has ? (
              <span className="inline-flex items-center gap-0.5 -my-2">
                <span>{big ? big.short : <InlineText text={cell} />}</span>
                {details.mark}
              </span>
            ) : (big ? big.short : <InlineText text={cell} />)}
            {first && best && <> <span className="chip chip-inline chip-good">Best</span></>}
          </td>
        );
      })}
    </tr>
    {details.peek && (
      <tr className="tbl-peek-row">
        <td colSpan={look.columns} className="p-0 pb-2.5 border-b border-line">
          <div className="tbl-peek">{details.peek}</div>
        </td>
      </tr>
    )}
    </>
  );
}

/** A small bar before a change, growing from zero in the middle, coloured like the number beside it. */
function MiniBar({ value, largest }: { value: number; largest: number }) {
  const { left, width } = miniBar(value, largest);
  return (
    <span className="relative inline-block w-14 h-2 mr-2 align-[0px]" aria-hidden="true">
      <span className="absolute -inset-y-[3px] left-1/2 w-px bg-line-2" />
      <span className="absolute inset-y-0 rounded-[2px] bg-current" style={{ left: `${left}%`, width: `${width}%` }} />
    </span>
  );
}

/** The largest size of change in a column, so its biggest bar fills half the track: ["+5%", "−8%"] → 8. */
function largestChange(rows: string[][], column: number): number {
  const sizes = rows.map((r) => Math.abs(cellNumber(r[column] ?? "") ?? 0));
  return Math.max(0, ...sizes);
}

function SortArrow({ sort, column }: { sort: SortState; column: number }) {
  if (!sort || sort.column !== column) return null;
  return <span className="text-ink-2">{sort.direction === "up" ? "▲" : "▼"}</span>;
}

function ariaSort(sort: SortState, column: number): "ascending" | "descending" | undefined {
  if (!sort || sort.column !== column) return undefined;
  return sort.direction === "up" ? "ascending" : "descending";
}

/** Edge cells line up with the card's padding; inside a section the card already pads, so they sit flush. */
function cellPadding(column: number, count: number, inCard: boolean): string {
  if (column === 0) return inCard ? "pl-0 pr-3" : "pl-4 pr-3";
  if (column === count - 1) return inCard ? "pl-3 pr-0" : "pl-3 pr-4";
  return "px-3";
}

function cellClass(cell: string, column: number, count: number, inCard: boolean, numeric: boolean, best: boolean, direction: "up" | "down" | null): string {
  const parts = ["py-2.5 border-b border-line align-top", cellPadding(column, count, inCard)];
  // Short cells stay on one line (the table scrolls sideways instead); long ones wrap in a column of sensible width.
  if (cell.length > 28) parts.push("min-w-[180px] whitespace-normal");
  else parts.push("whitespace-nowrap");
  if (column === 0) parts.push("font-semibold tbl-pin");
  if (numeric) parts.push("text-right tabular-nums");
  if (best) parts.push("bg-ember-tint");
  if (direction === "up") parts.push("text-good");
  if (direction === "down") parts.push("text-warn-ink");
  return parts.join(" ");
}
