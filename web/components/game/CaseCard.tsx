"use client";

import { useRef, useState } from "react";
import { Download, RotateCcw } from "lucide-react";
import type { CasePublic, PlayView } from "@/lib/game-types";
import { saveCardImage, type CardStats } from "./cardImage";
import { clockText, eveningUsed } from "./clock";

/** The end of a case: the record of how it went, and the truth of what happened that night. */
export function CaseCard({ kase, view, onNewCase }: { kase: CasePublic; view: PlayView; onNewCase: () => Promise<void> | void }) {
  const card = useRef<HTMLElement>(null);
  const [starting, setStarting] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const culprit = kase.residents.find((r) => r.id === view.truth?.culprit);
  const timeline = (view.truth?.timeline ?? "").split("\n").filter(Boolean).map((line) => {
    const m = line.match(/^(\d{2}:\d{2})\s+(.*)$/);
    return m ? { time: m[1], text: m[2] } : { time: "", text: line };
  });
  const stats: CardStats = {
    title: kase.title,
    solved: view.status === "solved",
    rows: [
      ["Clock used", eveningUsed(view.clock)],
      ["Clues found", String(view.found.length)],
      // Showing evidence and confronting each cost a question's ten minutes, so they count as questions here too.
      ["Questions asked", String(Object.values(view.transcript).flat().filter((l) => l?.from === "you").length)],
      ["Wrong charges", String(view.accusations.filter((a) => a.result === "wrong").length)],
    ],
    closedAt: clockText(view.clock),
  };

  const newCase = async () => {
    setStarting(true);
    await onNewCase();
    setStarting(false);
  };

  return (
    <div className="hc-end">
      <article ref={card} className="hc-file" aria-label="Case file">
        <p className="hc-form-head">Hollow Creek Constabulary · Case file</p>
        <h1 className="hc-file-title">{kase.title}</h1>
        <p className={stats.solved ? "hc-verdict-stamp" : "hc-verdict-stamp is-open"}>{stats.solved ? "Solved" : "Unsolved"}</p>
        <dl className="hc-file-stats">
          {stats.rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        {culprit && <p className="hc-file-culprit"><span>Culprit</span><strong>{culprit.name}</strong></p>}
        <div className="hc-file-actions">
          <button type="button" className="hc-plain-button" onClick={() => {
              if (!card.current) return;
              setSaveFailed(false);
              saveCardImage(stats, card.current).catch((e: unknown) => {
                console.error(e);
                setSaveFailed(true);
              });
            }}>
            <Download aria-hidden size={15} />Save card
          </button>
          <button type="button" className="hc-plain-button" onClick={newCase} disabled={starting}>
            <RotateCcw aria-hidden size={15} />New case
          </button>
        </div>
        {saveFailed && <p role="status" className="hc-pencil">The card wouldn&apos;t print. Try saving it again.</p>}
      </article>

      <section className="hc-truth" aria-labelledby="truth-heading">
        <h2 id="truth-heading" className="hc-form-label">What really happened</h2>
        <ol>{timeline.map((t) => <li key={t.time + t.text}><time>{t.time}</time><span>{t.text}</span></li>)}</ol>
      </section>
    </div>
  );
}
