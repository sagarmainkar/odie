import { useState } from "react";
import { copyText } from "../copy";
import { Icon } from "./Icon";
import { Tooltip } from "./Tooltip";

/** A small round button that copies `text`: a tick when it worked, a cross when the browser refused. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState<"" | "copied" | "failed">("");
  async function copy() {
    setDone((await copyText(text)) ? "copied" : "failed");
    setTimeout(() => setDone(""), 1500);
  }
  return (
    <Tooltip label={done === "failed" ? "Couldn't copy: select the text instead" : label}>
      <button type="button" aria-label={done === "failed" ? "Couldn't copy" : label}
        className="hit w-7 h-7 rounded-full flex items-center justify-center text-muted active:text-ink" onClick={() => void copy()}>
        {done === "copied" ? <span className="text-moss-text"><Icon name="check" size={16} /></span>
          : done === "failed" ? <span className="text-ember-text"><Icon name="x" size={16} /></span>
          : <Icon name="copy" size={16} />}
      </button>
    </Tooltip>
  );
}
