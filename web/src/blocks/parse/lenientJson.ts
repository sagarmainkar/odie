// A fence's JSON as models write it. Most fences are plain JSON. When one isn't, four slips seen in real replies are
// mended and the text is read again; nothing else is guessed, so a fence that still isn't JSON stays unread (and the
// chat shows "Couldn't draw this", as before). Each mend touches only spots that can't be valid JSON, so a fence that
// already reads is never changed.

/**
 * The text read as JSON, or undefined when it isn't JSON even after mending. Tries, in order: the text as written,
 * each string or number mend on its own, both together, then each of those again with stray commas dropped, and last
 * all of those again with surplus closing brackets dropped.
 *   '{"data": [1, 2]}'                         → {data: [1, 2]}            (as written)
 *   '{"data": [37,846,000, 27,950,000]}'       → {data: [37846000, 27950000]}
 *   '[{"text": "Jacket (warm!), "checked": false}]' → [{text: "Jacket (warm!)", checked: false}]
 *   '{"series": [{"data": [1, 2]}, ]}'         → {series: [{data: [1, 2]}]}
 *   '[{"type": "a"}]}, {"type": "b"}]'          → [{type: "a"}, {type: "b"}]
 *   '[{"type": "table"'                        → undefined                  (cut off: still streaming in)
 */
export function readJson(text: string): unknown {
  const mended = [text, closeUnclosedStrings(text), joinThousands(text), joinThousands(closeUnclosedStrings(text))];
  const withCommas = [...mended, ...mended.map(dropStrayCommas)];
  const tries = [...withCommas, ...withCommas.map(dropSurplusClosers)];
  for (const attempt of tries) {
    try {
      return JSON.parse(attempt);
    } catch {
      // not JSON yet: try the next mend
    }
  }
  return undefined;
}

// A comma and a key ( , "checked": ) right after something that can't end a JSON value. In valid JSON the character
// before such a comma always ends a value: a closing quote, a digit, } or ], or the last letter of true, false or null.
const KEY_AFTER_OPEN_STRING = /(?<!["\d}\]\s]|true|false|null)(,\s*"[A-Za-z_]\w*"\s*:)/g;

/**
 * Closes a string the model forgot to close before the next key (Gemma 4, a packing list): the quote goes back right
 * before the comma. A comma and key after a value's real end are left alone.
 *   '{"text": "Heavy woolens (it gets cold!), "checked": false}' → '{"text": "Heavy woolens (it gets cold!)", "checked": false}'
 *   '{"text": "Socks", "checked": false}'                        → unchanged
 */
export function closeUnclosedStrings(text: string): string {
  return text.replace(KEY_AFTER_OPEN_STRING, '"$1');
}

// A string in JSON: a quote, then anything but a quote or backslash, or a backslash and the character it escapes.
const STRING = /"(?:[^"\\]|\\.)*"/g;
// A number with thousands commas: 1 to 3 digits, then groups of exactly 3 (37,846,000), not part of a longer number.
const THOUSANDS = /(?<![\d.])\d{1,3}(?:,\d{3}(?!\d))+(?![\d.])/g;

/**
 * Numbers written with thousands commas (Gemma 4, a chart: "data": [37,846,000, 27,950,000]) become plain numbers.
 * JSON reads 37,846,000 as three numbers, and "000" isn't one at all (no leading zeros), which is why the fence fails.
 * That leading-zero group is the proof the text writes thousands with commas; without one, nothing is joined, because
 * [12,105,230] could just as well be three numbers. Text inside strings ("₹34,689") is never touched.
 *   '{"data": [37,846,000, 27,950,000], "unit": "₹"}' → '{"data": [37846000, 27950000], "unit": "₹"}'
 *   '{"data": [12,105,230]}'                          → unchanged (no group starts with 0: three numbers)
 *   '{"text": "₹1,000 a month"}'                       → unchanged (inside a string)
 */
export function joinThousands(text: string): string {
  const outside = text.split(STRING);
  const hasThousands = outside.some((part) => [...part.matchAll(THOUSANDS)].some((m) => startsAGroupWithZero(m[0])));
  if (!hasThousands) return text;
  return outsideStrings(text, (part) => part.replace(THOUSANDS, (n) => n.replaceAll(",", "")));
}

/**
 * The text with `mend` applied to every stretch outside its strings; the strings themselves are put back untouched.
 *   outsideStrings('{"t": "a, ]", "n": [1, ]}', drop stray commas) → '{"t": "a, ]", "n": [1]}'
 */
function outsideStrings(text: string, mend: (part: string) => string): string {
  const outside = text.split(STRING);
  const strings = text.match(STRING) ?? [];
  const mended: string[] = [];
  outside.forEach((part, i) => {
    mended.push(mend(part));
    if (i < strings.length) mended.push(strings[i]);
  });
  return mended.join("");
}

/** "37,846,000" → true (the "000" group);  "12,105,230" → false */
function startsAGroupWithZero(number: string): boolean {
  return number.split(",").slice(1).some((group) => group.startsWith("0"));
}

// A comma, then only whitespace, then the closing bracket of a list or object. Valid JSON never ends a list or an
// object with a comma, so this spot is always a slip.
const STRAY_COMMA = /,\s*([\]}])/g;

