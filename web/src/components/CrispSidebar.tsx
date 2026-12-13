import { useEffect, useState } from "react";
import type { Tab } from "../App";
import type { Caps } from "../capabilities";
import { getJSON, todayISO } from "../api";
import { footItems, pulseLine, rowIsOpen, rowOpens } from "../crispSidebar";
import { chatMark } from "../marks";
import { railTabFor } from "../layout";
import { lightOf } from "../light";
import { usePickedPersona } from "../persona";
import { usePick } from "../pick";
import { groupThreads, sameAsTopRow, whenText, type Thread } from "../threads";
import { onApple, shortcutText } from "../threadsSidebar";
import { useThreads } from "../threadsState";
import { hideVoiceMarkup } from "../blocks/voiceMarkup";
import type { OrbState } from "./Orb";
import { Avatar } from "./Avatar";
import { Icon, type IconName } from "./Icon";
import { RowSkeleton } from "./Skeleton";
import { Switcher } from "./Switcher";
import { Tooltip } from "./Tooltip";
import { useThreadList } from "./ThreadsSheet";

/** Crisp's one sidebar on a wide screen, beside every screen (App draws it in place of the rail; Chat then draws no
 *  threads column of its own). From the top: the face and name (opens the personality switcher), New chat and
 *  Collapse; search; Pulse; every chat in its groups; and the other screens as round buttons along the foot.
 *  Collapsed, it folds to nothing over --dur and App shows a round button that brings it back. */
