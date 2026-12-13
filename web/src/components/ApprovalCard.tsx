import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { postJSON } from "../api";
import { mediaUrl } from "../media";
import { Tile, type TileColor } from "./Tile";
import { Icon, type IconName } from "./Icon";
import { userLocale } from "../locale";
import { tapTime } from "../steps";
import { useApprovalsMode } from "../approvalsMode";
import { CHAT_PASS_BUTTON, chatPassNote, chatPassScope, kindWords } from "../chatPass";
import { useStyle } from "../theme";
import { tapFeel } from "../motion";
import { Orb } from "./Orb";

/** A "don't ask again in this chat" pass a tap gave: the kind of command it covers, and when it ends (ISO time). */
export type ChatPass = { kind: string; until: string };

export type Approval = {
  id: number; tool: string; summary: string; status: string; risk?: string; created_at?: string;
  detail?: Record<string, unknown> | null; provenance?: { from: string; subject: string }[] | null; result_text?: string | null;
  allowed_until?: string | null;  // a shell pass this tap granted (ISO time), so the stamp can say until when
  chat_pass?: ChatPass | null;  // a "don't ask again in this chat" pass this tap gave (Smart)
  decided_at?: string | null;  // when it was answered (or lapsed); a card flipped live carries the browser's own clock
  call_id?: string | null;  // the step it asked about: once decided, that step's pill in the reply tells its answer
};

const TOOL_WORD: Record<string, string> = { gmail_send_draft: "Send", gmail_trash: "Trash", calendar_create_event: "Invite", calendar_respond: "RSVP", run_shell: "Run", install_skill: "Install", update_memory: "Memory",
  web_search: "Search", web_fetch: "Open", browser_open: "Open", find_images: "Photos", find_clips: "Clips", browser_click: "Click", browser_type: "Submit", speak: "Read aloud" };

function toolTileFor(tool: string): { icon: IconName; color: TileColor } {
  if (tool === "run_shell") return { icon: "terminal", color: "ink" };
  if (tool === "install_skill") return { icon: "spark", color: "violet" };
  if (tool === "gmail_trash") return { icon: "trash", color: "ink" };
  if (tool.startsWith("calendar")) return { icon: "cal", color: "orange" };
  if (tool === "browser_click" || tool === "browser_type") return { icon: "lock", color: "orange" };  // on a signed-in site
  if (tool.startsWith("web_") || tool === "browser_open" || tool === "find_images" || tool === "find_clips" || tool === "speak") return { icon: "globe", color: "blue" };
  return { icon: "send", color: "blue" };
}

function Warn() {
  return <Icon name="alert" size={16} className="shrink-0 mt-0.5 text-warn-ink" />;
}

function expiresIn(created?: string): string {
  if (!created) return "";
  const left = new Date(created).getTime() + 24 * 3600e3 - Date.now();
  if (!(left > 0)) return "";
  const h = Math.floor(left / 3600e3);
  return h >= 1 ? `Expires in ${h} h` : `Expires in ${Math.max(1, Math.round(left / 60e3))} min`;
}

const STATUS: Record<string, { label: string; text: string; tint: string }> = {
  pending: { label: "Needs your tap", text: "text-gold-text", tint: "bg-gold-tint" },
  approved: { label: "Done", text: "text-moss-text", tint: "bg-moss-tint" },
  rejected: { label: "Declined", text: "text-muted", tint: "bg-surface-2" },
  expired: { label: "Expired", text: "text-muted", tint: "bg-surface-2" },
};

const EASE = [0.2, 0.8, 0.2, 1] as const;
// A warning inside a Crisp card: the warm tint, words in ink.
const WARN_BANNER = "flex items-start gap-2 bg-warn-tint rounded-control px-3 py-2 text-small leading-[18px] text-ink-2";

