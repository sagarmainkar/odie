import { useEffect, useId, useRef } from "react";
import { gradientIds } from "../faceIds";
import { motion } from "framer-motion";
import { showsSleepLetters, showsSparks, useMood } from "../faceMood";
import { followWithEyes } from "../faceFollow";

export type OrbState = "idle" | "listening" | "thinking" | "speaking" | "approval";

/** The CSS mood for a state: idle breathes, the rest are named (is-thinking rolls its eyes, is-speaking talks…). */
export function moodClass(state: OrbState): string {
  return state === "idle" ? "breathe" : `is-${state}`;
}

// The six sparks of a finished job, each flying out at 60° from the last.
const SPARK_COLOURS = ["#FFC27A", "#FF9CC8", "#7DE0FF", "#B08BFF", "#FFE08A", "#7D8CFF"];

/**
 * Odie's presence: a face. One colour and still when idle (a blink now and then); listening it opens its eyes wide
 * and breathes faster; thinking it rolls its eyes under a spinning dotted ring and turns iridescent; speaking it
 * moves its mouth; waiting for a tap it raises a brow in a warm glow. The same face is the app's icon. All the motion
 * is CSS (styles.css and face.css, .face-*), so it costs nothing while idle and stops under reduced motion.
 *
 * An `alive` face (the big face on an empty chat, Talk's, the rail's and Pulse's corner) is a character too: its eyes
 * follow the pointer and the caret (faceFollow.ts), and while idle it smiles when a job finishes, winces when
 * something fails and dozes late at night (faceMood.ts). Its mood is a data-mood the CSS draws.
 */
export function Orb({ state = "idle", size = 40, halo = false, light = 0, alive = false }: { state?: OrbState; size?: number; halo?: boolean; light?: number; alive?: boolean }) {
  const mood = moodClass(state);
  const ids = gradientIds(useId());
  const face = useRef<HTMLSpanElement>(null);
  const character = useMood(state, alive);
  useEffect(() => {
    if (!alive || !face.current) return;
    return followWithEyes(face.current);
  }, [alive]);
  // The thinking and speaking body fill is this face's iris (styles.css reads it as --iris).
  const style = { width: size, height: size, ["--s" as string]: `${size}px`, ["--iris" as string]: `url(#${ids.iris})` };
  let dataMood: string | undefined;
  if (character !== "none") dataMood = character;
  return (
    <span ref={face} className={`orb ${mood} ${halo ? "orb-halo" : ""} ${light ? `light-${light}` : ""} ${alive ? "orb-alive" : ""}`} style={style}
      data-mood={dataMood} role="img" aria-label={state}>
      <svg className="face" viewBox="-100 -100 200 200" aria-hidden="true">
        <defs>
          <linearGradient id={ids.iris} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7D8CFF" /><stop offset=".55" stopColor="#B08BFF" /><stop offset="1" stopColor="#FF9CC8" /></linearGradient>
          <radialGradient id={ids.shine} cx=".35" cy=".25" r=".6"><stop offset="0" stopColor="#fff" stopOpacity=".5" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
        </defs>
        <circle className="face-ring" r="96" fill="none" strokeWidth="6" strokeDasharray="20 15" strokeLinecap="round" />
        <circle className="face-body" r="86" />
        <circle r="86" fill={`url(#${ids.shine})`} />
        <path className="face-brow" d="M-46 -44 Q-30 -54 -14 -46" fill="none" strokeWidth="6" strokeLinecap="round" />
        {/* The outer group places the eye; the inner one blinks (a CSS transform would override the placing one). */}
        {[-30, 30].map((ex) => (
          <g key={ex} transform={`translate(${ex}, -10)`}>
            <g className="face-eye">
              <ellipse rx="16" ry="21" fill="#fff" />
              <g className="face-pupil"><circle r="9" fill="#1C1B22" /><circle cx="3" cy="-4" r="2.8" fill="#fff" /></g>
            </g>
          </g>
        ))}
        <path className="face-mouth" d="M-14 28 Q0 42 14 28" fill="none" strokeWidth="6" strokeLinecap="round" />
        {alive && <MoodParts sleepLetters={showsSleepLetters(size)} />}
      </svg>
      {alive && showsSparks(size) && SPARK_COLOURS.map((colour, i) => {
        const angle = (i * 60 * Math.PI) / 180;
        const spark = { background: colour, ["--ux" as string]: Math.cos(angle).toFixed(3), ["--uy" as string]: Math.sin(angle).toFixed(3) };
        return <i key={colour} className="face-spark" style={spark} aria-hidden="true" />;
      })}
    </span>
  );
}

/** The alive face's other eyes and mouths, hidden until its mood shows them (face.css): arched happy eyes and a grin,
 *  the wince's "> <" eyes and a wavy mouth, a round mouth that opens with the voice in Talk, and the "z" of a doze. */
function MoodParts({ sleepLetters }: { sleepLetters: boolean }) {
  return (
    <>
      <g className="face-happy face-line"><path d="M-46 -2 Q-30 -26 -14 -2" /><path d="M14 -2 Q30 -26 46 -2" /></g>
      <g className="face-wince face-line"><path d="M-44 -22 L-20 -10 L-44 2" /><path d="M44 -22 L20 -10 L44 2" /></g>
      <path className="face-grin" d="M-24 22 Q0 56 24 22 Z" fill="#1C1B22" />
      <path className="face-wavy face-line" d="M-20 36 q5 -9 10 0 t10 0 t10 0 t10 0" />
      <ellipse className="face-o" cx="0" cy="32" rx="10" ry="11" fill="#1C1B22" />
      {sleepLetters && <g className="face-z"><text x="74" y="-62">z</text><text x="74" y="-62">z</text><text x="74" y="-62">z</text></g>}
    </>
  );
}

export function SpeakingBars() {
  return (
    <span className="inline-flex items-center gap-[3px] h-5" aria-hidden>
      {[0, 0.15, 0.3, 0.45, 0.6].map((d) => (
        <motion.span key={d} className="w-1 rounded bg-iris" animate={{ height: [6, 18, 6] }}
          transition={{ duration: 0.9, repeat: Infinity, delay: d, ease: "easeInOut" }} />
      ))}
    </span>
  );
}
