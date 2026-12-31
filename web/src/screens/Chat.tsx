import { AnimatePresence, motion } from "framer-motion";
import { badge } from "../watch";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { liveLabel, useLive } from "../live";
import { loadThinking, saveThinking, thinkingAfter, thinksLonger, type ChatThinking, type Level } from "../thinking";
import { EffortChip, EffortChoices, EffortRow } from "../components/Effort";
import { JobFaces } from "../components/JobFaces";
import { useRunning } from "../running";
import { ChatSkeleton } from "../components/Skeleton";
import { CrispComposerRow } from "../components/CrispComposer";
import { type Caps, granted, has, useCaps, userCountry } from "../capabilities";
import { ideasFor } from "../ideas";
import { getJSON, postJSON, todayISO } from "../api";
import { speak, stopSpeaking } from "../voice";
import { usePickedPersona } from "../persona";
import { lightOf } from "../light";
import { ctxWorthShowing } from "../contextRing";
import { usePick } from "../pick";
import { clearElsewhere, noteElsewhere, somethingElsewhere, useElsewhere, usePersonalities } from "../personalities";
import { Switcher } from "../components/Switcher";
import { TalkMode } from "../components/TalkMode";
import { SpeakingBars } from "../components/Orb";
import { Avatar } from "../components/Avatar";
import { Orb } from "../components/Orb";
import { LocalTalk } from "../components/LocalTalk";
import { openTalkAudio } from "../talk/hearing";
import { Tile } from "../components/Tile";
import { Icon } from "../components/Icon";
import { IconButton } from "../components/IconButton";
import { Tooltip } from "../components/Tooltip";
import { greetingParts } from "../greeting";
import { MorningHello } from "../components/MorningCard";
import { useMorning } from "../useMorning";
import { bigFaceShowing, chatOnScreen, shouldShowJumpButton, shouldShowMorning, type MorningReply } from "../morning";
import { Steps, type Tool } from "../components/Steps";
import { fromHistory, settled, toolDone, toolStarted, toolWaiting, withStepEvent, type DoneEvent, type StartEvent, type StepEvent, type WaitEvent } from "../steps";
import { foldTurns, turnSoFar, withTurnEvent, type HistoryItem } from "../turns";
import { replyLine, type ReplyUsage } from "../usage";
import { ToBody } from "../components/ToBody";
import { EdgeGlow } from "../components/EdgeGlow";
import { chatGlow } from "../glow";
import { endSound, startSound } from "../workSound";
import { wince } from "../faceMood";
import { CodeBlock } from "../components/CodeBlock";
import { CopyButton } from "../components/CopyButton";
import { ShareWords } from "../components/ShareButton";
import { YourMessage } from "../components/YourMessage";
import { howChatShowsFence } from "../blocks/fenceShown";
import { Enlarge } from "../components/Enlarge";
import { SvgBlock } from "../components/SvgBlock";
import { Blocks } from "../blocks/Blocks";
import { BlocksFence } from "../blocks/BlocksFence";
import { ReplyPlace } from "../blocks/SavedPlace";
import { ChatActions } from "../blocks/ChatActions";
import { answersAfterEach } from "../blocks/formAnswer";
import { LocationAsk } from "../components/LocationAsk";
import { MarkdownSpan } from "../blocks/InlineText";
import { remarkInline } from "../blocks/inlineSyntax";
import type { OrbState } from "../components/Orb";
import { streamChat, type ChatEvent, type SentVia } from "../sse";
import { afterPick, nothingToShow, saveReaction, TAKE_BACK_MS, type OnReply } from "../reactions";
import { ReactButton, ReactionBar, ReactionChip } from "../components/Reactions";
import { ConnectCard } from "../components/ConnectCard";
import { splitConnect } from "../google";
import { ThreadsPill, ThreadsSheet, ThreadsSidebar } from "../components/ThreadsSheet";
import { useNewChatHandler, useThreads } from "../threadsState";
import { useWide } from "../layout";
import { belongsHere, type Thread } from "../threads";
import { drawnText } from "../blocks/drawnText";
import { emojiCameBack, replyArrived, streamStalled, tapFinished } from "../reply";
import { ChatApproval, type Approval } from "../components/ApprovalCard";
import { answered } from "../approvals";
import { ChartBlock, ChartPending } from "../components/ChartBlock";
import { Diagram } from "../components/Diagram";
import { ImageStrip, SafeImage } from "../components/ImageStrip";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { userLocale } from "../locale";
import { withMedia, type Media } from "../media";
import { MediaList } from "../components/MediaList";
import { ScreenshotStrip } from "../components/Screenshots";
import { groupMedia } from "../screenshots";
import { countLine, shotsJoinSteps } from "../folds";
import { PrivateReply } from "../privateReply";
import { somethingPlaying } from "../playing";
import { autoplayFor } from "../reminders";
import { useProfile } from "../profile";
import { MicWave } from "../components/MicWave";
import { composerWith, phoneSpeech, pickMode, startDictation } from "../dictation";
import { shrinkPhoto } from "../shrinkPhoto";
import { useHoldReload } from "../freshness";
import { useStyle } from "../theme";
import { ChatBand } from "../components/ChatBand";
import { showsBand } from "../marks";
import { replyRuns } from "../replyRuns";
import { freshPieces, rehypeFresh, type Piece } from "../freshWords";
import { Arriving, edgeLines, flipFrom, risesIn, wantsLessMotion, type Box } from "../motion";

// key and sid: the name the server gave a reply (its ADK event id) and the session it is in; its saved ticks hang off them.
// inv: the turn it belongs to; what Odie does after a tap joins the message of its turn (turns.ts).
type Msg = { id: number; key?: string; sid?: string; inv?: string; role: "user" | "odie" | "approval"; text: string; tools: Tool[]; error?: string; awaiting?: boolean; ts?: number; live?: boolean; label?: string; approval?: Approval; images?: string[]; asked?: string; askedVia?: SentVia; media?: Media[]; autoplay?: string; private?: boolean; usage?: ReplyUsage; via?: "terminal"; fresh?: boolean; worked?: number; reaction?: string; back?: string; hush?: boolean };  // reaction: the emoji on it, his on a reply, Odie's on his message; back: Odie's beside his, on a reply; hush: the answer to an emoji, not drawn until it has something to show; fresh: arrived while the chat was open (it rises in, motion.ts); private: its chat read a signed-in page; usage: the reply's own token counts
type Pending = { id: string; url: string; w: number; h: number };
let nextId = 1;
const GAP_FOR_DIVIDER = 20 * 60;   // seconds between messages before a time divider appears

function fmtTime(ts?: number) { return ts ? new Date(ts * 1000).toLocaleTimeString(userLocale(), { hour: "numeric", minute: "2-digit" }) : ""; }


const ROLLOVER = "(Continuing from earlier today.)";  // older chats only: Odie no longer starts over, it trims
const NEW_CHAT = "(New chat.)";  // a segment the user started by hand: Odie sees nothing above it

/** After "/new" the screen starts clean: only what comes after the last new-chat marker (earlier chats are in Threads). */
export function afterLastNewChat<T extends { role: string; text: string }>(items: T[]): { items: T[]; cut: boolean } {
  let i = -1;
  items.forEach((m, k) => { if (m.role === "odie" && m.text === NEW_CHAT) i = k; });
  return i < 0 ? { items, cut: false } : { items: items.slice(i + 1), cut: true };
}

// Where the piece of reply being drawn starts in the whole reply. Crisp draws a reply in runs (replyRuns.ts); each run's
// fences add this to their own place, so a board's saved ticks find it as they would in the whole reply.
const FenceBase = createContext(0);

/** One fenced code block of a reply, drawn as what it is (blocks, a chart, photos, a diagram, a drawing or code).
 *  `at` is where the fence starts in the piece of reply being drawn; with FenceBase it says which fence of the whole
 *  reply this is, for saving its ticks. */
function Fence({ lang, code, at }: { lang: string; code: string; at: number }) {
  const reply = useContext(ReplyPlace);
  const base = useContext(FenceBase);
  const offset = base + at;
  const finished = !reply?.streaming;  // nothing more of this reply is coming, so a fence cut short can be mended
  const shown = howChatShowsFence(lang, code, finished);
  if (shown.as === "blocks") return <Enlarge label="Blocks"><BlocksFence blocks={shown.blocks} source={code} offset={offset} /></Enlarge>;  // none drawable: "Couldn't draw this", readable as text
  if (shown.as === "broken") return <Blocks blocks={[]} source={code} />;  // finished but broken JSON: say so, never show it as code
  if (shown.as === "waiting") return <ChartPending />;  // still streaming in
  if (shown.as === "images") return <ImageStrip spec={shown.spec} />;
  if (shown.as === "chart") return <Enlarge label="Chart"><ChartBlock spec={shown.spec} /></Enlarge>;
  if (shown.as === "diagram") return <Enlarge label="Diagram"><Diagram code={code} /></Enlarge>;
  if (shown.as === "svg") return <SvgBlock svg={shown.svg} />;
  return <CodeBlock lang={lang} code={code} />;
}

const mdComponents: Components = {
  pre({ node, children }) {
    const child = Array.isArray(children) ? children[0] : children;
    const props = (child as { props?: { className?: string; children?: ReactNode } })?.props ?? {};
    const lang = (props.className ?? "").replace("language-", "");
    const code = String(props.children ?? "").replace(/\n$/, "");
    const at = node?.position?.start.offset ?? 0;
    return <Fence lang={lang} code={code} at={at} />;
  },
  table({ children }) { return <div className="table-wrap" data-visual="table"><table>{children}</table></div>; },
  img({ src, alt }) { return typeof src === "string" && /^(https?:\/\/|\/api\/(photos|media)\/)/.test(src) ? <SafeImage src={src} alt={alt} className="my-2 max-w-full max-h-[320px] rounded-control border border-line object-cover" /> : null; },
  a({ href, children }) { return <a href={href} target="_blank" rel="noreferrer">{children}</a>; },
  span: MarkdownSpan,  // :icon[…] in reply text (remarkInline marks them)
};

/** A reply's words and drawings. Glass and Newspaper draw it whole, as text on the page. Crisp cuts it into runs
 *  (replyRuns.ts): each run of words in a well-coloured bubble, each drawn piece as its own full-width card between
 *  them. @container: blocks size their grids to the reply (wideColumns.ts). */