// What a decided Crisp card's pill says, and its tone.
const DONE_PILL: Record<string, { words: string; tone: string; mark: "check" | "x" | null }> = {
  approved: { words: "Allowed", tone: "bg-good-tint text-good", mark: "check" },
  rejected: { words: "Not now", tone: "bg-well text-muted", mark: "x" },
  expired: { words: "Lapsed", tone: "bg-well text-muted", mark: null },
};

/** The tick drawn into the done pill: its stroke draws in when the pill swaps in (styles.css .tick). */
function DrawnTick() {
  return (
    <svg className="tick" aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}

/** A card asking for his tap, Crisp's way: Odie's face and "Permission needed" with the time, the action as a title, a
 *  mono line saying where it acts, what it would send or run, then "Not now" and the main button at the right. Once
 *  decided the buttons give way to a tinted pill ("Allowed"); decided by a tap here they fold into it as it opens. */
function CrispCard({ a, status, busy, careful, decidedHere, mainWord, whatLine, onDecide, notes, children }: {
  a: Approval; status: string; busy: boolean; careful: boolean; decidedHere: boolean; mainWord: string; whatLine: string;
  onDecide: (approve: boolean) => void; notes: React.ReactNode; children: React.ReactNode;
}) {
  const pending = status === "pending";
  const done = DONE_PILL[status] ?? DONE_PILL.expired;
  const time = a.created_at ? clockTime(a.created_at) : "now";
  // A careful card (mail asked for it, or the draft can't be shown) makes declining the main button.
  const main = careful ? "pill" : "pill pill-solid";
  const quiet = careful ? "pill pill-solid" : "pill";
  // The swap runs only for a decision made on this card now; otherwise the buttons or the pill are simply there.
  const animate = decidedHere;
  // The pill mounts folded and opens on the next frame, so its width and tick have somewhere to move from.
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (pending || !animate) return;
    let second = 0;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setOpened(true)); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, [pending, animate]);
  // Pending buttons always sit in an open swap, so a decision can fold them.
  let buttonsClass = "swap on";
  if (!pending) buttonsClass = "swap off";
  let pillClass = "";
  if (animate) pillClass = opened ? "swap on" : "swap off";
  const showButtons = pending || animate;
  const showPill = !pending;
  return (
    <div className="surface rounded-card p-3.5 flex flex-col gap-2.5" data-approval={status}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2"><Orb size={18} /><span className="text-ui font-semibold">Permission needed</span></div>
        <span className="text-caption text-muted">{time}</span>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-title leading-[22px] font-semibold break-words">{a.summary}</span>
        <span className="font-mono text-caption leading-4 text-muted">{whatLine}</span>
      </div>
      {children}
      <div className="flex">
        <div className="flex h-9 items-center">
          {showButtons && (
            <div className={buttonsClass}>
              <div className="flex gap-2">
                <button onClick={() => onDecide(false)} disabled={busy || !pending} className={quiet}>{careful ? "Don't do this" : "Not now"}</button>
                <button onClick={() => onDecide(true)} disabled={busy || !pending} className={main}>{busy && <span className="spinner" />}{mainWord}</button>
              </div>
            </div>
          )}
          {showPill && (
            <div className={pillClass}>
              <span role="status" className={`inline-flex h-9 items-center gap-1.5 rounded-full px-[15px] text-ui font-semibold ${done.tone}`}>
                {done.mark === "check" && <DrawnTick />}
                {done.mark === "x" && <Icon name="x" size={12} />}
                {done.words}
              </span>
            </div>
          )}
        </div>
      </div>
      {notes}
    </div>
  );
}

type OnDecided = (id: number, status: string, allowedUntil?: string, chatPass?: ChatPass) => void;

function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(userLocale(), { hour: "numeric", minute: "2-digit" });
}

