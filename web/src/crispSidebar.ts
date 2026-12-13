// The one sidebar Crisp draws on a wide screen (components/CrispSidebar.tsx): Odie's name and New chat at the top,
// search, a row for Pulse, every chat, and the other screens as small round buttons at the bottom. These are the
// decisions it makes, kept here so each has a plain test.
import type { Tab } from "./App";
import type { Caps } from "./capabilities";
import { railItems, showsRail, type RailItem } from "./layout";
import type { Style } from "./theme";
import type { Thread } from "./threads";

/** Whether the screen gets Crisp's single sidebar instead of the rail (and, in Chat, the separate threads column).
 *  Only Crisp, only from the width where the rail shows (1024px), and never on Setup (it has no rail either).
 *    ("crisp", wide, "chat")  -> true;   ("crisp", wide, "settings") -> true
 *    ("crisp", narrow, "chat") -> false (a phone keeps its header, sheet and bottom bar)
 *    ("glass", wide, "chat")  -> false (Glass keeps its rail and threads column);  ("crisp", wide, "setup") -> false */
export function drawsCrispSidebar(style: Style, wide: boolean, tab: Tab): boolean {
  if (style !== "crisp") return false;
  if (!wide) return false;
  return showsRail(tab);
}

/** The line under "Today" in the Pulse row: how many cards need him.
 *    0 -> "All clear";  1 -> "1 needs you";  4 -> "4 need you";  not known yet (null) -> "" */
export function pulseLine(needs: number | null): string {
  if (needs === null) return "";
  if (needs === 0) return "All clear";
  if (needs === 1) return "1 needs you";
  return `${needs} need you`;
}

/** What a thread row opens. The row that is the current chat itself (today's chat, or a personality's current
 *  thread: threads.ts sameAsTopRow) opens the current chat, where new messages go, as the old top row did; any other
 *  row opens its own thread.
 *    today's "chat-2026-12-13", the current chat's row -> null (the current chat)
 *    "chat-2026-12-10" from Thursday                   -> that thread */
export function rowOpens(t: Thread, currentChatId: string | null): Thread | null {
  if (t.id === currentChatId) return null;
  return t;
}

/** Whether a thread row is marked as the one open: only while Chat is the screen. With a thread open, its row; with
 *  the current chat open (no thread), the current chat's row.
 *    (chat, open "t2", row "t2")       -> true;   (chat, open "t2", row "t1") -> false
 *    (chat, nothing open, row = current chat's) -> true
 *    (today, open "t2", row "t2")      -> false (Pulse's row is the marked one there) */
export function rowIsOpen(tab: Tab, openId: string | null, rowId: string, currentChatId: string | null): boolean {
  if (tab !== "chat") return false;
  if (openId) return rowId === openId;
  return rowId === currentChatId;
}

/** The round buttons along the sidebar's foot: every rail tab except the two the sidebar already is (Pulse, Chat).
 *    caps {mail, money} -> Money, Brain, Settings;  caps {mail} -> Brain, Settings */
export function footItems(caps: Caps): RailItem[] {
  return railItems(caps).filter((item) => item.tab !== "today" && item.tab !== "chat");
}