export function ReplyBody({ shown, streaming = false, arriving = false }: { shown: string; streaming?: boolean; arriving?: boolean }) {
  const crisp = useStyle() === "crisp";
  const caret = streaming ? "is-streaming" : "";
  // While it streams, the words that just arrived fade in (freshWords.ts); a run starting at `base` gets its share.
  const fresh = useFreshPieces(shown, streaming);
  const fading = (base: number) => {
    if (fresh.pieces.length === 0) return [];
    return [rehypeFresh(fresh.pieces, base, fresh.now)];
  };
  if (!crisp) {
    return (
      <Arriving.Provider value={arriving}>
        <div className={`md @container ${caret}`}><ReactMarkdown remarkPlugins={[remarkGfm, remarkInline]} rehypePlugins={fading(0)} components={mdComponents}>{shown}</ReactMarkdown></div>
      </Arriving.Provider>
    );
  }
  const runs = replyRuns(shown);
  // Arriving: a chart in a reply that came in while he watched draws itself once (ChartBlock.tsx).
  return (
    <Arriving.Provider value={arriving}>
    <div className="flex flex-col gap-2">
      {runs.map((run, i) => {
        const last = i === runs.length - 1;
        const place = run.kind === "prose" ? "reply-say" : "reply-drawn";
        // A run that arrives while he watches comes in: words rise, a drawn piece builds. A drawn piece is keyed by
        // whether it is whole, so the board replaces its skeleton by building in.
        // A drawn piece sizes its grids to the column (@container); words shrink their bubble to fit them, which a size
        // container can't do, so they go without.
        let container = "";
        if (run.kind === "drawn") container = "@container";
        let entrance = "";
        if (arriving) entrance = run.kind === "prose" ? "msg-rise" : "build";
        return (
          <FenceBase.Provider key={`${run.kind}${run.start}${run.whole}`} value={run.start}>
            <div className={`${place} ${entrance}`}>
              <div className={`md ${container} ${last ? caret : ""}`}><ReactMarkdown remarkPlugins={[remarkGfm, remarkInline]} rehypePlugins={fading(run.start)} components={mdComponents}>{run.text}</ReactMarkdown></div>
            </div>
          </FenceBase.Provider>
        );
      })}
    </div>
    </Arriving.Provider>
  );
}

/** The pieces of a streaming reply still fading in, kept from one render to the next (React's "state from the
 *  previous render" pattern): each time the text grows while streaming, the new tail becomes a piece. A reply that
 *  isn't streaming (history, a finished one) has none, so nothing in it is wrapped. */
function useFreshPieces(shown: string, streaming: boolean): { pieces: Piece[]; now: number } {
  const [seen, setSeen] = useState<{ text: string; pieces: Piece[]; now: number }>({ text: shown, pieces: [], now: 0 });
  if (seen.text === shown) return seen;
  const now = performance.now();
  let pieces: Piece[] = [];
  if (streaming) pieces = freshPieces(seen.pieces, seen.text.length, shown.length, now);
  const next = { text: shown, pieces, now };
  setSeen(next);
  return next;
}

/** Crisp's line over a reply: Odie's small face and its name in violet. */
export function ReplyWho({ name, face }: { name: string; face: ReactNode }) {
  return <div className="reply-who">{face}<span>{name}</span></div>;
}

/** A finished reply drawn the way the chat draws one (Markdown, blocks, charts, photos), with nowhere to save ticks:
 *  for the #sample screen, which shows a saved conversation. */
export function ReplyText({ text }: { text: string }) {
  const shown = drawnText(text);
  return (
    <ReplyPlace.Provider value={{ text: shown }}>
      <ReplyBody shown={shown} />
    </ReplyPlace.Provider>
  );
}

/** A streamed piece's reply name, when the server sent one: {key: "3f2b…", sid: "chat-2026-10-11"}; else nothing. */
function replyName(ev: ChatEvent): { key?: string; sid?: string } {
  const named = ev as { key?: unknown; session_id?: unknown };
  if (typeof named.key !== "string" || typeof named.session_id !== "string") return {};
  return { key: named.key, sid: named.session_id };
}

function SegmentDivider({ text, ts }: { text: string; ts?: number }) {
  // The day rolled into a fresh segment: Odie now works from this summary instead of everything above.
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <button onClick={() => setOpen((v) => !v)} className="min-h-11 flex items-center justify-center" aria-expanded={open}>
        <span className="self-center text-caption font-semibold text-muted px-3 py-1 rounded-full bg-well">Fresh start{ts ? ` · ${fmtTime(ts)}` : ""} · {open ? "hide summary" : "summary of earlier"}</span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.16 }} className="overflow-hidden">
            <div className="surface rounded-tile px-4 py-3 text-ui leading-5 text-muted">{text}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function NewChatDivider({ ts, name }: { ts?: number; name: string }) {
  return (
    <div className="flex justify-center min-h-11 items-center"><span className="self-center text-caption font-semibold text-muted px-3 py-1 rounded-full bg-well text-center">New chat{ts ? ` · ${fmtTime(ts)}` : ""} · {name} doesn't see anything above</span></div>
  );
}

function ContextRing({ used, limit }: { used: number; limit: number }) {
  // How full the conversation is, against the point where Odie sends older turns as words only.
  const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  const r = 7, c = 2 * Math.PI * r;
  return (
    <span className="flex items-center gap-1.5 text-caption tabular-nums">
      <svg width="18" height="18" viewBox="0 0 18 18" className="-rotate-90" aria-hidden="true">
        <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeOpacity=".25" strokeWidth="2.5" />
        <circle cx="9" cy="9" r={r} fill="none" stroke={pct >= 80 ? "var(--t-warn)" : "var(--t-brand)"} strokeWidth="2.5" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} style={{ transition: "stroke-dashoffset .4s" }} />
      </svg>
      {pct}%
    </span>
  );
}

