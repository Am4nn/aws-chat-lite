import { afterEach, describe, expect, it, vi } from "vitest";
import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../lib/db.js";
import type { ModelChunk } from "../models/gateway.js";
import { models } from "../runs/steps.js";
import { tuesdayTakings as c } from "./cases/tuesday-takings.js";
import { newPlay, type PlayState } from "./engine.js";
import { gameRepo, GAME_POOL_MICROS } from "./repo.js";
import { CONCEDE_FALLBACK, DEFLECTIONS } from "./resident.js";
import { makeHandler } from "./handler.js";

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1", MODEL_GATEWAY: "fake" });
afterEach(() => vi.restoreAllMocks());

const FAKE_REPLY = "Hm. I can only tell you what I saw myself, constable.";
const CLOSED = "Hollow Creek is closed until next month.";

type Table = { play?: PlayState; pool?: number | number[]; playsToday?: number; stale?: boolean; poolWriteFails?: boolean };

/**
 * u1's play p1 at version 4, the month's pool and today's play count, as DynamoDB would answer for them. A list of
 * pool readings is answered in turn, the last one repeating.
 */
function fakeTable({ play = newPlay(c), pool = 0, playsToday = 1, stale = false, poolWriteFails = false }: Table = {}) {
  const readings = [pool].flat();
  return vi.spyOn(docClient(), "send").mockImplementation((async (cmd: unknown) => {
    if (cmd instanceof GetCommand) {
      const { pk, sk } = cmd.input.Key as { pk: string; sk: string };
      if (pk === "GAME#budget") return { Item: { costMicros: readings.length > 1 ? readings.shift() : readings[0] } };
      if (pk === "PLAYER#u1" && sk === "PLAY#p1") return { Item: { pk, sk, state: play, version: 4, costMicros: 0 } };
      return {};
    }
    if (cmd instanceof UpdateCommand) {
      const pk = String(cmd.input.Key?.pk);
      if (pk.startsWith("RATE#")) return { Attributes: { n: playsToday } };
      if (pk.startsWith("PLAYER#") && stale) throw Object.assign(new Error("stale"), { name: "ConditionalCheckFailedException" });
      if (pk === "GAME#budget" && poolWriteFails) throw new Error("throttled");
      return {};
    }
    if (cmd instanceof QueryCommand) return { Items: [{ pk: "PLAYER#u1", sk: "PLAY#p1", state: play }] };
    return {};
  }) as never);
}

const ev = (routeKey: string, body?: unknown, playId = "p1", sub = "u1") => ({
  routeKey,
  body: body === undefined ? undefined : JSON.stringify(body),
  pathParameters: { playId },
  requestContext: { authorizer: { jwt: { claims: { sub, "cognito:username": "aman" } } } },
}) as any;

async function call(table: Table, routeKey: string, body?: unknown, playId?: string, sub?: string) {
  const send = fakeTable(table);
  const res = await makeHandler(gameRepo())(ev(routeKey, body, playId, sub));
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body as string) : undefined, send };
}

const sent = <T extends { input: unknown }>(spy: ReturnType<typeof fakeTable>, type: abstract new (...a: never[]) => T) =>
  spy.mock.calls.map(([cmd]) => cmd as unknown).filter((cmd): cmd is T => cmd instanceof type);
const saves = (spy: ReturnType<typeof fakeTable>) => sent(spy, UpdateCommand).filter((u) => String(u.input.Key?.pk).startsWith("PLAYER#"));
const poolSpends = (spy: ReturnType<typeof fakeTable>) => sent(spy, UpdateCommand).filter((u) => u.input.Key?.pk === "GAME#budget");
const savedState = (spy: ReturnType<typeof fakeTable>) => saves(spy)[0]!.input.ExpressionAttributeValues![":s"] as PlayState;

/**
 * The resident model answers each call in turn, the last answer repeating, at 30 micros a call: a reply, a reply cut
 * off at the token limit, or a failure.
 */
function modelSays(...answers: (string | { cutOff: string } | Error)[]) {
  return vi.spyOn(models(), "stream").mockImplementation(async function* (): AsyncGenerator<ModelChunk> {
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
    if (answer instanceof Error) throw answer;
    yield { type: "text", text: typeof answer === "string" ? answer : answer.cutOff };
    yield { type: "usage", costMicros: 30, inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };
    yield { type: "end", stop: typeof answer === "string" ? "end_turn" : "max_tokens" };
  });
}

const askMara = { kind: "ask", to: "mara", text: "Who has a key?" };
const ACT = "POST /game/plays/{playId}/actions";

