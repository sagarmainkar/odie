import type { TileColor } from "./components/Tile";
import type { IconName } from "./components/Icon";
import type { Media } from "./media";

/** What a card's button does, decided by the server (odie/watch/needs.py, odie/loops/cards.py). "later": put the card
 *  off until 09:00 tomorrow (POST /api/needs_you/later with its ref); "open": open the page the server built (a pull
 *  request); "loop_done": a loop's Done (POST /api/loops/<id>/done); "job_keep": a finished job's "Keep it in
 *  <folder>" (POST /api/jobs/<id>/keep: the server copies the result into the folder he named); "track": a "Track
 *  this?" card's Track (POST /api/offers/<id>/track); "now_accept": Odie's proposed Now list taken as it is (POST
 *  /api/now/<id>/accept); "now_edit": the Now list opened with the proposed lines, to change and save; "quiet_accept":
 *  a Quiet rule the evening review proposed, written (POST /api/quiet/<id>/accept); "learn_undo": "Fewer cards for X"
 *  undone (POST /api/learned/<id>/undo); "notice_undo": a "Rule saved" or "Put away: X" notice undone (POST
 *  /api/notices/undo with the card's ref: the rule removed, or the skill back). In a loop card's small menu only: "split", "less_like_this" (his Quiet rule:
 *  POST /api/loops/<id>/less) and "forget" (the loop and its evidence deleted: POST /api/loops/<id>/forget). */
export type NeedAction = { label: string; action: "chat" | "dismiss" | "done_task" | "snooze_task" | "later" | "open" | "loop_done"
  | "job_retry" | "job_allow" | "job_clear" | "job_keep" | "merge" | "recipe_use" | "recipe_no" | "show_output" | "split"
  | "track" | "now_accept" | "now_edit" | "quiet_accept" | "learn_undo" | "notice_undo" | "less_like_this" | "forget";
  value: string | number };

/** Every button action this app handles; a newer server may send one it doesn't know yet. "split", "less_like_this"
 *  and "forget" only ever come in a card's small menu ("more"), never as one of its three buttons, so an app that
 *  doesn't know them shows nothing. */
const KNOWN_ACTIONS: ReadonlySet<string> = new Set<NeedAction["action"]>([
  "chat", "dismiss", "done_task", "snooze_task", "later", "open", "loop_done",
  "job_retry", "job_allow", "job_clear", "job_keep", "merge", "recipe_use", "recipe_no", "show_output", "split",
  "track", "now_accept", "now_edit", "quiet_accept", "learn_undo", "notice_undo", "less_like_this", "forget",
]);

/** The menu items this app can carry out, in the server's order: Split only with more than one line of evidence
 *  (else there is nothing to split off), Less like this and Forget this always; one it doesn't know is left out.
 *  ([split, less_like_this, forget], 3 lines) -> all three; (the same, 1 line) -> less_like_this, forget. */
export function menuItems(more: NeedAction[] | undefined, evidenceLines: number): NeedAction[] {
  return (more ?? []).filter((m) => knowsAction(m.action) && (m.action !== "split" || evidenceLines > 1));
}

/** Whether this app knows what a card's button does: "job_allow" -> true; "job_pause" (from a newer server) -> false,
 *  so the card says "This needs the new version · Reload" instead of the tap doing nothing. */
export function knowsAction(action: string): boolean {
  return KNOWN_ACTIONS.has(action);
}

/** What a card says while its button's call runs, for the moves that must keep the card in place until the server
 *  answers: "merge" -> "Merging…"; "job_keep" -> "Copying…"; "recipe_use", "job_allow", "job_retry" -> "Working…";
 *  "track" -> "Tracking…" (its loop's card takes its place); "now_accept" -> "Saving…";
 *  anything else (Done, Later: harmless, their card goes at once) -> "". */
export function busyWord(action: string): string {
  if (action === "merge") return "Merging…";
  if (action === "job_keep") return "Copying…";
  if (action === "recipe_use" || action === "job_allow" || action === "job_retry") return "Working…";
  if (action === "track") return "Tracking…";
  if (action === "now_accept" || action === "quiet_accept") return "Saving…";
  return "";
}

