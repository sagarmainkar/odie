/** Effort, as Odie keeps it for each chat (GET/PUT /api/chat/thinking), so every app shows the same choice. Six levels,
 *  from None to Max; Low is what every turn gets until he chooses otherwise. It began as a Think harder switch: an
 *  older server answers only `on`, which reads as Medium (on) or Low (off). */
import { getJSON, putJSON } from "./api";

export const LEVELS = ["none", "low", "medium", "high", "xhigh", "max"] as const;
export type Level = (typeof LEVELS)[number];

/** How each level is named on screen. */
export const LEVEL_NAMES: Record<Level, string> = {
  none: "None", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max",
};

export type ChatThinking = { session_id: string; level: Level };

type Said = { session_id: string; level?: string; on?: boolean };

/** A level from what Odie said: its `level` when it names one, else the old switch.
 *    {level: "high"} -> "high";  {on: true} (an older server) -> "medium";  {on: false} or {} -> "low" */
export function levelOf(said: { level?: string; on?: boolean }): Level {
  const named = LEVELS.find((level) => level === said.level);
  if (named) return named;
  if (said.on) return "medium";
  return "low";
}

function asChatThinking(got: Said): ChatThinking {
  return { session_id: got.session_id, level: levelOf(got) };
}

/** The chat's setting; no session id: today's current chat (the server says which one that is). */
export async function loadThinking(sessionId?: string): Promise<ChatThinking> {
  const query = sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : "";
  return asChatThinking(await getJSON<Said>(`/api/chat/thinking${query}`));
}

/** Set this chat's level; new chats start with it too, and every open app hears of it. */
export async function saveThinking(level: Level, sessionId?: string): Promise<ChatThinking> {
  const body = sessionId ? { session_id: sessionId, level } : { level };
  return asChatThinking(await putJSON<Said>("/api/chat/thinking", body));
}

/** Whether the chip by the composer shows: whenever the level isn't Low (every turn's own), so a chosen level is never
 *  out of sight.  "low" -> false;  "high" -> true;  "none" -> true (thinking turned down is worth seeing too) */
export function chipShows(level: Level): boolean {
  return level !== "low";
}

/** The chip's words.  "high" -> "Effort: High";  "xhigh" -> "Effort: Extra high" */
export function chipText(level: Level): string {
  return `Effort: ${LEVEL_NAMES[level]}`;
}

/** Whether the "Thinking" line says it thinks longer: above Low.  "high" -> true;  "low", "none" -> false */
export function thinksLonger(level: Level): boolean {
  return LEVELS.indexOf(level) > LEVELS.indexOf("low");
}

/**
 * What the chat on screen shows after a live event: the event's level when it's about that chat, else what it showed.
 *   showing chat-2026-10-28 low, {thinking chat-2026-10-28 level high}   -> high
 *   showing chat-2026-10-28 low, {thinking chat-2026-10-28 on true}      -> medium (an older server's event)
 *   showing chat-2026-10-28 low, {thinking chat-2026-10-27 level high}   -> low (another chat changed)
 *   showing nothing yet,         {thinking chat-2026-10-28 level high}   -> nothing yet (the GET answers for this chat)
 *   showing chat-2026-10-28 low, {message …}                             -> low
 */
export function thinkingAfter(shown: ChatThinking | null, e: { type: string; session_id?: string; level?: string; on?: boolean }): ChatThinking | null {
  if (e.type !== "thinking" || shown === null) return shown;
  if (e.session_id !== shown.session_id) return shown;
  return asChatThinking({ session_id: shown.session_id, level: e.level, on: e.on });
}
