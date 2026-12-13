// What Talk says of a reply, sentence by sentence as it streams in (the Mac app's SentenceStream, kept small): only the
// prose. Code, visual blocks and tables are drawn in the chat, never read out. Libra's sound tags stay in the words
// (<laugh> is performed); tone and pace markers go, and travel beside each sentence instead: each sentence carries
// the tone and pace in force where it is written (a marker holds until the next one of its kind).
import { latin, SETTING_SOURCE, TONE_SOURCE } from "../blocks/voiceMarkup";

const TONE_MARKER = new RegExp(TONE_SOURCE, "i");
const SETTING_MARKERS = new RegExp(SETTING_SOURCE, "gi");

/** One sentence as Talk sends it: its words (sound tags kept), and the tone and pace in force there (null: none). */
export interface TalkLine { text: string; tone: string | null; pace: string | null }

/** The tone a reply asks for: "<tone:wry>You paid twice?" → "wry"; "Plain." → null; "<tone:grumpy>Hi" → null. */
export function toneOf(text: string): string | null {
  const found = TONE_MARKER.exec(text);
  if (!found) return null;
  return latin(found[1]).toLowerCase();
}

/**
 * A reply's prose as it would be said: fenced code and blocks dropped (an unfinished fence at the end too, since it is
 * still streaming), table rows dropped, Markdown marks taken off. Tone and pace markers stay: linesIn reads them.
 *   "<tone:calm>**Paid.** See:\n```odie-blocks\n[…]\n```\nDone." → "<tone:calm>Paid. See:\n\nDone."
 */
