// Emoji on Odie's replies. A pick is saved at once (PUT /api/reactions), so every device shows it. When the server says
// Odie should read it ("asks"), the app sends it as a turn a few seconds later (TAKE_BACK_MS): until then a second tap on
// the emoji takes it back and nothing happens. Plain warmth on a plain reply asks nothing, so no turn is sent.
import { withPick } from "./pick";

/** The first row, one tap away; the plus opens the rest. */
export const QUICK = ["👍", "❤️", "😂", "👎", "🤔"];
export const MORE = ["🙏", "🎉", "😮", "😢", "🔥", "👏", "✅", "❌", "⏰", "👀", "😍", "😅", "😕", "😡", "💯", "🙌", "💪", "😴", "🤷"];

/** How long a wrong tap can be taken back before Odie reads it. */
export const TAKE_BACK_MS = 3000;

/** The reply an emoji sits on: its lasting name and the chat it is in. */
export type OnReply = { key: string; sid: string };

/** What a tap on an emoji leaves on the reply: a new one takes the old one's place, the same one again takes it off.
 *    none + 👍 → 👍;  👍 + ❤️ → ❤️;  👍 + 👍 → "" */
export function afterPick(shown: string | undefined, picked: string): string {
  return shown === picked ? "" : picked;
}

/** Saves the emoji ("" takes it off). Whether Odie should read it now; throws when it couldn't be saved. */
export async function saveReaction(on: OnReply, emoji: string): Promise<boolean> {
  const res = await fetch(withPick("/api/reactions"), {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session_id: on.sid, message_key: on.key, emoji }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) as { asks?: boolean }).asks === true;
}

/** Whether a finished turn's message has nothing to show, so it goes: Odie only put an emoji on his message, or had
 *  nothing to say to one of his.
 *    {text: "", tools: []} → true;  {text: "Done."} → false;  a step ran, a file was made, or it failed → false */
export function nothingToShow(m: { text: string; tools: unknown[]; media?: unknown[]; error?: string; awaiting?: boolean }): boolean {
  return !m.text && m.tools.length === 0 && !m.media?.length && !m.error && !m.awaiting;
}
