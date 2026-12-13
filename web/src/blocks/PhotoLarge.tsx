// One photo opened large over the whole window, from a photo strip (Photos.tsx) or the collage in details
// (Collage.tsx), as hermes-genui's PhotoOverlay: a tap anywhere or Escape closes it, and it holds a layer (overlays.ts)
// while it is up, so Escape closes the photo before the details it was opened from.
import { useEffect } from "react";
import { ToBody } from "../components/ToBody";
import { isTopLayer, popLayer, pushLayer } from "./overlays";
import type { Photo } from "./parse";

export function PhotoLarge({ photo, onClose }: { photo: Photo; onClose: () => void }) {
  useEffect(() => {
    const layer = pushLayer();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !isTopLayer(layer)) return;
      e.stopImmediatePropagation();  // one keypress steps down exactly one layer, never two
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      popLayer(layer);
    };
  }, [onClose]);
  // A press here must not reach the details' "press outside closes" listener first: the overlay is a layer over them.
  return (
    <ToBody>
      <div role="dialog" aria-label={photo.caption ?? "Photo"} onClick={onClose}
        className="photo-large fixed inset-0 z-[70] flex flex-col items-center justify-center gap-3 p-6 bg-black/85 cursor-zoom-out safe-top safe-bottom">
        <img src={photo.url} alt={photo.caption ?? ""} referrerPolicy="no-referrer" className="max-w-full max-h-[calc(100%-56px)] object-contain rounded-control" />
        {(photo.caption || photo.source) && (
          <div className="max-w-[720px] text-center text-ui text-white/90">
            {photo.caption}
            {photo.source && <span className="text-white/60"> · {photo.source}</span>}
          </div>
        )}
      </div>
    </ToBody>
  );
}
