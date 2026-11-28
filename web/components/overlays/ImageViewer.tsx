"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { useEscape } from "@/lib/client/useEscape";
import { dur } from "@/lib/motion";
import { useToast } from "./Toast";

/** `url` is missing while the image's link is still being signed. */
export type ViewerImage = { url?: string; name: string };

/** A plain click opens the viewer; a modified one (new tab, new window, save) keeps the link's own behaviour. */
export const isPlainClick = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

// Long enough for the browser to start the save; revoking the link at once cancels it in older Safari and Firefox.
const REVOKE_AFTER_MS = 10_000;

const CONTROL = "grid size-9 shrink-0 place-items-center rounded-[10px] text-text-2 transition-[background-color,color,scale] hover:bg-surface-3 hover:text-text active:scale-95 disabled:pointer-events-none disabled:opacity-40";

/**
 * One message's images over the whole page, each fitted to the screen. Escape, a click outside the picture or Close
 * shut it; the arrow keys step through the images. Focus stays inside while it's open and goes back to what opened it:
 * the dialog itself takes focus when the picture is clicked, so the keys keep working.
 * It renders into the body, because a fixed overlay inside an animated (transformed) row would be positioned by the row.
 * React events still bubble through the portal, so a tap inside stops here rather than toggling the row's toolbar.
 */
export function ImageViewer({ images, start, onClose }: { images: ViewerImage[]; start: number; onClose: () => void }) {
  const [at, setAt] = useState(start);
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const toast = useToast();
  const image = images[at];
  // Links are signed again while the viewer is open; swapping the shown picture's link would load it again.
  const [shown, setShown] = useState({ at, url: image.url });
  if (shown.at !== at || (!shown.url && image.url)) setShown({ at, url: image.url });
  const many = images.length > 1;
  const step = (by: number) => setAt((i) => (i + by + images.length) % images.length);
  useEscape(true, onClose);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    close.current?.focus();
    return () => opener?.focus();
  }, []);

  function onKeyDown(e: KeyboardEvent) {
    if (many && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return step(e.key === "ArrowLeft" ? -1 : 1);
    if (e.key !== "Tab") return;
    const buttons = [...dialog.current!.querySelectorAll<HTMLElement>("button:not(:disabled)")];
    const edge = e.shiftKey ? buttons[0] : buttons.at(-1);
    if (document.activeElement === edge || document.activeElement === dialog.current) {
      e.preventDefault();
      (e.shiftKey ? buttons.at(-1) : buttons[0])?.focus();
    }
  }

  // A cross-origin link's `download` name is ignored, so the picture is fetched (the bucket allows this site's reads)
  // and saved from a local copy under its own name. The preview loaded the same link without CORS, and a cached copy
  // of that answer has no CORS headers, so this read skips the cache.
  async function download() {
    try {
      const res = await fetch(image.url!, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(await res.blob()), download: image.name });
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), REVOKE_AFTER_MS);
    } catch {
      toast("Couldn't download that image.", "error");
    }
  }

  return createPortal(
    <motion.div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={image.name}
      tabIndex={-1}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: dur.fast }}
      onKeyDown={onKeyDown}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => { if (!(e.target as Element).closest("img, button")) onClose(); }}
      className="fixed inset-0 z-50 flex flex-col bg-[rgba(4,6,7,.92)] outline-none"
    >
      <div className="flex items-center gap-1 p-2 pl-4">
        <span className="min-w-0 flex-1 truncate text-[13px] text-text-2">{image.name}</span>
        {many && <span className="px-2 font-mono text-[12px] text-text-3">{at + 1} / {images.length}</span>}
        <button onClick={download} disabled={!image.url} aria-label="Download" title="Download" className={CONTROL}>
          <Download aria-hidden="true" size={17} />
        </button>
        <button ref={close} onClick={onClose} aria-label="Close" title="Close" className={CONTROL}>
          <X aria-hidden="true" size={18} />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-3 pb-3 sm:px-16 sm:pb-8">
        {shown.url && <img key={at} src={shown.url} alt={image.name} className="max-h-full max-w-full rounded-lg object-contain" />}
        {many && (
          <>
            <button onClick={() => step(-1)} aria-label="Previous image" title="Previous" className={`${CONTROL} absolute left-2 bg-surface-2/80 sm:left-4`}>
              <ChevronLeft aria-hidden="true" size={20} />
            </button>
            <button onClick={() => step(1)} aria-label="Next image" title="Next" className={`${CONTROL} absolute right-2 bg-surface-2/80 sm:right-4`}>
              <ChevronRight aria-hidden="true" size={20} />
            </button>
          </>
        )}
      </div>
    </motion.div>,
    document.body,
  );
}
