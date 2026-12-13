// What is going on in the background right now (GET /api/running): every Worker job and everything being made, for
// the small faces in the chat's top bar and on Pulse's "is on it" rows. The list is read again whenever the live
// stream says it changed (a `running` event: a job queued, started, took a step or ended), never on a timer.
import { useCallback, useEffect, useState } from "react";
import { getJSON } from "./api";
import { useLive } from "./live";
import { usePick } from "./pick";
import { toolLabel } from "./components/Steps";
import type { OrbState } from "./components/Orb";

/** One step: a Worker's is a tool's name (shown with the chat's own step words), a maker's is already in words. */
export type RunningStep = { tool?: string; words?: string };

export type Running = {
  id: string;
  kind: "worker" | "maker";
  title: string;
  state: "waiting" | "working";
  doing: string;       // a maker's line for right now ("Making the video"); "" for a Worker (see doing_tool)
  doing_tool: string;  // a Worker's tool right now ("web_search"); "" when it has called none yet
  started_at: string | null;
  steps: RunningStep[];  // the last few, newest last
  can_stop: boolean;
};

/** The face's mood for a job: its eyes roll while it works; waiting its turn it only breathes and blinks.
 *    {state: "working"} -> "thinking";  {state: "waiting"} -> "idle" */
export function faceMood(job: Pick<Running, "state">): OrbState {
  if (job.state === "working") return "thinking";
  return "idle";
}

export const MOST_FACES = 3;

/** Which faces show, and how many more there are: at most MOST_FACES, then "+N".
 *    2 jobs -> both, more 0;  5 jobs -> the first 3, more 2 */
export function shownFaces<T>(jobs: T[], most = MOST_FACES): { faces: T[]; more: number } {
  if (jobs.length <= most) return { faces: jobs, more: 0 };
  return { faces: jobs.slice(0, most), more: jobs.length - most };
}

/** How long ago something started, in the words the line uses: 30 s -> "just now"; 4 min -> "4 min"; 75 min ->
 *  "1 h 15 min"; no time known -> "". */
export function since(startedAt: string | null, now: number): string {
  if (!startedAt) return "";
  const minutes = Math.floor((now - Date.parse(startedAt)) / 60000);
  if (!(minutes >= 1)) return "just now";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!rest) return `${hours} h`;
  return `${hours} h ${rest} min`;
}

/** The popover's state line.
 *    working, started 4 min ago -> "Working · 4 min";  waiting -> "Waiting its turn" */
export function stateLine(job: Running, now: number): string {
  if (job.state === "waiting") return "Waiting its turn";
  const howLong = since(job.started_at, now);
  if (!howLong) return "Working";
  return `Working · ${howLong}`;
}

/** One step in words: a maker's own; a Worker's tool in the chat's step words, as done or (the current one) going.
 *    {words: "Writing the script"} -> "Writing the script"
 *    {tool: "web_search"}, done    -> "Searched the web" (the chat's step list says it)
 *    {tool: "run_shell"}, going    -> "Running a command"
 *    {tool: "write_file"}, done    -> "Used write file" (a tool the step list has no words for) */
export function stepWords(step: RunningStep, going: boolean): string {
  if (step.words) return step.words;
  return toolLabel({ name: step.tool ?? "", done: !going } as Parameters<typeof toolLabel>[0]);
}

/** What the job is doing right now, one line: a maker's own words; a Worker's current tool in the chat's step
 *  words; a Worker that hasn't called anything yet -> "Getting started"; one waiting for a slot -> "Waiting its turn". */
export function doingLine(job: Running): string {
  if (job.doing) return job.doing;
  if (job.state === "waiting") return "Waiting its turn";
  if (!job.doing_tool) return "Getting started";
  return stepWords({ tool: job.doing_tool }, true);
}

/** The popover's short list of steps, newest last, with the newest marked as the current one while the job works.
 *    working, steps [a, b] -> [{a, current: false}, {b, current: true}];  waiting -> none current */
