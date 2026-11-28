import { useEffect, useRef } from "react";

/** The open layers, oldest first; only the newest answers Escape. */
const layers: object[] = [];

/**
 * While `active`, Escape calls `onEscape` and is marked handled, so the room shell's own Escape (which closes the phone
 * drawer or panel) leaves it alone. The capture phase runs this before every bubbling listener, whichever was added
 * first. When several layers are open (a dictation, then the image viewer over it), the one opened last closes first.
 */
export function useEscape(active: boolean, onEscape: () => void) {
  const latest = useRef(onEscape);
  useEffect(() => { latest.current = onEscape; });
  useEffect(() => {
    if (!active) return;
    const layer = {};
    layers.push(layer);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || layers.at(-1) !== layer) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [active]);
}
