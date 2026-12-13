import { everyday, getPick, pickFromHash, setPick } from "./pick";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { browserAnimatedBack, canSlideScreens, slideDirection } from "./motion";
import { morphScreens } from "./morph";
import type { OrbState } from "./components/Orb";
import { Chat } from "./screens/Chat";
import { Settings } from "./screens/Settings";
import { Brain } from "./screens/Brain";
import { Voice } from "./screens/Voice";
import { SampleChat } from "./screens/SampleChat";
import { Money } from "./screens/Money";
import { Today } from "./screens/Today";
import { Setup } from "./screens/Setup";
import { Private } from "./screens/Private";
import { Wash } from "./components/Wash";
import { AskBar } from "./components/AskBar";
import { Rail } from "./components/Rail";
import { ReminderCurtain } from "./components/ReminderCurtain";
import { getJSON } from "./api";
import { useLive, type LiveEvent } from "./live";
import { celebrate, flashForJobEnd, wince } from "./faceMood";
import { useProfile } from "./profile";
import { usePersona } from "./persona";
import { has, tabFor, useCaps } from "./capabilities";
import { useUpdate } from "./update";
import { startFreshness } from "./freshness";
import { NewVersionPill } from "./components/NewVersionPill";
import { PRIVATE_EVENT, codeFromHash, needsPairing, type PairStatus } from "./devices";
import { columnWidth, opensDuringSetup, showsRail, tabFromHash, useWide } from "./layout";
import { ThreadsProvider, useThreads } from "./threadsState";
import { CrispSidebar } from "./components/CrispSidebar";
import { drawsCrispSidebar } from "./crispSidebar";
import { useStyle } from "./theme";
import { Icon } from "./components/Icon";
import { Tooltip } from "./components/Tooltip";

export type Tab = "chat" | "today" | "settings" | "brain" | "voice" | "sample" | "money" | "setup";

/** While pairing is on, a browser that isn't paired sees only the Private screen (nothing else mounts, so nothing
 * else asks the server). An API that answers "private" later (this browser was removed) brings it back. A pairing
 * link pairs this browser even while pairing is off, so it is ready when pairing goes on. */
export default function App() {
  const [status, setStatus] = useState<PairStatus | null | undefined>(undefined);  // undefined: not asked yet
  const [locked, setLocked] = useState(false);
  useEffect(() => startFreshness(), []);  // picks up a new version of the app by itself
  useEffect(() => {
    getJSON<PairStatus>("/api/pair/status").then((s) => { setStatus(s); setLocked(needsPairing(s) || (!s.paired && !!codeFromHash(location.hash))); }).catch(() => setStatus(null));
    const on = () => setLocked(true);
    window.addEventListener(PRIVATE_EVENT, on);
    return () => window.removeEventListener(PRIVATE_EVENT, on);
  }, []);
  if (status === undefined) return <div className="h-full"><Wash /></div>;
  if (locked) return <div className="h-full flex flex-col text-ink max-w-[520px] mx-auto"><Wash /><div className="flex-1 min-h-0"><Private status={status} /></div></div>;
  return <Main />;
}

