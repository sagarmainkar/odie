import { usePickedPersona } from "../persona";
import { Icon } from "./Icon";
import { useStyle } from "../theme";

/** Today's way into Chat: a floating bar on the chat composer's soft surface, like a message field. It never listens
 *  itself (a tap opens Chat), so its mic is a quiet icon; the screen's face is the one at the top right. On a desktop it
 *  centres under Today's column, beside the 84px rail (half of it: 42px), and is a little wider. The page's colour
 *  under it, blurred, keeps the words readable as cards scroll beneath. */
export function AskBar({ pending }: { pending: number }) {
  const { name } = usePickedPersona();  // "Ask Mira anything" on Mira's Pulse
  const crisp = useStyle() === "crisp";
  if (crisp) {
    // Crisp: the chat's own composer, a pill field (plus and mic inside) beside a round send button, on a band of the
    // page's colour so cards scrolling under it stay out of the way.
    return (
      <a href="#chat" className="press fixed left-1/2 lg:left-[calc(50%+42px)] -translate-x-1/2 bottom-0 w-full max-w-[480px] lg:max-w-[588px] z-20 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),14px)] flex items-center gap-2 bg-[linear-gradient(to_bottom,transparent,var(--t-ground)_30%)]">
        <span className="crisp-field flex-1 min-w-0 h-11 px-3.5 flex items-center gap-2.5 text-body text-muted">
          <Icon name="plus" size={16} />
          <span className="flex-1 min-w-0 truncate">Ask {name} anything</span>
          {pending > 0 && <span className="chip chip-warn">{pending} waiting</span>}
          <Icon name="mic" size={16} />
        </span>
        <span className="crisp-send" aria-hidden="true"><Icon name="up" size={20} /></span>
      </a>
    );
  }
  return (
    <a href="#chat" className="surface bg-overlay backdrop-blur-xl fixed left-1/2 lg:left-[calc(50%+42px)] -translate-x-1/2 bottom-[max(env(safe-area-inset-bottom),14px)] w-[calc(100%-28px)] max-w-[452px] lg:max-w-[560px] z-20 h-[58px] rounded-full pl-5 pr-2 flex items-center gap-3 text-body text-muted active:scale-[.98] transition-transform">
      <span className="flex-1 min-w-0 truncate">Ask {name} anything</span>
      {pending > 0 && <span className="chip chip-warn">{pending} waiting</span>}
      <span className="w-11 h-11 rounded-full grid place-items-center text-muted" aria-hidden="true"><Icon name="mic" size={20} /></span>
    </a>
  );
}
