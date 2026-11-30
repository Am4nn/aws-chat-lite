import { describe, expect, it } from "vitest";
import { tuesdayTakings as c } from "./cases/tuesday-takings.js";
import { newPlay, type PlayState } from "./engine.js";
import { publicCase, toView } from "./view.js";

const clue = (id: string) => c.clues.find((k) => k.id === id)!;
const resident = (id: string) => c.residents.find((r) => r.id === id)!;

/** Mid-case: two clues found, a deduction made, a talk with Mara. */
const open = (): PlayState => ({
  ...newPlay(c),
  found: ["phone", "ledger"],
  examined: ["phone", "ledger"],
  deductions: ["d-debt"],
  transcript: { mara: [{ from: "you", text: "Hello?" }, { from: "them", text: "Evening." }] },
});

describe("toView", () => {
  it("an open play shows found clues whole, and nothing of the solution or unfound clues", () => {
    const view = toView(c, "p1", open());
    const text = JSON.stringify(view);
    expect(view.truth).toBeUndefined();
    expect(view.found).toEqual([clue("phone"), clue("ledger")]);
    expect(view.deductions).toEqual([c.links.find((l) => l.id === "d-debt")]);
    for (const k of c.clues.filter((k) => !["phone", "ledger"].includes(k.id))) expect(text).not.toContain(k.body);
    for (const id of c.proofSets.flat()) expect(text).not.toContain(id);
    expect(text).not.toContain('"pell"');
    expect(text).not.toContain("culprit");
    for (const fact of c.residents.flatMap((r) => r.knows)) expect(text).not.toContain(fact);
  });

  it("found clues leave out how they are unlocked, so no unfound clue id reaches the browser", () => {
    const view = toView(c, "p1", { ...open(), found: ["phone", "ledger", "banding", "latch"] });
    const text = JSON.stringify(view);
    expect(text).not.toContain("unlockedBy");
    expect(text).not.toContain('"wrappers"');
    expect(view.found.map((k) => k.id)).toEqual(["phone", "ledger", "banding", "latch"]);
  });

  it("a deduction shows as the notebook writes it, without the hint for unproven charges", () => {
    const { deductions } = toView(c, "p1", { ...open(), deductions: ["d-pell-lied"] });
    const { id, clues, text } = c.links.find((l) => l.id === "d-pell-lied")!;
    expect(deductions).toEqual([{ id, clues, text }]);
  });

  it("a play saved before a clue or link was renamed still shows, without the ids the case no longer has", () => {
    const view = toView(c, "p1", { ...open(), found: ["phone", "old-clue"], deductions: ["d-gone", "d-debt"] });
    expect(view.found).toEqual([clue("phone")]);
    expect(view.deductions.map((d) => d.id)).toEqual(["d-debt"]);
  });

  it("claims are those of residents talked to, text and id only", () => {
    const { claims } = toView(c, "p1", open());
    expect(claims).toEqual({ mara: resident("mara").claims.map(({ id, text }) => ({ id, text })) });
  });

  it("a finished play shows the truth", () => {
    const solved = toView(c, "p1", { ...open(), status: "solved" });
    expect(solved.truth).toEqual({ culprit: "pell", timeline: c.timeline });
    expect(toView(c, "p1", { ...open(), status: "closed" }).truth?.culprit).toBe("pell");
  });

  it("carries the play's id, clock, progress and record", () => {
    const s = { ...open(), broken: ["theo-bed"], cold: ["ines" as const] };
    expect(toView(c, "p1", s)).toMatchObject({
      playId: "p1", clock: s.clock, status: "open", broken: s.broken, cold: s.cold, transcript: s.transcript, accusations: [],
    });
  });
});

describe("publicCase", () => {
  it("names the places, people and things to examine, never what anyone knows or the solution", () => {
    const pub = publicCase(c);
    const text = JSON.stringify(pub);
    expect(pub.residents.map((r) => r.id)).toEqual(["theo", "mara", "ines", "pell"]);
    expect(pub.residents[0]).toEqual({ id: "theo", name: "Theo Bramble", location: "lantern", suggested: resident("theo").suggested });
    expect(pub.clues).toContainEqual({ id: "phone", title: "Mara's phone", kind: "message", foundAt: "clockshop" });
    expect(pub.clues.map((k) => k.id)).not.toContain("latch");
    expect(pub.clues.map((k) => k.id)).not.toContain('"wrappers"');
    expect(pub.uncoverCount).toBe(3);
    for (const k of c.clues) expect(text).not.toContain(k.body);
    expect(text).not.toContain("culprit");
    expect(text).not.toContain(c.timeline);
  });
});
