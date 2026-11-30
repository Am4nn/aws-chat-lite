import type { CasePublic, PlayView } from "@/lib/game-types";

/**
 * Every clue lying about town has a place in the tray: bagged once examined, a dashed outline until then. What residents
 * give up has no outline, because its title would give the game away; it joins the tray once found.
 */
export function EvidenceTray({ kase, view }: { kase: CasePublic; view: PlayView }) {
  const bagged = new Set(view.found.map((c) => c.id));
  const given = view.found.filter((c) => !kase.clues.some((k) => k.id === c.id));
  const toUncover = kase.testimonyCount - given.filter((c) => c.kind === "testimony").length;
  const placeName = (id: string) => kase.locations.find((l) => l.id === id)?.name;
  return (
    <section aria-label="Evidence tray" className="hc-tray">
      <ol>
        {kase.clues.map((c) => bagged.has(c.id) ? (
          <li key={c.id} aria-label={`${c.title}, bagged`} className="hc-slot is-bagged"><span>{c.title}</span></li>
        ) : (
          <li key={c.id} aria-label={`${c.title}, not examined`} className="hc-slot is-outline">
            <span>{c.title}</span><small>{placeName(c.foundAt)}</small>
          </li>
        ))}
        {given.map((c) => <li key={c.id} aria-label={`${c.title}, bagged`} className="hc-slot is-bagged is-given"><span>{c.title}</span></li>)}
      </ol>
      {toUncover > 0 && <p className="hc-tray-more">{toUncover} more to uncover by talking</p>}
    </section>
  );
}
