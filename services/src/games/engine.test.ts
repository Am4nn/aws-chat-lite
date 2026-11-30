import { describe, expect, it } from "vitest";
import { ValidationError } from "../lib/errors.js";
import type { ResidentId } from "./case.js";
import { tuesdayTakings as c } from "./cases/tuesday-takings.js";
import { applyAction, newPlay, type Action, type PlayState } from "./engine.js";

const play = (...actions: Action[]) => actions.reduce((s, a) => applyAction(c, s, a).state, newPlay(c));
const last = (s: PlayState, a: Action) => applyAction(c, s, a);
const examine = (clue: string): Action => ({ kind: "examine", clue });
const ask = (to: ResidentId, text = "Where were you last night?"): Action => ({ kind: "ask", to, text });
const breakTheosLie: Action[] = [ask("theo"), examine("phone"), { kind: "confront", to: "theo", claim: "theo-bed", clue: "phone" }];
const breakPellsLie: Action[] = [...breakTheosLie, ask("pell"), { kind: "confront", to: "pell", claim: "pell-locked", clue: "latch" }];
/** Every action needed to link the two deductions that prove Old Pell took the tin, and Theo's debt besides. */
const fullProof: Action[] = [
  ...breakPellsLie,
  examine("ledger"),
  { kind: "link", a: "phone", b: "ledger" },
  examine("roundbook"),
  { kind: "link", a: "roundbook", b: "latch" },
  { kind: "present", to: "ines", clue: "wrappers" },
  { kind: "link", a: "wrappers", b: "banding" },
];

it("newPlay starts at 18:00 with nothing found", () => {
  expect(newPlay(c)).toEqual({
    caseId: "tuesday-takings", clock: 1080, found: [], examined: [], deductions: [], broken: [], cold: [], calls: 0,
    transcript: {}, status: "open", accusations: [],
  });
});

it("never changes the state it was given", () => {
  const s = newPlay(c);
  applyAction(c, s, ask("mara"));
  expect(s).toEqual(newPlay(c));
});

describe("examine", () => {
  it("finds a clue at a location for 5 minutes, and again for nothing", () => {
    const s = play(examine("phone"));
    expect(s.found).toEqual(["phone"]);
    expect(s.examined).toEqual(["phone"]);
    expect(s.clock).toBe(1085);
    expect(last(s, examine("phone")).state.clock).toBe(1085);
  });

  it("refuses testimony, the wrappers Pell's lie turns up, and unknown clues", () => {
    expect(() => play(examine("latch"))).toThrow(ValidationError);
    expect(() => play(examine("wrappers"))).toThrow(ValidationError);
    expect(() => play(examine("letter"))).toThrow(ValidationError);
  });
});

describe("ask", () => {
  it("costs 10 minutes and one call, and lets the resident speak", () => {
    const { state, effect } = last(newPlay(c), ask("mara"));
    expect(state.clock).toBe(1090);
    expect(state.calls).toBe(1);
    expect(state.transcript.mara).toEqual([{ from: "you", text: "Where were you last night?" }]);
    expect(effect.speak).toEqual({ to: "mara" });
  });

  it("takes up to 200 characters, and refuses 201, an empty question or an unknown resident", () => {
    const s = newPlay(c);
    expect(() => last(s, ask("mara", "x".repeat(201)))).toThrow(ValidationError);
    expect(() => last(s, ask("mara", "   "))).toThrow(ValidationError);
    expect(() => last(s, ask("bob" as ResidentId))).toThrow(ValidationError);
    expect(last(s, ask("mara", "x".repeat(200))).state.transcript.mara).toEqual([{ from: "you", text: "x".repeat(200) }]);
  });
});

