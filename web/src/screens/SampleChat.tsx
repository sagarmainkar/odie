import { useEffect, useState } from "react";
import { Icon } from "../components/Icon";
import { loadSample, type ChatTurn, type SavedChat } from "../blocks/eval/chats";
import { Steps } from "../components/Steps";
import { ChatActions } from "../blocks/ChatActions";
import { ReplyText } from "./Chat";
import { FoldedRun } from "../components/FoldedRun";
import { countLine, foldsUp, runsByKind } from "../folds";

/** #sample: one made-up conversation (evals/sample), turn by turn, drawn by the chat's own Markdown and blocks: what
 *  Odie can show, at a glance. Nobody in it is real. A tap on a row or a button says what it would ask the chat. */
export function SampleChat() {
  const [chat, setChat] = useState<SavedChat | null | undefined>(undefined);
  const [tapped, setTapped] = useState("");
  useEffect(() => {
    loadSample().then(setChat).catch(() => setChat(null));
  }, []);
  return (
    <div className="h-full overflow-y-auto no-scrollbar px-[18px] safe-top flex flex-col gap-5 pb-10">
      <div className="flex items-center gap-3">
        <a href="#settings" aria-label="Back" className="pill w-11 px-0">
          <Icon name="back" />
        </a>
        <div className="text-heading font-bold tracking-[-0.015em]">Sample chat</div>
      </div>
      <div className="px-1 text-small leading-5 text-muted">A made-up conversation, drawn exactly as the chat draws it. Nobody in it is real.</div>
      {chat === undefined && <div className="px-1 text-small text-muted">Loading…</div>}
      {chat === null && <div className="px-1 text-small text-muted">This build has no sample chat.</div>}
      {chat && (
        <ChatActions.Provider value={{ send: (t) => setTapped(`Would ask: “${t}”`), fill: (t) => setTapped(`Would type: “${t}”`), busy: false }}>
          {chat.turns.map((turn) => <ChatTurnView key={turn.n} turn={turn} />)}
        </ChatActions.Provider>
      )}
      {tapped && <div className="fixed left-1/2 -translate-x-1/2 bottom-6 glass glass-solid rounded-full px-4 py-2.5 text-small max-w-[90%] truncate" onClick={() => setTapped("")}>{tapped}</div>}
    </div>
  );
}

/** One turn: the user's bubble, the steps folded into one line as the chat shows them, what it made (a run of one kind
 *  folded into a line with its count), then the reply. */
function ChatTurnView({ turn }: { turn: ChatTurn }) {
  const runs = runsByKind(turn.media, (m) => m.kind ?? "file");
  const joined = turn.tools.length > 0 ? runs.find((run) => foldsUp(run.items.length)) : undefined;
  return (
    <section className="flex flex-col gap-2.5" aria-label={`Turn ${turn.n}`}>
      <div className="ml-auto max-w-[80%] w-fit">
        <div className="bubble-me rounded-card rounded-br-inner px-4 py-3 text-body leading-[1.5] whitespace-pre-wrap break-words">{turn.user}</div>
      </div>
      {/* What it made, by kind: a run big enough to fold joins the steps line ("26 steps · 8 screenshots"), as the
          chat joins a reply's screenshots; any other run folds on its own line or shows as chips. */}
      <Steps tools={turn.tools.map((t) => ({ name: t.tool, done: true }))} running={false}
        more={joined ? { label: countLine(joined.kind, joined.items.length), detail: chipsOf(joined) } : undefined} />
      {runs.filter((run) => run !== joined).map((run) => {
        if (!foldsUp(run.items.length)) return <div key={run.kind}>{chipsOf(run)}</div>;
        return <FoldedRun key={run.kind} label={countLine(run.kind, run.items.length)}>{chipsOf(run)}</FoldedRun>;
      })}
      {turn.reply ? <ReplyText text={turn.reply} /> : <div className="px-1 text-small text-muted">No reply</div>}
    </section>
  );
}

/** A run of what a turn made, as one chip each: "Made a screenshot: kayak.com · SFO to SEA". */
function chipsOf(run: { kind: string; items: ChatTurn["media"] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {run.items.map((m, i) => (
        <span key={`m${i}`} className="chip chip-good max-w-full"><span className="truncate">Made a {run.kind}{m.title ? `: ${m.title}` : ""}</span></span>
      ))}
    </div>
  );
}
