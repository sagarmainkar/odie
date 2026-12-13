import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, type Ref } from "react";
import { styleHasGlow, turnRate, type GlowBreath, type GlowStrength } from "../glow";
import { wantsLessMotion } from "../motion";
import { useStyle } from "../theme";
import { ToBody } from "./ToBody";

// The glow's colours, round the circle and back to the first.
const COLOURS = ["#7D8CFF", "#B08BFF", "#FF9CC8", "#FFC27A", "#7DE0FF", "#7D8CFF"];
const TURN_MS = 3600;
const PAINTED_SIZE = 128;  // the gradient is painted this small once and drawn large: it is smooth, so it looks the same

/**
 * A soft band of moving colour around the edge of the screen while Odie works (glow.ts decides how strong). Two rings
 * of one colour wheel: a thin line and a wider blurred one, fixed to the screen's real edge (under the status bar and
 * the home indicator), square in a browser and rounded like the display in the iPhone's Home Screen app. Only the
 * ring is drawn and it never takes a tap. Fades in and out over .6 s; Newspaper draws none.
 *
 * The cost on a phone: the colour wheel is painted once, small, into a canvas; turning it is a transform the
 * compositor runs alone (no repaint per frame, so streaming text never waits on it). Off, nothing is mounted. Under
 * reduced motion it shows but does not turn. `levelRef`: Talk writes the voice's loudness on it as --amp.
 */
export function EdgeGlow({ strength, breath = "none", levelRef }: { strength: GlowStrength; breath?: GlowBreath; levelRef?: Ref<HTMLDivElement> }) {
  const style = useStyle();
  const shown = strength !== "off" && styleHasGlow(style);
  return (
    <ToBody>
      <AnimatePresence>
        {shown && (
          <motion.div key="edge-glow" ref={levelRef} className="edge-glow" data-strength={strength} data-breath={breath} aria-hidden="true"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.6, ease: [0.4, 0, 0.2, 1] }}>
            <div className="edge-rings">
              <GlowRing kind="soft" strength={strength} />
              <GlowRing kind="line" strength={strength} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </ToBody>
  );
}

/** One ring: a ring-shaped window onto the colour wheel, which turns behind it. */
function GlowRing({ kind, strength }: { kind: "soft" | "line"; strength: GlowStrength }) {
  const wheel = useRef<HTMLCanvasElement>(null);
  const turning = useRef<Animation | null>(null);

  useEffect(() => {
    const canvas = wheel.current;
    if (!canvas) return;
    paintWheel(canvas);
    if (wantsLessMotion()) return;
    const turn = canvas.animate([{ transform: "rotate(0turn)" }, { transform: "rotate(1turn)" }], { duration: TURN_MS, iterations: Infinity });
    turning.current = turn;
    return () => turn.cancel();
  }, []);

  // A change of strength changes the speed where the wheel is, without a jump.
  useEffect(() => {
    turning.current?.updatePlaybackRate(turnRate(strength));
  }, [strength]);

  return (
    <div className={`edge-${kind}`}>
      <div className="edge-ring"><canvas ref={wheel} className="edge-wheel" width={PAINTED_SIZE} height={PAINTED_SIZE} /></div>
    </div>
  );
}

/** The colour wheel, painted once into the small canvas. */
function paintWheel(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context || !("createConicGradient" in context)) return;
  const middle = PAINTED_SIZE / 2;
  const wheel = context.createConicGradient(-Math.PI / 2, middle, middle);  // from the top, as CSS's conic-gradient
  COLOURS.forEach((colour, i) => wheel.addColorStop(i / (COLOURS.length - 1), colour));
  context.fillStyle = wheel;
  context.fillRect(0, 0, PAINTED_SIZE, PAINTED_SIZE);
}
