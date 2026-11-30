import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Conflict } from "../lib/errors.js";
import type { PlayState } from "./engine.js";
import { gameRepo } from "./repo.js";

// Runs against DynamoDB on Floci: npm run floci:up && npm run deploy:local, then npm -w services run test:int
const repo = gameRepo();
const play = (clock = 1200): PlayState => ({
  caseId: "hollow-creek", clock, found: [], examined: [], deductions: [], broken: [], cold: [], calls: 0, transcript: {}, status: "open", accusations: [],
});

describe("game repo on Floci", () => {
  it("start, then get, round-trips the state", async () => {
    const user = randomUUID();
    const playId = await repo.start(user, play(), new Date());
    expect(await repo.get(user, playId)).toEqual({ state: play(), version: 1, costMicros: 0 });
  });

  it("save with a stale version throws Conflict, and a fresh one bumps it", async () => {
    const user = randomUUID();
    const playId = await repo.start(user, play(), new Date());
    await repo.save(user, playId, play(1300), 1, 25);
    await expect(repo.save(user, playId, play(), 1, 0)).rejects.toBeInstanceOf(Conflict);
    expect(await repo.get(user, playId)).toMatchObject({ version: 2, costMicros: 25 });
  });

  it("spendPool then poolSpent returns the sum within the month", async () => {
    const before = await repo.poolSpent(new Date("2031-05-10T00:00:00Z"));
    await repo.spendPool(300, new Date("2031-05-10T00:00:00Z"));
    await repo.spendPool(200, new Date("2031-05-30T00:00:00Z"));
    expect(await repo.poolSpent(new Date("2031-05-15T00:00:00Z"))).toBe(before + 500);
  });

  it("latest returns the newest play", async () => {
    const user = randomUUID();
    expect(await repo.latest(user)).toBeNull();
    await repo.start(user, play(), new Date("2026-11-01T00:00:00Z"));
    const newest = await repo.start(user, play(1300), new Date("2026-11-02T00:00:00Z"));
    expect(await repo.latest(user)).toMatchObject({ playId: newest, state: { clock: 1300 } });
  });
});
