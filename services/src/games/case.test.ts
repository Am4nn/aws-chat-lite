import { describe, expect, it } from "vitest";
import { validateCase, type CaseFile, type Clue } from "./case.js";
import { tuesdayTakings } from "./cases/tuesday-takings.js";

/** A copy of the Tuesday Takings with one thing broken. */
function broken(change: (c: CaseFile) => void): CaseFile {
  const c = structuredClone(tuesdayTakings);
  change(c);
  return c;
}

const resident = (c: CaseFile, id: string) => c.residents.find((r) => r.id === id)!;

it("the Tuesday Takings is valid", () => {
  expect(validateCase(tuesdayTakings)).toEqual([]);
});

describe("validateCase rejects", () => {
  it("an unknown clue in brokenBy", () => {
    const c = broken((c) => resident(c, "theo").claims.find((k) => k.id === "theo-bed")!.brokenBy.push("letter"));
    expect(validateCase(c)).toContain("claim theo-bed: unknown clue letter");
  });

  it("a proof clue that can't be reached", () => {
    const c = broken((c) => delete c.clues.find((k) => k.id === "banding")!.unlockedBy);
    expect(validateCase(c)).toEqual(expect.arrayContaining(["clue banding can't be found", "proof set 1: d-banding can't be made"]));
  });

  it("a clue reached through any one of its unlocks", () => {
    const c = broken((c) => (c.clues.find((k) => k.id === "banding")!.unlockedBy = [{ present: "nowhere", to: "ines" }, { present: "drawer", to: "ines" }]));
    expect(validateCase(c)).toEqual(["clue banding: unknown clue nowhere"]);
  });

  it("an innocent resident without a reachable clearedBy", () => {
    expect(validateCase(broken((c) => delete resident(c, "ines").clearedBy))).toContain("resident ines can't be cleared");
    const unreachable = broken((c) => {
      c.links.push({ id: "d-hook", clues: ["hook", "nowhere"], text: "" });
      resident(c, "mara").clearedBy = "d-hook";
    });
    expect(validateCase(unreachable)).toContain("resident mara can't be cleared");
  });

  it("a culprit, claim or proof that doesn't exist, and a clue linked to itself", () => {
    expect(validateCase(broken((c) => (c.culprit = "bob" as CaseFile["culprit"])))).toContain("unknown culprit bob");
    const unknownClaim = broken((c) => (c.clues.find((k) => k.id === "latch")!.unlockedBy = [{ claimBroken: "theo-lies" }]));
    expect(validateCase(unknownClaim)).toContain("clue latch: unknown claim theo-lies");
    expect(validateCase(broken((c) => (c.proofSets = [])))).toContain("nothing proves the culprit");
    const selfLink = broken((c) => (c.links.find((l) => l.id === "d-banding")!.clues = ["wrappers", "wrappers"]));
    expect(validateCase(selfLink)).toContain("proof set 1: d-banding can't be made");
  });

  it("an unlock for someone who isn't a resident, and a clue somewhere that isn't a location", () => {
    const strangerUnlock = broken((c) => (c.clues.find((k) => k.id === "banding")!.unlockedBy = [{ present: "drawer", to: "bob" as CaseFile["culprit"] }]));
    expect(validateCase(strangerUnlock)).toContain("clue banding: unknown resident bob");
    const nowhere = broken((c) => (c.clues.find((k) => k.id === "hook")!.foundAt = "church" as Clue["foundAt"]));
    expect(validateCase(nowhere)).toContain("clue hook: unknown location church");
  });

  it("a lie nothing breaks", () => {
    const c = broken((c) => (resident(c, "pell").claims.find((k) => k.id === "pell-locked")!.brokenBy = []));
    expect(validateCase(c)).toContain("claim pell-locked: a lie needs clues that break it, and a true claim has none");
  });

  it("a proofSets entry that clears the culprit", () => {
    const c = broken((c) => (resident(c, "pell").clearedBy = "d-banding"));
    expect(validateCase(c)).toContain("proof set 1: d-banding clears the culprit");
  });
});
