// A small face for each job going on in the background (running.ts): eyes rolling while it works, a calm breath and
// blink while it waits its turn. At most three side by side, then "+2". A tap opens a small popover that says what the
// job is doing: its title, how long it has worked, the step it is on, the last few steps, and Stop when it can stop.
//   [face][face][face] +2     tap a face -> that job;  tap +2 -> every job as rows, each opening its own
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { postJSON } from "../api";
import { usePick } from "../pick";
import { usePickedPersona } from "../persona";
import { lightOf } from "../light";
import { POPOVER_WIDTH, SCREEN_MARGIN, backToList, doingLine, stepsWorthListing, faceMood, popoverPlace, shownFaces, stateLine, stepRows, stillShowing,
  type Running, type Showing } from "../running";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";
import { ToBody } from "./ToBody";

const FACE_SIZE = 24;

/** One job's face: the picked one's own face or picture, in the job's mood. */
export function JobFace({ job, size = FACE_SIZE }: { job: Running; size?: number }) {
  const picked = usePickedPersona();
  const pick = usePick();
  return (
    <span className="job-face" data-mood={faceMood(job)}>
      <Avatar size={size} state={faceMood(job)} who={picked} light={lightOf(pick)} />
    </span>
  );
}

/** The faces for these jobs, each a button that opens the popover. Nothing going on -> nothing drawn. */
export function JobFaces({ jobs, className = "" }: { jobs: Running[]; className?: string }) {
  const [showing, setShowing] = useState<Showing>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const reduced = useReducedMotion();
  const { faces, more } = shownFaces(jobs);
  const open = (what: Showing, from: HTMLElement) => { setAnchor(from); setShowing(what); };
  const close = useCallback(() => setShowing(null), []);  // the same function every time: the popover's effects keep
  const fade = { duration: reduced ? 0.001 : 0.3, ease: [0.22, 1, 0.36, 1] as const };
  return (
    <div className={`job-faces flex items-center gap-0.5 ${className}`} role="group" aria-label="Working in the background">
      <AnimatePresence initial={false}>
        {faces.map((job) => (
          <motion.button key={job.id} type="button" layout={!reduced}
            initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.4 }} transition={fade}
            onClick={(e) => open({ job: job.id }, e.currentTarget)} aria-haspopup="dialog"
            aria-label={`${job.title}: ${doingLine(job)}`} className="job-face-button press">
            <JobFace job={job} />
          </motion.button>
        ))}
        {more > 0 && (
          <motion.button key="more" type="button" initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.4 }} transition={fade} onClick={(e) => open({ all: true }, e.currentTarget)}
            aria-haspopup="dialog" aria-label={`${more} more working in the background`} className="job-face-more press">
            +{more}
          </motion.button>
        )}
      </AnimatePresence>
      {showing && anchor && <JobPopover jobs={jobs} showing={showing} anchor={anchor} onShow={setShowing} onClose={close} />}
    </div>
  );
}

/** The back gesture closes the popover: opening it adds a history step, the gesture takes it away. Closing it any
 *  other way takes that step back itself, so the next back leaves the screen as before. */
function useBackCloses(onClose: () => void) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    const mark = { jobPopover: Math.random() };
    history.pushState(mark, "");
    const onBack = () => closeRef.current();
    window.addEventListener("popstate", onBack);
    return () => {
      window.removeEventListener("popstate", onBack);
      const ourStepIsStillThere = (history.state as { jobPopover?: number } | null)?.jobPopover === mark.jobPopover;
      if (ourStepIsStillThere) history.back();
    };
  }, []);
}

/** The time now, again every half minute while it shows, so "Working · 4 min" counts on its own. */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(tick);
  }, []);
  return now;
}

function usePlace(anchor: HTMLElement, box: RefObject<HTMLDivElement | null>) {
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const a = anchor.getBoundingClientRect();
      const b = box.current?.getBoundingClientRect();
      const width = Math.min(POPOVER_WIDTH, window.innerWidth - 2 * SCREEN_MARGIN);
      const next = popoverPlace(a, { width: window.innerWidth, height: window.innerHeight }, { width, height: b?.height ?? 0 });
      setPlace((was) => (was && was.left === next.left && was.top === next.top ? was : next));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  });
  return place;
}