function Main() {
  const [hashTab, setTab] = useState<Tab>(tabFromHash(location.hash));
  // Moving between screens slides across where the browser can (motion.ts); elsewhere it changes at once.
  const shownTab = useRef<Tab>(hashTab);
  // A back swipe that Safari animated itself (its edge swipe in a browser tab): that change is not animated again.
  const browserAnimated = useRef(false);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => { browserAnimated.current = browserAnimatedBack(e); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const showTab = useCallback((next: Tab) => {
    const from = shownTab.current;
    shownTab.current = next;
    const alreadyAnimated = browserAnimated.current;
    browserAnimated.current = false;
    if (from === next || alreadyAnimated || !canSlideScreens(document, window)) { setTab(next); return; }
    // A Pulse card grows into its chat, and the chat shrinks back into it (morph.ts); then there is no slide.
    if (morphScreens(from, next, () => setTab(next))) return;
    document.documentElement.dataset.slide = slideDirection(from, next);
    const doc = document as Document & { startViewTransition: (change: () => void) => unknown };
    doc.startViewTransition(() => flushSync(() => setTab(next)));
  }, []);
  const caps = useCaps();
  const [setupDone, setSetupDone] = useState(true);
  useEffect(() => { getJSON<{ done: boolean }>("/api/setup").then((s) => setSetupDone(s.done)).catch(() => {}); }, []);
  // A new install opens on Setup (Settings, Brain and Voice stay reachable, to do a step by hand).
  const wanted = !setupDone && !opensDuringSetup(hashTab) ? "setup" : hashTab;
  const tab = tabFor(wanted, caps);  // a tab for something this install doesn't have opens Today
  const [orb, setOrb] = useState<OrbState>("idle");
  const [pending, setPending] = useState(0);
  useProfile();  // early, so the locale is remembered before most screens draw
  const persona = usePersona();
  useEffect(() => { document.title = persona.name; }, [persona.name]);
  // Once an hour, and on coming back to the app: is a newer Odie on origin? (Only the installed copy can update.)
  const update = useUpdate(has(caps, "update") && caps !== null);
  const loadPending = useCallback(() => {
    getJSON<unknown[]>(everyday("/api/approvals")).then((a) => setPending(a.length)).catch(() => {});
  }, []);
  useEffect(() => {
    // A push for a personality opens its Pulse: "#today?personality=<id>" picks it on this device.
    const follow = () => {
      const asked = pickFromHash(location.hash);
      if (asked !== null && asked !== getPick()) setPick(asked);
    };
    follow();
    const on = () => { follow(); showTab(tabFromHash(location.hash)); };
    window.addEventListener("hashchange", on);
    loadPending();
    return () => window.removeEventListener("hashchange", on);
  }, [loadPending, showTab]);
  // The Ask bar shows approvals waiting in Chat.
  useLive(useCallback((e: { type: string }) => { if (e.type === "approval" || e.type === "approval_done") loadPending(); }, [loadPending]), loadPending);
  // A background job that ends says how on the live stream: the alive faces smile at "done" and wince at "failed".
  useLive(useCallback((e: LiveEvent) => {
    if (e.type !== "running") return;
    const flash = flashForJobEnd(e.ended);
    if (flash === "happy") celebrate();
    if (flash === "oops") wince();
  }, []));
  // On a phone and a tablet: one centred column. On a desktop (lg): the rail of tabs, then the column (layout.ts);
  // Crisp draws one sidebar there instead (CrispSidebar), with the chats in it.
  const style = useStyle();
  const wide = useWide();
  const crispSidebar = drawsCrispSidebar(style, wide, tab);
  // Cmd+\ / Ctrl+\ folds the sidebar: Crisp's from any screen; the threads column of Glass and Newspaper while Chat shows.
  const shortcutOn = wide && (crispSidebar || tab === "chat");
  const updateReady = !!update.info?.behind;
  return (
    <ThreadsProvider shortcutOn={shortcutOn}>
    <div className="h-full lg:flex text-ink">
      <Wash />
      {crispSidebar && <CrispSidebar tab={tab} caps={caps} pending={pending} orb={orb} updateReady={updateReady} />}
      {crispSidebar && <ShowSidebar />}
      {!crispSidebar && showsRail(tab) && <Rail tab={tab} caps={caps} pending={pending} orb={orb} updateReady={updateReady} />}
      <div className={`h-full flex flex-col mx-auto w-full lg:flex-1 lg:min-w-0 ${columnWidth(tab)}`}>
        <div className="flex-1 min-h-0">
          {/* Chat stays mounted so a streaming answer survives a trip to Today. */}
          <div data-screen="chat" className={tab === "chat" ? "h-full" : "hidden"}><Chat orb={orb} setOrb={setOrb} chatShown={tab === "chat"} /></div>
          {tab === "today" && <Today />}
          {tab === "settings" && <Settings />}
          {tab === "brain" && <Brain />}
          {tab === "voice" && <Voice />}
          {tab === "sample" && <SampleChat />}
          {tab === "money" && <Money />}
          {tab === "setup" && <Setup />}
        </div>
      </div>
      {tab === "today" && <AskBar pending={pending} />}
      <ReminderCurtain />
      <NewVersionPill />
    </div>
    </ThreadsProvider>
  );
}

/** While Crisp's wide sidebar is collapsed: one round button at the top left that brings it back. */
function ShowSidebar() {
  const { sidebar } = useThreads();
  if (sidebar.open) return null;
  return (
    <Tooltip label="Show sidebar">
      <button type="button" onClick={() => sidebar.setOpen(true)} aria-label="Show sidebar" className="sidebar-show">
        <Icon name="sidebar" size={16} />
      </button>
    </Tooltip>
  );
}
