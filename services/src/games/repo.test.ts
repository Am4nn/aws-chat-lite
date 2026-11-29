import { afterEach, describe, expect, it, vi } from "vitest";
import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../lib/db.js";
import { Conflict } from "../lib/errors.js";
import type { PlayState } from "./engine.js";
import { GAME_POOL_MICROS, countTodaysPlay, gameRepo } from "./repo.js";

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1" });
afterEach(() => vi.restoreAllMocks());

const play = (status: PlayState["status"] = "open") => ({
  caseId: "c", clock: 1200, found: [], examined: [], deductions: [], broken: [], cold: [], calls: 0, transcript: {}, status, accusations: [],
}) as PlayState;
const send = (impl: (c: unknown) => unknown = () => ({})) => vi.spyOn(docClient(), "send").mockImplementation((async (c: unknown) => impl(c)) as never);
const sent = <T extends { input: unknown }>(spy: ReturnType<typeof send>, type: abstract new (...a: never[]) => T) =>
  spy.mock.calls.map(([c]) => c as unknown).filter((c): c is T => c instanceof type);

describe("game repo", () => {
  it("start writes a version-1 play under PLAYER#user / PLAY#id and returns the id", async () => {
    const spy = send();
    const id = await gameRepo().start("u1", play(), new Date("2026-11-30T10:00:00Z"));
    const [put] = sent(spy, PutCommand);
    expect(put.input.Item).toMatchObject({ pk: "PLAYER#u1", sk: `PLAY#${id}`, version: 1, costMicros: 0, startedAt: "2026-11-30T10:00:00.000Z" });
    expect(put.input.ConditionExpression).toBe("attribute_not_exists(pk)");
  });

  it("play ids sort in the order they were made", async () => {
    send();
    const ids: string[] = [];
    for (const t of ["2026-01-01", "2026-06-01", "2026-11-01"]) ids.push(await gameRepo().start("u", play(), new Date(t)));
    expect([...ids].sort()).toEqual(ids);
  });

  it("get returns state, version and cost without the keys", async () => {
    send(() => ({ Item: { pk: "p", sk: "s", state: play(), version: 3, costMicros: 70, startedAt: "x" } }));
    expect(await gameRepo().get("u1", "id")).toEqual({ state: play(), version: 3, costMicros: 70 });
  });

  it("get is null for a missing play", async () => {
    send();
    expect(await gameRepo().get("u1", "id")).toBeNull();
  });

  it("save bumps the version only if it is the one read, and adds the cost", async () => {
    const spy = send();
    await gameRepo().save("u1", "id", play(), 2, 50);
    const [u] = sent(spy, UpdateCommand);
    expect(u.input.Key).toEqual({ pk: "PLAYER#u1", sk: "PLAY#id" });
    expect(u.input.ConditionExpression).toBe("#v = :v");
    expect(u.input.ExpressionAttributeValues).toMatchObject({ ":v": 2, ":next": 3, ":c": 50 });
    expect(u.input.UpdateExpression).not.toContain("finishedAt");
  });

  it("save stamps finishedAt once, when the status is no longer open", async () => {
    const spy = send();
    await gameRepo().save("u1", "id", play("solved"), 2, 0);
    const [u] = sent(spy, UpdateCommand);
    expect(u.input.UpdateExpression).toContain("finishedAt = if_not_exists(finishedAt, :now)");
  });

  it("save throws Conflict on a stale version", async () => {
    send(() => { throw Object.assign(new Error("x"), { name: "ConditionalCheckFailedException" }); });
    await expect(gameRepo().save("u1", "id", play(), 1, 0)).rejects.toBeInstanceOf(Conflict);
  });

  it("the pool is one item per UTC month", async () => {
    const spy = send((c) => (c instanceof GetCommand ? { Item: { costMicros: 42 } } : {}));
    const now = new Date("2026-11-30T23:59:00Z");
    expect(await gameRepo().poolSpent(now)).toBe(42);
    await gameRepo().spendPool(7, now);
    const [get] = sent(spy, GetCommand);
    const [upd] = sent(spy, UpdateCommand);
    expect(get.input.Key).toEqual({ pk: "GAME#budget", sk: "USAGE#2026-11" });
    expect(upd.input.Key).toEqual({ pk: "GAME#budget", sk: "USAGE#2026-11" });
    expect(upd.input.UpdateExpression).toBe("ADD costMicros :c");
    expect(GAME_POOL_MICROS).toBe(10_000_000);
  });

  it("poolSpent is 0 before anything is spent", async () => {
    send();
    expect(await gameRepo().poolSpent(new Date())).toBe(0);
  });

  it("latest queries the player's plays newest first", async () => {
    const spy = send(() => ({ Items: [{ pk: "p", sk: "PLAY#abc", state: play() }] }));
    expect(await gameRepo().latest("u1")).toEqual({ playId: "abc", state: play() });
    const [q] = sent(spy, QueryCommand);
    expect(q.input).toMatchObject({ ScanIndexForward: false, Limit: 1, ExpressionAttributeValues: { ":pk": "PLAYER#u1", ":p": "PLAY#" } });
  });

  it("latest is null for a player with no plays", async () => {
    send(() => ({ Items: [] }));
    expect(await gameRepo().latest("u1")).toBeNull();
  });

  it("the daily limit counts against RATE#game#user: 3 a day", async () => {
    const spy = send(() => ({ Attributes: { n: 4 } }));
    await expect(countTodaysPlay("u1")).rejects.toThrow("That's 3 cases today. Come back tomorrow, constable.");
    const [u] = sent(spy, UpdateCommand);
    expect(u.input.Key?.pk).toBe("RATE#game#u1");
  });
});