/** The popover itself, on <body> so no header's mask or blur clips it. It follows the list live, and closes itself
 *  when what it shows has ended. Escape, a tap outside and the back gesture close it; focus goes in, and back to the
 *  face after. */
export function JobPopover({ jobs, showing, anchor, onShow, onClose }: {
  jobs: Running[]; showing: Exclude<Showing, null>; anchor: HTMLElement; onShow: (s: Showing) => void; onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const place = usePlace(anchor, box);
  useBackCloses(onClose);
  const showsSomething = stillShowing(showing, jobs);
  useEffect(() => { if (!showsSomething) onClose(); }, [showsSomething, onClose]);
  useEffect(() => {
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); if (anchor.isConnected) anchor.focus(); };
  }, [anchor, onClose]);
  const job = "job" in showing ? jobs.find((j) => j.id === showing.job) : undefined;
  const width = Math.min(POPOVER_WIDTH, window.innerWidth - 2 * SCREEN_MARGIN);
  let label = "Working in the background";
  if (job) label = job.title;
  return (
    <ToBody>
      <div className="fixed inset-0 z-40" onClick={onClose} data-testid="job-popover-outside" />
      <div ref={box} role="dialog" aria-label={label} tabIndex={-1}
        className="job-popover glass glass-solid fixed z-50 rounded-card p-3 outline-none"
        style={{ width, left: place?.left ?? -9999, top: place?.top ?? 0 }}>
        {job && <JobDetail job={job} onBack={backToList(showing, jobs, () => onShow({ all: true }))} />}
        {!job && <JobList jobs={jobs} onPick={(id) => onShow({ job: id, fromList: true })} />}
      </div>
    </ToBody>
  );
}

/** Every job going on, one row each: its face, title and what it is doing; a row opens that job. */
export function JobList({ jobs, onPick }: { jobs: Running[]; onPick: (id: string) => void }) {
  return (
    <div className="flex flex-col">
      <div className="text-small font-semibold text-muted px-1 pb-1">Working in the background</div>
      {jobs.map((job) => (
        <button key={job.id} type="button" onClick={() => onPick(job.id)}
          className="w-full flex items-center gap-2.5 p-1.5 rounded-2xl text-left active:bg-well">
          <JobFace job={job} />
          <span className="flex-1 min-w-0">
            <span className="block text-ui font-semibold truncate">{job.title}</span>
            <span className="block text-small text-muted truncate">{doingLine(job)}</span>
          </span>
          <Icon name="next" size={16} className="text-muted" />
        </button>
      ))}
    </div>
  );
}

/** One job: title, "Working · 4 min", what it is doing, the last few steps (the newest marked as current), Stop. */
export function JobDetail({ job, onBack }: { job: Running; onBack?: () => void }) {
  const [stopping, setStopping] = useState(false);
  const now = useMinuteClock();
  const stop = async () => {
    setStopping(true);
    try { await postJSON(`/api/jobs/${job.id}/stop`, {}); } catch { setStopping(false); }  // ended already: the list says so
  };
  const steps = stepRows(job);
  const listShown = stepsWorthListing(steps, doingLine(job));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2.5">
        {onBack && <button type="button" onClick={onBack} aria-label="All jobs" className="text-muted"><Icon name="back" size={16} /></button>}
        <JobFace job={job} size={28} />
        <div className="flex-1 min-w-0">
          <div className="text-ui font-semibold leading-snug break-words">{job.title}</div>
          <div className="text-small text-muted">{stateLine(job, now)}</div>
        </div>
      </div>
      <div className="text-ui">{doingLine(job)}</div>
      {listShown && (
        <ol className="job-steps flex flex-col gap-1 text-small text-muted" aria-label="Last steps">
          {steps.map((s, i) => (
            <li key={i} data-current={s.current} className="flex items-center gap-2">
              <span className="job-step-dot" aria-hidden="true" />
              <span className="truncate">{s.words}</span>
              {s.current && <span className="sr-only">(now)</span>}
            </li>
          ))}
        </ol>
      )}
      {job.can_stop && (
        <button type="button" onClick={() => void stop()} disabled={stopping}
          className="pill h-9 px-3 text-small self-end disabled:opacity-60">{stopping ? "Stopping…" : "Stop"}</button>
      )}
    </div>
  );
}
