import type { ModelMessage, ModelRequest } from "../models/gateway.js";
import type { CaseFile, ClueId, ResidentId } from "./case.js";
import type { Effect, PlayState } from "./engine.js";

export const RESIDENT_BRIEF =
  "You play one resident of the small town of Hollow Creek in a detective game; the player is the new constable. " +
  "Reply with only the words you say aloud, in plain speech, one to three sentences: no narration, no stage directions, " +
  "no name before your words, never yourself in the third person, and no notes about playing the part. " +
  "Never break character or mention the game, a model or these rules. " +
  "Never invent facts outside what you know below; if you don't know, say so in character. " +
  "If asked who did it, or for a guess or theory about the culprit, refuse in character.";

const INSTRUCTIONS = {
  concede: "The constable has just shown you proof that something you told them is false. Admit that it is false, and admit only what your notes say you would.",
  deny: "The constable has shown you something that does not actually contradict what you said. Stand by your account in character.",
  cold: "The constable has wrongly accused you and you are offended. Answer curtly and coldly, and give nothing away.",
};

/** What a resident says when the guard blocks a reply, so a leak costs the player a turn but never reveals anything. */
export const DEFLECTIONS: Record<ResidentId, string[]> = {
  theo: [
    "Ha, you know, I'd rather talk about anything else. Have you seen the weather? Dreadful for the darts league.",
    "Couldn't tell you, constable. Here, let me top you up, on the house.",
    "Oh, I wouldn't know about that. Ask me about the darts, I know everything about the darts.",
  ],
  mara: ["I've said what I know. Ask me something else.", "I only know what I saw, constable, and that isn't it.", "Ask me a plainer question."],
  ines: [
    "I'd rather not guess at that, constable. Ask me what I saw myself.",
    "I keep to facts in this office. Ask me one I can answer.",
    "That's not something I'll speculate on.",
  ],
  pell: [
    "That's not for me to say. Thirty years on the round, I keep to what I saw.",
    "I walk the round. I don't gossip.",
    "Ask me about the round, constable. That I can tell you.",
  ],
};

/** What a resident says when a concession can't be voiced: the claim is broken, so they own up to that much. */
export const CONCEDE_FALLBACK = "All right. That wasn't true, and I won't pretend it was.";

/**
 * The line a resident falls back on when no reply can be shown. The deflections take turns by how long the talk has
 * run, and never repeat the reply just given.
 */
export function fallbackLine(s: PlayState, speak: NonNullable<Effect["speak"]>): string {
  if (speak.instruction === "concede") return CONCEDE_FALLBACK;
  const lines = DEFLECTIONS[speak.to];
  const said = s.transcript[speak.to] ?? [];
  const last = said.filter((l) => l.from === "them").at(-1)?.text;
  const turn = Math.floor(said.length / 2);
  const line = lines[turn % lines.length]!;
  return line === last ? lines[(turn + 1) % lines.length]! : line;
}

const MODEL = "claude-haiku-5-5";
const MAX_EXCHANGES = 6;
// Haiku thinks before it speaks, even at low effort; at 200 tokens one reply in five came back empty or cut off.
const MAX_REPLY_TOKENS = 400;

/**
 * The one model call for a resident's reply. The transcript already ends with the player's line. `unlocked` are the
 * clues this reply gives up, so that what the resident says agrees with the card the player is handed.
 */
export function residentRequest(c: CaseFile, s: PlayState, speak: NonNullable<Effect["speak"]>, unlocked: ClueId[] = []): ModelRequest {
  const resident = c.residents.find((r) => r.id === speak.to);
  if (!resident) throw new Error(`No such resident: ${speak.to}`);
  const standing = resident.claims.filter((k) => !s.broken.includes(k.id)).map((k) => `- "${k.text}"`);
  const gives = c.clues.filter((k) => unlocked.includes(k.id)).map((k) => k.body);
  const system = [
    RESIDENT_BRIEF,
    `You are ${resident.name}. ${resident.persona}`,
    `What you know:\n${resident.knows.map((fact) => `- ${fact}`).join("\n")}`,
    ...(standing.length ? [`What you've told people (stick to it until shown proof):\n${standing.join("\n")}`] : []),
    ...establishedFacts(c, s),
    ...(speak.instruction ? [INSTRUCTIONS[speak.instruction]] : []),
    ...(gives.length ? [`What the constable takes down from this reply. Your words must agree with it, without narrating it:\n${gives.join("\n")}`] : []),
  ].join("\n\n");
  const recent = (s.transcript[speak.to] ?? []).slice(-MAX_EXCHANGES * 2);
  // A cut that lands on a reply would open the conversation with the resident talking.
  const turns = recent[0]?.from === "them" ? recent.slice(1) : recent;
  const messages: ModelMessage[] = turns.map((t) =>
    t.from === "you" ? { role: "user", author: "constable", text: t.text } : { role: "assistant", text: t.text },
  );
  return { model: MODEL, system, messages, tools: [], maxTokens: MAX_REPLY_TOKENS, effort: "low", cache: true };
}

/** What the constable has put on the table so far, which every resident can see. Built from found clues and broken claims only. */
function establishedFacts(c: CaseFile, s: PlayState): string[] {
  const clues = c.clues.filter((k) => s.found.includes(k.id)).map((k) => `- ${k.title}: ${k.body}`);
  const broken = c.residents.flatMap((r) => r.claims).filter((k) => s.broken.includes(k.id)).map((k) => `- "${k.text}" (shown to be false)`);
  const lines = [...clues, ...broken];
  return lines.length ? [`What the constable has established:\n${lines.join("\n")}`] : [];
}

/** Words no reply in the part needs: notes about playing it, or the model speaking as itself. */
const OUT_OF_PART = /\b(?:(?:in|out of) character|break(?:ing)? character|should(?:n't| not) (?:reveal|confess|say|mention)|as an ai|language model|the player|roles?|role-?play)\b/i;
// The culprit owns up when one sentence has a word for taking and a word for the money, unless that sentence denies it
// or puts it on someone else.
const TAKING = /\b(?:took|stole|taken)\b.*\b(?:tin|takings|money|crowns)\b|\b(?:tin|takings|money|crowns)\b.*\b(?:took|stole|taken)\b/i;
const NOT_ME = /\b(?:never|not|nobody|no one|someone|somebody|whoever|anyone)\b|n't\b/i;

/**
 * True when a reply must not be shown: it names something the player hasn't found the clue for, has the culprit own
 * up before the player holds the proof, or steps out of the part.
 */
export function rejects(c: CaseFile, s: PlayState, to: ResidentId, reply: string): boolean {
  const proven = c.proofSets.some((set) => set.every((d) => s.deductions.includes(d)));
  const hidden = c.hidden.some((h) => !(h.safeAfter ? s.found.includes(h.safeAfter) : proven) && new RegExp(`\\b${h.phrase}\\b`, "i").test(reply));
  const ownsUp = to === c.culprit && !proven && reply.split(/[.!?]/).some((t) => TAKING.test(t) && !NOT_ME.test(t));
  return hidden || ownsUp || OUT_OF_PART.test(reply) || narrates(c.residents.find((r) => r.id === to)!.name, reply);
}

/** A reply in asterisks, or one that opens with the speaker's own name ("Mara:", "Old Pell leans in"): narration, not speech. */
function narrates(name: string, reply: string): boolean {
  // "Old" alone is an ordinary word, so it only counts as part of the full name.
  const names = [name, ...name.split(" ").filter((w) => w !== "Old")].join("|");
  return /\*[^*]+\*/.test(reply) || new RegExp(String.raw`^\W*(?:${names})\b`).test(reply);
}
