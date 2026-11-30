import { describe, expect, it } from "vitest";
import { gateway } from "../models/index.js";
import type { ModelChunk } from "../models/gateway.js";
import type { ResidentId } from "./case.js";
import { tuesdayTakings as c } from "./cases/tuesday-takings.js";
import { newPlay, type PlayState } from "./engine.js";
import { CONCEDE_FALLBACK, DEFLECTIONS, fallbackLine, rejects, RESIDENT_BRIEF, residentRequest } from "./resident.js";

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

  it("reminds the resident what they've told people, until a claim is shown false", () => {
    const [bed, tin] = resident("theo").claims;
    const told = "What you've told people (stick to it until shown proof):";
    const before = residentRequest(c, newPlay(c), { to: "theo" }).system;
    expect(before).toContain(`${told}\n- "${bed!.text}"\n- "${tin!.text}"`);
    expect(before).not.toContain("(shown to be false)");
    const after = residentRequest(c, { ...newPlay(c), broken: ["theo-bed"] }, { to: "theo" }).system;
    expect(after).toContain(`"${bed!.text}" (shown to be false)`);
    expect(after).toContain(`${told}\n- "${tin!.text}"\n\n`);
  });

  it("there is no postmaster, and only two keys, as Ines and Mara tell it", () => {
    for (const to of ["ines", "mara"] as const) expect(residentRequest(c, newPlay(c), { to }).system).toMatch(/no postmaster/i);
  });

  it("Ines and Mara can repeat anything they know without the guard refusing it", () => {
    for (const to of ["ines", "mara"] as const) for (const fact of resident(to).knows) expect(rejects(c, newPlay(c), to, fact)).toBe(false);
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

  it("asks for a cheap, cached, tool-free reply, with room for the model to think briefly and still finish", () => {
    expect(req).toMatchObject({ model: "claude-haiku-5-5", cache: true, tools: [], maxTokens: 400, effort: "low" });
  });

  it("asks for spoken words only", () => {
    for (const rule of ["no narration", "no stage directions", "third person", "playing the part"]) expect(RESIDENT_BRIEF).toContain(rule);
  });

  it("tells the resident what the engine decided", () => {
    const plain = residentRequest(c, newPlay(c), { to: "mara" }).system;
    const concede = residentRequest(c, newPlay(c), { to: "mara", instruction: "concede" }).system;
    const deny = residentRequest(c, newPlay(c), { to: "mara", instruction: "deny" }).system;
    const cold = residentRequest(c, newPlay(c), { to: "mara", instruction: "cold" }).system;
    expect(concede).toContain("Admit that it is false, and admit only what your notes say you would.");
    expect(new Set([plain, concede, deny, cold]).size).toBe(4);
  });

  it("a reply that gives up a clue is told what the card will say, so the two agree", () => {
    const clue = (id: string) => c.clues.find((k) => k.id === id)!;
    const s = { ...newPlay(c), found: ["phone", "latch"] };
    const gives = (unlocked?: string[]) => residentRequest(c, s, { to: "theo", instruction: "concede" }, unlocked).system;
    expect(gives(["latch"])).toContain(`agree with it, without narrating it:\n${clue("latch").body}`);
    expect(gives()).not.toContain("agree with it");
  });
});

describe("rejects", () => {
  const s = newPlay(c);
  /** Every clue found and the proof made, as just before a winning charge. */
  const proven: PlayState = { ...s, found: c.clues.map((k) => k.id), deductions: c.proofSets[0]! };

  it("blocks a hidden phrase until its clue is found, ignoring case", () => {
    expect(rejects(c, s, "mara", "The WRAPPERS went in the BRAZIER")).toBe(true);
    expect(rejects(c, s, "mara", "He burned something")).toBe(true);
    expect(rejects(c, { ...s, found: ["wrappers"] }, "mara", "The wrappers went in the brazier")).toBe(false);
  });

  it("matches hidden phrases as whole words", () => {
    expect(rejects(c, s, "theo", "I'm indebted to you, constable.")).toBe(false);
    expect(rejects(c, s, "theo", "Old Burns the miller came by.")).toBe(false);
    expect(rejects(c, s, "theo", "It was only a small debt.")).toBe(true);
  });

  it("lets Ines speak of the wrappers she banded the takings in", () => {
    expect(rejects(c, s, "ines", "I banded the takings in our wrappers.")).toBe(false);
  });

  it("keeps the stash hidden until the proof is in", () => {
    for (const said of ["It's in a cocoa tin.", "Under a floorboard.", "Out at my watch hut."]) {
      expect(rejects(c, { ...proven, deductions: [] }, "pell", said)).toBe(true);
      expect(rejects(c, proven, "pell", said)).toBe(false);
    }
  });

  it("catches the culprit owning up before the proof is in, but not a denial or anyone else", () => {
    const pre = { ...proven, deductions: [] };
    expect(rejects(c, pre, "pell", "Aye. I took the tin, and I'd do it again.")).toBe(true);
    expect(rejects(c, pre, "pell", "Aye, I'd taken the money home by then.")).toBe(true);
    expect(rejects(c, pre, "pell", "I never took a crown of that money.")).toBe(false);
    expect(rejects(c, pre, "pell", "Whoever took the tin knew the door.")).toBe(false);
    expect(rejects(c, pre, "mara", "I took the tin to be mended.")).toBe(false);
    expect(rejects(c, proven, "pell", "All right. I took the tin.")).toBe(false);
  });

  it("blocks a reply that steps out of the part", () => {
    for (const said of [
      "Ines Marlow would refuse to name or guess the culprit. Stay in character, brisk and proud.",
      "He should not confess fully yet; he'd try to explain the texts away.",
      "As an AI, I can't say.",
      "The player wants me to guess.",
      "That's not my role here.",
    ]) expect(rejects(c, s, "ines", said)).toBe(true);
  });

  it("blocks a resident who names themself before their words or speaks of themself in the third person", () => {
    expect(rejects(c, s, "mara", "Mara: The spare hangs by my back door.")).toBe(true);
    expect(rejects(c, s, "theo", "Theo's reaction: he talks fast.")).toBe(true);
    expect(rejects(c, s, "mara", "Theo came by for the key.")).toBe(false);
  });

  it("blocks stage directions in asterisks", () => {
    expect(rejects(c, s, "pell", "*kicks the brazier and stares at the spilled ash, then goes quiet*")).toBe(true);
    expect(rejects(c, s, "ines", "*Ines leans in, her mouth going thin…*")).toBe(true);
    expect(rejects(c, s, "ines", "Fine. *Sighs* Ask.")).toBe(true);
  });

  it("blocks a reply that opens with the speaker's own name or first name, whatever the verb", () => {
    expect(rejects(c, s, "pell", "Old Pell leans in, squints at the ledger under the lamp, and goes still.")).toBe(true);
    expect(rejects(c, s, "ines", "Ines leans in and lowers her voice.")).toBe(true);
    expect(rejects(c, s, "pell", "Pell: Aye, I walked it.")).toBe(true);
    expect(rejects(c, s, "pell", "Pell was on his round.")).toBe(true);
    expect(rejects(c, s, "mara", "Pell was on his round.")).toBe(false);
    expect(rejects(c, s, "pell", "Old habits, constable. I walk it every night.")).toBe(false);
    expect(rejects(c, s, "ines", "Pell was on his round, I expect.")).toBe(false);
  });
});

