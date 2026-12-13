// The "tile": a line icon in a soft-tinted circle that marks where a thing comes from (mail, money, calendar…). Every
// colour now draws in the one calm tone (styles.css); the names stay so callers still say what the thing is.
import { Icon, type IconName } from "./Icon";

// "warn" is the one that looks different: a warning keeps a warm tint. The rest all draw in the calm brand tone.
export type TileColor = "blue" | "orange" | "violet" | "yellow" | "green" | "pink" | "ink" | "warn";

export function Tile({ icon, color, small = false }: { icon: IconName; color: TileColor; small?: boolean }) {
  return <span className={`tile tile-${color} ${small ? "tile-sm" : ""}`}><Icon name={icon} size={small ? 16 : 20} /></span>;
}

const TOOL: Record<string, { icon: IconName; color: TileColor }> = {
  gmail_search: { icon: "mail", color: "blue" }, gmail_read: { icon: "mail", color: "blue" }, gmail_read_thread: { icon: "mail", color: "blue" },
  gmail_label: { icon: "mail", color: "blue" }, gmail_create_draft: { icon: "mail", color: "blue" }, gmail_send_draft: { icon: "send", color: "blue" },
  gmail_trash: { icon: "trash", color: "ink" }, search_notes: { icon: "note", color: "violet" }, search_everything: { icon: "note", color: "violet" }, read_note: { icon: "note", color: "violet" },
  task_add: { icon: "bell", color: "yellow" }, task_update: { icon: "bell", color: "yellow" }, task_list: { icon: "bell", color: "yellow" },
  now: { icon: "clock", color: "ink" }, calendar_list_events: { icon: "cal", color: "orange" }, calendar_find_free: { icon: "cal", color: "orange" },
  calendar_create_event: { icon: "cal", color: "orange" }, calendar_respond: { icon: "cal", color: "orange" }, life_admin: { icon: "rupee", color: "green" },
  fetch_memory: { icon: "brain", color: "pink" }, recall: { icon: "brain", color: "pink" }, update_memory: { icon: "brain", color: "pink" },
  run_shell: { icon: "terminal", color: "ink" }, web_search: { icon: "globe", color: "blue" }, web_fetch: { icon: "globe", color: "blue" },
  market_history: { icon: "chart", color: "violet" },
};

export function toolTile(tool: string): { icon: IconName; color: TileColor } {
  return TOOL[tool] ?? { icon: "spark", color: "violet" };
}
