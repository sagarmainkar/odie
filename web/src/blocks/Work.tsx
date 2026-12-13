// suggestions, tasks and result from hermes-genui, in Odie's look: changes to accept or skip (each with its reason;
// Accept and Skip send their message), action items (a status mark, the title, owner · due · priority; a task with
// `run` sends it on a tap) and a finished result (its title, body, sources and the model that made it).
import { useContext } from "react";
import { ChatActions } from "./ChatActions";
import { InCard } from "./InCard";
import { InlineText } from "./InlineText";
import type { ResultSource, SuggestionItem, TaskItem } from "./parse";
import type { TaskStatus } from "./parse/work";
import { useDetails } from "./useDetails";

/** The card a block sits in: a soft surface on its own, flush inside a section or details. */
function useFrame(padding: string): string {
  const inCard = useContext(InCard);
  if (inCard) return "my-2";
  return `surface rounded-tile my-2 ${padding}`;
}

export function Suggestions({ title, items }: { title?: string; items: SuggestionItem[] }) {
  const { send, busy } = useContext(ChatActions);
  const frame = useFrame("px-4 py-3");
  return (
    <div className={frame} data-block="suggestions">
      {title && <div className="text-small font-bold text-muted mb-2"><InlineText text={title} /></div>}
      <div className="flex flex-col gap-2">
        {items.map((s, i) => (
          <div key={i} className="flex flex-col gap-0.5 rounded-control border border-line bg-surface-2 px-3 py-2.5">
            <span className="text-ui font-semibold"><InlineText text={s.text} /></span>
            {s.reason && <span className="text-small text-muted"><InlineText text={s.reason} /></span>}
            {(s.accept || s.skip) && (
              <span className="flex gap-2 mt-1.5">
                {s.accept && <button type="button" disabled={busy} onClick={() => send(s.accept!)} className="pill pill-solid h-8 px-3 text-small shadow-none disabled:opacity-40">Accept</button>}
                {s.skip && <button type="button" disabled={busy} onClick={() => send(s.skip!)} className="pill h-8 px-3 text-small shadow-none disabled:opacity-40">Skip</button>}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

const GLYPH: Record<TaskStatus, string> = { todo: "○", doing: "◐", blocked: "✕", done: "●" };
const STATUS_TONE: Record<TaskStatus, string> = { todo: "text-muted", doing: "text-good", blocked: "text-bad", done: "text-good" };
const PRIORITY_TONE: Record<string, string> = { low: "text-muted", med: "text-warn-ink", high: "text-bad" };

export function Tasks({ title, items }: { title?: string; items: TaskItem[] }) {
  const frame = useFrame("px-3 py-2.5");
  return (
    <div className={frame} data-block="tasks">
      {title && <div className="text-small font-bold text-muted px-1 mb-1"><InlineText text={title} /></div>}
      <div className="flex flex-col">
        {items.map((task, i) => <Task key={i} task={task} />)}
      </div>
    </div>
  );
}

/** One task: its tappable part (it sends its run, or with details and no run, opens them), the ⓘ beside it, and the
 *  open details under it on a line of their own. */
function Task({ task }: { task: TaskItem }) {
  const { send, busy } = useContext(ChatActions);
  const status = task.status ?? "todo";
  const metaWords = [task.owner, task.due].filter(Boolean).join(" · ");
  let meta: string | undefined;
  if (metaWords) meta = metaWords;
  const details = useDetails({ info: task.info, infoTitle: task.infoTitle, title: task.title, meta });
  let titleClass = "text-ui font-semibold leading-[19px]";
  if (status === "done") titleClass += " line-through text-muted";
  const body = (
    <>
      <span className={`w-[18px] shrink-0 text-center text-small font-bold leading-[19px] ${STATUS_TONE[status]}`} aria-hidden="true">{GLYPH[status]}</span>
      <span className="flex flex-col gap-0.5 min-w-0">
        <span className={titleClass}>{task.title}</span>
        {(task.owner || task.due || task.priority) && (
          <span className="flex flex-wrap gap-2 text-caption text-muted">
            {task.owner && <span className="text-ink-2">{task.owner}</span>}
            {task.due && <span>{task.due}</span>}
            {task.priority && <span className={`uppercase tracking-[.03em] font-bold ${PRIORITY_TONE[task.priority]}`}>{task.priority}</span>}
          </span>
        )}
        {task.note && <span className="text-small text-ink-2">{task.note}</span>}
      </span>
    </>
  );
  const hitClass = "flex-1 min-w-0 flex items-start gap-2.5 px-1 py-1.5 rounded-control text-left";
  let hit = <div className={hitClass}>{body}</div>;
  if (task.run) {
    const run = task.run;
    hit = <button type="button" disabled={busy} onClick={() => send(run)} className={`${hitClass} active:bg-well`}>{body}</button>;
  } else if (details.has) {
    hit = <div className={`${hitClass} cursor-pointer active:bg-well`} onClick={details.open}>{body}</div>;
  }
  return (
    <div className="flex flex-wrap items-start">
      {hit}
      {details.mark}
      {details.peek && <div className="basis-full">{details.peek}</div>}
    </div>
  );
}

export function Result({ title, body, sources, model }: { title?: string; body: string; sources?: ResultSource[]; model?: string }) {
  const frame = useFrame("px-4 py-3.5");
  return (
    <div className={frame} data-block="result">
      {title && <div className="text-body font-bold mb-1.5"><InlineText text={title} /></div>}
      <div className="text-ui leading-[21px] text-ink whitespace-pre-wrap">{body}</div>
      {sources && sources.length > 0 && (
        <ul className="mt-2.5 pl-4 list-disc text-caption text-muted">
          {sources.map((s, i) => (
            <li key={i}>{s.url ? <a href={s.url} target="_blank" rel="noreferrer" className="text-ember-text underline underline-offset-2">{s.label}</a> : s.label}</li>
          ))}
        </ul>
      )}
      {model && <div className="mt-2 text-tiny text-muted">by {model}</div>}
    </div>
  );
}