/** The question Today handed over in "#chat?q=…", or null. */
export function askedFromHash(hash: string): string | null {
  const m = hash.match(/^#chat\?q=(.+)$/);
  return m ? decodeURIComponent(m[1]) : null;
}

/** The request a Today card's button sends with "#chat?run=…", sent at once like a chat card's button; or null. */
export function runFromHash(hash: string): string | null {
  const m = hash.match(/^#chat\?run=(.+)$/);
  return m ? decodeURIComponent(m[1]) : null;
}

/** Composer height for its content, 1 to 5 lines; "" (natural height) while hidden, when there is nothing to measure. */
/**
 * Whether the composer offers Talk on this Mac (LocalTalk): when the Mac can listen, for everyday Odie and for any
 * personality alike (the spoken words go through the chat's own send, to whoever is picked). The held-back OpenAI
 * Speak takes its place when granted. While the list isn't known, this is the Talk to show.
 *    ["local_talk"] → true;  null → true;  ["local_talk", "talk"] → false;  [] → false
 */
export function showsTalkHere(caps: Caps): boolean {
  return has(caps, "local_talk") && !granted(caps, "talk");
}

/**
 * Whether the composer offers Speak (TalkMode, a live conversation through OpenAI): only when the server grants it, and
 * only for everyday Odie.  ["talk"], "" → true;  ["talk"], "mira" → false;  ["local_talk"], "" → false;  null, "" → false
 */
export function showsSpeak(caps: Caps, pick: string): boolean {
  return granted(caps, "talk") && pick === "";
}

export function composerHeight(scrollHeight: number): string {
  return scrollHeight > 0 ? `${Math.min(scrollHeight, 22 * 5 + 4)}px` : "";
}

/** Before a reply's first word (Crisp): three small dots under Odie's name, lifting in turn. The words are for a
 *  screen reader. */
function TypingDots({ label }: { label: string }) {
  return <div role="status" aria-label={label} className="typing-dots"><span /><span /><span /></div>;
}

function TimeDivider({ ts }: { ts: number }) {
  const d = new Date(ts * 1000);
  const today = new Date().toDateString() === d.toDateString();
  return (
    <div className="flex justify-center"><span className="self-center text-caption font-semibold text-muted px-3 py-1 rounded-full bg-well">{today ? "Today" : d.toLocaleDateString(userLocale(), { day: "numeric", month: "short" })} · {fmtTime(ts)}</span></div>
  );
}

const WORK_CHECK_MS = 4000;  // how often the server is asked whether it is still working on an answer nobody streams
const JUST_BACK_MS = 2000;   // an answer found this soon after coming back was finished while he was away

export function Chat({ orb, setOrb, chatShown = true }: { orb: OrbState; setOrb: (s: OrbState) => void; chatShown?: boolean }) {
  // The count on Back to Pulse: what the picked one's background watch flagged that its Pulse hasn't shown yet. Chat
  // stays mounted, so it's read again each time chat comes back into view, and on a switch of personality.
  const [needYou, setNeedYou] = useState(0);
  const pickForCount = usePick();
  useEffect(() => {
    setNeedYou(0);
    const load = () => { if (location.hash.startsWith("#chat") || location.hash === "") getJSON<{ unseen?: number }>("/api/watch").then((w) => setNeedYou(w.unseen ?? 0)).catch(() => {}); };
    load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, [pickForCount]);
  const you = useProfile()?.user_name ?? "";
  const caps = useCaps();
  const signedInBrowsing = has(caps, "signin");  // the live view exists only with it on: Watch shows only then
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  busyRef.current = busy;
  // Odie is working in this chat without this page streaming the answer: the app was away or was reloaded, or the
  // question came from another device. The server says so, with the history and live.
  const [working, setWorking] = useState(false);
  // This chat's effort, as Odie keeps it (every app shows the same); Low until the server answers.
  const [think, setThink] = useState<ChatThinking | null>(null);
  const [savingThink, setSavingThink] = useState(false);
  const effort: Level = think?.level ?? "low";
  const [plusOpen, setPlusOpen] = useState(false);
  // What the open + menu shows: its rows, or the six effort choices (its Effort row, or the chip, opens those).
  const [plusShows, setPlusShows] = useState<"menu" | "effort">("menu");
  const openEffortChoices = () => { setPlusShows("effort"); setPlusOpen(true); };
  const [ctx, setCtx] = useState<{ used: number; limit: number } | null>(null);
  const [ctxNote, setCtxNote] = useState(false);
  const loadCtx = useCallback(() => { getJSON<{ used: number; limit: number }>("/api/chat/context").then(setCtx).catch(() => {}); }, []);
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [preparingId, setPreparingId] = useState<number | null>(null);
  const stopRead = useRef<(() => void) | null>(null);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [micNote, setMicNote] = useState("");  // why the mic couldn't write it down, shown under the box
  const micLevel = useRef(0);  // the voice's loudness right now, for the wave
  const [talking, setTalking] = useState(false);
  // Talk on this Mac (LocalTalk, not the held-back OpenAI one) is open while it has its AudioContext, made in the tap
  const [talkAudio, setTalkAudio] = useState<AudioContext | null>(null);
  // Who this chat is with: everyday Odie (""), or a personality picked in the switcher. The name, the picture, the
  // threads and every call for the chat follow it (api.ts names the pick on those calls).
  const pick = usePick();
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const picked = usePickedPersona();
  const { jobs: runningJobs } = useRunning();  // what is going on in the background: a small face for each
  const { name } = picked;
  const [switcherOpen, setSwitcherOpen] = useState(false);
  // Which chat is open, the current chat's own thread and when the lists reload are shared with the wide sidebar
  // (threadsState.tsx): App owns them, so a thread opened from the sidebar opens here.
  const { thread, setThread, pickThread, setPickThread, reloadList, reload: threadsReload, sidebar } = useThreads();
  const hereRef = useRef("");  // who and which thread is on screen
  hereRef.current = `${pick}|${thread?.id ?? ""}`;
  const pickThreadRef = useRef<string | null>(null);
  pickThreadRef.current = pickThread;
  const personalities = usePersonalities();
  const elsewhere = useElsewhere();
  const someoneElseWaits = somethingElsewhere(personalities.list, elsewhere, pick, personalities.everydayWaiting);  // the header's dot
  const stopDictate = useRef<(() => void) | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  const [stopping, setStopping] = useState(false);
  useEffect(() => { if (!busy) setStopping(false); }, [busy]);  // eslint-disable-line react-hooks/exhaustive-deps
  const [threadsOpen, setThreadsOpen] = useState(false);
  // On a desktop Threads is a sidebar beside the chat instead of sliding in (layout.ts); it reloads after each reply.
  const wide = useWide();
  // There the sidebar can be hidden (this device remembers it, threadsState.tsx) and brought back. Focus follows the
  // change to the button that undoes it.
  const threadsPillRef = useRef<HTMLButtonElement>(null);
  const hideThreadsRef = useRef<HTMLButtonElement>(null);
  function hideSidebar() {
    sidebar.setOpen(false);
    requestAnimationFrame(() => threadsPillRef.current?.focus());
  }
  function pressThreadsPill() {
    if (!wide) {
      setThreadsOpen(true);
      return;
    }
    sidebar.setOpen(true);
    requestAnimationFrame(() => hideThreadsRef.current?.focus());
  }
  const threadRef = useRef<Thread | null>(null);
  const [chatKey, setChatKey] = useState(0);  // a new segment of today's chat: its effort is read again
  const loadThink = useCallback(() => {
    const asked = threadRef.current?.id;
    loadThinking(asked).then((got) => {
      if (threadRef.current?.id === asked) setThink(got);  // the chat on screen hasn't changed while it was asked
    }).catch(() => {});
  }, []);
  useEffect(() => { loadThink(); }, [thread?.id, chatKey, loadThink]);
  async function chooseEffort(level: Level) {
    setSavingThink(true);
    try {
      setThink(await saveThinking(level, think?.session_id ?? thread?.id));
      setPlusOpen(false);
    } catch { /* keeps what it showed, and the choices stay open */ }
    finally { setSavingThink(false); }
  }
  threadRef.current = thread;
  const historyUrl = (q: string) => (thread ? `/api/threads/${thread.id}/history?${q}` : `/api/history?date=${todayISO()}&${q}`);
  const [earlier, setEarlier] = useState(0);  // index of the first loaded history item; >0 means more exists
  const [historyCut, setHistoryCut] = useState<{ threadId: string | null; cut: boolean } | null>(null);  // the last history that answered
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  // Which chat's history has answered at least once ("personality|thread id"). Until the one on screen has, its
  // history is still loading and the chat shows skeleton rows instead of the empty-chat hello.
  const historyKey = `${pick}|${thread?.id ?? ""}`;
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const historyLoading = historyFor !== historyKey;
  const [atBottom, setAtBottom] = useState(true);
  const [unseen, setUnseen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  type H = { items: HistoryItem[]; total: number; start: number; working?: boolean };
  // One turn, one message: a turn's lines fold into one first (turns.ts), however many taps it took.
  const toMsgs = (items: H["items"]): Msg[] => foldTurns(items).filter((m) => m.text || m.tools.length || m.images?.length || m.approval || m.media?.length).map((m) => ({ id: nextId++, key: m.key, sid: m.sid, inv: m.inv, role: m.role, text: m.text, ts: m.ts, images: m.images, approval: m.approval, media: m.media, private: m.private, usage: m.usage, via: m.via, reaction: m.reaction, back: m.back, live: !!m.kind, label: m.kind ? liveLabel(m.kind) : undefined, tools: fromHistory(m) }));
  const [pending, setPending] = useState<Pending[]>([]);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function uploadPhoto(file: File): Promise<Pending | null> {
    const fd = new FormData();
    fd.append("file", await shrinkPhoto(file), file.name);
    const r = await fetch("/api/upload", { method: "POST", body: fd });
    if (!r.ok) return null;
    return (await r.json()) as Pending;
  }

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length) return;
    setUploading(true);
    try {
      // Shrunk on the phone and sent together, then added in the order they were picked.
      const sent = await Promise.all(files.slice(0, 4).map(uploadPhoto));
      const arrived = sent.filter((one): one is Pending => one !== null);
      setPending((p) => [...p, ...arrived]);
    } finally { setUploading(false); }
  }

  // While history is swapped in (a return from the background, a reconnect), the list briefly shrinks and the browser
  // jumps to the top: ignore those scroll events, and come back to the latest message if that's where the user was.
  const atBottomRef = useRef(true);
  const streamAbort = useRef<AbortController | null>(null);  // the answer being streamed, if any
  const lastEventAt = useRef(0);
  const settling = useRef(false);
  const toLatest = () => requestAnimationFrame(() => { bottom.current?.scrollIntoView(); setAtBottom(true); atBottomRef.current = true; });
  // Switching to someone else: the screen is theirs at once. The other's messages, opened thread and half-typed words
  // go, and an answer still streaming stops being drawn (it finishes on the server and is there on the way back).
  const sawFirstPick = useRef(false);
  useEffect(() => {
    clearElsewhere(pick);  // what was waiting here is on screen now
    if (!sawFirstPick.current) { sawFirstPick.current = true; return; }
    streamAbort.current?.abort();
    setThread(null); setMsgs([]); setEarlier(0); setPickThread(null); setInput("");
    reloadList();
    setChatKey((n) => n + 1);
  }, [pick]);  // eslint-disable-line react-hooks/exhaustive-deps
  const seenTotal = useRef(0);  // how many messages the chat had when it was last read
  const loadHistory = useCallback(async () => {
    // Last 30 messages first (fast on a phone), then pending approvals appended once, so neither fetch can wipe the other.
    const wasAtBottom = atBottomRef.current;
    settling.current = true;
    const askedFor = pick;
    try {
      const h = await getJSON<H & { thread?: string | null }>(historyUrl("limit=30"));
      if (askedFor !== pickRef.current) return;  // switched while it loaded: this history is someone else's
      setPickThread(h.thread ?? null);
      setWorking(!!h.working);
      seenTotal.current = h.total;
      const fresh = afterLastNewChat(h.items);
      setEarlier(fresh.cut ? 0 : h.start);  // nothing above a "/new" is shown here
      setHistoryCut({ threadId: thread?.id ?? null, cut: fresh.cut });
      const base: Msg[] = toMsgs(fresh.items);
      let waiting: Approval[] = [];
      try { waiting = await getJSON<Approval[]>("/api/approvals"); } catch { /* fine */ }
      const shown = new Set(base.map((m) => m.approval?.id).filter(Boolean));  // history already holds today's cards in place
      const extra = waiting.filter((a) => !shown.has(a.id));
      setMsgs([...base, ...extra.map((a) => ({ id: nextId++, role: "approval" as const, text: "", tools: [], approval: a }))]);
      if (waiting.length) setOrb("approval");
      if (wasAtBottom) toLatest();
    } catch { /* offline: keep what we have */ }
    finally {
      window.setTimeout(() => { settling.current = false; }, 600);
      if (askedFor === pickRef.current) setHistoryFor(`${askedFor}|${thread?.id ?? ""}`);  // loaded or failed: stop the skeleton
    }
  }, [setOrb, thread, pick]);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void loadHistory(); loadCtx(); }, [loadHistory, loadCtx]);

  // The end sound is owed for what was sent from this page. An answer that was finished while he was away gets none.
  const soundOwed = useRef(false);
  const backAt = useRef(0);
  function ringTheEnd() {
    const owed = soundOwed.current;
    soundOwed.current = false;
    if (owed && document.visibilityState === "visible" && Date.now() - backAt.current > JUST_BACK_MS) endSound();
  }
  const workEnded = () => { setWorking(false); ringTheEnd(); void loadHistory(); };
  const workEndedRef = useRef(workEnded);
  workEndedRef.current = workEnded;
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") backAt.current = Date.now(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  // The live stream says when the work ends, but a phone can lose it: the server is asked too, now and then. What has
  // been written so far is shown as it comes, unless he is reading further up.
  useEffect(() => {
    if (!working || busy) return;
    let over = false;
    const timer = window.setInterval(async () => {
      try {
        const h = await getJSON<H>(historyUrl("limit=1"));
        if (over) return;
        if (!h.working) workEndedRef.current();
        else if (h.total !== seenTotal.current && atBottomRef.current) void loadHistory();
      } catch { /* offline: the next one asks again */ }
    }, WORK_CHECK_MS);
    return () => { over = true; window.clearInterval(timer); };
  }, [working, busy, loadHistory]);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {  // the face goes with it
    if (busy) return;
    if (working) setOrb("thinking");
    else if (orb === "thinking") setOrb("idle");
  }, [working, busy]);  // eslint-disable-line react-hooks/exhaustive-deps

  async function loadEarlier() {
    if (loadingEarlier || earlier <= 0) return;
    setLoadingEarlier(true);
    try {
      const h = await getJSON<H>(historyUrl(`limit=30&before=${earlier}`));
      const el = mainRef.current; const h0 = el?.scrollHeight ?? 0;
      const fresh = afterLastNewChat(h.items);
      setEarlier(fresh.cut ? 0 : h.start);
      if (fresh.cut) setHistoryCut({ threadId: thread?.id ?? null, cut: true });  // a "/new" further up: not the day's top
      setMsgs((m) => [...toMsgs(fresh.items), ...m]);
      requestAnimationFrame(() => { if (el) el.scrollTop += el.scrollHeight - h0; });  // keep the viewport where it was
    } catch { /* ignore */ } finally { setLoadingEarlier(false); }
  }
  // Sending: his message grows out of the composer. send() notes where the field was; once the new bubble is laid
  // out, it is drawn back at the field and let go to its place (motion.ts flipFrom), transform and opacity only.
  // Nothing waits for it: the request is already on its way, and the scroll to the bottom runs as usual.
  const flyFrom = useRef<{ id: number; box: Box | null } | null>(null);
  function fieldBox(): Box | null {
    const el = field.current?.closest(".crisp-field") ?? field.current;
    if (!el) return null;
    return el.getBoundingClientRect();
  }
  useLayoutEffect(() => {
    const fly = flyFrom.current;
    if (!fly) return;
    flyFrom.current = null;
    const bubble = document.querySelector<HTMLElement>(`[data-msg="${fly.id}"] .bubble-me`);
    const move = flipFrom(fly.box, bubble ? bubble.getBoundingClientRect() : null);
    if (!bubble || !move || wantsLessMotion(window) || !bubble.animate) return;  // the plain rise stays
    const row = bubble.closest<HTMLElement>(".msg-rise");
    if (row) row.style.animation = "none";  // the grow replaces the rise
    const flight = bubble.animate([
      { transformOrigin: "top left", transform: `translate(${move.x}px, ${move.y}px) scale(${move.sx}, ${move.sy})`, opacity: 0.4 },
      { transformOrigin: "top left", transform: "none", opacity: 1 },
    ], { duration: 350, easing: "cubic-bezier(0.19, 1, 0.22, 1)" });
    // The copy and time row under the bubble waits, hidden, until the bubble has landed, then fades in over
    // --dur-fast; it would otherwise show in place behind the bubble while it flies.
    const under = bubble.nextElementSibling as HTMLElement | null;
    if (!under) return;
    under.style.opacity = "0";
    const land = () => {
      under.style.opacity = "";
      under.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: "ease-out" });
    };
    flight.finished.then(land, land);  // cancelled (the chat changed): shown at once rather than left hidden
  }, [msgs]);

  // The header and composer gain a hairline only while content is scrolled under them (motion.ts edgeLines).
  const [edges, setEdges] = useState({ top: false, bottom: false });
  const readEdges = () => {
    const el = mainRef.current;
    if (!el) return;
    const next = edgeLines(el.scrollTop, el.scrollHeight, el.clientHeight);
    setEdges((cur) => (cur.top === next.top && cur.bottom === next.bottom ? cur : next));
  };
  useEffect(readEdges, [msgs]);  // eslint-disable-line react-hooks/exhaustive-deps
  function onScroll() {
    readEdges();
    const el = mainRef.current; if (!el || settling.current) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    setAtBottom(near);
    atBottomRef.current = near;
    if (near) setUnseen(false);
    if (el.scrollTop < 200 && earlier > 0) void loadEarlier();
  }
  function jumpToLatest() { bottom.current?.scrollIntoView({ behavior: "smooth" }); setUnseen(false); }
  useEffect(() => { if (atBottom) bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, atBottom]);
  useEffect(() => {  // back on screen: the latest message, if that's where the user left off; a hung stream is dropped
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (atBottomRef.current) toLatest();
      // iOS can leave a suspended answer stream hanging; give it a moment to wake, then fetch the saved answer instead.
      window.setTimeout(() => { if (streamStalled(!!streamAbort.current, lastEventAt.current, Date.now())) streamAbort.current?.abort(); }, 1500);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onReselect = (e: Event) => { if ((e as CustomEvent).detail === "chat") jumpToLatest(); };
    window.addEventListener("odie:tab-reselect", onReselect);
    return () => window.removeEventListener("odie:tab-reselect", onReselect);
  }, []);
  const grow = useCallback(() => {  // autogrow the composer, 1 to 5 lines
    const el = field.current; if (!el) return;
    el.style.height = "0px";
    el.style.height = composerHeight(el.scrollHeight);
  }, []);
  useEffect(grow, [input, grow]);
  useEffect(() => {
    // Chat mounts hidden behind Today: measure the composer and show the latest message when it opens.
    const onHash = () => { if (location.hash.startsWith("#chat")) requestAnimationFrame(() => { grow(); bottom.current?.scrollIntoView(); }); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [grow]);

  // After Act on a reminder's curtain: the chat is open and the cursor goes to the composer.
  useLive(useCallback((e: any) => {
    // Whose event it is: the server marks a personality's with its id; everyday Odie's carry none. Only the events of
    // whoever is on screen touch this chat. Someone else's are noted for the header's dot and the switcher, no more.
    const owner: string = e.personality ?? "";
    const shownId = threadRef.current?.id ?? pickThreadRef.current ?? null;
    if (e.type === "elsewhere") { noteElsewhere(e.personality, e.what); return; }
    if (owner !== pickRef.current) {
      if (e.type === "approval" && e.status === "pending") noteElsewhere(owner, "card");
      if (e.type === "message" && e.text !== NEW_CHAT) noteElsewhere(owner, "reply");
      if (e.session_id || e.type === "approval" || e.type === "approval_done") return;  // about a thread that isn't on screen
    }
    if (e.type === "message" && e.text !== NEW_CHAT && belongsHere(e.session_id, shownId, todayISO(), owner, pickRef.current)) {
      // A reply after a tap is her answer, not a reminder: show it like any other reply.
      // A reply after a tap replaces the "still working" row that waitForTap put up.
      // Words after a tap join the message of their turn; with none on screen (opened later) they come as a new one.
      const autoplay = autoplayFor(e, document.visibilityState === "visible", somethingPlaying()) ?? undefined;  // a spoken reminder
      setMsgs((m) => {
        const shown = e.kind === "reply" ? m.filter((x) => !x.awaiting) : m;
        const joined = withTurnEvent(shown, e);
        if (joined) return joined;
        return [...shown, { id: nextId++, fresh: true, role: "odie", text: e.text, tools: [], ts: e.ts, key: e.key, sid: e.key ? e.session_id : undefined, live: e.kind !== "reply", label: liveLabel(e.kind), media: e.media, autoplay, private: !!e.private }];
      });
      setUnseen(true);
    }
    // A resumed run's steps join the message of their turn; a finished one falls back to the reply holding its id.
    const stepHere = belongsHere(e.session_id, shownId, todayISO(), owner, pickRef.current);
    if ((e.type === "step_start" || e.type === "step_wait") && stepHere) setMsgs((m) => withTurnEvent(m, e) ?? m);
    if (e.type === "step" && stepHere) setMsgs((m) => withTurnEvent(m, e) ?? withStepEvent(m, e as StepEvent));
    if (e.type === "answering" && stepHere && !busyRef.current) {  // while this page streams the answer, send() knows
      if (e.on) setWorking(true);
      else workEndedRef.current();
    }
    if (e.type === "thinking") setThink((shown) => thinkingAfter(shown, e));  // changed in another app or browser
    if (e.type === "google" && e.status === "connected") window.dispatchEvent(new Event("odie:google-connected"));
    if (e.type === "approval" && e.status === "pending") setMsgs((m) => m.some((x) => x.approval?.id === e.id) ? m : [...m, { id: nextId++, fresh: true, role: "approval", text: "", tools: [], ts: Date.now() / 1000, approval: e as Approval }]);
    if ((e.type === "approval" && e.status !== "pending") || e.type === "approval_done") setMsgs((m) => m.map((x) => x.approval?.id === e.id ? { ...x, approval: { ...answered(x.approval!, e.status), result_text: e.text ?? x.approval!.result_text } } : x));
  }, []), useCallback(() => { loadThink(); if (!busy) loadHistory(); }, [busy, loadHistory, loadThink]));

  const tapTimers = useRef<number[]>([]);
  useEffect(() => () => tapTimers.current.forEach((t) => window.clearInterval(t)), []);
  /** After Approve: show that Odie is on it, and fetch the answer once the card says the turn finished. */
  function waitForTap(id: number) {
    setMsgs((m) => [...m, { id: nextId++, fresh: true, role: "odie", text: "", tools: [], ts: Date.now() / 1000, awaiting: true }]);
    let tries = 0;
    const t = window.setInterval(async () => {
      tries += 1;
      try {
        if (tapFinished(await getJSON<Approval>(`/api/approvals/${id}`))) { window.clearInterval(t); await loadHistory(); return; }
      } catch { /* offline for now */ }
      if (tries >= 200) { window.clearInterval(t); setMsgs((m) => m.filter((x) => !x.awaiting)); }
    }, 3000);
    tapTimers.current.push(t);
  }

  const waitTimer = useRef<number | null>(null);
  // on: the reply his emoji sits on, when it is an emoji that waits: Odie's answer may be an emoji beside it.
  function waitForReply(sentAt: number, on?: OnReply) {
    let tries = 0;
    const check = async () => {
      tries += 1;
      try {
        const h = await getJSON<H>(historyUrl(on ? "limit=30" : "limit=2"));
        if (on && emojiCameBack(h.items, on.key)) { stop(); await loadHistory(); return; }
        if (h.working) { tries = 0; return; }  // still at it, however long that takes
        if (replyArrived(h.items, sentAt)) { stop(); ringTheEnd(); await loadHistory(); return; }
      } catch { /* still offline */ }
      if (on && tries >= 20) { stop(); return; }  // a minute: an emoji is not worth an error
      if (tries >= 100) { stop(); wince(); setMsgs((m) => m.map((x) => (x.awaiting ? { ...x, awaiting: false, error: "connection dropped" } : x))); }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    const stop = () => {
      if (waitTimer.current) window.clearInterval(waitTimer.current);
      waitTimer.current = null;
      document.removeEventListener("visibilitychange", onVisible);
    };
    stop();
    document.addEventListener("visibilitychange", onVisible);
    waitTimer.current = window.setInterval(() => void check(), 3000);
    void check();
  }

  function stopTurn() {
    setStopping(true);
    soundOwed.current = false;  // he ended it himself
    void postJSON("/api/chat/stop", thread ? { session_id: thread.id } : {}).catch(() => {});
  }

  useNewChatHandler(() => void newChat());  // the wide sidebar's New chat button runs this one
  async function newChat() {
    if (busy) return;
    setPlusOpen(false); setInput("");
    setThread(null);
    try { await postJSON("/api/chat/new", {}); } catch { return; }
    await loadHistory();
    loadCtx();
    setChatKey((n) => n + 1);
    reloadList();
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }

  // Sends a turn. via: "tap" when a button, a card or the app sent the words for him (never his typing, to Odie);
  // left out for what he typed or dictated in the composer.
  // "reaction": text is the emoji he put on the reply `on`; it is no message of his, and the composer is left alone.
  async function send(text: string, via?: SentVia, on?: OnReply) {
    const reacting = via === "reaction";
    const t = text.trim() || (pending.length ? "What do you see in this?" : "");
    if (!t || busy) return;
    if (/^\/(clear|new)$/i.test(t)) { void newChat(); return; }
    if (stopDictate.current && !reacting) { stopDictate.current(); stopDictate.current = null; setListening(false); }
    const imgs = reacting ? [] : pending.map((p) => p.id);
    if (!via) flyFrom.current = { id: nextId, box: fieldBox() };  // his own words grow out of the field (M5, below)
    if (!reacting) { setInput((cur) => (cur.trim() === text.trim() ? "" : cur)); setPending([]); }  // a tapped button keeps the draft
    setBusy(true); setOrb("thinking");
    const sentIn = `${pick}|${thread?.id ?? ""}`;
    soundOwed.current = !reacting && !talking && talkAudio === null;  // an emoji and Talk make no sound
    if (soundOwed.current) startSound();
    const now = Date.now() / 1000;
    const replyId = reacting ? nextId : nextId + 1;
    if (reacting) setMsgs((m) => [...m, { id: nextId++, fresh: true, role: "odie", text: "", tools: [], ts: now, hush: true }]);
    else setMsgs((m) => [...m, { id: nextId++, fresh: true, role: "user", text: t, tools: [], ts: now, images: imgs }, { id: nextId++, fresh: true, role: "odie", text: "", tools: [], ts: now, asked: t, askedVia: via }]);
    // Patch the streaming reply by id: a live Odie message (reminder) may be appended while tokens arrive.
    const patch = (f: (last: Msg) => Msg) => setMsgs((m) => m.map((x) => (x.id === replyId ? f(x) : x)));
    let streamed = "";
    // The work's time, for the steps line ("Worked for 48s · 3 steps"): from the first step to the first words.
    let firstStepAt: number | null = null;
    let timed = false;
    let turn = "";  // the turn this reply is (inv): what a tap continues later joins this message
    let askedApproval = false;
    let onlyEmoji = reacting;  // the turn may end with nothing to draw: its message then goes
    let ended = false;  // the server said done or error; otherwise the stream was cut (app backgrounded)
    const settle = () => patch((l) => ({ ...l, tools: settled(l.tools), ts: Date.now() / 1000 }));
    const ac = new AbortController();
    streamAbort.current = ac;
    lastEventAt.current = Date.now();
    try {
      for await (const ev of streamChat(t, imgs, thread?.id, ac.signal, via, on)) {
        lastEventAt.current = Date.now();
        const turnNow = turnSoFar(turn, ev);
        if (turnNow !== turn) { turn = turnNow; patch((l) => ({ ...l, inv: turnNow })); }
        if (ev.type === "tool_start" && firstStepAt === null) firstStepAt = Date.now();
        if ((ev.type === "token" || ev.type === "text") && firstStepAt !== null && !timed) {
          timed = true;
          const worked = (Date.now() - firstStepAt) / 1000;
          patch((l) => ({ ...l, worked }));
        }
        if (ev.type === "tool_start") patch((l) => ({ ...l, tools: toolStarted(l.tools, ev as StartEvent) }));
        else if (ev.type === "tool_wait") patch((l) => ({ ...l, tools: toolWaiting(l.tools, ev as WaitEvent) }));
        else if (ev.type === "tool_done") patch((l) => ({ ...l, tools: toolDone(l.tools, ev as DoneEvent) }));
        else if (ev.type === "media") setMsgs((m) => withMedia(m, (ev as unknown as { media: Media }).media, (x) => x.id === replyId));
        else if (ev.type === "react" && ev.key) { const { key, emoji } = ev as { key: string; emoji: string }; setMsgs((m) => m.map((x) => (x.key === key && x.reaction ? { ...x, back: emoji } : x))); }
        else if (ev.type === "react") { const emoji = String((ev as { emoji: string }).emoji); onlyEmoji = true; setMsgs((m) => m.map((x) => (x.id === replyId - 1 ? { ...x, reaction: emoji } : x))); }
        else if (ev.type === "private") patch((l) => ({ ...l, private: true }));  // web images in it wait for a tap
        else if (ev.type === "token") { streamed += String(ev.text); patch((l) => ({ ...l, text: streamed, ...replyName(ev) })); }
        else if (ev.type === "text") {
          streamed = String(ev.text);
          const usage = (ev as { usage?: ReplyUsage }).usage;  // the finished reply's counts, when the provider gave them
          patch((l) => ({ ...l, text: streamed, ...replyName(ev), ...(usage ? { usage } : {}) }));
        }
        else if (ev.type === "approval") { askedApproval = true; settle(); setMsgs((m) => m.some((x) => x.approval?.id === (ev as unknown as Approval).id) ? m : [...m, { id: nextId++, fresh: true, role: "approval", text: "", tools: [], ts: Date.now() / 1000, approval: ev as unknown as Approval }]); }
        else if (ev.type === "error") { ended = true; patch((l) => ({ ...l, error: String(ev.message) })); settle(); wince(); }
        else if (ev.type === "done") { ended = true; settle(); }
      }
    } catch { /* cut mid-stream, or dropped because it hung while the app was away: handled below */ }
    streamAbort.current = null;
    if (onlyEmoji) setMsgs((m) => m.filter((x) => x.id !== replyId || !nothingToShow(x)));
    if (!ended) {
      // The server keeps working when the connection drops; wait for the saved answer instead of failing. The answer to
      // an emoji may be only an emoji, so nothing says "still working" then.
      if (!reacting) patch((l) => ({ ...l, awaiting: true }));
      if (!reacting && sentIn === hereRef.current) setWorking(true);  // the glow stays until the server says it is done
      waitForReply(now, on);
    } else {
      setWorking(false);
      ringTheEnd();
    }
    setBusy(false); setOrb(askedApproval ? "approval" : "idle");
    loadCtx();
    reloadList();
  }

  // A line the app sends for the user (odie:send), as if typed: "I'm signed in to amazon.in." after the live view's
  // Done. It waits for a reply still being written.
  const [queued, setQueued] = useState<{ text: string; via: SentVia; on?: OnReply }[]>([]);
  useEffect(() => {
    const on = (e: Event) => { const t = (e as CustomEvent).detail; if (typeof t === "string" && t.trim()) setQueued((q) => [...q, { text: t, via: "tap" }]); };
    window.addEventListener("odie:send", on);
    return () => window.removeEventListener("odie:send", on);
  }, []);
  useEffect(() => {
    if (busy || queued.length === 0) return;
    const [next, ...rest] = queued;
    setQueued(rest);
    void send(next.text, next.via, next.on);  // the app's own lines, a Today card's button, an emoji: never typed by him
  }, [busy, queued]);  // eslint-disable-line react-hooks/exhaustive-deps

  // His emoji on a reply (reactions.ts): shown and saved at once, and read by Odie after TAKE_BACK_MS, or as soon as the
  // app leaves the screen or he reacts to something else.
  const [picking, setPicking] = useState<number | null>(null);  // the reply whose emoji row is open
  const [canTakeBack, setCanTakeBack] = useState<number | null>(null);
  const held = useRef<{ id: number; timer: number; go: () => void } | null>(null);
  const lastPick = useRef(0);
  function letGo() { held.current?.go(); }
  function drop() { if (held.current) { window.clearTimeout(held.current.timer); held.current = null; } setCanTakeBack(null); }
  async function react(m: Msg, picked: string) {
    if (!m.key || !m.sid) return;
    const on = { key: m.key, sid: m.sid };
    const emoji = afterPick(m.reaction, picked);
    const show = (his: string, back?: string) => setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, reaction: his || undefined, back } : x)));
    setPicking(null);
    if (held.current && held.current.id !== m.id) letGo();
    drop();
    show(emoji);
    const mine = ++lastPick.current;
    let asks = false;
    try { asks = await saveReaction(on, emoji); } catch { show(m.reaction ?? "", m.back); return; }
    if (!asks || mine !== lastPick.current) return;
    const go = () => { drop(); setQueued((q) => [...q, { text: emoji, via: "reaction", on }]); };
    held.current = { id: m.id, timer: window.setTimeout(go, TAKE_BACK_MS), go };
    setCanTakeBack(m.id);
  }
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") letGo(); };
    document.addEventListener("visibilitychange", onHide);
    return () => { document.removeEventListener("visibilitychange", onHide); if (held.current) window.clearTimeout(held.current.timer); };
  }, []);  // eslint-disable-line react-hooks/exhaustive-deps

  // Today's tiles and threads open Chat with a question (#chat?q=...): it waits in the composer for the user to send.
  useEffect(() => {
    const take = () => {
      const q = askedFromHash(location.hash);
      if (q === null) return;
      history.replaceState(null, "", "#chat");
      setInput(q);
      requestAnimationFrame(() => { const f = field.current; if (f) { f.focus(); f.setSelectionRange(q.length, q.length); } });
    };
    take();
    window.addEventListener("hashchange", take);
    return () => window.removeEventListener("hashchange", take);
  }, []);

  // A Today card's button (#chat?run=...): its request is sent as soon as the chat is free.
  useEffect(() => {
    const take = () => {
      const run = runFromHash(location.hash);
      if (run === null) return;
      history.replaceState(null, "", "#chat");
      setQueued((q) => [...q, { text: run, via: "tap" }]);
    };
    take();
    window.addEventListener("hashchange", take);
    return () => window.removeEventListener("hashchange", take);
  }, []);

  function retry(m: Msg) {
    if (!m.asked) return;
    setMsgs((all) => all.filter((x) => x.id !== m.id && !(x.role === "user" && x.text === m.asked && x.id === m.id - 1)));
    void send(m.asked, m.askedVia);
  }

  async function toggleMic() {
    // Tap to talk, tap again to stop. With an OpenAI key the words appear as you speak; without one, the phone's own
    // dictation; neither: a note says what's missing. The text so far is kept, the dictated words go after it.
    if (stopDictate.current) { stopDictate.current(); stopDictate.current = null; return; }
    setMicNote("");
    const base = input.trim();
    // What the mic last put in the composer. Once the composer holds something else (sent, cleared, typed over),
    // composerWith drops the words that still arrive, so an old phrase can't come back.
    let written = input;
    const stop = await startDictation(pickMode({ dictation: has(caps, "dictation"), phoneSpeech: phoneSpeech() }), {
      onText: (words) => setInput((composer) => {
        const next = composerWith({ composer, written, base, words });
        if (next === null) return composer;
        written = next;
        return next;
      }),
      onLevel: (l) => { micLevel.current = l; },
      onError: setMicNote,
      onState: (s) => {
        setListening(s === "recording"); setTranscribing(s === "transcribing"); setConnecting(s === "connecting");
        setOrb(s === "recording" ? "listening" : "idle");
        if (s === "idle") stopDictate.current = null;
      },
    });
    if (!stop) { setMicNote((n) => n || "I can't use the microphone here. Allow it in Settings for this app."); return; }
    stopDictate.current = stop;
  }

  // The user typing in the composer (or clearing it with the keyboard) while the mic listens: their text wins, and the
  // mic stops, so the wave doesn't keep going over words it won't write.
  function takeOverComposer(text: string) {
    setInput(text);
    if (stopDictate.current) { stopDictate.current(); stopDictate.current = null; }
  }

  function say(m: Msg) {
    if (speakingId === m.id || preparingId === m.id) { stopRead.current?.(); stopSpeaking(); setSpeakingId(null); setPreparingId(null); setOrb("idle"); return; }
    stopRead.current?.();
    stopRead.current = speak(m.text, () => { setPreparingId(null); setSpeakingId(m.id); setOrb("speaking"); }, () => { setPreparingId(null); setSpeakingId(null); setOrb("idle"); },
      () => setPreparingId(m.id));
  }

  const [refreshing, setRefreshing] = useState(false);
  function refreshApp() {
    // A home-screen app has no browser reload button: reload the whole page (fresh history, approvals and any new build).
    setRefreshing(true);
    setTimeout(() => window.location.reload(), 150);
  }

  const ctxKnown = !!ctx && ctx.limit > 0;  // no model yet (or it can't say its size): no ring, never "0k of 0k"
  const ctxText = ctxKnown ? `About ${Math.round(ctx.used / 1000)}k of ${Math.round(ctx.limit / 1000)}k · older turns trimmed at ${Math.round(ctx.limit / 1000)}k` : "";
  const status = ctxNote && ctxText ? ctxText : busy || working ? (stopping ? "Stopping…" : "Working on it") : orb === "listening" ? "Listening" : orb === "speaking" ? "Speaking" : orb === "approval" ? "Waiting for your tap" : "Here";
  const hasDraft = input.trim().length > 0 || pending.length > 0;
  // A new version of the app waits to reload while any of these is going on (freshness.ts).
  useHoldReload("stream", busy);
  useHoldReload("voice", talking || talkAudio !== null || connecting || listening || transcribing);
  const newestReply = [...msgs].reverse().find((m) => m.role === "odie");  // what Talk reads aloud as it streams
  useHoldReload("approval", orb === "approval");
  useHoldReload("draft", hasDraft);
  let micPlaceholder = `Ask ${name} anything`;
  if (connecting) micPlaceholder = "Connecting…";
  if (listening) micPlaceholder = "Listening… tap the mic to finish";
  if (transcribing) micPlaceholder = "Writing it down…";
  const lastOdie = [...msgs].reverse().find((m) => m.role === "odie");
  // Today's morning hello sits only at the true top of the day: above the day's first message, with no "/new" above it,
  // once the history has said so. Once its card is ready it takes the empty chat's greeting's place.
  const morning = useMorning(thread?.id ?? null);
  const onScreen = chatOnScreen(thread?.id ?? null, historyCut, earlier);
  let morningOnTop: MorningReply | null = null;
  if (pick === "" && morning && shouldShowMorning(onScreen, todayISO(), morning.state)) morningOnTop = morning;  // the hello is everyday Odie's
  const morningReady = morningOnTop?.card != null;
  // In an empty chat the hello is the latest thing, so "to the latest" (opening the chat, a reload) lands on its top,
  // not under its chips.
  const latestIsHello = msgs.length === 0 && morningReady;
  const laterAnswers = useMemo(() => answersAfterEach(msgs), [msgs]);
  // The face shows once per screen: while an empty chat greets with the big face, the header leaves out its small one,
  // unless its dot is saying someone else has something for him.
  const headerFace = !bigFaceShowing(msgs.length, morningReady) || someoneElseWaits;  // a form finds its answer in a later message
  // Crisp names who wrote each reply over it (a small face and the name in violet), cuts the reply into bubbles and
  // cards, and draws the composer as one pill field beside a round send button.
  const crisp = useStyle() === "crisp";
  let headerFaceSize = 40;
  if (crisp) headerFaceSize = 28;  // Crisp: a small face beside the centred name

  // The composer's pieces, laid out by style below: Glass puts the field over a row of buttons; Crisp puts the plus and
  // the mic inside one pill field, with the send button beside it.
  const composerField = (
    <textarea id="composer" ref={field} rows={1} value={input} onChange={(e) => takeOverComposer(e.target.value)}
              // Enter is a new line (the user writes multi-line messages on the phone); send with the button, or ⌘/Ctrl+Enter.
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) { e.preventDefault(); void send(input); } }}
              enterKeyHint="enter"
              onFocus={() => setTimeout(() => bottom.current?.scrollIntoView({ behavior: "smooth" }), 50)}
              placeholder={micPlaceholder}
              className={`flex-1 min-w-0 resize-none bg-transparent outline-none text-body leading-[22px] py-1.5 max-h-[114px] ${listening || transcribing || connecting ? "placeholder:text-ember-text" : "placeholder:text-muted"}`}
              autoComplete="off" />
  );
  const clearButton = (
    <>{input && !listening && !transcribing && !connecting && (
              <IconButton icon="x" label="Clear" size={16} onClick={() => { setInput(""); field.current?.focus(); }}
                className="shrink-0 w-9 h-9 rounded-full grid place-items-center text-muted active:bg-well" />
            )}</>
  );
  const micButton = (
    <Tooltip label={listening ? "Finish dictation" : "Dictate"}>
              <button type="button" onClick={() => void toggleMic()} disabled={transcribing || connecting} aria-label={listening ? "Finish dictation" : "Dictate"}
                className={`shrink-0 w-9 h-9 rounded-full grid place-items-center ${listening ? "bg-accent text-on-accent" : "text-muted"}`}>
                {transcribing || connecting ? <span className="spinner" /> : listening ? <span className="w-3.5 h-3.5 rounded-[3px] bg-current" /> : <Icon name="mic" size={20} />}
              </button>
            </Tooltip>
  );
  const plusButton = (
    <div className="relative">
              <Tooltip label="More options">
                <button type="button" onClick={() => { setPlusShows("menu"); setPlusOpen((v) => !v); }} aria-label="More options" aria-expanded={plusOpen} className="pill pill-flat w-[42px] h-[42px] px-0">
                  <motion.span animate={{ rotate: plusOpen ? 45 : 0 }} transition={{ duration: 0.16 }} className="flex"><Icon name="plus" /></motion.span>
                </button>
              </Tooltip>
              <AnimatePresence>
                {plusOpen && (
                  <>
                    <ToBody><div className="fixed inset-0 z-10" onClick={() => setPlusOpen(false)} /></ToBody>
                    <motion.div role="menu" initial={{ opacity: 0, y: 8, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.95 }} transition={{ duration: 0.16 }}
                      className="glass glass-solid absolute bottom-[52px] left-0 z-20 w-[250px] rounded-card p-2 origin-bottom-left">
                      {plusShows === "effort" ? (
                        <EffortChoices level={effort} disabled={savingThink || think === null}
                          onPick={(level) => void chooseEffort(level)} onBack={() => setPlusShows("menu")} />
                      ) : (
                        <>
                          <button type="button" role="menuitem" onClick={() => void newChat()} disabled={busy}
                            className="w-full flex items-center gap-3 p-2 rounded-2xl text-body font-semibold text-left active:bg-well disabled:opacity-50">
                            <Tile icon="spark" color="violet" small />New chat
                          </button>
                          <button type="button" role="menuitem" onClick={() => { setPlusOpen(false); fileRef.current?.click(); }}
                            className="w-full flex items-center gap-3 p-2 rounded-2xl text-body font-semibold text-left active:bg-well">
                            <Tile icon="photo" color="pink" small />Add a photo
                          </button>
                          <EffortRow level={effort} disabled={think === null} onOpen={() => setPlusShows("effort")} />
                        </>
                      )}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
  );
  // Talk: a pill with its word in Glass and Newspaper; in Crisp a round 44px disc with the waveform alone (its name,
  // "Talk with Odie", still says what it is), so the field keeps its room.
  let talkClass = "pill pill-flat h-[42px]";
  if (crisp) talkClass = "crisp-talk press";
  const talkWord = (word: string) => (crisp ? null : <> {word}</>);
  let talkLabel = `Talk with ${name}`;
  if (crisp) talkLabel = "Talk";
  const talkButtons = (
    <>
    {/* Talk (a live voice conversation) is held back for now: the server never grants "talk", so this stays hidden. */}
            {showsTalkHere(caps) && (  /* Talk on this Mac, with whoever is picked */
              <button type="button" onClick={() => { stopSpeaking(); setTalkAudio(openTalkAudio()); }} aria-label={talkLabel} className={talkClass}><Icon name="wave" size={20} />{talkWord("Talk")}</button>
            )}
            {showsSpeak(caps, pick) && (  /* Talk is everyday Odie's in this build */
              <button type="button" onClick={() => { stopSpeaking(); setTalking(true); }} aria-label={talkLabel} className={talkClass}><Icon name="wave" size={20} />{talkWord("Speak")}</button>
            )}
    </>
  );
  const sendButton = crisp ? (
    <>{busy ? (
              <Tooltip label="Stop">
                <button type="button" onClick={stopTurn}
                  disabled={stopping} aria-label="Stop" className="crisp-send has-draft disabled:opacity-50">
                  <Icon name="stop" size={12} filled />
                </button>
              </Tooltip>
            ) : (
              // Crisp: a white disc with the ring until there is a draft, then solid ink.
              <Tooltip label="Send">
                <button type="submit" disabled={!hasDraft} aria-label="Send" className={`crisp-send ${hasDraft ? "has-draft" : ""}`}>
                  <Icon name="up" size={20} />
                </button>
              </Tooltip>
            )}</>
  ) : (
    <>{busy ? (
              // While Odie works, the send button is Stop: the turn ends at its next safe step.
              <Tooltip label="Stop">
                <button type="button" onClick={stopTurn}
                  disabled={stopping} aria-label="Stop"
                  className="shrink-0 w-[42px] h-[42px] rounded-full grid place-items-center bg-solid text-on-solid disabled:opacity-50 transition-opacity">
                  <Icon name="stop" size={12} filled />
                </button>
              </Tooltip>
            ) : (
              // The screen's one accent: solid violet once there is something to send, a quiet grey circle until then.
              <Tooltip label="Send">
                <button type="submit" disabled={!hasDraft} aria-label="Send"
                  className="shrink-0 w-[42px] h-[42px] rounded-full grid place-items-center bg-accent text-on-accent disabled:bg-well disabled:text-dim transition-colors">
                  <Icon name="up" size={20} />
                </button>
              </Tooltip>
            )}</>
  );
  // The header's round actions, in either header: the conversation's fill ring (today's chat, when worth showing) and Refresh.
  const headerActions = (
    <>
      {ctx && ctxKnown && !thread && ctxWorthShowing(ctx.used, ctx.limit) && (
        <Tooltip label={ctxText}>
          <button onClick={() => { setCtxNote(true); setTimeout(() => setCtxNote(false), 4000); }} aria-label={`Conversation ${ctxText}`}
            className="pill h-11 px-2.5 text-caption font-bold"><ContextRing used={ctx.used} limit={ctx.limit} /></button>
        </Tooltip>
      )}
      <Tooltip label="Refresh">
        <button onClick={refreshApp} aria-label="Refresh" className="pill w-11 px-0">
          <span className={`flex ${refreshing ? "animate-spin" : ""}`}><Icon name="refresh" size={20} /></span>
        </button>
      </Tooltip>
    </>
  );
  // Crisp on a wide screen: the one sidebar (App) holds the chats, and the header here is slim (crispSidebar.ts).
  const crispWide = crisp && wide;
  // Renaming and pinning the open thread, from the thread bar (phone, Glass) or the slim header (Crisp, wide). Both
  // tell the lists to load again, so the sidebar shows the new name or place.
  function renameThread() {
    if (!thread) return;
    const typed = prompt("Name this thread", thread.title);
    if (typed === null) return;
    const opened = thread;
    void postJSON(`/api/threads/${opened.id}/rename`, { title: typed }).then(() => {
      setThread({ ...opened, title: typed.trim() || opened.title });
      reloadList();
    });
  }
  function togglePin() {
    if (!thread) return;
    const pinned = !thread.pinned;
    setThread({ ...thread, pinned });
    void postJSON(`/api/threads/${thread.id}/pin`, { pinned }).then(() => reloadList());
  }
  const composerGlass = "chat-composer surface relative z-20 mx-3 mb-[max(env(safe-area-inset-bottom),12px)] rounded-card pt-3 pb-2.5 pl-4 pr-2.5";
  const composerCrisp = "chat-composer relative z-20 mx-3 mb-[max(env(safe-area-inset-bottom),12px)] pt-2";

  const talkOpen = talking || talkAudio !== null;
  return (
    <div className="flex h-full">
      <EdgeGlow strength={chatGlow(busy || working, chatShown, talkOpen)} />
      {wide && !crisp && <ThreadsSidebar open={sidebar.open} onHide={hideSidebar} hideRef={hideThreadsRef} current={thread?.id ?? null} pickThread={pickThread}
        onOpen={setThread} onNewChat={() => void newChat()} reload={threadsReload} />}
      <div className="relative flex flex-col h-full flex-1 min-w-0">
        <AnimatePresence>{talking && <TalkMode onClose={() => setTalking(false)} />}</AnimatePresence>
        <AnimatePresence>{talkAudio && (
          <LocalTalk audio={talkAudio} onClose={() => setTalkAudio(null)} send={(words) => void send(words)}
            replyId={newestReply?.id ?? null} replyText={newestReply?.text ?? ""} busy={busy} />
        )}</AnimatePresence>
        <Switcher open={switcherOpen} onClose={() => setSwitcherOpen(false)} />
        {crispWide && (
          // Crisp on a wide screen: the sidebar has the face, Pulse and the chats, so the header is slim: the chat's
          // icon and title (tap to rename a thread; the star pins it), and the round actions at the right.
          <header data-edge={edges.top} data-shifted={!sidebar.open} className="chat-head-wide sticky top-0 z-10 flex items-center gap-2.5 h-14 px-5">
            <span className="shrink-0 flex text-ink-2"><Icon name="chat" size={16} /></span>
            {thread ? (
              <Tooltip label="Rename">
                <button type="button" onClick={renameThread} className="chat-head-title min-w-0 text-left truncate">{thread.title}</button>
              </Tooltip>
            ) : <h1 className="chat-head-title min-w-0 truncate">{pick ? "Current chat" : "Today's chat"}</h1>}
            {thread && <IconButton icon="star" filled={thread.pinned} label={thread.pinned ? "Unpin" : "Pin"} size={16} onClick={togglePin}
              className={`w-8 h-8 grid place-items-center shrink-0 ${thread.pinned ? "text-gold" : "text-dim"}`} />}
            <div className="flex-1" />
            <JobFaces jobs={runningJobs} />
            {headerActions}
          </header>
        )}
        {!crispWide && <header data-edge={edges.top} className="chat-head chat-col sticky top-0 z-10 grid grid-cols-[auto_1fr_auto] items-center gap-2.5 px-[18px] pb-4 safe-top bg-overlay backdrop-blur-xl backdrop-saturate-150 [mask-image:linear-gradient(180deg,#000_82%,transparent)]">
          {/* On a desktop the rail has Today; an empty span holds the back button's place in the header grid. */}
          {wide ? <span /> : (
            <a href="#today" aria-label={`Back to Pulse${needYou ? `, ${needYou} need you` : ""}`} className="pill w-11 px-0 relative">
              <Icon name="back" />
              {badge(needYou) && <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-ember text-on-ember text-tiny font-bold grid place-items-center">{badge(needYou)}</span>}
            </a>
          )}
          <button type="button" onClick={() => setSwitcherOpen(true)} aria-haspopup="dialog"
            aria-label={`Switch personality. Talking to ${name}${someoneElseWaits ? "; someone else has something for you" : ""}`}
            className="flex items-center justify-center gap-2.5 min-w-0 text-left rounded-tile px-2 py-1 -my-1 active:bg-well">
            {headerFace && <span className="relative shrink-0">
              <Avatar size={headerFaceSize} state={orb} who={picked} light={lightOf(pick)} />
              <i className={`absolute right-0 bottom-0 w-3 h-3 rounded-full border-2 border-[var(--t-ground)] ${busy || orb === "approval" ? "bg-gold" : "bg-good"}`} aria-hidden="true" />
              {someoneElseWaits && <i className="absolute -left-0.5 -top-0.5 w-3 h-3 rounded-full border-2 border-[var(--t-ground)] bg-ember" aria-hidden="true" />}
            </span>}
            <div className="flex flex-col items-start leading-tight min-w-0">
            <b className="text-title font-bold truncate max-w-full inline-flex items-center gap-1">{name}<span className="text-muted flex"><Icon name="expand" size={12} /></span></b>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={status} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}
                className="chat-head-status text-small text-muted inline-flex items-center gap-1.5 whitespace-nowrap max-w-full truncate">
                {status}
              </motion.span>
            </AnimatePresence>
            </div>
          </button>
          <div className="flex items-center gap-1.5">
            <ThreadsPill wide={wide} sidebarOpen={sidebar.open} onPress={pressThreadsPill} pillRef={threadsPillRef} />
            {headerActions}
          </div>
        </header>}
        {thread && !crispWide && (
          <div className="chat-col-edge mx-[18px] -mt-2 mb-1 flex items-center gap-2 px-3 py-2 rounded-tile surface">
            <button onClick={() => setThread(null)} className="text-small font-semibold text-ember-text shrink-0">{pick ? "‹ Current chat" : "‹ Today"}</button>
            <Tooltip label="Rename">
              <button onClick={renameThread} className="flex-1 min-w-0 text-left text-ui font-semibold truncate">{thread.title}</button>
            </Tooltip>
            <IconButton icon="star" filled={thread.pinned} label={thread.pinned ? "Unpin" : "Pin"} size={20}
              onClick={togglePin}
              className={`w-8 h-8 grid place-items-center shrink-0 ${thread.pinned ? "text-gold" : "text-dim"}`} />
          </div>
        )}
        {!wide && <ThreadsSheet open={threadsOpen} current={thread?.id ?? null} pickThread={pickThread} onClose={() => setThreadsOpen(false)}
          onOpen={(t) => { setThreadsOpen(false); setThread(t); }} />}

        <div className="relative flex-1 min-h-0 flex flex-col">
          {/* The background jobs' faces, just under the top bar's round buttons: the bar has no room left beside the
              name at a phone's width, so they float here and push nothing. On the wide Crisp layout they sit in the bar. */}
          {!crispWide && runningJobs.length > 0 && <JobFaces jobs={runningJobs} className="job-faces-float" />}
          <main ref={mainRef} onScroll={onScroll} className="chat-col flex-1 overflow-y-auto no-scrollbar px-[18px] pb-3 flex flex-col">
            <ChatActions.Provider value={{ send: (t) => void send(t, "tap"), busy, fill: (t) => {
              setInput(t);
              requestAnimationFrame(() => { const f = field.current; if (f) { f.focus(); f.setSelectionRange(t.length, t.length); } });
            } }}>
            <div className="fade-top" />
            {/* Crisp: an opened chat with a title starts with its band (title, mark, hairlines); it scrolls away. */}
            {thread && showsBand(crisp, thread.title, msgs.length) && <ChatBand id={thread.id} title={thread.title} />}
            {earlier > 0 && (
              <div className="self-center pt-1 pb-3">
                {loadingEarlier ? <span className="spinner inline-block" /> : (
                  <button onClick={loadEarlier} className="pill pill-flat h-8 text-caption">Earlier today · {earlier} more</button>
                )}
              </div>
            )}
            {latestIsHello && <div ref={bottom} />}
            {morningOnTop && <MorningHello reply={morningOnTop} onChip={(t) => void send(t, "tap")} />}
            {msgs.length === 0 && historyLoading && <ChatSkeleton />}
            {msgs.length === 0 && !historyLoading && pick !== "" && (
              <div className="min-h-[60dvh] flex flex-col items-center justify-center text-center pt-5">
                <Avatar size={132} halo who={picked} light={lightOf(pick)} alive />
                <h2 className="text-display font-bold tracking-[-0.02em] mt-7">Say hello to {name}.</h2>
                <p className="text-muted mt-1.5 max-w-[30ch]">What you say here stays in {name}'s own threads and memory.</p>
              </div>
            )}
            {msgs.length === 0 && !historyLoading && pick === "" && !morningReady && (() => { const g = greetingParts(); return (
              <div className="min-h-[60dvh] flex flex-col items-center justify-center text-center pt-5">
                <Orb size={150} halo alive />
                <h2 className="text-display font-bold tracking-[-0.02em] mt-7">{g.lead} <span className="serif text-display-lg">{g.accent}</span>{you ? `, ${you}` : ""}</h2>
                <p className="text-muted mt-1.5">What can I do for you?</p>
                <div className="self-start font-bold mt-8 mb-3">Try one of these</div>
                <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-[18px] px-[18px] pb-2.5 w-[calc(100%+36px)]">
                  {ideasFor(caps, userCountry()).map((s) => (
                    <button key={s.q} onClick={() => { setInput(s.q); field.current?.focus(); }} className="surface shrink-0 w-[168px] text-left rounded-card p-4 active:scale-[.97] transition-transform">
                      <Tile icon={s.icon} color={s.color} /><b className="block mt-3.5 text-body leading-[1.3]">{s.q}</b><span className="text-small text-muted">{s.from}</span>
                    </button>
                  ))}
                </div>
              </div>
            ); })()}
            <AnimatePresence initial={false}>
              {msgs.map((m, i) => {
                if (m.hush && nothingToShow(m)) return null;
                const prev = msgs[i - 1];
                const showTime = !!m.ts && (!prev?.ts || m.ts - prev.ts >= GAP_FOR_DIVIDER) && m.role !== "approval";
                const spacing = i === 0 ? "" : prev && prev.role === m.role ? "mt-2" : "mt-5";
                const streaming = busy && m.id === lastOdie?.id;
                // Only what arrives while the chat is open moves in (motion.ts): his bubble and Odie's rise, a card builds.
                const arriving = risesIn(m);
                let riseClass = "";
                if (arriving) riseClass = "msg-rise";
                let buildClass = "";
                if (arriving) buildClass = "build";
                // A finished reply's screenshots join its steps line, "26 steps · 8 screenshots" (folds.ts).
                const shots = groupMedia(m.media ?? []).shots;
                const shotsInSteps = shotsJoinSteps(m.tools.length, shots.length, streaming);
                const shotsLine = shotsInSteps ? { label: countLine("screenshot", shots.length), detail: <ScreenshotStrip shots={shots} fold={false} /> } : undefined;
                return (
                  <div key={m.id} data-msg={m.id} className={spacing}>
                    {showTime && <div className="mb-3"><TimeDivider ts={m.ts!} /></div>}
                    {m.role === "approval" && m.approval ? (
                      <div className={buildClass}><ChatApproval a={m.approval} onDecided={(id, st, until, chatPass) => { setOrb("idle"); setMsgs((all) => all.map((x) => x.approval?.id === id ? { ...x, approval: answered(x.approval, st, until, chatPass) } : x)); if (st === "approved") waitForTap(id); }} /></div>
                    ) : m.role === "odie" && m.text === NEW_CHAT ? (
                      <NewChatDivider ts={m.ts} name={name} />
                    ) : m.role === "odie" && m.text.startsWith(ROLLOVER) ? (
                      <SegmentDivider text={m.text.slice(ROLLOVER.length).trim()} ts={m.ts} />
                    ) : m.role === "user" ? (
                      <div className={`flex flex-col ${riseClass}`}><YourMessage text={m.text} images={m.images} via={m.via} reaction={m.reaction} name={name} /></div>
                    ) : (
                      <div className={`flex flex-col gap-2.5 ${riseClass}`}>
                        {/* Glass: the face is in the header, once; a reply says who sent it only when Odie wrote first (a
                            reminder). Crisp: every reply starts with the small face and the name in violet. */}
                        {crisp && <ReplyWho name={m.live ? `${name} · ${m.label ?? "reminder"}` : name} face={<Avatar size={16} who={picked} light={lightOf(pick)} />} />}
                        {!crisp && m.live && <span className="text-small font-semibold text-muted">{name} · {m.label ?? "reminder"}{m.ts ? ` · ${fmtTime(m.ts)}` : ""}</span>}
                        <Steps tools={m.tools} running={streaming} more={shotsLine} worked={m.worked} />
                        {m.awaiting && (
                          <div className="flex items-center gap-3"><Orb state="thinking" size={28} /><span className="text-ui font-semibold shimmer-text">Still working on it, the answer will appear here</span></div>
                        )}
                        {!m.text && !m.error && !m.awaiting && streaming && !m.tools.some((t) => !t.done) && (  /* a running step shows in the trace */
                          crisp ? <TypingDots label={thinksLonger(effort) ? "Thinking longer" : "Thinking"} /> : (
                            <div className="flex items-center gap-3"><Orb state="thinking" size={28} /><span className="text-ui font-semibold shimmer-text">{thinksLonger(effort) ? "Thinking longer" : "Thinking"}</span></div>
                          )
                        )}
                        {m.text && (() => {
                          const shown = drawnText(splitConnect(m.text).text);
                          return (
                            <PrivateReply.Provider value={!!m.private}>
                              <ReplyPlace.Provider value={{ sessionId: m.sid, messageKey: m.key, text: shown, streaming, answers: laterAnswers[i] }}>
                                {/* data-bubble is how Share finds the reply's pictures. */}
                                <div data-bubble={m.id}><ReplyBody shown={shown} streaming={streaming} arriving={arriving} /></div>
                              </ReplyPlace.Provider>
                            </PrivateReply.Provider>
                          );
                        })()}
                        {m.media && m.media.length > 0 && <MediaList items={m.media} live={streaming && m.id === lastOdie?.id} autoplay={m.autoplay} tab={m.sid ?? thread?.id ?? undefined} watchable={signedInBrowsing} who={name} shotsInSteps={shotsInSteps} />}
                        {m.text && splitConnect(m.text).connect && <ConnectCard since={m.ts} />}
                        {m.error && (
                          <div className="flex items-center gap-3 bg-warn-tint rounded-tile px-3.5 py-2.5 text-small leading-[18px] text-ink-2">
                            <span className="text-warn-ink"><Icon name="x" size={16} /></span>
                            <span className="flex-1">{/network|fetch|connection|load failed/i.test(m.error) ? "Lost the connection." : `That didn't work: ${m.error}`}</span>
                            {m.asked && <button onClick={() => retry(m)} className="text-ember-text font-semibold min-h-8 px-1">Retry</button>}
                          </div>
                        )}
                        {picking === m.id && <ReactionBar onPick={(emoji) => void react(m, emoji)} />}
                        {m.text && !streaming && (
                          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.24 }} className="flex flex-wrap items-center gap-x-1 -ml-2 -mt-1 text-muted">
                            <Tooltip label={speakingId === m.id ? "Stop speaking" : "Read aloud"}>
                              <button onClick={() => say(m)} aria-label={speakingId === m.id ? "Stop speaking" : "Read aloud"} className="w-9 h-9 rounded-full grid place-items-center active:bg-well">
                                {speakingId === m.id ? <SpeakingBars /> : preparingId === m.id ? <span className="spinner" /> : <Icon name="speaker" size={16} />}
                              </button>
                            </Tooltip>
                            <CopyButton text={m.text} />
                            <ShareWords text={m.text} title={name} bubbleId={String(m.id)} />
                            {m.key && m.sid && <ReactButton open={picking === m.id} onToggle={() => setPicking((open) => (open === m.id ? null : m.id))} />}
                            {m.reaction && <ReactionChip emoji={m.reaction} from="You" onTakeBack={() => void react(m, m.reaction!)} />}
                            {m.reaction && m.back && <ReactionChip emoji={m.back} from={name} face={<Avatar size={14} who={picked} light={lightOf(pick)} />} />}
                            {(m.ts || m.usage) && <span className="ml-2 text-caption text-dim whitespace-nowrap">{[fmtTime(m.ts), m.usage ? replyLine(m.usage) : ""].filter(Boolean).join(" · ")}</span>}
                          </motion.div>
                        )}
                        {canTakeBack === m.id && m.reaction && <span className="text-caption text-dim -mt-2">Tap {m.reaction} again to take it back</span>}
                      </div>
                    )}
                  </div>
                );
              })}
            </AnimatePresence>
            {working && !busy && !msgs.some((m) => m.awaiting) && (
              <div className={`flex flex-col gap-2.5 ${msgs[msgs.length - 1]?.role === "odie" ? "mt-2" : "mt-5"}`}>
                {crisp && msgs[msgs.length - 1]?.role !== "odie" && <ReplyWho name={name} face={<Avatar size={16} who={picked} light={lightOf(pick)} />} />}
                {crisp ? <TypingDots label="Working on it" /> : (
                  <div className="flex items-center gap-3"><Orb state="thinking" size={28} /><span className="text-ui font-semibold shimmer-text">Working on it</span></div>
                )}
              </div>
            )}
            {!latestIsHello && <div ref={bottom} />}
            <div className="fade-bottom" />
            </ChatActions.Provider>
          </main>
          <AnimatePresence>
            {shouldShowJumpButton(atBottom, morningOnTop !== null, msgs.length) && (
              <motion.button initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 8, opacity: 0 }} transition={{ duration: 0.3, ease: [0.19, 1, 0.22, 1] }}
                onClick={jumpToLatest} aria-label="Jump to latest"
                className="pill absolute right-5 bottom-3 w-10 h-10 px-0">
                <Icon name="down" size={20} />
                {unseen && <span className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-brand" />}
              </motion.button>
            )}
          </AnimatePresence>
        </div>

        <LocationAsk />
        <form data-edge={edges.bottom} onSubmit={(e) => { e.preventDefault(); void send(input); }} className={crisp ? composerCrisp : composerGlass}>
          <input ref={fileRef} type="file" accept="image/*" multiple onChange={onPick} className="hidden" />
          {(pending.length > 0 || uploading) && (
            <div className="flex gap-2 mb-2">
              {pending.map((p) => (
                <div key={p.id} className="relative">
                  <img src={p.url} alt="" className="w-14 h-14 object-cover rounded-control" />
                  <button type="button" onClick={() => setPending((x) => x.filter((y) => y.id !== p.id))} aria-label="Remove photo"
                    className="hit absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-solid text-on-solid text-caption leading-none flex items-center justify-center"><Icon name="x" size={12} /></button>
                </div>
              ))}
              {uploading && <div className="w-14 h-14 rounded-control bg-well flex items-center justify-center"><span className="spinner" /></div>}
            </div>
          )}
          {listening && <MicWave level={micLevel} />}
          {crisp ? (
            <>
              <CrispComposerRow effort={effort} onEffortTap={openEffortChoices} plus={plusButton} field={composerField}
                clear={clearButton} mic={micButton} talk={talkButtons} send={sendButton} />
              {micNote && <div role="status" className="text-small leading-[17px] text-warn mt-1 px-3">{micNote}</div>}
            </>
          ) : (
            <>
              <div className="flex items-end gap-1">
                {composerField}
                {clearButton}
                {micButton}
              </div>
              {micNote && <div role="status" className="text-small leading-[17px] text-warn mt-1">{micNote}</div>}
              <div className="flex items-center gap-2 mt-2">
                {plusButton}
                <EffortChip level={effort} onTap={openEffortChoices} />
                <span className="flex-1" />
                {talkButtons}
                {sendButton}
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
