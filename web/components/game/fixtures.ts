import type { CasePublic, Clue, Link, PlayView } from "@/lib/game-types";

export const kase: CasePublic = {
  id: "c1",
  title: "The Lost Bell",
  intro: "The chapel bell went missing overnight.",
  locations: [
    { id: "clockshop", name: "The Clock Shop" },
    { id: "lantern", name: "The Lantern" },
    { id: "post", name: "The Post Office" },
    { id: "board", name: "The Notice Board" },
  ],
  residents: [
    { id: "theo", name: "Theo Bramble", location: "lantern", suggested: ["When did you close?", "Who came by?", "How's trade?"] },
    { id: "mara", name: "Mara Quill", location: "clockshop", suggested: ["Who has keys?", "Where were you?", "Anything moved?"] },
    { id: "ines", name: "Ines Marlow", location: "post", suggested: ["What was taken?", "Who has keys?", "Anything odd?"] },
    { id: "pell", name: "Old Pell", location: "board", suggested: ["Did you walk the round?", "See anyone?", "What's in your book?"] },
  ],
  clues: [
    { id: "phone", title: "Mara's phone", kind: "message", foundAt: "clockshop" },
    { id: "ledger", title: "The ledger", kind: "document", foundAt: "post" },
    { id: "drawer", title: "The drawer", kind: "object", foundAt: "post" },
  ],
  testimonyCount: 2,
};

export const phone: Clue = {
  id: "phone", title: "Mara's phone", kind: "message", foundAt: "clockshop",
  body: 'On the bench. Texts from Theo: 21:58 "you up?" · 22:14 This message was deleted · 22:16 "forget it".',
};
export const ledger: Clue = {
  id: "ledger", title: "The ledger", kind: "document", foundAt: "post",
  body: 'The last line is rubbed out and written over as "nothing", stamped at 22:17. Under it: "Theo owes 6".',
};

export const confession: Clue = { id: "latch", title: "A confession", kind: "testimony", body: 'Theo: "I left at 22:35."' };

export const deduction = (id: string, text: string, clues: [string, string] = ["phone", "ledger"]): Link => ({ id, clues, text });

export const openView = (over: Partial<PlayView> = {}): PlayView => ({
  playId: "p1", clock: 1080, status: "open", found: [], deductions: [], broken: [], cold: [], claims: {}, transcript: {},
  accusations: [], ...over,
});
