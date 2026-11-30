"use client";

import { useState } from "react";
import type { Action, ActionResult, CasePublic, LocationId, PlayView, ResidentId } from "@/lib/game-types";
import { useEscape } from "@/lib/client/useEscape";

/** One place on the street: who's there to talk to, and what's lying about to examine. */
export function Location({ kase, view, place, act, onTalk }: {
  kase: CasePublic; view: PlayView; place: LocationId; act: (a: Action) => Promise<ActionResult | null>; onTalk: (who: ResidentId) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const name = kase.locations.find((l) => l.id === place)?.name;
  const people = kase.residents.filter((r) => r.location === place);
  const things = kase.clues.filter((c) => c.foundAt === place);
  const opened = view.found.find((c) => c.id === open);
  useEscape(!!opened, () => setOpen(null));

  const examine = async (id: string) => {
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
            <button key={c.id} type="button" className={bagged ? "hc-thing is-bagged" : "hc-thing"} onClick={() => void examine(c.id)} disabled={busy !== null}>
              <span className="hc-thing-title">{c.title}</span>
              <span className="hc-thing-cost">{bagged ? "Bagged" : busy === c.id ? "Examining…" : "Examine · 5 min"}</span>
            </button>
          );
        })}
      </div>

      {opened && (
        <div className="hc-scrim" onClick={() => setOpen(null)}>
          <div role="dialog" aria-label={opened.title} className="hc-tag-card" onClick={(e) => e.stopPropagation()}>
            <p className="hc-tag-strip">Evidence</p>
            <h2>{opened.title}</h2>
            <p className="hc-tag-where">{name}</p>
            <p className="hc-tag-body">{opened.body}</p>
            <button type="button" className="hc-small-stamp" onClick={() => setOpen(null)} autoFocus>Bag it</button>
          </div>
        </div>
      )}
    </div>
  );
}