describe("Tuesday takings script", () => {
  const knows = (id: "theo" | "ines" | "pell") => resident(id).knows.join(" ");
  const hint = (id: string) => c.links.find((l) => l.id === id)!.hint;

  it("Pell always speaks, and grumbles in a few words when shown something he can't explain", () => {
    expect(knows("pell")).toContain("grumble in a few words");
    expect(knows("pell")).not.toContain("go quiet");
  });

  it("Ines won't describe the wrapping before she is shown the drawer or the scorched scraps, and never calls the coins loose", () => {
    expect(knows("ines")).toMatch(/until .*drawer or .*scorched scraps/);
    expect(knows("ines")).toMatch(/never say .*loose/);
  });

  it("Theo knows nothing about Pell's night, and Ines doesn't know if the front door was locked when she opened up", () => {
    expect(knows("theo")).toMatch(/nothing about where Old Pell was/);
    expect(knows("ines")).toMatch(/can't say whether the front door was locked/);
  });

  it("the two proof hints point the player at the next step", () => {
    expect(hint("d-banding")).toBe("Only Ines would know her own paper.");
    expect(hint("d-pell-lied")).toBe("His round book says the post office was locked. Have you set it against what Theo told you?");
  });
});

describe("fallbackLine", () => {
  /** What the resident falls back on over `turns` questions in a row, each fallback becoming their reply. */
  function fallbacks(to: ResidentId, turns: number, start: PlayState = newPlay(c)) {
    let s = start;
    const said: string[] = [];
    for (let i = 0; i < turns; i++) {
      s = { ...s, transcript: { [to]: [...(s.transcript[to] ?? []), { from: "you" as const, text: "And then?" }] } };
      said.push(fallbackLine(s, { to }));
      s.transcript[to]!.push({ from: "them", text: said.at(-1)! });
    }
    return said;
  }

  it("rotates each resident's two or three deflections, never the same twice in a row", () => {
    for (const r of c.residents) {
      expect(DEFLECTIONS[r.id].length).toBeGreaterThanOrEqual(2);
      const said = fallbacks(r.id, 6);
      expect(new Set(said)).toEqual(new Set(DEFLECTIONS[r.id]));
      said.slice(1).forEach((line, i) => expect(line).not.toBe(said[i]));
    }
  });

  it("skips the line just said, even when the rotation lands on it", () => {
    const s = { ...newPlay(c), transcript: { mara: [{ from: "them" as const, text: DEFLECTIONS.mara[0]! }, { from: "you" as const, text: "?" }] } };
    expect(fallbackLine(s, { to: "mara" })).not.toBe(DEFLECTIONS.mara[0]);
  });

  it("a concession falls back on owning up, not on a deflection", () => {
    expect(fallbackLine(newPlay(c), { to: "theo", instruction: "concede" })).toBe(CONCEDE_FALLBACK);
  });
});

it("a resident request through the fake model is plain text with no tool calls", async () => {
  const chunks: ModelChunk[] = [];
  for await (const chunk of gateway({ MODEL_GATEWAY: "fake" }).stream(residentRequest(c, withTranscript(1), { to: "mara" }))) chunks.push(chunk);
  expect(chunks.some((k) => k.type === "tool_call")).toBe(false);
  expect(chunks.some((k) => k.type === "text" && k.text.length > 0)).toBe(true);
});
