import { useEffect, useState, type RefObject } from "react";

/** Below this width (the same breakpoint as the stylesheet's) the composition gives way to a scrolling column at full size. */
const FLOW_BELOW = 900;

/** The scale that fits a `width` x `height` composition inside `frame`. */
export function useFitScale(frame: RefObject<HTMLElement | null>, width: number, height: number) {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = frame.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const fit = () => setScale(el.clientWidth < FLOW_BELOW ? 1 : Math.min(el.clientWidth / width, el.clientHeight / height));
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [frame, width, height]);
  return scale;
}