/** Whether a card's button can also be done by swiping the card away: only a move that closes the card at once.
 *  A move that keeps the card while it runs, opens something, or asks first stays a tap.
 *    Done ("dismiss", "done_task", "loop_done") -> true;  Later ("later", "snooze_task") -> true
 *    "merge" (Merging…, the card waits) -> false;  "chat", "open", "show_output" -> false;  no button -> false */
export function swipesAway(a: NeedAction | undefined): boolean {
  if (!a) return false;
  if (busyWord(a.action)) return false;
  return SWIPE_AWAY.includes(a.action);
}
const SWIPE_AWAY: string[] = ["dismiss", "done_task", "loop_done", "later", "snooze_task", "job_clear"];

/** One card in a Pulse's "Needs you": a watch item from mail, or one of the user's own reminders. Every card has the
 *  same three buttons: its one move (main), Done (other) and Later (later; an older server sends no Later). */
export type Need = { ref: string; title: string; why: string; brief?: string; icon: IconName; badge: string; ask: string; main: NeedAction; other: NeedAction; later?: NeedAction;
  evidence?: Evidence[]; output?: string;  // a loop's card: Why? (its evidence) and, for a tested PR, the failures
  more?: NeedAction[];  // a loop's small menu: Split (a merge was wrong), Less like this, Forget this
  note?: string;  // in a fold ("Good to know", "Not yet"): its small line ("Due 1 Jan. Shows on 31 Dec")
  lines?: string[];  // Odie's proposed Now list: its lines, shown as a list
  steps?: JobStep[]; allow_hash?: string; may_read?: string[]; uses?: string };  // a job's card: every step it needed, plain words first; what its tap allows; folders of his it may read

/** One line of a loop's "Why?": when, where from, what was seen; its id names it for Split. */
export type Evidence = { id?: number; at: string; source: string; fact: string };

/** Whether Split can go ahead with these lines picked: at least one, and not every line (moving all of them would
 *  leave nothing behind). 1 of 3 -> true; 0 of 3 -> false; 3 of 3 -> false; a card with one line -> never. */
export function splitReady(picked: number, total: number): boolean {
  return picked >= 1 && picked < total;
}

/** A step a background job was refused: what it is in plain words, the exact command, and whether a tap may allow it. */
export type JobStep = { words: string; raw: string; allowed: boolean };

/** Whether an "open" button's address may be opened: only an https page on GitHub (the server builds it from a checked
 *  name). "https://github.com/example/app/pull/49" -> true; "javascript:alert(1)" -> false; "http://github.com/x" -> false. */
export function opensSafely(url: string): boolean {
  return /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(pull|issues)\/\d+$/.test(url);
}

/** A card's buttons in the order they show: the move, Done, then Later when the server sends it.
 *  {main: "Show the draft", other: "Done", later: "Later"} -> those three; no later (an older server) -> the first two. */
export function buttonsOf(need: Need): NeedAction[] {
  if (!need.later) return [need.main, need.other];
  return [need.main, need.other, need.later];
}

const ICON_COLOUR: Partial<Record<IconName, TileColor>> = {
  alert: "warn", rupee: "green", cal: "orange", heart: "pink", ticket: "violet", mail: "blue", bell: "yellow",
};

/** A card's tile colour from its icon: "rupee" -> "green", "alert" -> "warn" (the warm tint); an icon without one -> "ink". */
export function tileColour(icon: IconName): TileColor {
  return ICON_COLOUR[icon] ?? "ink";
}

/** The pill's tone: "Overdue" -> "warn"; any other date or amount -> "soft". */
export function badgeTone(badge: string): "warn" | "soft" {
  return badge === "Overdue" ? "warn" : "soft";
}

/** Where a chat button takes the app: "Show the draft for watch item mail:r1" -> "#chat?run=Show%20the%20draft…",
 * which Chat sends at once, as a card's button in chat does. */
export function chatRunHash(request: string): string {
  return `#chat?run=${encodeURIComponent(request)}`;
}

/** Something the watch did for a "Watch for" note and said was worth telling, with any file it made. */
export type WatchNote = { at: string; message: string; media: Pick<Media, "id" | "title" | "filename">[] };
