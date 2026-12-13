// Which chat is open and when the threads list reloads: one owner for the whole app, so the chat screen and the wide
// Crisp sidebar (which lives beside every screen, not inside Chat) read and change the same thing.
//
//   thread       the thread on screen in Chat; null = today's chat (or a personality's current chat)
//   pickThread   that current chat's own thread id, as its history said (the list's top row is that thread)
//   reload       a number that goes up after each reply, new chat and switch of personality: lists load again
//   sidebar      the wide-screen sidebar's open state, remembered on this device (threadsSidebar.ts)
//   newChat      starts a new chat. Chat does the work (it holds the draft and the history), so it hands its own
//                function in with useNewChatHandler; the sidebar's New chat button calls it from here.
//
// App's Main owns the provider. Phones and tablets use the same state through Chat's header and Threads sheet.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Thread } from "./threads";
import { useThreadsSidebar } from "./threadsSidebar";

type ThreadsState = {
  thread: Thread | null;
  setThread: (t: Thread | null) => void;
  pickThread: string | null;
  setPickThread: (id: string | null) => void;
  reload: number;
  reloadList: () => void;
  sidebar: { open: boolean; setOpen: (open: boolean) => void };
  newChat: () => void;
  handOverNewChat: (start: () => void) => void;
};

const ThreadsContext = createContext<ThreadsState | null>(null);

/** Holds the state above for everything inside it. `shortcutOn`: Cmd+\ / Ctrl+\ toggles the sidebar while true. */
export function ThreadsProvider({ shortcutOn, children }: { shortcutOn: boolean; children: ReactNode }) {
  const [thread, setThread] = useState<Thread | null>(null);
  const [pickThread, setPickThread] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const reloadList = useCallback(() => setReload((n) => n + 1), []);
  const sidebar = useThreadsSidebar(shortcutOn);
  const newChatHandler = useRef<() => void>(() => {});
  const newChat = useCallback(() => newChatHandler.current(), []);
  const handOverNewChat = useCallback((start: () => void) => { newChatHandler.current = start; }, []);
  const value = useMemo(
    () => ({ thread, setThread, pickThread, setPickThread, reload, reloadList, sidebar, newChat, handOverNewChat }),
    [thread, pickThread, reload, reloadList, sidebar, newChat, handOverNewChat],
  );
  return <ThreadsContext.Provider value={value}>{children}</ThreadsContext.Provider>;
}

/** The shared threads state. Only App draws Chat and the sidebar, always inside the provider. */
export function useThreads(): ThreadsState {
  const shared = useContext(ThreadsContext);
  if (!shared) throw new Error("useThreads needs a ThreadsProvider (App's Main draws one)");
  return shared;
}

/** Chat hands in its newest "start a new chat" after every render, so the sidebar's button always runs the current one. */
export function useNewChatHandler(start: () => void): void {
  const { handOverNewChat } = useThreads();
  useEffect(() => { handOverNewChat(start); });
}
