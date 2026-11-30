import { asWritten, type CaseFile, type Clue, type LocationId, type ResidentId } from "./case.js";
import type { PlayState } from "./engine.js";

/** The case as the town shows it before any play: places, people and the things lying about to examine. */
type CasePublic = {
  id: string;
  title: string;
  intro: string;
  locations: CaseFile["locations"];
  residents: { id: ResidentId; name: string; location: LocationId; suggested: [string, string, string] }[];
  clues: { id: string; title: string; kind: Clue["kind"]; foundAt: LocationId }[];
  /** How many clues only talking uncovers, so the player knows there's more to find without learning what. */
  uncoverCount: number;
};

/** A play as its player may see it. The solution appears only once the case has ended. */
type PlayView = {
  playId: string;
  clock: number;
  status: PlayState["status"];
  found: Omit<Clue, "unlockedBy">[];
  deductions: ReturnType<typeof asWritten>[];
  broken: string[];
  cold: ResidentId[];
  /** Every claim of each resident the player has talked to; which are lies is the player's to work out. */
  claims: Partial<Record<ResidentId, { id: string; text: string }[]>>;
  transcript: PlayState["transcript"];
  accusations: PlayState["accusations"];
  truth?: { culprit: ResidentId; timeline: string };
};

/** Clues with no place to examine are left out: talking uncovers them, and their titles would give away who gives way. */
export function publicCase(c: CaseFile): CasePublic {
  return {
    id: c.id, title: c.title, intro: c.intro, locations: c.locations,
    residents: c.residents.map(({ id, name, location, suggested }) => ({ id, name, location, suggested })),
    clues: c.clues.flatMap(({ id, title, kind, foundAt }) => (foundAt ? [{ id, title, kind, foundAt }] : [])),
    uncoverCount: c.clues.filter((k) => !k.foundAt).length,
  };
}

/** Ids the case no longer has are dropped, so a play saved before a clue or link was renamed still loads. */
export function toView(c: CaseFile, playId: string, s: PlayState): PlayView {
  const talkedTo = c.residents.filter((r) => s.transcript[r.id]);
  return {
    playId, clock: s.clock, status: s.status,
    found: s.found.flatMap((id) => c.clues.filter((k) => k.id === id).map(({ unlockedBy: _, ...clue }) => clue)),
    deductions: s.deductions.flatMap((id) => c.links.filter((l) => l.id === id).map(asWritten)),
    broken: s.broken, cold: s.cold,
    claims: Object.fromEntries(talkedTo.map((r) => [r.id, r.claims.map(({ id, text }) => ({ id, text }))])),
    transcript: s.transcript, accusations: s.accusations,
    ...(s.status !== "open" && { truth: { culprit: c.culprit, timeline: c.timeline } }),
  };
}