/**
 * Drops a comma left before a closing bracket (DeepSeek V4.1 Flash, retyping the markets tool's chart block:
 * "series": [{...}, ]). Text inside strings is never touched.
 *   '{"series": [{"data": [1, 2]}, ], "unit": "pts"}' → '{"series": [{"data": [1, 2]}], "unit": "pts"}'
 *   '{"text": "one, ] two", "n": [1, ]}'              → '{"text": "one, ] two", "n": [1]}'
 *   '{"data": [1, 2]}'                                → unchanged
 */
export function dropStrayCommas(text: string): string {
  return outsideStrings(text, (part) => part.replace(STRAY_COMMA, "$1"));
}

/**
 * Drops closing brackets the model wrote once too often (a travel board: after a list's items it closed `]}` twice, so
 * the top-level list ended after the first section and nothing drew). Walks the text outside strings, keeping the
 * brackets still open; a closer is surplus when it has nothing to close (no bracket of its kind is open), or when it
 * would close the top-level list while more blocks follow. Brackets inside strings are never touched.
 *   '[{"t": "a", "c": [1]}]}, {"t": "b"}]' → '[{"t": "a", "c": [1]}, {"t": "b"}]'
 *   '[{"t": "a"}]]'                         → '[{"t": "a"}]'
 *   '[{"t": "a ]}"}]'                       → unchanged (the brackets are inside a string)
 *   '[{"c": [1}]'                           → unchanged (a } where ] is due: a missing ] or a stray }? not guessed)
 * Dropping closers never closes a bracket, so a fence cut off mid-stream (no final ] yet) still doesn't read.
 */
export function dropSurplusClosers(text: string): string {
  const open: string[] = [];  // the opening brackets not yet closed, outermost first
  let kept = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      kept += ch;
      if (ch === "\\") {
        kept += text[i + 1] ?? "";
        i++;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') inString = true;
    if (ch === "[" || ch === "{") open.push(ch);
    if (ch === "]" || ch === "}") {
      const opener = ch === "]" ? "[" : "{";
      if (!open.includes(opener)) continue;  // nothing of its kind to close: surplus
      if (closesListWithBlocksAfter(open, ch, text, i)) continue;  // ends the list too early: surplus
      if (open[open.length - 1] !== opener) return text;  // the wrong kind for what is open: not guessed
      open.pop();
    }
    kept += ch;
  }
  return kept;
}

/**
 * Whether the closer at `at` would close the top-level list while more blocks clearly follow: after it come only
 * spaces and more closers, then a comma and the { of a next block.
 *   '[{"a": 1}]}, {"b": 2}]' at the first ]  → true  (a block follows: the list goes on)
 *   '[{"a": 1}], {"b": 2}]'  at the first ]  → true
 *   '[{"a": 1}]'             at the ]        → false (the real end)
 *   '[{"a": 1}]}'            at the ]        → false (nothing follows: the } is the surplus one)
 *   '[[1], [2]]'             at the first ]  → false (it closes an inner list, not the top-level one)
 */
function closesListWithBlocksAfter(open: string[], closer: string, text: string, at: number): boolean {
  const closesTopList = closer === "]" && open.length === 1 && open[0] === "[";
  if (!closesTopList) return false;
  const after = text.slice(at + 1);
  return /^[\s\]}]*,\s*\{/.test(after);
}

/**
 * Closes the brackets the model left open at the end of a finished fence (a café list that ended after its last block
 * with no final "]"; a tabs board that closed its list but not the tabs block). Walks the text outside strings,
 * keeping the brackets still open, then adds their closers, innermost first. Only for a fence known to be finished:
 * mid-stream the same text is simply not all there yet.
 *   '[{"t": "a"}'            → '[{"t": "a"}]'
 *   '[{"t": "a", "c": [1]'   → '[{"t": "a", "c": [1]}]'
 *   '[{"t": "a"}, '          → '[{"t": "a"}]'          (a comma left hanging goes)
 *   '[{"t": "a'              → unchanged (cut inside a string: what the words were is not guessed)
 *   '[{"c": [1}]'            → unchanged (a } where ] is due: not guessed)
 *   '[{"t": "a"}]'           → unchanged (nothing is open)
 */
export function closeOpenBrackets(text: string): string {
  const open: string[] = [];  // the opening brackets not yet closed, outermost first
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    if (ch === "[" || ch === "{") open.push(ch);
    if (ch === "]" || ch === "}") {
      const opener = ch === "]" ? "[" : "{";
      if (open[open.length - 1] !== opener) return text;
      open.pop();
    }
  }
  if (inString || open.length === 0) return text;
  const closers = open.reverse().map((opener) => (opener === "[" ? "]" : "}")).join("");
  const withoutHangingComma = text.replace(/[\s,]+$/, "");
  return withoutHangingComma + closers;
}

/**
 * A finished fence's text read as JSON: as readJson reads it, and if that fails, once more with the brackets left
 * open at its end closed. undefined when it still isn't JSON.
 *   '[{"type": "a"}'   → [{type: "a"}]     (readJson alone: undefined, it might still be streaming)
 */
export function readFinishedJson(text: string): unknown {
  const asWritten = readJson(text);
  if (asWritten !== undefined) return asWritten;
  return readJson(closeOpenBrackets(text));
}
