import type { CaseFile, Clue, Link, LocationId, ResidentId } from "./case.js";
import type { PlayState } from "./engine.js";

/** The case as the town shows it before any play: places, people and the things lying about to examine. */
type CasePublic = {
  id: string;
  title: string;
  intro: string;
  locations: CaseFile["locations"];
  residents: { id: ResidentId; name: string; location: LocationId; suggested: [string, string, string] }[];
  clues: { id: string; title: string; kind: Clue["kind"]; foundAt: LocationId }[];
  /** How many clues residents give up, so the player knows there's more to find without learning what. */
  testimonyCount: number;
};

/** A play as its player may see it. The solution appears only once the case has ended. */
type PlayView = {
  playId: string;
  clock: number;
  status: PlayState["status"];
  found: Clue[];
  deductions: Link[];
  broken: string[];
  cold: ResidentId[];
  /** Every claim of each resident the player has talked to; which are lies is the player's to work out. */
  claims: Partial<Record<ResidentId, { id: string; text: string }[]>>;
  transcript: PlayState["transcript"];
  accusations: PlayState["accusations"];
  truth?: { culprit: ResidentId; timeline: string };
};

/** Testimony is left out: it has no place to examine, and its title would give away who confesses. */
export function publicCase(c: CaseFile): CasePublic {
  return {
    id: c.id, title: c.title, intro: c.intro, locations: c.locations,
    residents: c.residents.map(({ id, name, location, suggested }) => ({ id, name, location, suggested })),
    clues: c.clues.flatMap(({ id, title, kind, foundAt }) => (foundAt ? [{ id, title, kind, foundAt }] : [])),
    testimonyCount: c.clues.filter((k) => k.kind === "testimony").length,
  };
}

export function toView(c: CaseFile, playId: string, s: PlayState): PlayView {
  const talkedTo = c.residents.filter((r) => s.transcript[r.id]);
  return {
    playId, clock: s.clock, status: s.status,
    found: s.found.map((id) => c.clues.find((k) => k.id === id)!),
    deductions: s.deductions.map((id) => c.links.find((l) => l.id === id)!),
    broken: s.broken, cold: s.cold,
    claims: Object.fromEntries(talkedTo.map((r) => [r.id, r.claims.map(({ id, text }) => ({ id, text }))])),
    transcript: s.transcript, accusations: s.accusations,
    ...(s.status !== "open" && { truth: { culprit: c.culprit, timeline: c.timeline } }),
  };
}
