"use client";

import { useState } from "react";
import type { Action, ActionResult, CasePublic, PlayView, ResidentId } from "@/lib/game-types";

const MIN_GROUNDS = 2;
const MAX_GROUNDS = 3;

const VERDICT = {
  wrong: (name: string) => `${name} didn't do it. Two hours lost, and they won't help you now.`,
  unproven: (name: string) => `Not enough proof to hold ${name}. One hour lost.`,
};

/** The charge sheet: one suspect and two or three deductions from the notebook as grounds. */
export function Accuse({ kase, view, act }: { kase: CasePublic; view: PlayView; act: (a: Action) => Promise<ActionResult | null> }) {
  const [who, setWho] = useState<ResidentId | null>(null);
  const [grounds, setGrounds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [verdict, setVerdict] = useState<string | null>(null);
  const suspect = kase.residents.find((r) => r.id === who);
  const ready = !!suspect && grounds.length >= MIN_GROUNDS && !busy;

  const toggle = (id: string) => setGrounds((g) => (g.includes(id) ? g.filter((x) => x !== id) : [...g, id]));

  const charge = async () => {
    if (!suspect) return;
    setBusy(true);
    setVerdict(null);
    const r = await act({ kind: "accuse", who: suspect.id, deductions: grounds });
    setBusy(false);
    const result = r?.view.accusations.at(-1)?.result;
    if (result === "wrong" || result === "unproven") {
      setVerdict([VERDICT[result](suspect.name), r?.effect.note].filter(Boolean).join(" "));
      setWho(null);
      setGrounds([]);
    }
  };

  return (
    <div className="hc-accuse">
      <form className="hc-charge" onSubmit={(e) => { e.preventDefault(); void charge(); }}>
        <p className="hc-form-head">Hollow Creek Constabulary</p>
        <h1 className="hc-charge-title">Charge sheet</h1>

        <fieldset>
          <legend className="hc-form-label">The accused</legend>
          <div className="hc-suspects">
            {kase.residents.map((r) => (
              <label key={r.id} className="hc-suspect">
                <input type="radio" name="accused" className="sr-only" checked={who === r.id} onChange={() => setWho(r.id)} />
                <img src={`/game-art/portrait-${r.id}.webp`} alt="" width={160} height={200} />
                <span>{r.name}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="hc-form-label">Grounds, from your notebook ({MIN_GROUNDS} or {MAX_GROUNDS})</legend>
          {view.deductions.length === 0 && <p className="hc-pencil">Your notebook has no deductions yet. Link evidence on the desk first.</p>}
          <ul className="hc-grounds">
            {view.deductions.map((d) => (
              <li key={d.id}>
                <label className="hc-ground">
                  <input
                    type="checkbox" className="sr-only" checked={grounds.includes(d.id)} onChange={() => toggle(d.id)}
                    disabled={!grounds.includes(d.id) && grounds.length >= MAX_GROUNDS}
                  />
                  <span aria-hidden className="hc-box" />
                  <span>{d.text}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>

        {verdict && <p role="status" className="hc-verdict">{verdict}</p>}
        {view.accusations.length > 0 && (
          <p className="hc-pencil">
            Charged before: {view.accusations.map((a) => kase.residents.find((r) => r.id === a.who)?.name).join(", ")}
          </p>
        )}

        <div className="hc-charge-foot">
          <p className="hc-pencil">A wrong charge costs two hours, and the accused stops helping you.</p>
          <button type="submit" className="hc-stamp-button" disabled={!ready}>{suspect ? `Charge ${suspect.name}` : "Charge"}</button>
        </div>
      </form>
    </div>
  );
}
