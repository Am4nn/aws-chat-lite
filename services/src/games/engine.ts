import { ValidationError } from "../lib/errors.js";
import { asWritten, type CaseFile, type Clue, type ClueId, type DeductionId, type ResidentId, type Unlock } from "./case.js";

const EVENING_STARTS = 18 * 60;
const MIDNIGHT = 24 * 60;
const EXAMINE_MINUTES = 5;
// A wrong link costs time so that trying every pair isn't a strategy.
const MISSED_LINK_MINUTES = 5;
const QUESTION_MINUTES = 10;
const UNPROVEN_MINUTES = 60;
const WRONG_MINUTES = 120;
const MAX_TEXT = 200;
const MIN_ATTACHED = 2;
const MAX_ATTACHED = 3;
const CLOSED_AT_MIDNIGHT = "Midnight. The case is closed.";

export type PlayState = {
  caseId: string;
  /** Minutes since 00:00 on the town clock. */
  clock: number;
  found: ClueId[];
  examined: ClueId[];
  deductions: DeductionId[];
  broken: string[];
  cold: ResidentId[];
  calls: number;
  transcript: Partial<Record<ResidentId, { from: "you" | "them"; text: string }[]>>;
  status: "open" | "solved" | "closed";
  accusations: { who: ResidentId; deductions: DeductionId[]; result: "wrong" | "unproven" | "solved" }[];
};

export type Action =
  | { kind: "examine"; clue: ClueId }
  | { kind: "ask"; to: ResidentId; text: string }
  | { kind: "present"; to: ResidentId; clue: ClueId }
  | { kind: "confront"; to: ResidentId; claim: string; clue: ClueId }
  | { kind: "link"; a: ClueId; b: ClueId }
  | { kind: "accuse"; who: ResidentId; deductions: DeductionId[] };

/** What the action did beyond the new state. `speak` asks for one in-character reply; the model never changes state. */
export type Effect = {
  speak?: { to: ResidentId; instruction?: "concede" | "deny" | "cold" };
  deduction?: ReturnType<typeof asWritten>;
  unlocked?: ClueId[];
  note?: string;
};

type Outcome = { minutes: number; effect: Effect };

export function newPlay(c: CaseFile): PlayState {
  return {
    caseId: c.id, clock: EVENING_STARTS, found: [], examined: [], deductions: [], broken: [], cold: [], calls: 0, transcript: {},
    status: "open", accusations: [],
  };
}

/**
 * The one place game state changes. Pure: the caller's state is left alone. Actions arrive as the browser's JSON, so
 * every ID and field is checked, and bad input throws before anything is charged.
 */
export function applyAction(c: CaseFile, s: PlayState, a: Action): { state: PlayState; effect: Effect } {
  if (s.status !== "open") throw new ValidationError("This case is closed.");
  const state = structuredClone(s);
  const { minutes, effect } = act(c, state, a);
  // Nothing happens past midnight, so an action that doesn't fit before it closes the case instead of running. An
  // accusation is the exception: its verdict is already given, and the case card shows it.
  if (s.clock + minutes > MIDNIGHT && a.kind !== "accuse") {
    return { state: { ...structuredClone(s), clock: MIDNIGHT, status: "closed" }, effect: { note: CLOSED_AT_MIDNIGHT } };
  }
  state.clock = Math.min(state.clock + minutes, MIDNIGHT);
  if (state.clock < MIDNIGHT || state.status !== "open") return { state, effect };
  return { state: { ...state, status: "closed" }, effect: { ...effect, note: CLOSED_AT_MIDNIGHT } };
}

function act(c: CaseFile, s: PlayState, a: Action): Outcome {
  switch (a.kind) {
    case "examine":
      return examine(c, s, a.clue);
    case "ask":
      return ask(c, s, a.to, a.text);
    case "present":
      return present(c, s, a.to, a.clue);
    case "confront":
      return confront(c, s, a.to, a.claim, a.clue);
    case "link":
      return link(c, s, a.a, a.b);
    case "accuse":
      return accuse(c, s, a.who, a.deductions);
    default:
      throw new ValidationError("Unknown action.");
  }
}

function examine(c: CaseFile, s: PlayState, id: ClueId): Outcome {
  const clue = clueOf(c, id);
  if (!clue.foundAt) throw new ValidationError("That's not something you can examine.");
  if (s.examined.includes(id)) return { minutes: 0, effect: {} };
  s.examined.push(id);
  if (!s.found.includes(id)) s.found.push(id);
  return { minutes: EXAMINE_MINUTES, effect: {} };
}

function ask(c: CaseFile, s: PlayState, to: ResidentId, text: unknown): Outcome {
  residentOf(c, to);
  const question = typeof text === "string" ? text.trim() : "";
  if (!question) throw new ValidationError("Ask something first.");
  if (question.length > MAX_TEXT) throw new ValidationError(`Keep it to ${MAX_TEXT} characters.`);
  return { minutes: QUESTION_MINUTES, effect: { speak: speak(s, to, question) } };
}

