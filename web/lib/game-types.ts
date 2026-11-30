/** Hollow Creek as the games API sends it. The server is the authority; these mirror only what the screens read. */

export type ResidentId = "theo" | "mara" | "ines" | "pell";
export type LocationId = "clockshop" | "lantern" | "post" | "board";

export type Clue = {
  id: string;
  title: string;
  kind: "message" | "document" | "object" | "testimony";
  body: string;
  foundAt?: LocationId;
};

export type Link = { id: string; clues: [string, string]; text: string };

export type CasePublic = {
  id: string;
  title: string;
  intro: string;
  locations: { id: LocationId; name: string }[];
  residents: { id: ResidentId; name: string; location: LocationId; suggested: [string, string, string] }[];
  /** Only the clues lying somewhere to examine; what residents give up stays hidden until it's found. */
  clues: { id: string; title: string; kind: Clue["kind"]; foundAt: LocationId }[];
  /** How many clues only talking uncovers; their titles stay hidden until found. */
  uncoverCount: number;
};

export type Line = { from: "you" | "them"; text: string };

export type PlayView = {
  playId: string;
  /** Minutes since 00:00 on the town clock: the evening starts at 18:00 (1080) and the case closes at midnight (1440). */
  clock: number;
  status: "open" | "solved" | "closed";
  found: Clue[];
  deductions: Link[];
  /** Ids of the claims the player has broken. */
  broken: string[];
  cold: ResidentId[];
  claims: Partial<Record<ResidentId, { id: string; text: string }[]>>;
  transcript: Partial<Record<ResidentId, Line[]>>;
  accusations: { who: ResidentId; deductions: string[]; result: "wrong" | "unproven" | "solved" }[];
  /** Only once the case has ended. The timeline has one moment per line. */
  truth?: { culprit: ResidentId; timeline: string };
};

export type Action =
  | { kind: "examine"; clue: string }
  | { kind: "ask"; to: ResidentId; text: string }
  | { kind: "present"; to: ResidentId; clue: string }
  | { kind: "confront"; to: ResidentId; claim: string; clue: string }
  | { kind: "link"; a: string; b: string }
  | { kind: "accuse"; who: ResidentId; deductions: string[] };

export type ActionResult = {
  view: PlayView;
  reply?: { from: ResidentId; text: string };
  effect: { deduction?: Link; unlocked?: string[]; note?: string };
};

export type Game = { case: CasePublic; latest: PlayView | null; open: boolean };
