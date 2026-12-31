import { withPick } from "./pick";
import type { OnReply } from "./reactions";
import type { DoneEvent, StartEvent, WaitEvent } from "./steps";
import type { ReplyUsage } from "./usage";

// inv on every item: the turn it came from ("" when unknown); the reply takes it, so a tap's continuation joins it (turns.ts).
export type ChatEvent =
  | { type: "token"; text: string; key?: string; session_id?: string; inv?: string }  // key, session_id: the reply's name (see Chat's Msg)
  | { type: "text"; text: string; key?: string; session_id?: string; usage?: ReplyUsage; inv?: string }  // usage: the finished reply's counts
  | ({ type: "tool_start"; inv?: string } & StartEvent)  // id, args, gated: the step's receipt (see steps.ts)
  | ({ type: "tool_wait"; inv?: string } & WaitEvent)  // a gated call waiting for your tap
  | ({ type: "tool_done"; inv?: string } & DoneEvent)  // result, allowed: what it gave and who let it run
  | { type: "react"; emoji: string; key?: string }  // Odie's emoji on the message just sent; with a key, beside his on that reply (reactions.ts)
  | { type: "done"; text: string }
  | { type: "error"; message: string }
  | { type: string; [k: string]: unknown };

export function parseSseLines(buffer: string): { events: ChatEvent[]; rest: string } {
  const events: ChatEvent[] = [];
  buffer = buffer.replace(/\r\n/g, "\n");
  let idx: number;
  while ((idx = buffer.indexOf("\n\n")) >= 0) {
    const block = buffer.slice(0, idx);
    buffer = buffer.slice(idx + 2);
    const data = block.split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6)).join("\n");
    if (data) {
      try { events.push(JSON.parse(data)); } catch { /* partial or malformed: skip */ }
    }
  }
  return { events, rest: buffer };
}

/** Who sent a turn's words when he didn't type or dictate them: "tap", a button or a card the app sent for him (its
 *  words came from a model or a mail, so Odie never takes them as his typing); "reaction", his emoji on a reply. */
export type SentVia = "tap" | "reaction";

/** One chat turn. Think harder isn't sent: Odie uses the chat's own setting (/api/chat/thinking). via: "tap" when a
 *  button or card sent the words, "reaction" when text is the emoji he put on the reply `on`; left out when he typed or
 *  dictated them. reacts: this app draws Odie's emoji on his message. */
export async function* streamChat(text: string, images: string[] = [], sessionId?: string, signal?: AbortSignal, via?: SentVia, on?: OnReply): AsyncGenerator<ChatEvent> {
  const res = await fetch(withPick("/api/chat"), {
    method: "POST", headers: { "Content-Type": "application/json" }, signal,
    body: JSON.stringify({ text, images, reacts: true, ...(on ? { on_key: on.key, on_session: on.sid } : {}), ...(sessionId ? { session_id: sessionId } : {}), ...(via ? { via } : {}) }),
  });
  if (!res.ok || !res.body) { yield { type: "error", message: `HTTP ${res.status}` }; return; }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const { events, rest } = parseSseLines(buf);
    buf = rest;
    for (const e of events) yield e;
  }
}
