export type ClueId = string;
export type ResidentId = "theo" | "mara" | "ines" | "pell";
export type DeductionId = string;
export type LocationId = "clockshop" | "lantern" | "post" | "board";

/** Showing a clue to a resident, or breaking one of their claims. */
export type Unlock = { present: ClueId; to: ResidentId } | { claimBroken: string };

export type Clue = {
  id: ClueId;
  title: string;
  kind: "message" | "document" | "object" | "testimony";
  body: string;
  /** Where the clue can be examined. A clue with no place is one a resident gives up, by its unlocks. */
  foundAt?: LocationId;
  /** Any one of these gives the clue up. */
  unlockedBy?: Unlock[];
};

type Claim = { id: string; text: string; isLie: boolean; brokenBy: ClueId[] };

export type Resident = {
  id: ResidentId;
  name: string;
  location: LocationId;
  persona: string;
  /** Everything the resident knows. Their prompt is built from this and nothing else, so they can't leak more. */
  knows: string[];
  claims: Claim[];
  suggested: [string, string, string];
  /** The deduction that rules this resident out. Every innocent needs one. */
  clearedBy?: DeductionId;
};

/** `hint`: what an unproven charge missing this deduction is told, pointing in-world at the strand still loose. */
export type Link = { id: DeductionId; clues: [ClueId, ClueId]; text: string; hint?: string };

/** A deduction as the notebook writes it, which the player may see: the hint is for unproven charges only. */
export const asWritten = ({ id, clues, text }: Link) => ({ id, clues, text });

export type CaseFile = {
  id: string;
  title: string;
  intro: string;
  /** What really happened, one line per moment, shown on the case card once the case ends. */
  timeline: string;
  locations: { id: LocationId; name: string }[];
  residents: Resident[];
  clues: Clue[];
  links: Link[];
  culprit: ResidentId;
  /** Any one complete set of deductions proves the culprit. */
  proofSets: DeductionId[][];
  /**
   * Whole words a resident's reply may not contain until the player has found the clue that reveals them, or, with no
   * clue, until the player holds a proof of the culprit.
   */
  hidden: { phrase: string; safeAfter?: ClueId }[];
};

/** Every problem that makes the case broken or unsolvable; empty means a player can prove the culprit and clear everyone else. */
export function validateCase(c: CaseFile): string[] {
  const errors: string[] = [];
  const clueIds = new Set(c.clues.map((k) => k.id));
  const claims = c.residents.flatMap((r) => r.claims);
  const knownClue = (where: string, id: ClueId) => {
    if (!clueIds.has(id)) errors.push(`${where}: unknown clue ${id}`);
  };

  for (const claim of claims) {
    claim.brokenBy.forEach((id) => knownClue(`claim ${claim.id}`, id));
    if (claim.isLie !== claim.brokenBy.length > 0) {
      errors.push(`claim ${claim.id}: a lie needs clues that break it, and a true claim has none`);
    }
  }
  for (const clue of c.clues) {
    if (clue.foundAt && !c.locations.some((l) => l.id === clue.foundAt)) errors.push(`clue ${clue.id}: unknown location ${clue.foundAt}`);
    for (const by of clue.unlockedBy ?? []) {
      if ("present" in by) knownClue(`clue ${clue.id}`, by.present);
      if ("present" in by && !c.residents.some((r) => r.id === by.to)) errors.push(`clue ${clue.id}: unknown resident ${by.to}`);
      if ("claimBroken" in by && !claims.some((k) => k.id === by.claimBroken)) errors.push(`clue ${clue.id}: unknown claim ${by.claimBroken}`);
    }
  }
  for (const link of c.links) link.clues.forEach((id) => knownClue(`link ${link.id}`, id));
  for (const h of c.hidden) if (h.safeAfter) knownClue(`hidden "${h.phrase}"`, h.safeAfter);

  const reachable = reachableClues(c);
  for (const clue of c.clues) if (!reachable.has(clue.id)) errors.push(`clue ${clue.id} can't be found`);
  const canMake = (id: DeductionId) => {
    const link = c.links.find((l) => l.id === id);
    return !!link && link.clues[0] !== link.clues[1] && link.clues.every((k) => reachable.has(k));
  };

  const culprit = c.residents.find((r) => r.id === c.culprit);
  if (!culprit) errors.push(`unknown culprit ${c.culprit}`);
  if (!c.proofSets.some((set) => set.length > 0)) errors.push("nothing proves the culprit");
  c.proofSets.forEach((set, i) => {
    for (const id of set) {
      if (!canMake(id)) errors.push(`proof set ${i + 1}: ${id} can't be made`);
      if (id === culprit?.clearedBy) errors.push(`proof set ${i + 1}: ${id} clears the culprit`);
    }
  });
  for (const r of c.residents) {
    if (r.id !== c.culprit && !(r.clearedBy && canMake(r.clearedBy))) errors.push(`resident ${r.id} can't be cleared`);
  }
  return errors;
}

/**
 * The clues a player can get to: those lying somewhere, plus, until nothing changes, those any one of whose unlocks
 * presents a reachable clue or breaks a claim with one.
 */
function reachableClues(c: CaseFile): Set<ClueId> {
  const reachable = new Set(c.clues.filter((k) => k.foundAt).map((k) => k.id));
  const claims = c.residents.flatMap((r) => r.claims);
  const opens = (by: Unlock) =>
    "present" in by
      ? reachable.has(by.present)
      : claims.some((k) => k.id === by.claimBroken && k.brokenBy.some((id) => reachable.has(id)));
  let grew = true;
  while (grew) {
    grew = false;
    for (const clue of c.clues) {
      if (!reachable.has(clue.id) && clue.unlockedBy?.some(opens)) {
        reachable.add(clue.id);
        grew = true;
      }
    }
  }
  return reachable;
}
