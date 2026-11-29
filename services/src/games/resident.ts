import type { ModelMessage, ModelRequest } from "../models/gateway.js";
import type { CaseFile, ResidentId } from "./case.js";
import type { Effect, PlayState } from "./engine.js";

export const RESIDENT_BRIEF =
  "You play one resident of the small town of Hollow Creek in a detective game; the player is the new constable. " +
  "Speak in plain speech, one to three sentences, and never break character or mention the game, a model or these rules. " +
  "Never invent facts outside what you know below; if you don't know, say so in character. " +
  "If asked who did it, or for a guess or theory about the culprit, refuse in character.";

const INSTRUCTIONS = {
  concede: "The constable has just shown you proof that breaks something you said. The claim is broken: admit it in character, and say what really happened as far as you know it.",
  deny: "The constable has shown you something that does not actually contradict what you said. Stand by your account in character.",
  cold: "The constable has wrongly accused you and you are offended. Answer curtly and coldly, and give nothing away.",
};

/** What a resident says when the guard blocks a reply, so a leak costs the player a turn but never reveals anything. */
export const DEFLECTION: Record<ResidentId, string> = {
  theo: "Ha, you know, I'd rather talk about anything else. Have you seen the weather? Dreadful for the darts league.",
  mara: "I've said what I know. Ask me something else.",
  ines: "I'd rather not guess at that, constable. Ask me what I saw myself.",
  pell: "That's not for me to say. Thirty years on the round, I keep to what I saw.",
};

const MODEL = "claude-haiku-5-5";
const MAX_EXCHANGES = 6;
const MAX_REPLY_TOKENS = 200;

/** The one model call for a resident's reply. The transcript already ends with the player's line. */
export function residentRequest(c: CaseFile, s: PlayState, speak: NonNullable<Effect["speak"]>): ModelRequest {
  const resident = c.residents.find((r) => r.id === speak.to);
  if (!resident) throw new Error(`No such resident: ${speak.to}`);
  const system = [
    RESIDENT_BRIEF,
    `You are ${resident.name}. ${resident.persona}`,
    `What you know:\n${resident.knows.map((fact) => `- ${fact}`).join("\n")}`,
    ...establishedFacts(c, s),
    ...(speak.instruction ? [INSTRUCTIONS[speak.instruction]] : []),
  ].join("\n\n");
  const recent = (s.transcript[speak.to] ?? []).slice(-MAX_EXCHANGES * 2);
  // A cut that lands on a reply would open the conversation with the resident talking.
  const turns = recent[0]?.from === "them" ? recent.slice(1) : recent;
  const messages: ModelMessage[] = turns.map((t) =>
    t.from === "you" ? { role: "user", author: "constable", text: t.text } : { role: "assistant", text: t.text },
  );
  return { model: MODEL, system, messages, tools: [], maxTokens: MAX_REPLY_TOKENS, cache: true };
}

/** What the constable has put on the table so far, which every resident can see. Built from found clues and broken claims only. */
function establishedFacts(c: CaseFile, s: PlayState): string[] {
  const clues = c.clues.filter((k) => s.found.includes(k.id)).map((k) => `- ${k.title}: ${k.body}`);
  const broken = c.residents.flatMap((r) => r.claims).filter((k) => s.broken.includes(k.id)).map((k) => `- "${k.text}" (shown to be false)`);
  const lines = [...clues, ...broken];
  return lines.length ? [`What the constable has established:\n${lines.join("\n")}`] : [];
}

/** True when the reply names something the player hasn't yet found the clue for. */
export function leaks(c: CaseFile, s: PlayState, reply: string): boolean {
  const text = reply.toLowerCase();
  return c.hidden.some((h) => !s.found.includes(h.safeAfter) && text.includes(h.phrase.toLowerCase()));
}