export function ApprovalCard({ a, onDecided, showResult = true }: { a: Approval; onDecided?: OnDecided; compact?: boolean; showResult?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(a.status);
  const [result, setResult] = useState<string | null>(a.result_text ?? null);
  // Follow live updates (approved elsewhere, finished, expired): the card used to read its status only once.
  useEffect(() => { setStatus(a.status); }, [a.status]);
  useEffect(() => { if (a.result_text) setResult(a.result_text); }, [a.result_text]);
  const [showAll, setShowAll] = useState(false);
  const [allowedUntil, setAllowedUntil] = useState<string | null>(null);
  const [chatPass, setChatPass] = useState<ChatPass | null>(null);
  const smart = useApprovalsMode() === "smart";  // in Smart this card is one of the few that always ask: no pass to offer
  const fromMail = a.risk === "from_email" && (a.provenance?.length ?? 0) > 0;
  const unknown = a.risk === "unknown";
  const careful = fromMail || unknown;
  const body = typeof a.detail?.body === "string" ? (a.detail.body as string) : null;
  const command = typeof a.detail?.command === "string" ? (a.detail.command as string) : null;
  const cwd = typeof a.detail?.cwd === "string" ? (a.detail.cwd as string) : null;
  const shot = typeof a.detail?.shot === "string" ? (a.detail.shot as string) : null;  // the signed-in page it would act on
  const why = typeof a.detail?.why === "string" ? (a.detail.why as string) : null;
  const latest = a.provenance?.[0];
  const chatPassLine = chatPassScope(a, smart);  // the second button's line, when this card offers it
  const st = STATUS[status] ?? STATUS.expired;
  const crisp = useStyle() === "crisp";
  // Decided by a tap on this card, now: its buttons fold into the done pill (Crisp). A card that came decided is still.
  const [decidedHere, setDecidedHere] = useState(false);

  // `extra`: the 30-minute pass (Careful) or "don't ask again in this chat" (Smart) that comes with the tap.
  async function decide(approve: boolean, extra: { allow_minutes?: number; allow_chat?: boolean } = {}) {
    setBusy(true);
    try {
      // Answers at once; the paused turn resumes on the server and its reply arrives as a normal message.
      const r = await postJSON<{ status?: string; allowed_until?: string; chat_pass?: ChatPass }>(`/api/approvals/${a.id}/decide`, { approve, ...extra });
      const s = r.status ?? (approve ? "approved" : "rejected");
      if (r.allowed_until) setAllowedUntil(clockTime(r.allowed_until));
      if (r.chat_pass) setChatPass(r.chat_pass);
      if (approve) tapFeel();
      setDecidedHere(true);
      setStatus(s); onDecided?.(a.id, s, r.allowed_until, r.chat_pass);
    } catch (e) { setResult((e as Error).message); } finally { setBusy(false); }
  }

  const tile = toolTileFor(a.tool);
  const mainWord = a.tool === "run_shell" ? "Run it" : a.tool === "gmail_send_draft" ? "Send it" : "Do it";
  const whatLine = a.tool === "run_shell" ? "On this computer" : a.tool === "install_skill" ? "New skill · read it, then approve"
    : typeof a.detail?.app === "string" ? a.detail.app : TOOL_WORD[a.tool] ?? a.tool;

  if (crisp) {
    return (
      <CrispCard a={a} status={status} busy={busy} careful={careful} decidedHere={decidedHere} mainWord={mainWord} whatLine={whatLine}
        onDecide={(approve) => void decide(approve)}
        notes={<>
          {status === "pending" && a.tool === "run_shell" && !careful && !smart && (
            <button onClick={() => decide(true, { allow_minutes: 30 })} disabled={busy} className="w-full min-h-9 text-left text-ui font-medium text-muted disabled:opacity-50">
              Run it, and allow commands for 30 min
            </button>
          )}
          {status === "pending" && chatPassLine && (
            <div className="flex flex-col gap-0.5">
              <button onClick={() => decide(true, { allow_chat: true })} disabled={busy} className="w-full min-h-9 text-left text-ui leading-[18px] font-medium text-muted disabled:opacity-50">
                {CHAT_PASS_BUTTON}
              </button>
              <div className="text-caption leading-4 text-muted">{chatPassLine}</div>
            </div>
          )}
          {allowedUntil && <div className="text-small leading-[18px] text-muted">Commands in this chat run without asking until {allowedUntil} (or until Odie restarts), except ones that read secrets, delete, or send data out.</div>}
          {chatPass && <div className="text-small leading-[18px] text-muted">{chatPassNote(chatPass.kind, clockTime(chatPass.until))}</div>}
          {showResult && result && status !== "pending" && <div className="text-small leading-[18px] text-muted">{result}</div>}
        </>}>
        {fromMail && latest && (
          <div className={WARN_BANNER}><Warn /><span>Odie read mail from <b className="font-semibold">{latest.from}</b> ({latest.subject}) just before this. Make sure it's what you asked for, not what the mail asked for.</span></div>
        )}
        {a.risk === "mail_earlier" && latest && (
          <div className="text-small leading-[18px] text-muted">Earlier in this conversation Odie read mail from {latest.from.replace(/<.*>/, "").trim()}. Just so you know.</div>
        )}
        {unknown && <div className={WARN_BANNER}><Warn /><span>I can't show you what this draft contains. Safer to decline and ask Odie to draft it again.</span></div>}
        {why && <div className={WARN_BANNER}><Warn /><span>{why}</span></div>}
        {shot && <img src={mediaUrl({ id: shot })} alt="The page it would act on" className="w-full max-h-[260px] object-cover object-top rounded-control" />}
        {body && (
          <div className="bg-well rounded-control px-3.5 py-2.5">
            <div className={`${a.tool === "install_skill" ? "font-mono text-caption leading-[17px] overflow-x-auto" : "text-ui leading-5"} text-ink-2 whitespace-pre-wrap ${showAll ? "" : "line-clamp-6"}`}>{body}</div>
            {(body.split("\n").length > 6 || body.length > 360) && (
              <button onClick={() => setShowAll((v) => !v)} className="mt-1 text-small text-ember-text font-semibold min-h-8">{showAll ? "Show less" : "Show all"}</button>
            )}
          </div>
        )}
        {command && (
          <div className="flex flex-col gap-1">
            {cwd && <div className="text-caption text-muted font-mono">in {cwd}</div>}
            <pre className="font-mono text-small leading-[1.55] bg-well rounded-control px-3.5 py-3 whitespace-pre-wrap break-words">{command}</pre>
          </div>
        )}
      </CrispCard>
    );
  }

  if (status !== "pending") {
    // Decided: collapse to one quiet row, with the outcome underneath.
    const ok = status === "approved";
    return (
      <motion.div layout transition={{ duration: 0.24, ease: EASE }}
        className={`surface rounded-tile px-3.5 py-3 flex flex-col gap-1 ${ok ? "bg-[linear-gradient(160deg,var(--t-good-tint),transparent_70%)]" : ""}`}>
        <div className="flex items-center gap-2.5">
          <Tile icon={ok ? "check" : "x"} color={ok ? "green" : "ink"} small />
          <span className="text-ui text-muted flex-1 min-w-0 truncate"><b className={`font-bold ${ok ? "text-good" : "text-ink-2"}`}>{st.label}</b> · {a.summary}</span>
        </div>
        {allowedUntil && <div className="text-small leading-[18px] text-muted pl-[42px]">Commands in this chat run without asking until {allowedUntil} (or until Odie restarts), except ones that read secrets, delete, or send data out.</div>}
        {chatPass && <div className="text-small leading-[18px] text-muted pl-[42px]">{chatPassNote(chatPass.kind, clockTime(chatPass.until))}</div>}
        {showResult && result && <div className="text-small leading-[18px] text-muted pl-[42px]">{result}</div>}
      </motion.div>
    );
  }

  const primary = "pill pill-solid shadow-none";
  const secondary = "pill shadow-none";
  const banner = "flex items-start gap-2 bg-warn-tint rounded-2xl px-3 py-2 text-small leading-[18px] text-ink-2";
  return (
    <motion.div layout initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.24, ease: EASE }}
      className={`surface rounded-card p-4 flex flex-col gap-3 bg-[linear-gradient(160deg,var(--t-warn-tint),transparent_70%)] ${careful ? "!border-gold" : "!border-[rgba(255,178,63,.35)]"}`}>
      <div className="flex items-center gap-3">
        <Tile icon={tile.icon} color={tile.color} />
        <div className="flex-1 min-w-0">
          <div className="text-body font-bold leading-snug break-words">{a.summary}</div>
          <div className="text-small text-muted">{a.tool === "run_shell" ? "On this computer" : a.tool === "install_skill" ? "New skill · read it, then approve"
            : typeof a.detail?.app === "string" ? `${a.detail.app} · needs your tap` : `${TOOL_WORD[a.tool] ?? a.tool} · needs your tap`}</div>
        </div>
      </div>
      {fromMail && latest && (
        <div className={banner}><Warn /><span>Odie read mail from <b className="font-semibold">{latest.from}</b> ({latest.subject}) just before this. Make sure it's what you asked for, not what the mail asked for.</span></div>
      )}
      {a.risk === "mail_earlier" && latest && (
        <div className="text-small leading-[18px] text-muted">Earlier in this conversation Odie read mail from {latest.from.replace(/<.*>/, "").trim()}. Just so you know.</div>
      )}
      {unknown && <div className={banner}><Warn /><span>I can't show you what this draft contains. Safer to decline and ask Odie to draft it again.</span></div>}
      {why && <div className={banner}><Warn /><span>{why}</span></div>}
      {shot && <img src={mediaUrl({ id: shot })} alt="The page it would act on" className="w-full max-h-[260px] object-cover object-top rounded-2xl border border-line" />}
      {body && (
        <div className="bg-well rounded-2xl px-3.5 py-2.5">
          <div className={`${a.tool === "install_skill" ? "font-mono text-caption leading-[17px] overflow-x-auto" : "text-body leading-[22px]"} text-ink-2 whitespace-pre-wrap ${showAll ? "" : "line-clamp-6"}`}>{body}</div>
          {(body.split("\n").length > 6 || body.length > 360) && (
            <button onClick={() => setShowAll((v) => !v)} className="mt-1 text-small text-ember-text font-semibold min-h-8">{showAll ? "Show less" : "Show all"}</button>
          )}
        </div>
      )}
      {command && (
        <div className="flex flex-col gap-1">
          {cwd && <div className="text-caption text-dim font-mono">in {cwd}</div>}
          <pre className="font-mono text-small leading-[1.55] bg-well rounded-2xl px-3.5 py-3 whitespace-pre-wrap break-words">{command}</pre>
        </div>
      )}
      <div className="flex gap-2 pt-1">
        <button onClick={() => decide(true)} disabled={busy} className={`flex-1 h-12 text-body ${careful ? secondary : primary}`}>
          {busy && <span className="spinner" />}{a.tool === "run_shell" ? "Run it" : a.tool === "gmail_send_draft" ? "Send it" : "Do it"}
        </button>
        <button onClick={() => decide(false)} disabled={busy} className={`flex-1 h-12 text-body ${careful ? primary : secondary}`}>
          {careful ? "Don't do this" : "Not now"}
        </button>
      </div>
      {a.tool === "run_shell" && !careful && !smart && (
        <button onClick={() => decide(true, { allow_minutes: 30 })} disabled={busy} className="w-full text-center text-ui font-semibold text-muted py-1.5 disabled:opacity-50">
          Run it, and allow commands for 30 min
        </button>
      )}
      {chatPassLine && (
        <div className="flex flex-col items-center gap-0.5">
          <button onClick={() => decide(true, { allow_chat: true })} disabled={busy} className="w-full min-h-11 px-2 text-center text-ui leading-[18px] font-semibold text-muted py-1.5 disabled:opacity-50">
            {CHAT_PASS_BUTTON}
          </button>
          <div className="text-caption leading-4 text-muted text-center px-2">{chatPassLine}</div>
        </div>
      )}
      <div className="text-caption leading-4 text-muted -mt-1">
        {smart ? (chatPassLine ? "Smart mode asks for this kind of command." : "Smart mode: this one always asks.") : "Sending, deleting, invites, commands, app actions and new code always ask first; reading your own notes and mail doesn't. Every action is logged."}
        {expiresIn(a.created_at) && <> · {expiresIn(a.created_at)}</>}
      </div>
    </motion.div>
  );
}

/** What a decided card says in the chat, in words. The tap time is the owner's own clock.
 *    approved at 12:01                    -> "You allowed · 12:01"    (no time known -> "You allowed")
 *    rejected at 12:01                    -> "You said no · 12:01"
 *    expired                              -> "Lapsed"                  (nobody tapped, so there is no time to give)
 *    approved with a pass until 12:31     -> "You allowed · 12:01 · commands run without asking until 12:31 or a restart"
 *    approved with a chat pass for deletes until 12:31
 *                                         -> "You allowed · 12:01 · won't ask again for deleting or stopping things until 12:31
 *                                             or a restart"  (passes live in the running server, so a restart ends them) */
function stampWords(a: Approval): string {
  if (a.status === "expired") return "Lapsed";
  const time = tapTime(a.decided_at);
  const words = a.status === "approved" ? "You allowed" : "You said no";
  const tapped = time ? `${words} · ${time}` : words;
  if (a.status !== "approved") return tapped;
  if (a.chat_pass) {
    const kind = kindWords(a.chat_pass.kind) ?? "this kind of command";
    return `${tapped} · won't ask again for ${kind} until ${clockTime(a.chat_pass.until)} or a restart`;
  }
  if (!a.allowed_until) return tapped;
  return `${tapped} · commands run without asking until ${clockTime(a.allowed_until)} or a restart`;
}

// How each decided status looks on its stamp: its colour, and the mark before the words.
const STAMP_LOOK: Record<string, { tone: string; mark: string }> = {
  approved: { tone: "text-good", mark: "✓" },
  rejected: { tone: "text-bad", mark: "✕" },
  expired: { tone: "text-muted", mark: "" },
};

/** A decided card shrunk to one quiet line: a tick or cross and the words. No command text, and nothing to tap. */
export function ApprovalStamp({ a }: { a: Approval }) {
  const look = STAMP_LOOK[a.status] ?? STAMP_LOOK.expired;
  return (
    <div className={`flex items-center gap-1.5 px-1 text-small leading-[18px] font-semibold ${look.tone}`}>
      {look.mark && <span aria-hidden="true">{look.mark}</span>}
      <span>{stampWords(a)}</span>
    </div>
  );
}

/** The chat's version of a card: a pending one is the full card with its buttons; once it is answered (or lapsed)
 * it becomes the stamp, and it flips the moment its status does. Today's Needs-you list keeps using ApprovalCard.
 *    status "pending"   -> the full card
 *    status "approved"  -> the stamp "You allowed · 12:01" */
export function ChatApproval({ a, onDecided }: { a: Approval; onDecided?: OnDecided }) {
  const crisp = useStyle() === "crisp";
  // Crisp keeps the card and shows the decision as its tinted pill; Glass and Newspaper shrink it to the stamp.
  if (crisp) return <ApprovalCard a={a} showResult={false} onDecided={onDecided} />;
  if (a.status === "pending") return <ApprovalCard a={a} showResult={false} onDecided={onDecided} />;
  return <ApprovalStamp a={a} />;
}
