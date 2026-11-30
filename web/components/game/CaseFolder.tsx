"use client";

import { useState } from "react";
import type { CasePublic } from "@/lib/game-types";

const CLOSED = "Hollow Creek is closed until next month.";

/** Before a case starts: the folder on the constable's desk, and the rules of the evening. */
export function CaseFolder({ kase, open, onStart }: { kase: CasePublic; open: boolean; onStart: () => Promise<void> }) {
  const [starting, setStarting] = useState(false);
  const start = async () => {
    setStarting(true);
    await onStart();
    setStarting(false);
  };
  return (
    <div className="hc-folder-desk">
      <article className="hc-folder">
        <p className="hc-form-head">Hollow Creek Constabulary</p>
        <h1 className="hc-folder-title">{kase.title}</h1>
        <p className="hc-folder-intro">{kase.intro}</p>
        <ul className="hc-folder-rules">
          <li>The evening runs from 18:00 to midnight on the town clock.</li>
          <li>A question costs ten minutes. Examining something, or a link that doesn&apos;t add up, costs five.</li>
          <li>Link evidence on your desk, then charge the culprit with your deductions.</li>
        </ul>
        {open ? (
          <button type="button" className="hc-stamp-button" onClick={start} disabled={starting}>Take the case</button>
        ) : (
          <p className="hc-verdict">{CLOSED}</p>
        )}
      </article>
    </div>
  );
}