describe("GET /game", () => {
  it("answers with the public case, the caller's latest play and whether the town is open", async () => {
    const res = await call({}, "GET /game");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ case: { id: c.id, title: c.title }, latest: { playId: "p1", clock: 1080 }, open: true });
    expect((await call({ pool: GAME_POOL_MICROS }, "GET /game")).body.open).toBe(false);
  });
});

describe("POST /game/plays", () => {
  it("starts a play at six in the evening: 201", async () => {
    const res = await call({}, "POST /game/plays");
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ clock: 1080, status: "open", found: [], transcript: {} });
    expect(sent(res.send, PutCommand)[0]!.input.Item).toMatchObject({ pk: "PLAYER#u1", sk: `PLAY#${res.body.playId}` });
  });

  it("with the pool spent: 409, closed, no play, and none of the day's plays used", async () => {
    const res = await call({ pool: GAME_POOL_MICROS }, "POST /game/plays");
    expect(res).toMatchObject({ status: 409, body: { error: CLOSED } });
    expect(sent(res.send, PutCommand)).toEqual([]);
    expect(sent(res.send, UpdateCommand)).toEqual([]);
  });

  it("a fourth play today: 409", async () => {
    const res = await call({ playsToday: 4 }, "POST /game/plays");
    expect(res).toMatchObject({ status: 409, body: { error: "That's 3 cases today. Come back tomorrow, constable." } });
    expect(sent(res.send, PutCommand)).toEqual([]);
  });
});

it("a single play has no route of its own: GET /game answers with the latest", async () => {
  expect(await call({}, "GET /game/plays/{playId}")).toMatchObject({ status: 404, body: { error: "No such route." } });
});