export function CrispSidebar({ tab, caps, pending, orb, updateReady }: { tab: Tab; caps: Caps; pending: number; orb: OrbState; updateReady: boolean }) {
  const { thread, setThread, pickThread, reload, sidebar, newChat } = useThreads();
  const threads = useThreadList(sidebar.open, reload);
  const { list, q, setQ } = threads;
  const pick = usePick();
  const picked = usePickedPersona();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const needs = usePulseCount(reload);
  const today = todayISO();
  const shortcut = shortcutText(onApple());

  const listed = list ?? [];
  const currentChatId = sameAsTopRow(listed, today, pick, pickThread);  // the current chat's own row, if it is one row
  const groups = groupThreads(listed, today);
  // No single row is the current chat (none yet today, or a New chat split it): a row of its own opens it.
  const showsCurrentRow = !q && currentChatId === null;
  const firstRow = pick ? "Current chat" : "Today's chat";

  function open(t: Thread | null) {
    if (tab === "chat" && t?.id === thread?.id) window.dispatchEvent(new CustomEvent("odie:tab-reselect", { detail: "chat" }));  // as the rail did: to the latest
    setThread(t);
    if (tab !== "chat") location.hash = "#chat";
  }
  function startNewChat() {
    if (tab !== "chat") location.hash = "#chat";
    newChat();
  }

  return (
    <div className="crisp-sidebar shrink-0 h-full" data-open={sidebar.open} inert={!sidebar.open}>
      <Switcher open={switcherOpen} onClose={() => setSwitcherOpen(false)} />
      <aside aria-label="Sidebar" className="w-[300px] h-full flex flex-col safe-top">
        <div className="flex items-center gap-2 px-4 pt-2.5 pb-3">
          <button type="button" onClick={() => setSwitcherOpen(true)} aria-haspopup="dialog" aria-label={`Switch personality. Talking to ${picked.name}`}
            className="flex-1 min-w-0 flex items-center gap-2 rounded-full -ml-1 pl-1 pr-2 py-1 text-left side-hoverable">
            <Avatar size={22} state={orb} who={picked} light={lightOf(pick)} alive />
            <span className="side-name truncate">{picked.name}</span>
          </button>
          <RoundButton icon="pencil" label="New chat" onClick={startNewChat} />
          <RoundButton icon="sidebar" label="Collapse sidebar" tip={`Collapse sidebar (${shortcut})`} onClick={() => sidebar.setOpen(false)} />
        </div>
        <div className="px-3 pb-3">
          <label className="crisp-search flex items-center gap-2 h-9 px-3 rounded-full">
            <span className="text-muted flex"><Icon name="search" size={16} /></span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" type="search" autoCorrect="off" aria-label="Search your chats"
              className="side-search-input flex-1 min-w-0 bg-transparent outline-none" />
          </label>
        </div>
        <div className="px-2">
          <SideRow href="#today" icon="bell" title="Today" line={pulseLine(needs)} open={railTabFor(tab) === "today"} />
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-2 pb-3">
          {showsCurrentRow && (
            <div className="mt-3">
              <SideRow icon="chat" mark title={firstRow} line="Where new messages go" open={tab === "chat" && thread === null}
                badge={pending} onClick={() => open(null)} />
            </div>
          )}
          {list === null && <RowSkeleton />}
          {list !== null && listed.length === 0 && <div className="px-3 py-4 text-ui text-muted">{q ? "Nothing matches." : "No earlier chats yet."}</div>}
          {groups.map((g) => (
            <div key={g.label} className="mt-3 skel-done">
              <div className="side-group px-3 pb-1">{g.label}</div>
              {g.items.map((t) => {
                const isCurrentChat = t.id === currentChatId;
                let line = `${t.messages} messages`;
                if (t.snippet) line = hideVoiceMarkup(t.snippet);
                return (
                  <SideRow key={t.id} icon={chatMark(t.title)} mark title={t.title} line={line} time={whenText(t, today)}
                    open={rowIsOpen(tab, thread?.id ?? null, t.id, currentChatId)} badge={isCurrentChat ? pending : 0}
                    onClick={() => open(rowOpens(t, currentChatId))} />
                );
              })}
            </div>
          ))}
        </div>
        <nav aria-label="Screens" className="flex items-center gap-1.5 px-3 py-3 border-t border-line">
          {footItems(caps).map((item) => {
            const on = railTabFor(tab) === item.tab;
            const newVersion = item.tab === "settings" && updateReady;  // a dot: Settings has an Update Odie button
            return (
              <Tooltip key={item.tab} label={item.label}>
                <a href={`#${item.tab}`} aria-label={item.label} aria-current={on ? "page" : undefined}
                  className={`side-foot relative w-9 h-9 rounded-full grid place-items-center ${on ? "is-on" : ""}`}>
                  <Icon name={item.icon} size={16} />
                  {newVersion && <span aria-label="Update ready" className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-gold ring-2 ring-gold-tint" />}
                </a>
              </Tooltip>
            );
          })}
        </nav>
      </aside>
    </div>
  );
}

/** A 32px round button on the sidebar's top row, with its words as the tooltip and for screen readers. */
function RoundButton({ icon, label, tip, onClick }: { icon: IconName; label: string; tip?: string; onClick: () => void }) {
  return (
    <Tooltip label={tip ?? label}>
      <button type="button" onClick={onClick} aria-label={label} className="side-round w-8 h-8 rounded-full grid place-items-center shrink-0">
        <Icon name={icon} size={16} />
      </button>
    </Tooltip>
  );
}

/** One row: a 40px tile with the icon, the title on one line, a muted line under it, the time at the right. The open
 *  one is a card (surface with the ring). A link (Pulse) or a button (a chat). A chat's row (`mark`) shows its mark
 *  (marks.ts) larger, on the grey well. */
function SideRow({ href, onClick, icon, mark = false, title, line, time, open, badge = 0 }: {
  href?: string; onClick?: () => void; icon: IconName; mark?: boolean; title: string; line: string; time?: string; open: boolean; badge?: number;
}) {
  let tileLook = "side-tile relative w-10 h-10 shrink-0 grid place-items-center";
  let iconSize: 16 | 20 = 16;
  if (mark) {
    tileLook += " chat-mark";
    iconSize = 20;
  }
  const body = (
    <>
      <span className={tileLook}>
        <Icon name={icon} size={iconSize} />
        {badge > 0 && <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-ember text-on-ember text-tiny font-bold grid place-items-center">{badge}</span>}
      </span>
      <span className="flex-1 min-w-0">
        <span className="flex items-baseline gap-2">
          <span className="side-title flex-1 min-w-0 block truncate">{title}</span>
          {time && <span className="side-time shrink-0 tabular-nums">{time}</span>}
        </span>
        {line && <span className="side-line block truncate">{line}</span>}
      </span>
    </>
  );
  const look = `side-row w-full flex items-center gap-3 px-2.5 py-2 text-left ${open ? "is-open" : ""}`;
  if (href) return <a href={href} aria-current={open ? "page" : undefined} className={look}>{body}</a>;
  return <button type="button" onClick={onClick} aria-current={open ? "true" : undefined} className={look}>{body}</button>;
}

/** How many Pulse cards need him, for the Pulse row: read on mount, after each reply (`reload`), on a switch of
 *  personality and whenever the screen changes (coming back from Pulse after acting on a card). */
function usePulseCount(reload: number): number | null {
  const [needs, setNeeds] = useState<number | null>(null);
  const pick = usePick();
  useEffect(() => {
    const load = () => { getJSON<{ items: unknown[] }>("/api/needs_you").then((g) => setNeeds(g.items.length)).catch(() => {}); };
    load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, [reload, pick]);
  return needs;
}
