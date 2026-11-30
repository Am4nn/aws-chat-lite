"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { Action, ActionResult, CasePublic, Clue, Link, PlayView } from "@/lib/game-types";
import { useEscape } from "@/lib/client/useEscape";
import { Evidence } from "./Evidence";
import { EvidenceTray } from "./EvidenceTray";
import { Notebook } from "./Notebook";
import { useFitScale } from "./useFitScale";

/** The desk is composed at this size and scaled to fit, so every object keeps its place and its size against the others. */
const BOARD = { width: 1440, height: 850 };

/**
 * Where bags lie, by kind: the nth phone, page, object or statement found always takes the nth spot of its kind, so the
 * desk doesn't reshuffle as evidence arrives. Pages are the largest things here, a phone narrow and tall.
 */
const SPOTS: Record<Clue["kind"], { x: number; y: number; r: number }[]> = {
  message: [{ x: 34, y: 34, r: -4 }],
  document: [{ x: 246, y: 22, r: 1.5 }, { x: 774, y: 34, r: -3 }],
  object: [{ x: 262, y: 346, r: -3 }, { x: 500, y: 330, r: 2.5 }, { x: 744, y: 300, r: -2 }],
  testimony: [{ x: 30, y: 446, r: 2 }, { x: 344, y: 506, r: -2.5 }],
};
const SPARE = { x: 600, y: 480, r: 4 };

const DRAG_START_PX = 6;

function placeBags(found: Clue[]) {
  const taken: Partial<Record<Clue["kind"], number>> = {};
  return found.map((clue) => {
    const n = taken[clue.kind] ?? 0;
    taken[clue.kind] = n + 1;
    return { clue, spot: SPOTS[clue.kind][n] ?? SPARE };
  });
}

type Drag = { id: string; el: HTMLElement; x: number; y: number; moved: boolean };

/**
 * Evidence bags under the lamp, the tray of everything there is to find, and the notebook. Linking is the player's move:
 * drag one bag onto another, or pick one up and then pick a second (touch and keyboard).
 */
export function Desk({ kase, view, act, onAccuse }: {
  kase: CasePublic; view: PlayView; act: (a: Action) => Promise<ActionResult | null>; onAccuse: () => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const scale = useFitScale(frame, BOARD.width, BOARD.height);
  const scaleNow = useRef(scale);
  useEffect(() => { scaleNow.current = scale; }, [scale]);
  const drag = useRef<Drag | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const [looking, setLooking] = useState<string | null>(null);
  const [writing, setWriting] = useState<Link | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEscape(held !== null, () => setHeld(null));

  const link = async (a: string, b: string) => {
    setHeld(null);
    setNote(null);
    const r = await act({ kind: "link", a, b });
    if (!r) return;
    setNote(r.effect.note ?? null);
    const made = r.effect.deduction;
    if (made && !view.deductions.some((d) => d.id === made.id)) setWriting(made);
  };

  const pick = (id: string) => {
    if (held === null) setHeld(id);
    else if (held === id) setHeld(null);
    else void link(held, id);
  };

  const startDrag = (e: ReactPointerEvent<HTMLElement>, id: string) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const d: Drag = { id, el: e.currentTarget, x: e.clientX, y: e.clientY, moved: false };
    drag.current = d;
    const move = (m: PointerEvent) => {
      const dx = m.clientX - d.x;
      const dy = m.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < DRAG_START_PX) return;
      d.moved = true;
      d.el.dataset.dragging = "";
      d.el.style.translate = `${dx / scaleNow.current}px ${dy / scaleNow.current}px`;
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      d.el.style.translate = "";
      delete d.el.dataset.dragging;
      // The click that follows a drag must not count as picking the bag up, so the drag is forgotten only after it.
      setTimeout(() => { if (drag.current === d) drag.current = null; });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end, { once: true });
  };

  const drop = (id: string) => {
    const d = drag.current;
    if (d?.moved && d.id !== id) void link(d.id, id);
  };

  const deductions = writing && !view.deductions.some((d) => d.id === writing.id) ? [...view.deductions, writing] : view.deductions;
  const reading = view.found.find((c) => c.id === (held ?? looking));
  const placeName = (id?: string) => kase.locations.find((l) => l.id === id)?.name;

  return (
    <div ref={frame} className="hc-desk">
      <div className="hc-board-fit" style={{ "--fit": scale } as CSSProperties}>
        <div className="hc-board">
          {placeBags(view.found).map(({ clue, spot }, i) => (
            <button
              key={clue.id} type="button" aria-label={clue.title} aria-pressed={held === clue.id}
              className={`hc-bag is-${clue.kind}`}
              style={{ "--x": `${spot.x}px`, "--y": `${spot.y}px`, "--r": `${spot.r}deg` } as CSSProperties}
              onPointerDown={(e) => startDrag(e, clue.id)}
              onPointerUp={() => drop(clue.id)}
              onClick={() => { if (!drag.current?.moved) pick(clue.id); }}
              onFocus={() => setLooking(clue.id)} onPointerEnter={() => setLooking(clue.id)}
            >
              <span className="hc-bag-body">
                <Evidence clue={clue} />
                <span aria-hidden className="hc-bag-film" />
              </span>
              <span aria-hidden className="hc-bag-tag"><small>No. {i + 1}</small>{clue.title}</span>
            </button>
          ))}

          <EvidenceTray kase={kase} view={view} />

          <article className="hc-card" aria-label="Constable's note">
            {reading ? (
              <>
                <h3>{reading.title}</h3>
                {reading.foundAt && <p className="hc-card-where">{placeName(reading.foundAt)}</p>}
                <p>{reading.body}</p>
              </>
            ) : (
              <p className="hc-card-hint">
                {view.found.length === 0 ? "Nothing bagged yet. Examine what you find around town." : "Hover or pick up a bag to read your note on it."}
              </p>
            )}
            {held && <p className="hc-card-held">Now pick a second bag to link it with.</p>}
          </article>

          <Notebook kase={kase} view={view} deductions={deductions} writing={writing?.id ?? null} note={note} onAccuse={onAccuse} />
        </div>
      </div>
    </div>
  );
}
