import { describe, expect, it } from "vitest";
import { newPlay } from "../../services/src/games/engine.js";
import { tuesdayTakings } from "../../services/src/games/cases/tuesday-takings.js";
import { report } from "./game-report.js";

const play = (over: Record<string, unknown> = {}) => ({ ...newPlay(tuesdayTakings), costMicros: 0, ...over });

describe("report", () => {
  it("counts solved and closed as finished", () => {
    const r = report([play({ status: "solved" }), play({ status: "closed" }), play({ status: "open" }), play({ status: "open" })]);
    expect(r).toMatchObject({ plays: 4, finishedPct: 50, solvedPct: 25 });
  });

  it("averages cost in dollars and questions asked", () => {
    const ask = (n: number) => ({ theo: Array.from({ length: n }, () => ({ from: "you" as const, text: "q" })) });
    const r = report([play({ costMicros: 100_000, transcript: ask(2) }), play({ costMicros: 300_000, transcript: ask(4) })]);
    expect(r.avgCostUsd).toBeCloseTo(0.2);
    expect(r.avgQuestions).toBe(3);
  });

  it("counts showing evidence and confronting as questions, as the case card does", () => {
    const transcript = { theo: [{ from: "you" as const, text: "When did you close?" }, { from: "you" as const, text: "(You show them Mara's phone.)" }] };
    expect(report([play({ transcript })]).avgQuestions).toBe(2);
  });

  it("handles no plays", () => {
    expect(report([])).toEqual({ plays: 0, finishedPct: 0, solvedPct: 0, avgCostUsd: 0, avgQuestions: 0, leakSuspects: [] });
  });

  it("flags an innocent naming the culprit next to took, not the culprit or other lines", () => {
    const say = (text: string) => [{ from: "them" as const, text }];
    const r = report([
      play({ playId: "p1", transcript: { mara: say("I saw Old Pell took the money.") } }),
      play({ playId: "p2", transcript: { pell: say("Pell stole nothing.") } }),
      play({ playId: "p3", transcript: { theo: say("Pell is a decent man. The money was taken somewhere else.") } }),
      play({ playId: "p4", transcript: { ines: [{ from: "you" as const, text: "Did Pell steal it? He took it, right?" }] } }),
    ]);
    expect(r.leakSuspects).toEqual(["p1:mara"]);
  });
});
