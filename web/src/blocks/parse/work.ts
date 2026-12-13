// Three blocks from hermes-genui for work that waits on the reader: suggestions (changes to accept or skip), tasks
// (action items with an owner, a due date, a status and a priority) and result (a finished draft or answer with its
// sources). Drawn by blocks/Work.tsx.
import type { ReadChild } from "./containers";
import { clean, firstList, firstText, https, keepFirst, type Trail } from "./fields";
import { capDetails, readItemInfo, type ItemInfo } from "./info";

export type SuggestionItem = { text: string; reason?: string; accept?: string; skip?: string };
export type SuggestionsBlock = { type: "suggestions"; title?: string; items: SuggestionItem[] };

export type TaskStatus = "todo" | "doing" | "blocked" | "done";
export type TaskPriority = "low" | "med" | "high";
export type TaskItem = {
  title: string; owner?: string; due?: string; status?: TaskStatus; priority?: TaskPriority; note?: string; run?: string;
} & ItemInfo;
export type TasksBlock = { type: "tasks"; title?: string; items: TaskItem[] };

export type ResultSource = { label: string; url?: string };
export type ResultBlock = { type: "result"; title?: string; body: string; sources?: ResultSource[]; model?: string };

const MAX_SUGGESTIONS = 20;
const MAX_TASKS = 40;
const MAX_SOURCES = 6;
const STATUSES: TaskStatus[] = ["todo", "doing", "blocked", "done"];
const PRIORITIES: TaskPriority[] = ["low", "med", "high"];

/**
 * suggestions: proposed changes, each {text, reason, accept (sent when Accept is tapped), skip (sent on Skip)}, up to
 * 20; title.
 *   {type: "suggestions", items: [{text: "Move the deadline", reason: "Two plans slipped", accept: "Move it to Friday"}, {reason: "x"}]}
 *   → {type: "suggestions", items: [{text: "Move the deadline", reason: "Two plans slipped", accept: "Move it to Friday"}]}, noted items.1
 * Dropped: no suggestion with text.
 */
export function readSuggestions(raw: any, here: Trail): SuggestionsBlock | null {
  const list = firstList([raw.items, raw.suggestions]);
  if (!list) return here.drop("suggestions needs items");
  const items: SuggestionItem[] = [];
  list.forEach((item: any, i: number) => {
    const text = firstText([item?.text, item?.title], 200);
    if (!text) {
      here.at("items").at(i).drop("suggestion needs text");
      return;
    }
    items.push(clean({
      text, reason: firstText([item.reason], 200), accept: firstText([item.accept], 300), skip: firstText([item.skip], 300),
    }));
  });
  if (!items.length) return here.drop("suggestions has no suggestion with text");
  return clean({ type: "suggestions" as const, title: firstText([raw.title], 80), items: keepFirst(items, MAX_SUGGESTIONS, here, "suggestions") });
}

/** A task's status word, or undefined: " Doing " → "doing";  "started" → undefined */
function statusOf(v: unknown): TaskStatus | undefined {
  const word = typeof v === "string" ? v.trim().toLowerCase() : "";
  return STATUSES.find((s) => s === word);
}

/** A task's priority word, or undefined: "HIGH" → "high";  "urgent" → undefined */
function priorityOf(v: unknown): TaskPriority | undefined {
  const word = typeof v === "string" ? v.trim().toLowerCase() : "";
  return PRIORITIES.find((p) => p === word);
}

/**
 * tasks: action items, up to 40, each {title, owner, due, status (todo | doing | blocked | done), priority (low | med |
 * high), note, run (a tap sends it)}; title. A task may carry details (info); at most 12 do.
 *   {type: "tasks", items: [{title: "Book cab", owner: "Ravi", due: "Fri", status: "Doing"}, {owner: "x"}]}
 *   → {type: "tasks", items: [{title: "Book cab", owner: "Ravi", due: "Fri", status: "doing"}]}, noted items.1
 * Dropped: no task with a title.
 */
export function readTasks(raw: any, here: Trail, readChild: ReadChild): TasksBlock | null {
  const list = firstList([raw.items, raw.tasks]);
  if (!list) return here.drop("tasks needs items");
  const items: TaskItem[] = [];
  list.forEach((item: any, i: number) => {
    const at = here.at("items").at(i);
    const title = firstText([item?.title, item?.text], 140);
    if (!title) {
      at.drop("task needs a title");
      return;
    }
    items.push(clean({
      title, owner: firstText([item.owner], 40), due: firstText([item.due], 40), status: statusOf(item.status),
      priority: priorityOf(item.priority), note: firstText([item.note], 200), run: firstText([item.run], 300),
      ...readItemInfo(item, at, readChild),
    }));
  });
  if (!items.length) return here.drop("tasks has no task with a title");
  const kept = capDetails(keepFirst(items, MAX_TASKS, here, "tasks"), here);
  return clean({ type: "tasks" as const, title: firstText([raw.title], 80), items: kept });
}

/**
 * result: a finished draft, comparison or answer: body (up to 2000), title, sources (up to 6, each {label, url}) and
 * the model that made it.
 *   {type: "result", title: "Reply", body: "Dear Asha…", sources: [{label: "Her mail", url: "https://x.example"}, {}]}
 *   → {type: "result", title: "Reply", body: "Dear Asha…", sources: [{label: "Her mail", url: "https://x.example"}]}
 * Dropped: no body.
 */
export function readResult(raw: any, here: Trail): ResultBlock | null {
  const body = firstText([raw.body, raw.text], 2000);
  if (!body) return here.drop("result needs body text");
  const sources: ResultSource[] = [];
  const list = firstList([raw.sources]) ?? [];
  for (const s of list) {
    const label = firstText([(s as any)?.label, (s as any)?.name], 80);
    if (label) sources.push(clean({ label, url: https((s as any).url) }));
  }
  const result: ResultBlock = clean({ type: "result" as const, title: firstText([raw.title], 80), body, model: firstText([raw.model], 60) });
  if (sources.length) result.sources = sources.slice(0, MAX_SOURCES);
  return result;
}