describe("present", () => {
  it("showing Ines the empty drawer unlocks her banding testimony", () => {
    const { state, effect } = last(play(examine("drawer")), { kind: "present", to: "ines", clue: "drawer" });
    expect(effect.unlocked).toEqual(["banding"]);
    expect(effect.speak).toEqual({ to: "ines" });
    expect(state.found).toContain("banding");
    expect(state.clock).toBe(1095);
  });

  it("showing Ines the burned wrappers unlocks her banding testimony too", () => {
    const { effect } = last(play(...breakPellsLie), { kind: "present", to: "ines", clue: "wrappers" });
    expect(effect.unlocked).toEqual(["banding"]);
  });

  it("needs a clue the player has found", () => {
    expect(() => play({ kind: "present", to: "ines", clue: "drawer" })).toThrow(ValidationError);
  });
});

describe("confront", () => {
  it("breaking Theo's lie with the phone unlocks his confession", () => {
    const { state, effect } = last(play(...breakTheosLie.slice(0, 2)), breakTheosLie[2]!);
    expect(state.broken).toEqual(["theo-bed"]);
    expect(state.found).toContain("latch");
    expect(effect.unlocked).toEqual(["latch"]);
    expect(effect.speak).toEqual({ to: "theo", instruction: "concede" });
  });

  it("breaking Pell's lie with Theo's confession turns up the wrappers in his brazier", () => {
    const { state, effect } = last(play(...breakPellsLie.slice(0, -1)), breakPellsLie.at(-1)!);
    expect(state.broken).toEqual(["theo-bed", "pell-locked"]);
    expect(effect.unlocked).toEqual(["wrappers"]);
    expect(effect.speak).toEqual({ to: "pell", instruction: "concede" });
  });

  it("a resident holding a grudge still concedes a broken lie", () => {
    const grudge: PlayState = { ...play(...breakTheosLie.slice(0, 2)), cold: ["theo"] };
    const { state, effect } = last(grudge, breakTheosLie[2]!);
    expect(effect.speak).toEqual({ to: "theo", instruction: "concede" });
    expect(state.found).toContain("latch");
  });

  it("refuses a clue the player hasn't found", () => {
    expect(() => play(ask("theo"), { kind: "confront", to: "theo", claim: "theo-bed", clue: "ledger" })).toThrow(ValidationError);
  });

  it("a clue that doesn't break the claim is denied", () => {
    const { state, effect } = last(play(ask("theo"), examine("hook")), { kind: "confront", to: "theo", claim: "theo-bed", clue: "hook" });
    expect(state.broken).toEqual([]);
    expect(effect.speak).toEqual({ to: "theo", instruction: "deny" });
  });

  it("needs the resident to have been talked to, and the claim to be theirs", () => {
    expect(() => play(examine("phone"), { kind: "confront", to: "theo", claim: "theo-bed", clue: "phone" })).toThrow(ValidationError);
    expect(() => play(ask("mara"), examine("phone"), { kind: "confront", to: "mara", claim: "theo-bed", clue: "phone" })).toThrow(
      ValidationError,
    );
  });
});

describe("link", () => {
  it("two clues that connect make a deduction, in either order", () => {
    const s = play(examine("phone"), examine("ledger"));
    const { state, effect } = last(s, { kind: "link", a: "ledger", b: "phone" });
    expect(state.deductions).toEqual(["d-debt"]);
    expect(effect.deduction).toEqual(c.links.find((l) => l.id === "d-debt"));
    expect(state.clock).toBe(s.clock);
  });

  it("two clues that don't connect cost 5 minutes", () => {
    const s = play(examine("phone"), examine("hook"));
    const { state, effect } = last(s, { kind: "link", a: "phone", b: "hook" });
    expect(effect.note).toBe("doesn't add up");
    expect(state.clock).toBe(s.clock + 5);
    expect(state.deductions).toEqual([]);
  });

  it("refuses a clue linked to itself, or one not found", () => {
    expect(() => play(examine("phone"), { kind: "link", a: "phone", b: "phone" })).toThrow(ValidationError);
    expect(() => play(examine("phone"), { kind: "link", a: "phone", b: "ledger" })).toThrow(ValidationError);
  });
});

