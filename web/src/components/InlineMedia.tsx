import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { size } from "../files";
import { clock, filled, mediaUrl, type Media } from "../media";
import { markPlaying, markStopped } from "../playing";
import { Icon } from "./Icon";
import { IconButton } from "./IconButton";
import { ShareFile } from "./ShareButton";
import { ToBody } from "./ToBody";
import { useFullView } from "./useFullView";
import { useNear } from "./useNear";
import { ViewerFrame } from "./ViewerFrame";
import { PlayPause, usePlayer } from "./VoiceMemo";

/** A picture a tool made (png, jpg, webp, gif, svg): shown under the reply, a tap shows it large. An SVG goes through
 * an img tag, so nothing inside it can run. */
export function PictureCard({ m }: { m: Media }) {
  const [open, setOpen] = useState(false);
  const name = m.filename || m.title;
  return (
    <figure className="my-1 surface rounded-tile p-2 max-w-[460px]" data-media="picture">
      <button type="button" onClick={() => setOpen(true)} aria-label={`Show ${name} larger`} className="block text-left">
        <img src={mediaUrl(m)} alt={name} loading="lazy" className="block max-w-full max-h-[360px] object-contain rounded-control bg-well" />
      </button>
      <div className="flex items-center gap-2 pl-2 pr-1 pt-2 pb-1">
        <figcaption className="flex-1 min-w-0 text-small text-muted truncate">{name} · {size(m.size)}</figcaption>
        <ShareFile file={m} />
      </div>
      <ToBody>
        <AnimatePresence>
          {open && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)}
              className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-4 safe-top safe-bottom" role="dialog" aria-label="Picture">
              <motion.img initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} src={mediaUrl(m)} alt={name} className="max-w-full max-h-[82vh] object-contain rounded-card bg-white" />
              <div className="mt-3 text-center text-ui text-white/85">{name}</div>
            </motion.div>
          )}
        </AnimatePresence>
      </ToBody>
    </figure>
  );
}

/** A video a tool made (mp4, webm, mov): its first picture in the chat; a tap plays it over the whole screen. */
export function VideoCard({ m }: { m: Media }) {
  const name = m.filename || m.title;
  const full = useFullView();
  const [seconds, setSeconds] = useState(0);
  const about = ["Video", seconds ? clock(seconds) : "", size(m.size)].filter(Boolean).join(" · ");
  return (
    <div ref={full.card} data-media="video" className="my-1 surface rounded-tile w-full max-w-[460px] overflow-hidden">
      <button type="button" onClick={full.show} aria-label={`Play ${name}`} className="relative block w-full active:opacity-80">
        {/* "#t=0.1": an iPhone shows no picture until it's told a moment to show */}
        <video src={`${mediaUrl(m)}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true"
          onLoadedMetadata={(e) => { if (Number.isFinite(e.currentTarget.duration)) setSeconds(e.currentTarget.duration); }}
          className="block w-full min-h-[160px] max-h-[360px] bg-black pointer-events-none" />
        <span className="absolute inset-0 grid place-items-center">
          <span className="w-14 h-14 rounded-full bg-black/55 text-white grid place-items-center"><Icon name="play" size={20} filled /></span>
        </span>
      </button>
      <div className="flex items-center gap-1 pl-3.5 pr-2 py-2 border-t border-line">
        <span className="flex-1 min-w-0">
          <b className="block text-ui font-semibold leading-5 truncate">{name}</b>
          <span className="block text-small text-muted">{about}</span>
        </span>
        <ShareFile file={m} />
        <IconButton icon="enlarge" label="Full screen" size={16} onClick={full.show} />
      </div>
      {full.open && (
        <ViewerFrame m={m} dark view={full.view} lifted={full.lifted} onClose={full.close}>
          <PlayingVideo m={m} />
        </ViewerFrame>
      )}
    </div>
  );
}

/** The video in the full view: it plays at once, with the browser's own controls. Any other sound in the app pauses. */
function PlayingVideo({ m }: { m: Media }) {
  useEffect(() => () => markStopped(m.id), [m.id]);
  function started() {
    window.dispatchEvent(new CustomEvent("odie:play", { detail: m.id }));
    markPlaying(m.id);
  }
  return (
    <div className="flex-1 min-h-0 grid place-items-center">
      <video src={mediaUrl(m)} controls autoPlay playsInline onPlay={started} onPause={() => markStopped(m.id)}
        className="block max-w-full max-h-full w-full h-full object-contain bg-black" aria-label={m.filename || m.title} />
    </div>
  );
}

type SoundShape = { duration: number; peaks: number[] };
const EVEN_BARS = Array<number>(40).fill(0.4);  // until the real ones arrive, or when a sound has none

/** A sound's length and loudness bars from Odie (/api/media/<id>/shape), asked for when its card is near the screen. */
function useSoundShape(m: Media, near: boolean): SoundShape {
  const [shape, setShape] = useState<SoundShape>({ duration: m.duration ?? 0, peaks: m.peaks ?? [] });
  const known = shape.peaks.length > 0;
  useEffect(() => {
    if (!near || known) return;
    let wanted = true;
    fetch(`${mediaUrl(m)}/shape`)
      .then((r) => (r.ok ? r.json() : null))
      .then((got: SoundShape | null) => { if (wanted && got?.peaks?.length) setShape(got); })
      .catch(() => {});  // it still plays, with even bars
    return () => { wanted = false; };
  }, [m, near, known]);
  return shape;
}

/** A sound file a tool made (mp3, m4a, wav): play, its name, and its own waveform to move about in. */
export function AudioCard({ m }: { m: Media }) {
  const name = m.filename || m.title;
  const card = useRef<HTMLDivElement>(null);
  const near = useNear(card);
  const shape = useSoundShape(m, near);
  const player = usePlayer(m);
  const length = player.duration || shape.duration;
  const bars = shape.peaks.length ? shape.peaks : EVEN_BARS;
  const played = filled(bars, length ? player.time / length : 0);
  const started = player.playing || player.time > 0;
  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowRight") player.seek(player.time + 5);
    if (e.key === "ArrowLeft") player.seek(player.time - 5);
  }
  return (
    <div ref={card} data-media="audio" className="my-1 surface rounded-tile w-full max-w-[460px] flex items-center gap-3 pl-3 pr-3 py-2.5">
      <button type="button" onClick={player.toggle} aria-label={`${player.playing ? "Pause" : "Play"} ${name}`}
        className="w-10 h-10 rounded-full bg-[var(--t-solid)] text-[var(--t-on-solid)] grid place-items-center shrink-0"><PlayPause playing={player.playing} size={16} /></button>
      <div className="flex-1 min-w-0">
        <b className="block text-ui font-semibold leading-5 truncate">{name}</b>
        <div className="flex items-center gap-2.5">
          <div onClick={player.seekAt} onKeyDown={onKey} tabIndex={0} role="slider" aria-label={`Position in ${name}`}
            aria-valuemin={0} aria-valuemax={Math.round(length)} aria-valuenow={Math.round(player.time)} aria-valuetext={clock(player.time)}
            className="flex-1 min-w-0 flex items-center gap-[2px] h-9 cursor-pointer">
            {bars.map((v, i) => <span key={i} className={`flex-1 rounded-full ${played[i] ? "bg-ember" : "bg-dim/40"}`} style={{ height: `${Math.max(12, v * 85)}%` }} />)}
          </div>
          <span className="text-small text-muted tabular-nums shrink-0">{clock(started ? player.time : length)}</span>
        </div>
      </div>
      <ShareFile file={m} />
    </div>
  );
}
