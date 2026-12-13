// The thin title band at the top of an open chat's messages (Crisp only; marks.ts decides when): the well grey, the
// chat's title at the left, its mark at the right, and fine hairlines in the same tone that fade out toward the title,
// one of three patterns picked by the chat's id. It scrolls away with the messages.
import { useId, useRef, type ReactNode } from "react";
import { bandPattern, chatMark, type BandPattern } from "../marks";
import { Icon } from "./Icon";
import { useWidth } from "./useWidth";

const BAND_HEIGHT = 100;

/** The hairlines of one pattern, drawn at the band's real width, gathered toward its right end where the mark sits. */
function hairlines(pattern: BandPattern, width: number): ReactNode[] {
  const lines: ReactNode[] = [];
  if (pattern === "arcs") {
    for (let r = 26; r < width; r += 20) lines.push(<circle key={r} cx={width - 34} cy={BAND_HEIGHT + 18} r={r} />);
  }
  if (pattern === "diagonals") {
    for (let x = -BAND_HEIGHT; x < width; x += 13) lines.push(<path key={x} d={`M${x} ${BAND_HEIGHT}L${x + BAND_HEIGHT} 0`} />);
  }
  if (pattern === "waves") {
    for (let y = 10; y < BAND_HEIGHT; y += 11) {
      let d = `M0 ${y}`;
      for (let x = 0; x <= width; x += 26) d += ` q6.5 ${x % 52 ? -7 : 7} 13 0 t13 0`;
      lines.push(<path key={y} d={d} />);
    }
  }
  return lines;
}

export function ChatBand({ id, title }: { id: string; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const fadeId = useId();
  const maskId = useId();
  return (
    <div ref={box} className="chat-band" data-pattern={bandPattern(id)}>
      <svg width={width} height={BAND_HEIGHT} aria-hidden="true">
        <defs>
          <linearGradient id={fadeId}><stop offset=".18" stopColor="#000" /><stop offset=".95" stopColor="#fff" /></linearGradient>
          <mask id={maskId}><rect width={width} height={BAND_HEIGHT} fill={`url(#${fadeId})`} /></mask>
        </defs>
        <g mask={`url(#${maskId})`} className="chat-band-lines">{hairlines(bandPattern(id), width)}</g>
      </svg>
      <span className="chat-band-mark"><Icon name={chatMark(title)} size={40} /></span>
      <b className="chat-band-title">{title}</b>
    </div>
  );
}
