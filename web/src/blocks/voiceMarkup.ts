// Libra's voice markup (odie/voice_libra.py): when Libra reads replies aloud, the model may open a reply with a tone
// marker (<tone:wry>) and put a few sound tags where they happen (<laugh>). They are for the voice only: the chat
// never draws them, and copying a reply never carries them. Only these known markers count, so any other
// <something> in a reply stays as it is.

export const TONES = ["warm", "cheerful", "excited", "sad", "frightened", "calm", "serious", "wry", "tender",
  "whispering", "dramatic", "documentary"];
export const TAGS = ["laugh", "chuckle", "giggle", "snicker", "sigh", "gasp", "breath", "heavy breath", "exhales",
  "phew", "short pause", "long pause", "cough", "throat-clearing", "sneeze", "yawn", "sob", "cry", "whimper", "groan",
  "tsk", "shout"];

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Cyrillic letters that look like Latin ones. Chat models sometimes write a marker with them ("tonе" with a Cyrillic е,
// seen live 28 Nov), and then it showed in the chat. Markers match either letter.
const LOOKALIKES: Record<string, string> = { a: "\u0430", c: "\u0441", e: "\u0435", i: "\u0456", o: "\u043e",
  p: "\u0440", x: "\u0445", y: "\u0443" };

/** A regex for a word that also matches it in Cyrillic lookalikes: "tone" → "t[oо]n[eе]". */
export function eitherLetter(word: string): string {
  return [...word].map((letter) => (LOOKALIKES[letter] ? `[${letter}${LOOKALIKES[letter]}]` : escape(letter))).join("");
}

/** Text with Cyrillic lookalikes turned into the Latin letters they imitate: "tonе" (Cyrillic е) → "tone". */
export function latin(text: string): string {
  let out = text;
  for (const [letter, cyrillic] of Object.entries(LOOKALIKES)) out = out.split(cyrillic).join(letter);
  return out;
}

/** The tone marker as a regex source, the tone name captured: matches "<tone:wry>", "<tonе:wry>" (Cyrillic е), and
 *  (models slip) ":tone:calm>" or "tone:calm>" at a word start (seen live 29 Nov); "baritone:calm>" is no marker.
 *  A space after the "<" is part of the marker too: "< tone:warm>" (seen live 8 Dec) used to leave its "<" behind. */
export const TONE_SOURCE = `(?:<[ \\t]*|:|\\b)${eitherLetter("tone")}:(${TONES.map(eitherLetter).join("|")})>`;
const TAG_SOURCE = `<[ \\t]*(?:${TAGS.map(eitherLetter).join("|")})>`;
const MARKER = new RegExp(`[ \\t]*(?:${TONE_SOURCE}|${TAG_SOURCE})`, "gi");
const WHOLE = [...TONES.map((tone) => `<tone:${tone}>`), ...TAGS.map((tag) => `<${tag}>`)];

/**
 * Whether the end of a reply that is still streaming may be the first part of a marker on its way, so it is not
 * drawn yet.  "<to" → true;  "<tone:w" → true;  "<lau" → true;  "<tonе" (Cyrillic е) → true;  "<div" → false;  "< 5" → false.
 */
export function couldBeMarker(start: string): boolean {
  const lowered = latin(start).toLowerCase();
  return WHOLE.some((marker) => marker.startsWith(lowered));
}

/**
 * A reply as people see it: tone markers and sound tags taken out with the spaces just before them, and an unfinished
 * marker at the very end (still streaming) held back. Nothing else changes, so code and tables keep their spacing.
 *   "<tone:wry>You paid twice? <laugh> No harm." → "You paid twice? No harm."
 *   "Oh <laugh>, fine."                          → "Oh, fine."
 *   "Hello <tone:w"                              → "Hello "
 *   "a <b>bold</b> move"                         → unchanged
 */
export function hideVoiceMarkup(text: string): string {
  let shown = text;
  const cut = shown.lastIndexOf("<");
  if (cut !== -1 && !shown.slice(cut).includes(">") && couldBeMarker(shown.slice(cut))) {
    shown = shown.slice(0, cut);
  }
  return shown.replace(MARKER, "");
}