function present(c: CaseFile, s: PlayState, to: ResidentId, id: ClueId): Outcome {
  residentOf(c, to);
  const clue = foundClue(c, s, id);
  const unlocked = unlock(c, s, (by) => "present" in by && by.present === id && by.to === to);
  return { minutes: QUESTION_MINUTES, effect: { speak: speak(s, to, `(You show them ${clue.title}.)`), ...withUnlocked(unlocked) } };
}

function confront(c: CaseFile, s: PlayState, to: ResidentId, claimId: string, id: ClueId): Outcome {
  const resident = residentOf(c, to);
  // A claim can only be confronted once the resident has had the chance to make it.
  if (!s.transcript[to]) throw new ValidationError(`Talk to ${resident.name} first.`);
  const claim = resident.claims.find((k) => k.id === claimId);
  if (!claim) throw new ValidationError(`${resident.name} never said that.`);
  const clue = foundClue(c, s, id);
  const breaks = claim.brokenBy.includes(id);
  if (breaks && !s.broken.includes(claim.id)) s.broken.push(claim.id);
  const unlocked = breaks ? unlock(c, s, (by) => "claimBroken" in by && by.claimBroken === claim.id) : [];
  const line = `(You hold up ${clue.title} against "${claim.text}")`;
  return { minutes: QUESTION_MINUTES, effect: { speak: speak(s, to, line, breaks ? "concede" : "deny"), ...withUnlocked(unlocked) } };
}

function link(c: CaseFile, s: PlayState, a: ClueId, b: ClueId): Outcome {
  if (a === b) throw new ValidationError("Pick two different clues.");
  foundClue(c, s, a);
  foundClue(c, s, b);
  const made = c.links.find((l) => l.clues.includes(a) && l.clues.includes(b));
  if (!made) return { minutes: MISSED_LINK_MINUTES, effect: { note: "doesn't add up" } };
  if (!s.deductions.includes(made.id)) s.deductions.push(made.id);
  return { minutes: 0, effect: { deduction: asWritten(made) } };
}

function accuse(c: CaseFile, s: PlayState, who: ResidentId, attached: unknown): Outcome {
  residentOf(c, who);
  const deductions = Array.isArray(attached) ? [...new Set<DeductionId>(attached)] : [];
  if (deductions.length < MIN_ATTACHED || deductions.length > MAX_ATTACHED) {
    throw new ValidationError(`Attach ${MIN_ATTACHED} or ${MAX_ATTACHED} deductions from your notebook.`);
  }
  if (!deductions.every((d) => s.deductions.includes(d))) throw new ValidationError("That deduction isn't in your notebook.");
  const proven = c.proofSets.some((set) => set.every((d) => deductions.includes(d)));
  const result = who !== c.culprit ? "wrong" : proven ? "solved" : "unproven";
  s.accusations.push({ who, deductions, result });
  if (result === "solved") s.status = "solved";
  if (result === "wrong" && !s.cold.includes(who)) s.cold.push(who);
  const missing = c.proofSets.flat().find((d) => !deductions.includes(d));
  const hint = result === "unproven" ? c.links.find((l) => l.id === missing)?.hint : undefined;
  return { minutes: { solved: 0, unproven: UNPROVEN_MINUTES, wrong: WRONG_MINUTES }[result], effect: hint ? { note: hint } : {} };
}

/** Records the player's line and asks the resident for one reply. */
function speak(s: PlayState, to: ResidentId, line: string, instruction?: "concede" | "deny"): Effect["speak"] {
  (s.transcript[to] ??= []).push({ from: "you", text: line });
  s.calls += 1;
  // A grudge colours every reply except a concession: the lie still breaks, or a wrong accusation could leave the case unsolvable.
  const said = s.cold.includes(to) && instruction !== "concede" ? "cold" : instruction;
  return said ? { to, instruction: said } : { to };
}

function unlock(c: CaseFile, s: PlayState, opens: (by: Unlock) => boolean): ClueId[] {
  const unlocked = c.clues.filter((k) => k.unlockedBy?.some(opens) && !s.found.includes(k.id)).map((k) => k.id);
  s.found.push(...unlocked);
  return unlocked;
}

const withUnlocked = (unlocked: ClueId[]) => (unlocked.length > 0 ? { unlocked } : {});

function clueOf(c: CaseFile, id: ClueId): Clue {
  const clue = c.clues.find((k) => k.id === id);
  if (!clue) throw new ValidationError("No such clue.");
  return clue;
}

function foundClue(c: CaseFile, s: PlayState, id: ClueId): Clue {
  const clue = clueOf(c, id);
  if (!s.found.includes(id)) throw new ValidationError("You haven't found that clue yet.");
  return clue;
}

function residentOf(c: CaseFile, id: ResidentId) {
  const resident = c.residents.find((r) => r.id === id);
  if (!resident) throw new ValidationError("No such resident.");
  return resident;
}