export function stepRows(job: Running): { words: string; current: boolean }[] {
  const last = job.steps.length - 1;
  return job.steps.map((step, i) => {
    const current = i === last && job.state === "working";
    return { words: stepWords(step, current), current };
  });
}

export const POPOVER_WIDTH = 296;
export const SCREEN_MARGIN = 8;

/** What a face's popover shows: one job (fromList: opened from the list, so it has a way back), or the list of all. */
export type Showing = { job: string; fromList?: boolean } | { all: true } | null;

/** Where the popover sits: under its anchor, its left edge near the anchor's, kept inside the screen; above it when
 *  there is no room below.
 *    anchor at x 340 on a 390 screen, 296 wide -> left 86 (8 from the right edge)
 *    anchor at x 20, top of the screen         -> left 12, just under it
 *    anchor near the bottom of the screen       -> above it */
export function popoverPlace(anchor: { left: number; top: number; bottom: number }, screen: { width: number; height: number },
  size: { width: number; height: number }): { left: number; top: number } {
  const widest = screen.width - SCREEN_MARGIN - size.width;
  const left = Math.max(SCREEN_MARGIN, Math.min(anchor.left - 8, widest));
  const below = anchor.bottom + 8;
  const fitsBelow = below + size.height <= screen.height - SCREEN_MARGIN;
  if (fitsBelow) return { left, top: below };
  const above = anchor.top - 8 - size.height;
  return { left, top: Math.max(SCREEN_MARGIN, above) };
}

/** Whether the popover has anything left to show: one job while it still runs; the list while any does.
 *    {job: "job-1"} with job-1 running -> true;  with job-1 ended -> false
 *    {all: true} with 2 running       -> true;  with none -> false */
export function stillShowing(showing: Showing, jobs: Running[]): boolean {
  if (showing === null) return false;
  if ("all" in showing) return jobs.length > 0;
  return jobs.some((j) => j.id === showing.job);
}

/** The way back to the list from one job: only when the job was opened from it and others still run.
 *    opened from the list, 3 running -> a way back;  opened from its own face -> none;  from the list, only it left -> none */
export function backToList(showing: Exclude<Showing, null>, jobs: Running[], back: () => void): (() => void) | undefined {
  const fromList = "job" in showing && showing.fromList === true;
  if (!fromList || jobs.length < 2) return undefined;
  return back;
}

/** The job a Pulse "is on it" row is about, from the live list: a job row names its id in `stop`; a loop's row is no
 *  job.
 *    {stop: "job-1"} with job-1 running -> that job;  {stop: "job-1"} before the list knows it -> undefined
 *    a loop's row (no stop) -> undefined */
export function jobOfRow(item: { stop?: string }, running: Running[]): Running | undefined {
  if (!item.stop) return undefined;
  return running.find((job) => job.id === item.stop);
}

/** Whether the popover lists the steps: not when the list would only say the "doing" line again.
 *    [Searched the web, Running a command (current)], doing "Running a command" -> true
 *    [Searching the web (current)], doing "Searching the web"                   -> false
 *    no steps -> false */
export function stepsWorthListing(steps: { words: string }[], doing: string): boolean {
  if (steps.length === 0) return false;
  const onlyRepeatsDoing = steps.length === 1 && steps[0].words === doing;
  return !onlyRepeatsDoing;
}

/** The running list for the picked personality, kept live: read at start, when the pick changes, when the stream says
 *  it changed, and when the stream comes back after a gap. */
export function useRunning(): { jobs: Running[]; reload: () => void } {
  const pick = usePick();
  const [jobs, setJobs] = useState<Running[]>([]);
  const reload = useCallback(() => {
    getJSON<{ running: Running[] }>("/api/running").then((got) => setJobs(got.running)).catch(() => {});
  }, []);
  useEffect(() => { reload(); }, [pick, reload]);
  useLive(useCallback((e: { type: string }) => { if (e.type === "running") reload(); }, [reload]), reload);
  return { jobs, reload };
}