describe("POST /game/plays/{playId}/actions", () => {
  it("ask returns the resident's reply, charges 10 minutes, and saves both lines and the cost", async () => {
    const res = await call({}, ACT, askMara);
    expect(res.status).toBe(200);
    expect(res.body.reply).toEqual({ from: "mara", text: FAKE_REPLY });
    expect(res.body.view.clock).toBe(1090);
    expect(res.body.effect).toEqual({});
    expect(res.body.view.transcript.mara).toEqual([{ from: "you", text: "Who has a key?" }, { from: "them", text: FAKE_REPLY }]);
    const [save] = saves(res.send);
    const cost = save!.input.ExpressionAttributeValues![":c"] as number;
    expect(save!.input.ExpressionAttributeValues).toMatchObject({ ":v": 4, ":next": 5 });
    expect(cost).toBeGreaterThan(0);
    expect(poolSpends(res.send)[0]!.input.ExpressionAttributeValues).toEqual({ ":c": cost });
  });

  it("a reply that leaks twice is replaced by the deflection; the retry counts as a call and both are charged", async () => {
    const stream = modelSays("Old Pell found it on the latch, I'd bet.");
    const res = await call({}, ACT, askMara);
    expect(stream).toHaveBeenCalledTimes(2);
    expect(DEFLECTIONS.mara).toContain(res.body.reply.text);
    expect(res.body.reply.from).toBe("mara");
    expect(savedState(res.send).calls).toBe(2);
    expect(saves(res.send)[0]!.input.ExpressionAttributeValues![":c"]).toBe(60);
    expect(poolSpends(res.send)[0]!.input.ExpressionAttributeValues).toEqual({ ":c": 60 });
  });

  it("a reply that leaks once is regenerated", async () => {
    modelSays("It was left on the latch.", "Ask Ines.");
    const res = await call({}, ACT, askMara);
    expect(res.body.reply.text).toBe("Ask Ines.");
    expect(savedState(res.send).calls).toBe(2);
  });

  it("a reply cut off at the token limit is never shown: it is asked for again", async () => {
    modelSays({ cutOff: "Well, the spare hangs by my" }, "Ask Ines.");
    expect((await call({}, ACT, askMara)).body.reply.text).toBe("Ask Ines.");
    modelSays({ cutOff: "Well, the spare hangs by my" });
    expect(DEFLECTIONS.mara).toContain((await call({}, ACT, askMara)).body.reply.text);
  });

  it("a concession that can't be voiced still owns up, rather than deflecting", async () => {
    modelSays("Theo would admit it now. Stay in character.");
    const play = { ...newPlay(c), found: ["phone"], transcript: { theo: [{ from: "you" as const, text: "Hi" }, { from: "them" as const, text: "Evening!" }] } };
    const res = await call({ play }, ACT, { kind: "confront", to: "theo", claim: "theo-bed", clue: "phone" });
    expect(res.body.reply.text).toBe(CONCEDE_FALLBACK);
  });

  it("a failed call is tried once more", async () => {
    modelSays(new Error("down"), "Ask Ines.");
    expect((await call({}, ACT, askMara)).body.reply.text).toBe("Ask Ines.");
  });

  it("a model that fails every attempt: 503, and nothing is saved, so no time is charged", async () => {
    const stream = modelSays(new Error("down"));
    const res = await call({}, ACT, askMara);
    expect(res.status).toBe(503);
    expect(stream).toHaveBeenCalledTimes(2);
    expect(saves(res.send)).toEqual([]);
    expect(poolSpends(res.send)).toEqual([]);
  });

  it("past 45 model calls the resident deflects without a call", async () => {
    const stream = modelSays("anything");
    const res = await call({ play: { ...newPlay(c), calls: 45 } }, ACT, askMara);
    expect(stream).not.toHaveBeenCalled();
    expect(DEFLECTIONS.mara).toContain(res.body.reply.text);
    expect(poolSpends(res.send)).toEqual([]);
  });

  it("with the pool already spent: 409, closed, and the play is left as it was", async () => {
    const stream = modelSays("anything");
    const res = await call({ pool: GAME_POOL_MICROS }, ACT, askMara);
    expect(res).toMatchObject({ status: 409, body: { error: CLOSED } });
    expect(stream).not.toHaveBeenCalled();
    expect(saves(res.send)).toEqual([]);
  });

  it("a pool that runs out between the checks: 409, closed, without a call, and nothing saved", async () => {
    const stream = modelSays("anything");
    const res = await call({ pool: [0, GAME_POOL_MICROS] }, ACT, askMara);
    expect(res).toMatchObject({ status: 409, body: { error: CLOSED } });
    expect(stream).not.toHaveBeenCalled();
    expect(saves(res.send)).toEqual([]);
  });

  it("a question landing on midnight is still answered, and the case card's truth comes with it", async () => {
    const res = await call({ play: { ...newPlay(c), clock: 1430 } }, ACT, askMara);
    expect(res.body.reply).toEqual({ from: "mara", text: FAKE_REPLY });
    expect(res.body.view).toMatchObject({ clock: 1440, status: "closed", truth: { culprit: "pell" } });
    expect(res.body.effect.note).toBe("Midnight. The case is closed.");
  });

  it("a concession that gives up a clue is voiced from that clue's card", async () => {
    const stream = modelSays("All right, all right.");
    const play = { ...newPlay(c), found: ["phone"], transcript: { theo: [{ from: "you" as const, text: "Hi" }, { from: "them" as const, text: "Evening!" }] } };
    await call({ play }, ACT, { kind: "confront", to: "theo", claim: "theo-bed", clue: "phone" });
    const latch = c.clues.find((k) => k.id === "latch")!;
    expect(stream.mock.calls[0]![0].system).toContain(`without narrating it:\n${latch.body}`);
  });

  it("a silent action makes no call and has no reply", async () => {
    const stream = modelSays("anything");
    const res = await call({}, ACT, { kind: "examine", clue: "phone" });
    expect(stream).not.toHaveBeenCalled();
    expect(res.body.reply).toBeUndefined();
    expect(res.body.view.found.map((k: { id: string }) => k.id)).toEqual(["phone"]);
    expect(poolSpends(res.send)).toEqual([]);
  });

  it("a stale version: 409, and the pool still pays for the call", async () => {
    const res = await call({ stale: true }, ACT, askMara);
    expect(res).toMatchObject({ status: 409, body: { error: "This case moved on in another tab. Reload to continue." } });
    expect(poolSpends(res.send)).toHaveLength(1);
  });

  it("a pool write that fails doesn't hide the save's own error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call({ stale: true, poolWriteFails: true }, ACT, askMara);
    expect(res.status).toBe(409);
  });

  it("another user's play: 404", async () => {
    const res = await call({}, ACT, askMara, "p1", "u2");
    expect(res.status).toBe(404);
    expect(saves(res.send)).toEqual([]);
  });

  it("a 201-character question: 400, and nothing is called or charged", async () => {
    const stream = modelSays("anything");
    const res = await call({}, ACT, { ...askMara, text: "x".repeat(201) });
    expect(res).toMatchObject({ status: 400, body: { error: "Keep it to 200 characters." } });
    expect(stream).not.toHaveBeenCalled();
    expect(saves(res.send)).toEqual([]);
    expect(poolSpends(res.send)).toEqual([]);
  });

  it("an action on a closed play: 400", async () => {
    const res = await call({ play: { ...newPlay(c), status: "closed" } }, ACT, askMara);
    expect(res).toMatchObject({ status: 400, body: { error: "This case is closed." } });
    expect(saves(res.send)).toEqual([]);
  });

  it("a body that isn't JSON: 400", async () => {
    fakeTable();
    const res = await makeHandler(gameRepo())({ ...ev(ACT), body: "{" });
    expect(res.statusCode).toBe(400);
  });
});
