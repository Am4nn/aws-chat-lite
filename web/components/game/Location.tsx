"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import type { Action, ActionResult, CasePublic, LocationId, PlayView, ResidentId } from "@/lib/game-types";
import { useEscape } from "@/lib/client/useEscape";

/** Tab and Shift+Tab cycle through the dialog's own controls, so keyboard focus can't wander behind it. */
function holdTab(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab") return;
  const controls = [...e.currentTarget.querySelectorAll<HTMLElement>("button, [href], input, [tabindex]:not([tabindex='-1'])")];
  const at = controls.indexOf(document.activeElement as HTMLElement);
  e.preventDefault();
  controls[(at + (e.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
}

/** One place on the street: who's there to talk to, and what's lying about to examine. */
export function Location({ kase, view, place, act, onTalk }: {
  kase: CasePublic; view: PlayView; place: LocationId; act: (a: Action) => Promise<ActionResult | null>; onTalk: (who: ResidentId) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const name = kase.locations.find((l) => l.id === place)?.name;
  const people = kase.residents.filter((r) => r.location === place);
  const things = kase.clues.filter((c) => c.foundAt === place);
  const opener = useRef<HTMLElement | null>(null);
  const opened = view.found.find((c) => c.id === open);

  const close = () => {
    setOpen(null);
    opener.current?.focus();
  };
  useEscape(!!opened, close);

  // A pending examination refuses clicks here rather than through `disabled`, which would throw keyboard focus off the tag.
  const examine = async (id: string, from: HTMLElement) => {
    if (busy) return;
    opener.current = from;
    if (view.found.some((c) => c.id === id)) return setOpen(id);
    setBusy(id);
    const r = await act({ kind: "examine", clue: id });
    setBusy(null);
    if (r) setOpen(id);
  };

  return (
    <div className="hc-place">
      <div className="hc-place-frame">
        <img src={`/game-art/loc-${place}.webp`} alt={`${name} at night`} className="hc-place-art" width={1600} height={900} />
        <h1 className="hc-place-name">{name}</h1>
      </div>
      <div className="hc-place-things">
        {people.map((r) => (
          <button key={r.id} type="button" className="hc-resident" onClick={() => onTalk(r.id)} aria-label={`Talk to ${r.name}`}>
            <img src={`/game-art/portrait-${r.id}.webp`} alt="" width={160} height={200} />
            <span className="hc-resident-name">{r.name}</span>
            <span className="hc-resident-verb">Talk</span>
          </button>
        ))}
        {things.map((c) => {
          const bagged = view.found.some((f) => f.id === c.id);
          return (
            <button key={c.id} type="button" className={bagged ? "hc-thing is-bagged" : "hc-thing"} onClick={(e) => void examine(c.id, e.currentTarget)} aria-busy={busy === c.id || undefined} aria-disabled={(busy !== null && busy !== c.id) || undefined}>
              <span className="hc-thing-title">{c.title}</span>
              <span className="hc-thing-cost">{bagged ? "Bagged" : busy === c.id ? "Examining…" : "Examine · 5 min"}</span>
            </button>
          );
        })}
      </div>

      {opened && (
        <div className="hc-scrim" onClick={close}>
          <div role="dialog" aria-modal="true" aria-label={opened.title} className="hc-tag-card" onClick={(e) => e.stopPropagation()} onKeyDown={holdTab}>
            <p className="hc-tag-strip">Evidence</p>
            <h2>{opened.title}</h2>
            <p className="hc-tag-where">{name}</p>
            <p className="hc-tag-body">{opened.body}</p>
            <button type="button" className="hc-small-stamp" onClick={close} autoFocus>Bag it</button>
          </div>
        </div>
      )}
    </div>
  );
}