describe("accuse", () => {
  const proven = play(...fullProof);

  it("Old Pell with both deductions solves the case", () => {
    const { state } = last(proven, { kind: "accuse", who: "pell", deductions: ["d-pell-lied", "d-banding"] });
    expect(state.status).toBe("solved");
    expect(state.accusations).toEqual([{ who: "pell", deductions: ["d-pell-lied", "d-banding"], result: "solved" }]);
    expect(state.clock).toBe(proven.clock);
  });

  it("Old Pell without enough proof costs an hour and no grudge, and hints at the missing strand", () => {
    const { state, effect } = last(proven, { kind: "accuse", who: "pell", deductions: ["d-pell-lied", "d-debt"] });
    expect(state.accusations.at(-1)?.result).toBe("unproven");
    expect(effect.note).toBe(c.links.find((l) => l.id === "d-banding")!.hint);
    expect(effect.note).toBeTruthy();
    expect(state.clock).toBe(proven.clock + 60);
    expect(state.cold).toEqual([]);
    expect(state.status).toBe("open");
  });

  it("the wrong resident costs two hours and turns them cold", () => {
    const { state, effect } = last(proven, { kind: "accuse", who: "theo", deductions: ["d-pell-lied", "d-debt"] });
    expect(state.accusations.at(-1)?.result).toBe("wrong");
    expect(effect.note).toBeUndefined();
    expect(state.clock).toBe(proven.clock + 120);
    expect(state.cold).toEqual(["theo"]);
    expect(last(state, ask("theo")).effect.speak).toEqual({ to: "theo", instruction: "cold" });
  });

  it("needs two or three deductions, all from the notebook", () => {
    expect(() => last(proven, { kind: "accuse", who: "pell", deductions: [] })).toThrow(ValidationError);
    expect(() => last(proven, { kind: "accuse", who: "pell", deductions: ["d-pell-lied"] })).toThrow(ValidationError);
    expect(() => last(proven, { kind: "accuse", who: "pell", deductions: ["d-pell-lied", "d-open"] })).toThrow(ValidationError);
  });
});

describe("clock", () => {
  it("an action that would pass midnight closes the play without anyone speaking", () => {
    const { state, effect } = last({ ...newPlay(c), clock: 1435 }, ask("mara"));
    expect(state.status).toBe("closed");
    expect(state.clock).toBe(1440);
    expect(state.calls).toBe(0);
    expect(effect.speak).toBeUndefined();
  });

  it("the last question of the evening is answered, then the case closes at midnight", () => {
    const { state, effect } = last({ ...newPlay(c), clock: 1430 }, ask("mara"));
    expect(state.clock).toBe(1440);
    expect(state.status).toBe("closed");
    expect(effect.speak).toEqual({ to: "mara" });
  });

  it("an accusation that runs past midnight is still recorded before the case closes", () => {
    const late = { ...play(...fullProof), clock: 1400 };
    const wrong = last(late, { kind: "accuse", who: "theo", deductions: ["d-pell-lied", "d-debt"] }).state;
    expect(wrong.accusations).toEqual([{ who: "theo", deductions: ["d-pell-lied", "d-debt"], result: "wrong" }]);
    expect(wrong).toMatchObject({ clock: 1440, status: "closed" });
    const unproven = last(late, { kind: "accuse", who: "pell", deductions: ["d-banding", "d-debt"] }).state;
    expect(unproven.accusations.at(-1)?.result).toBe("unproven");
    expect(unproven).toMatchObject({ clock: 1440, status: "closed" });
  });

  it("a closed or solved play refuses every action", () => {
    const actions: Action[] = [
      examine("phone"), ask("mara"), { kind: "present", to: "ines", clue: "drawer" },
      { kind: "confront", to: "theo", claim: "theo-bed", clue: "phone" }, { kind: "link", a: "phone", b: "ledger" },
      { kind: "accuse", who: "pell", deductions: ["d-pell-lied"] },
    ];
    for (const status of ["closed", "solved"] as const) {
      const s: PlayState = { ...play(...fullProof), status };
      for (const a of actions) expect(() => last(s, a)).toThrow(ValidationError);
    }
  });
});
