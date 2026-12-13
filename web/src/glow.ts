// The glow around the screen while Odie works (components/EdgeGlow.tsx, edge-glow.css): how strong it is in the chat
// and in Talk, and how it breathes while Odie speaks.
import type { TalkPhase } from "./talk/phase";
import type { Style } from "./theme";

/** "full" while Odie works or speaks, "faint" while it listens in Talk, "off" otherwise. */
export type GlowStrength = "off" | "faint" | "full";
/** While Odie speaks the glow breathes: with the voice's loudness when Talk has it, else a gentle pulse. */
export type GlowBreath = "none" | "pulse" | "voice";

/** The chat's glow: on from the moment a message is sent until the reply has finished, while the chat is the screen
 *  on show. When Talk is open, Talk draws its own glow and the chat's is off.
 *    busy, chat on screen, no Talk       -> "full"
 *    busy, but Pulse is on screen        -> "off"
 *    busy, Talk open (it says thinking)  -> "off" (Talk's own glow shows)
 *    not busy                            -> "off" */
export function chatGlow(busy: boolean, onScreen: boolean, talkOpen: boolean): GlowStrength {
  if (!busy || !onScreen || talkOpen) return "off";
  return "full";
}

/** Talk's glow, from the phase of the talk: full while Odie thinks and while it speaks, faint and steady while it
 *  listens to you, off while it connects, while muted and after an error.
 *    "thinking" -> "full";  "speaking" -> "full";  "listening" or "you" -> "faint"
 *    "connecting" -> "off";  "error" -> "off";  any phase, muted -> "off" */
export function talkGlow(phase: TalkPhase, muted: boolean): GlowStrength {
  if (muted) return "off";
  if (phase === "thinking" || phase === "speaking") return "full";
  if (phase === "listening" || phase === "you") return "faint";
  return "off";
}

/** How Talk's glow breathes: only while Odie speaks, with the voice's loudness when the player gives one, else a
 *  gentle pulse.
 *    "speaking", a level -> "voice";  "speaking", no level -> "pulse";  "thinking" -> "none" */
export function talkBreath(phase: TalkPhase, hasLevel: boolean): GlowBreath {
  if (phase !== "speaking") return "none";
  if (hasLevel) return "voice";
  return "pulse";
}

/** Whether the look draws a glow at all: Crisp and Glass do; Newspaper doesn't.
 *    "crisp" -> true;  "glass" -> true;  "paper" -> false */
export function styleHasGlow(style: Style): boolean {
  return style !== "paper";
}

/** How fast the glow turns for a strength, as a rate of the full 3.6 s turn: faint turns at half speed.
 *    "full" -> 1;  "faint" -> 0.5 */
export function turnRate(strength: GlowStrength): number {
  if (strength === "faint") return 0.5;
  return 1;
}
