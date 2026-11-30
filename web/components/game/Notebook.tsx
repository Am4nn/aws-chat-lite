import type { CasePublic, Clue, Link, PlayView } from "@/lib/game-types";
import { keyTime } from "./Evidence";
import { Reveal } from "./Reveal";

const WORD_MS = 70;

/** The gap between the moments two linked clues pin down, such as 22:14 to 22:17, or nothing when one has no time. */
function gap(clues: (Clue | undefined)[]) {
  const times = clues.map((c) => c && keyTime(c)).filter((t): t is string => !!t).sort();
  if (times.length !== 2 || times[0] === times[1]) return null;
  const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  return { from: times[0], to: times[1], minutes: minutes(times[1]) - minutes(times[0]) };
}

/** The constable's spiral pad: deductions as they're made, lies caught, who's who, and the way to a charge. */
export function Notebook({ kase, view, deductions, writing, note, onAccuse }: {
  kase: CasePublic; view: PlayView; deductions: Link[]; writing: string | null; note: string | null; onAccuse: () => void;
}) {
  const caught = Object.values(view.claims).flat().filter((c) => c && view.broken.includes(c.id));
  const speakerOf = (claimId: string) => kase.residents.find((r) => view.claims[r.id]?.some((c) => c.id === claimId));
  return (
    <section aria-label="Notebook" className="hc-pad">
      <div aria-hidden className="hc-pad-rings">{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</div>
      <div className="hc-pad-sheet">
        <h2 className="hc-pad-case">{kase.title}</h2>
        <hr className="hc-pad-rule" />

        <h3 className="hc-pad-h">Deductions</h3>
        {note && <p role="status" className="hc-pad-note">{note}</p>}
        {deductions.length === 0 && !note && <p className="hc-pad-hint">Drop one bag on another to link them.</p>}
        <ol className="hc-pad-deductions">
          {deductions.map((d) => {
            const span = gap(d.clues.map((id) => view.found.find((c) => c.id === id)));
            const animate = d.id === writing;
            return (
              <li key={d.id}>
                <p>{animate ? <Reveal text={d.text} wordMs={WORD_MS} pen /> : d.text}</p>
                {span && (
                  <p className="hc-pad-gap" style={animate ? { animationDelay: `${d.text.split(" ").length * WORD_MS}ms` } : undefined} data-new={animate || undefined}>
                    {span.from} → {span.to} · {span.minutes} min
                  </p>
                )}
              </li>
            );
          })}
        </ol>

        {caught.length > 0 && (
          <>
            <h3 className="hc-pad-h">Lies caught</h3>
            <ul className="hc-pad-lies">
              {caught.map((c) => c && (
                <li key={c.id}>{speakerOf(c.id)?.name}: <s>“{c.text}”</s> <span className="hc-pad-lie">lie</span></li>
              ))}
            </ul>
          </>
        )}

        <h3 className="hc-pad-h">Who</h3>
        <ul className="hc-pad-who">
          {kase.residents.map((r) => (
            <li key={r.id} className={view.cold.includes(r.id) ? "is-cold" : undefined}>
              {r.name}{view.cold.includes(r.id) && <small> won&apos;t help</small>}
            </li>
          ))}
        </ul>

        <button type="button" className="hc-pad-act" onClick={onAccuse}><span aria-hidden className="hc-box" />Charge someone</button>
      </div>
    </section>
  );
}
