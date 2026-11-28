"use client";

import { useCallback, useEffect, useState } from "react";
import { bffOrNull, errorText } from "@/lib/client/bff";
import type { GeneratedImage as Image } from "@/lib/types";
import { ImageViewer, isPlainClick } from "@/components/overlays/ImageViewer";

/** Signed links last an hour; signing again a little sooner keeps the full-size link working in a thread left open. */
const RESIGN_MS = 50 * 60_000;
/** A deleted file can't come back by signing again, so this problem offers no retry. */
const GONE = "This image is no longer in the room's files.";

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/**
 * The images a run (or one of its steps) made, side by side. Clicking one opens the viewer, which steps through them
 * all, so each picture reports its signed link here as it gets one.
 */
export function GeneratedImages({ roomId, images }: { roomId: string; images: Image[] }) {
  const [links, setLinks] = useState<Record<string, string>>({});
  const [viewing, setViewing] = useState<number | null>(null);
  const onSigned = useCallback((path: string, url: string) => setLinks((l) => ({ ...l, [path]: url })), []);
  return (
    <div className="flex flex-wrap gap-3">
      {images.map((image, i) => <GeneratedImage key={image.path} roomId={roomId} image={image} onSigned={onSigned} onOpen={() => setViewing(i)} />)}
      {viewing !== null && (
        <ImageViewer
          images={images.map((image) => ({ url: links[image.path], name: fileName(image.path) }))}
          start={viewing}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}

/**
 * An image a run made, from the room's files. Its box has the image's shape before a byte arrives, so nothing below
 * it moves when it loads, and the picture fades in once it has decoded.
 */
function GeneratedImage({ roomId, image, onSigned, onOpen }: {
  roomId: string; image: Image; onSigned: (path: string, url: string) => void; onOpen: () => void;
}) {
  // The picture keeps its first URL, so signing the link again doesn't download it again.
  const [src, setSrc] = useState<string>();
  const [href, setHref] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    let signed = false;
    const sign = () =>
      bffOrNull<{ url: string }>(`/bff/api/rooms/${roomId}/files/download?path=${encodeURIComponent(image.path)}&inline=1`)
        .then((r) => {
          if (!current) return;
          if (!r) return setProblem(GONE);
          signed = true;
          setHref(r.url);
          onSigned(image.path, r.url);
          setSrc((first) => first ?? r.url);
        })
        // A later signing that fails for a moment leaves the picture up; the link keeps working until its hour is out.
        .catch((e) => current && !signed && setProblem(errorText(e)));
    sign();
    const timer = setInterval(sign, RESIGN_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [roomId, image.path, onSigned, attempt]);

  const box = "relative block w-full max-w-[360px] overflow-hidden rounded-xl border border-line bg-surface-2";
  const style = { aspectRatio: image.aspect.replace(":", "/") };

  // The link may have expired, so trying again signs a new one rather than reloading the old.
  const retry = () => {
    setProblem(undefined);
    setSrc(undefined);
    setLoaded(false);
    setAttempt((n) => n + 1);
  };

  if (problem || !src) {
    return (
      <div style={style} className={`${box} grid place-items-center p-4`}>
        {problem && (
          <div className="flex flex-col items-center gap-2 text-center text-[13px] text-text-3">
            <p>{problem}</p>
            {problem !== GONE && <button onClick={retry} className="rounded-md px-2 py-1 text-text-2 transition-[background-color,color,scale] hover:bg-surface-3 hover:text-text active:scale-95">Retry</button>}
          </div>
        )}
      </div>
    );
  }
  return (
    <a
      href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${fileName(image.path)}`} style={style}
      onClick={(e) => { if (isPlainClick(e)) { e.preventDefault(); onOpen(); } }}
      className={`${box} transition-[border-color,scale] hover:border-line-strong active:scale-[0.99]`}
    >
      <img
        src={src} alt={fileName(image.path)} onLoad={() => setLoaded(true)} onError={() => setProblem("This image couldn't load.")}
        className={`size-full object-cover transition-opacity duration-300 ease-out motion-reduce:transition-none ${loaded ? "opacity-100" : "opacity-0"}`}
      />
    </a>
  );
}