export function speechOf(markdown: string): string {
  let text = markdown.replace(/```[\s\S]*?```/g, "\n");
  const open = text.indexOf("```");
  if (open !== -1) text = text.slice(0, open);
  text = text.split("\n").filter((line) => !line.trim().startsWith("|")).join("\n");
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  text = text.replace(/^[ \t]*(?:#+|[-*•]|\d+\.)[ \t]+/gm, "");
  return text.replace(/[*_`#]+/g, "");
}

/** The sentences in some prose, each with whether it is over (an end mark or a blank line after it). The last one
 *  may still be growing.  "Paid. The bank sent" → [["Paid.", true], ["The bank sent", false]] */
export function sentencesIn(prose: string): { text: string; finished: boolean }[] {
  const found: { text: string; finished: boolean }[] = [];
  // a run of anything but an end mark or a newline, where an end mark inside a word or number ("4,240.50") doesn't
  // count; then the sentence's end: marks before a space or the end, or a newline
  const pattern = /(?:[^.!?\n]|[.!?]+(?![\s]|$))+(?:[.!?]+(?=\s|$)|\n\s*\n|\n)?/g;
  for (const match of prose.matchAll(pattern)) {
    const piece = match[0];
    const text = piece.trim();
    if (!text) continue;
    const finished = /[.!?]$/.test(text) || /\n/.test(piece);
    found.push({ text, finished });
  }
  return mergeLoneSounds(found);
}

/** A piece that is only a sound tag ("<laugh>" after the last sentence) goes with the sentence before it, so it is
 *  never a request of its own.  ["Done.", "<chuckle>"] → ["Done. <chuckle>"] */
function mergeLoneSounds(pieces: { text: string; finished: boolean }[]): { text: string; finished: boolean }[] {
  const out: { text: string; finished: boolean }[] = [];
  for (const piece of pieces) {
    const onlySound = /^(?:<[a-z :-]+>\s*)+$/i.test(piece.text);
    if (onlySound && out.length > 0) {
      out[out.length - 1] = { text: `${out[out.length - 1].text} ${piece.text}`, finished: piece.finished };
      continue;
    }
    out.push(piece);
  }
  return out;
}

/** A pace marker's word as the pace sent: "slow" → "slow"; "Fast" → "fast"; "normal" → null (Libra's own pace). */
function paceOrNull(written: string): string | null {
  const pace = latin(written).toLowerCase();
  return pace === "normal" ? null : pace;
}

/**
 * The sentences in a reply's prose, each with the tone and pace in force where it is written, and whether it is over.
 * The prose is cut where a tone or pace marker is written (the sentence before a marker is over there); a marker holds
 * until the next of its kind. Before the first tone marker the reply's first tone counts, as it opens the reply.
 *   "<tone:warm>Ha! <tone:sad>But Bruno… <pace:slow>I'm sorry." →
 *     [("Ha!", warm, null), ("But Bruno…", sad, null), ("I'm sorry.", sad, slow)]
 */
export function linesIn(prose: string): (TalkLine & { finished: boolean })[] {
  const found: (TalkLine & { finished: boolean })[] = [];
  let tone = toneOf(prose);
  let pace: string | null = null;
  let start = 0;
  const add = (stretch: string, cutByMarker: boolean) => {
    const sentences = sentencesIn(stretch);
    sentences.forEach((sentence, at) => {
      const last = at === sentences.length - 1;
      const finished = sentence.finished || (last && cutByMarker);
      found.push({ text: sentence.text, tone, pace, finished });
    });
  };
  for (const marker of prose.matchAll(SETTING_MARKERS)) {
    add(prose.slice(start, marker.index), true);
    if (marker[1] !== undefined) tone = latin(marker[1]).toLowerCase();
    else pace = paceOrNull(marker[2]);
    start = marker.index + marker[0].length;
  }
  add(prose.slice(start), false);
  return found;
}

/**
 * The sentences of one streaming reply: `feed` is given the whole reply so far and returns the sentences newly over,
 * once each, with the tone and pace in force there; `finish` returns whatever the end leaves. Counts are compared,
 * never words, so a rewritten reply never repeats a sentence.
 *   feed("Paid. The bank") → ["Paid."];  feed("Paid. The bank sent it.") → ["The bank sent it."];  finish(…) → []
 */
export class TalkSentences {
  private said = 0;
  private waitingSound = "";  // a sound written on its own, kept for the next line with words

  feed(reply: string): TalkLine[] {
    const prose = speechOf(reply);
    const pieces = linesIn(prose);
    let ready = pieces.filter((piece) => piece.finished).length;
    // mid-stream, an end mark at the very end may be a decimal point still arriving ("₹4,240." then "50"): the last
    // sentence counts as over only once something follows it
    if (ready === pieces.length && ready > 0 && !/\s$/.test(prose)) ready -= 1;
    return this.take(pieces.slice(0, ready).map(lineOnly));
  }

  finish(reply: string): TalkLine[] {
    const pieces = linesIn(speechOf(reply));
    return this.take(pieces.map(lineOnly));
  }

  private take(sentences: TalkLine[]): TalkLine[] {
    const fresh = sentences.slice(this.said);
    this.said = Math.max(this.said, sentences.length);
    return this.withSoundsCarried(fresh);
  }

  /** A line that is only a sound waits and is said at the start of the next line with words: the voice server
   *  refuses a request with no words in it. A sound with no line after it is dropped.
   *    ["<laugh>", "Hello there."] → ["<laugh> Hello there."];  ["Done.", "<sigh>"] → ["Done."] (the sigh waits) */
  private withSoundsCarried(lines: TalkLine[]): TalkLine[] {
    const out: TalkLine[] = [];
    for (const line of lines) {
      if (!hasWords(line.text)) {
        this.waitingSound = `${this.waitingSound} ${line.text}`.trim();
        continue;
      }
      const text = `${this.waitingSound} ${line.text}`.trim();
      this.waitingSound = "";
      out.push({ ...line, text });
    }
    return out;
  }
}

/** Whether a line has anything to say besides markers.
 *  "<laugh> Hello." → yes;  "<laugh>" → no;  "<short pause> <sigh>" → no;  "5 < 7" → yes */
export function hasWords(text: string): boolean {
  const withoutMarkers = text.replace(/<[a-z :-]+>/gi, " ");
  return /[\p{L}\p{N}]/u.test(withoutMarkers);
}

function lineOnly(piece: TalkLine & { finished: boolean }): TalkLine {
  return { text: piece.text, tone: piece.tone, pace: piece.pace };
}
