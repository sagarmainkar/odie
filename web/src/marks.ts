// A quiet mark for every chat (Crisp only): a small line icon picked from the chat's title by keywords, shown on a grey
// tile beside it in the chat lists, and on the thin band at the top of an open chat with one of three hairline
// patterns. No model is asked: the title's words decide.
import type { IconName } from "./icons";

/** The topics in the order they are tried, each with its icon and the words that name it. A word matches as a whole
 *  word, plain or plural ("flight" matches "Flights to Goa"; "run" does not match "brunch", "tax" not "taxi"); a
 *  currency sign matches anywhere. */
const TOPICS: { icon: IconName; words: string[] }[] = [
  { icon: "plane", words: ["trip", "travel", "flight", "weekend in", "holiday", "vacation", "hotel", "train",
    "itinerary", "airport", "visa"] },
  { icon: "card", words: ["bill", "tax", "invoice", "payment", "pay", "salary", "bank", "budget", "money", "expense",
    "spending", "refund", "loan", "emi", "rent", "₹", "$", "€", "£"] },
  { icon: "food", words: ["dinner", "lunch", "breakfast", "recipe", "restaurant", "cooking", "meal", "food"] },
  { icon: "terminal", words: ["script", "bug", "code", "coding", "error", "python", "javascript", "typescript",
    "function", "api", "deploy"] },
  { icon: "book", words: ["book", "novel", "reading", "story", "chapter"] },
  { icon: "heart", words: ["gym", "run", "running", "doctor", "dentist", "health", "workout", "yoga", "diet",
    "medicine", "fever"] },
  { icon: "note", words: ["form", "document", "passport", "papers", "certificate", "licence", "license",
    "application"] },
  { icon: "mail", words: ["mail", "email", "inbox", "reply to", "newsletter"] },
  { icon: "cal", words: ["meeting", "schedule", "calendar", "appointment", "call with", "agenda"] },
  { icon: "home", words: ["home", "house", "flat", "apartment", "plumber", "repair", "electrician", "furniture"] },
  { icon: "bag", words: ["order", "buy", "shopping", "delivery", "amazon"] },
  { icon: "music", words: ["music", "song", "playlist", "album", "concert", "podcast"] },
  { icon: "film", words: ["video", "movie", "film", "series", "youtube"] },
];

const CURRENCY = /[₹$€£]/;

/** Whether a topic's word names this title: a currency sign anywhere, else the word as a whole word, plain or with
 *  "s" or "es" (case aside). ("Electricity bills", "bill") -> true; ("Brunch plans", "run") -> false;
 *  ("Taxi to the airport", "tax") -> false; ("Paid ₹1,800", "₹") -> true. */
function names(title: string, word: string): boolean {
  if (CURRENCY.test(word)) return title.includes(word);
  const wholeWord = new RegExp(`(^|[^\\p{L}])${word}(s|es)?([^\\p{L}]|$)`, "iu");  // the words are plain letters
  return wholeWord.test(title);
}

/** The line icon for a chat, from its title: the first topic one of whose words the title names, else the plain chat
 *  bubble.
 *    "Weekend in Coorg" -> "plane"; "Electricity bill" -> "card"; "Mum's birthday dinner" -> "food";
 *    "Script for prime numbers" -> "terminal"; "Monsoon reading list" -> "book"; "Gym plan" -> "heart";
 *    "Passport renewal" -> "note"; "Brunch with Ravi" -> "chat" (no topic; "run" is not a word there) */
export function chatMark(title: string): IconName {
  for (const topic of TOPICS) {
    if (topic.words.some((word) => names(title, word))) return topic.icon;
  }
  return "chat";
}

/** The three hairline patterns of an open chat's band. */
export type BandPattern = "arcs" | "diagonals" | "waves";
const PATTERNS: BandPattern[] = ["arcs", "diagonals", "waves"];

/** The band's pattern for a chat, from a small hash of its id, so a chat always shows the same one and neighbours
 *  usually differ. "chat-2026-12-13" -> always the same one of the three; "" -> "arcs". */
export function bandPattern(id: string): BandPattern {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PATTERNS[hash % PATTERNS.length];
}

/** Whether an open chat starts with the title band: a chat opened from the list with a title of its own, Crisp, and
 *  something in it (a new empty chat shows the big face instead).
 *    an opened "Weekend in Coorg" with 12 messages, Crisp -> true
 *    today's chat (no thread opened) -> false; an opened chat with no messages yet -> false; Glass -> false */
export function showsBand(crisp: boolean, title: string | undefined, messages: number): boolean {
  if (!crisp) return false;
  if (!title || !title.trim()) return false;
  return messages > 0;
}
