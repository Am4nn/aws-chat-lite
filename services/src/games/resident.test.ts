import { describe, expect, it } from "vitest";
import { gateway } from "../models/index.js";
import type { ModelChunk } from "../models/gateway.js";
import { tuesdayTakings as c } from "./cases/tuesday-takings.js";
import { newPlay, type PlayState } from "./engine.js";
import { DEFLECTION, leaks, RESIDENT_BRIEF, residentRequest } from "./resident.js";

const resident = (id: string) => c.residents.find((r) => r.id === id)!;
const withTranscript = (n: number): PlayState => ({
  ...newPlay(c),
  transcript: {
    mara: Array.from({ length: n }, (_, i) => [
      { from: "you" as const, text: `question ${i}` },
      ...(i < n - 1 ? [{ from: "them" as const, text: `answer ${i}` }] : []),
    ]).flat(),
  },
});

describe("residentRequest", () => {
  const req = residentRequest(c, withTranscript(1), { to: "mara" });

  it("is built from the resident's persona and knowledge", () => {
    expect(req.system.startsWith(RESIDENT_BRIEF)).toBe(true);
    expect(req.system).toContain(resident("mara").persona);
    for (const fact of resident("mara").knows) expect(req.system).toContain(fact);
  });

  it("leaves out the culprit, the proof and what others know", () => {
    for (const fact of resident("pell").knows) expect(req.system).not.toContain(fact);
    for (const link of c.links.filter((l) => c.proofSets.flat().includes(l.id))) expect(req.system).not.toContain(link.text);
  });

  it("shows only the clues the player has found", () => {
    const clue = (id: string) => c.clues.find((k) => k.id === id)!;
    const before = residentRequest(c, newPlay(c), { to: "mara" }).system;
    const after = residentRequest(c, { ...newPlay(c), found: ["phone"] }, { to: "mara" }).system;
    expect(before).not.toContain(clue("phone").body);
    expect(after).toContain(clue("phone").title);
    expect(after).toContain(clue("phone").body);
    expect(after).not.toContain(clue("ledger").body);
  });

  it("marks a broken claim as shown false", () => {
    const claim = resident("theo").claims.find((k) => k.id === "theo-bed")!;
    expect(residentRequest(c, newPlay(c), { to: "theo" }).system).not.toContain(claim.text);
    const system = residentRequest(c, { ...newPlay(c), broken: ["theo-bed"] }, { to: "theo" }).system;
    expect(system).toContain(`"${claim.text}" (shown to be false)`);
  });

  it("Ines keeps the banding back until she has been shown the drawer or the wrappers", () => {
    const before = residentRequest(c, newPlay(c), { to: "ines" }).system;
    expect(before).toContain("42 crowns");
    expect(before).not.toMatch(/\bband|wrapper/i);
    const banding = c.clues.find((k) => k.id === "banding")!;
    expect(residentRequest(c, { ...newPlay(c), found: ["drawer", "banding"] }, { to: "ines" }).system).toContain(banding.body);
  });

  it("gives Pell his own guilt", () => {
    const pell = residentRequest(c, newPlay(c), { to: "pell" });
    for (const fact of resident("pell").knows) expect(pell.system).toContain(fact);
  });

  it("sends at most the last 6 exchanges, starting with the player", () => {
    const { messages } = residentRequest(c, withTranscript(10), { to: "mara" });
    expect(messages).toHaveLength(11);
    expect(messages[0]).toMatchObject({ role: "user", text: "question 4" });
    expect(messages.at(-1)).toMatchObject({ role: "user", text: "question 9" });
    expect(messages[1]).toMatchObject({ role: "assistant", text: "answer 4" });
  });

  it("asks for a cheap, cached, tool-free reply", () => {
    expect(req).toMatchObject({ model: "claude-haiku-5-5", cache: true, tools: [], maxTokens: 200 });
  });

  it("tells the resident what the engine decided", () => {
    const plain = residentRequest(c, newPlay(c), { to: "mara" }).system;
    const concede = residentRequest(c, newPlay(c), { to: "mara", instruction: "concede" }).system;
    const deny = residentRequest(c, newPlay(c), { to: "mara", instruction: "deny" }).system;
    const cold = residentRequest(c, newPlay(c), { to: "mara", instruction: "cold" }).system;
    expect(concede).toContain("broken");
    expect(concede).toContain("admit it in character");
    expect(new Set([plain, concede, deny, cold]).size).toBe(4);
  });
});

describe("leaks", () => {
  it("blocks a hidden phrase until its clue is found, ignoring case", () => {
    const s = newPlay(c);
    expect(leaks(c, s, "The WRAPPERS went in the brazier")).toBe(true);
    expect(leaks(c, s, "He burned something")).toBe(true);
    expect(leaks(c, { ...s, found: ["wrappers"] }, "The wrappers went in the brazier")).toBe(false);
  });

  it("lets Ines speak of the wrappers she banded the takings in", () => {
    expect(leaks(c, newPlay(c), "I banded the takings in our wrappers.")).toBe(false);
  });
});

it("has an in-character deflection for every resident", () => {
  for (const r of c.residents) expect(DEFLECTION[r.id]).toBeTruthy();
});

it("a resident request through the fake model is plain text with no tool calls", async () => {
  const chunks: ModelChunk[] = [];
  for await (const chunk of gateway({ MODEL_GATEWAY: "fake" }).stream(residentRequest(c, withTranscript(1), { to: "mara" }))) chunks.push(chunk);
  expect(chunks.some((k) => k.type === "tool_call")).toBe(false);
  expect(chunks.some((k) => k.type === "text" && k.text.length > 0)).toBe(true);
});
