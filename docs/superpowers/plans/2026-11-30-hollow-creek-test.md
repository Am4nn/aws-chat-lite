# Hollow Creek Test Case Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a new chat-lite home page and a playable, hand-written Hollow Creek detective case at `/play`, with a server-side game engine, cheap-model residents, and a capped game budget.

**Architecture:**
- **Engine and data.** A pure game engine (`services/src/games/engine.ts`) owns all state: clock, clues, links, broken lies and the verdict. A `games` Lambda loads and saves a play item, applies one action through the engine, and voices residents with `claude-haiku-5-5` behind a leak guard.
- **Web.** The web app gets a home page at `/` and a `/play` route made of in-world components: map, talk, desk, accuse and case card. These call new allowlisted BFF routes.
- **Infra.** A new `infra/lib/games.ts` adds the Lambda with key-prefix table rights and read access to the model-keys secret.

**Tech Stack:** TypeScript (strict), Next.js 16 App Router, vitest 5, AWS CDK (Lambda Node 22, HTTP API + JWT authorizer, DynamoDB single table), Anthropic through chat-lite's model gateway, Blender 5.2 for art.

**Spec:** `docs/superpowers/specs/2026-11-30-hollow-creek-test-design.md`

## Global Constraints
- Follow `CLAUDE.md`:
  - Least code, no dead exports (knip), comments only for *why*, never mention plans or steps in code.
  - TDD, the full suite green, `npm run check` clean.
  - Serverless only.
- Services ESM imports use `.js` suffixes. Web imports use `@/`.
- Clock: the case runs **18:00 to 24:00**.
  - Each question, Present or Confront costs **10 min**.
  - Examining a clue costs **5 min** and makes no model call.
  - A wrong accusation costs **120 min** and the accused turns cold.
  - Right culprit, unproven: **60 min**, no grudge.
- Free text is capped at **200 characters**.
- At most **45 model calls per play**, counting leak retries.
- At most **3 plays per user per day**.
- Game budget: **$10 a month** across all players (`10_000_000` micros), kept separate from room budgets. When it's spent, the game shows "Hollow Creek is closed until next month".
- Residents use model **`claude-haiku-5-5`**, `cache: true`, and see the last **6** exchanges with that resident plus the facts the player has established.
- Residents get no tools. The model never changes state.
- The browser never decides game state. Every view the server returns hides the solution and unfound clues until the play ends.
- Look:
  - in-world objects, no generic panels, glows, gradients or default fonts
  - fonts: Nanum Pen Script (constable), Cedarville Cursive (Ines), Reenie Beanie (Theo), Archivo Narrow (printed forms)
  - one warm lamp key light, with shadows that agree with it
  - town map first view under **1.5 MB**, and 60 fps when dragging on an average laptop
- Sign-in is required for `/` and `/play`, and no room is needed to play.
- Commit trailer:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01WeDhxLeoFE159fPGSoGCfu
  ```
- Scan the staged diff for secrets before every commit.

## Review Focus
1. **Double-submit.** Two action requests for the same play arriving together (a double click). Expected: one applies and the other gets 409, so the clock is never charged twice. Test: Task 5, conditional `version` write.
2. **Clock runs out mid-action.** An action that would push the clock past 24:00. Expected: the play closes with the truth revealed and no model call is made. Test: Task 2.
3. **The model returns the culprit's name or a hidden fact before the clue is found.** Expected: one regeneration, then the deflection line, and the play still charges one question. Test: Task 3 and Task 5.
4. **Budget pool spent, or the 3-a-day limit hit.** Expected: starting a play returns 409 with the closed text (pool spent) or the daily-limit text, and asking returns the closed text without calling the model. Test: Task 5.
5. **Oversized or empty input.** Free text over 200 characters, unknown resident or clue IDs, linking a clue to itself, or accusing with no deductions. Expected: 400 `ValidationError`, nothing charged. Test: Task 2 and Task 5.

---

### Task 1: Home page and home icon

**Files:**
- Modify: `web/app/page.tsx`
- Modify: `web/app/page.test.tsx`
- Create: `web/components/home/RoomList.tsx`
- Create: `web/components/home/GameCard.tsx`
- Modify: `web/components/shell/Sidebar.tsx` (top row, around `:63-73`)
- Modify: `web/components/shell/Sidebar.test.tsx`
- Create: `web/public/game-art/street-map.webp` (copied and compressed from `.superpowers/brainstorm/hollow-creek-lookdev/street-v11-final-1920x1080.png`, under 400 KB)
- Modify: `infra/lib/web.test.ts` (`:53-55` behaviour list gets `/game-art/*`)

**Interfaces:**
- Consumes: `serverApi<Me>("/me")`, `serverApi<{rooms: RoomSummary[]}>("/rooms")`, `<CreateRoom />`, `buttonClass()`, `ADMIN_EMAIL`, `roomRequest()`.
- Produces: `RoomList({ rooms }: { rooms: RoomSummary[] })` and `GameCard()`, which links to `/play`.

- [ ] **Step 1: Write failing tests in `page.test.tsx`.**
  - `"shows rooms, not a redirect"`: with 2 rooms, the markup contains both room names linking to `/r/<roomId>`, and `redirect` is not called.
  - `"creators see Create room with rooms"`: with `isCreator: true` and 1 room, the markup contains `Create room`.
  - `"no rooms and not a creator asks for an invite"`: the markup contains `Request a room` and a `mailto:admin@amanarya.com` link.
  - `"everyone sees the game card"`: all three cases contain `href="/play"` and `Hollow Creek`.
  - `"sign-in results still reach a room"`: with `searchParams` `{ mcpError: "denied" }` and rooms, `redirect` is called with `/r/<first>?mcpError=denied`.
- [ ] **Step 2: Run** `npm -w web test -- app/page.test.tsx`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** Remove the unconditional redirect, but keep it when `mcpError`/`githubError` is present, using today's `keepQuery`. Render, in this order:
  1. `RoomList` (only with rooms)
  2. `CreateRoom` (`isCreator || isAdmin`)
  3. the invite ask (no rooms and not a creator)
  4. `GameCard`
  - **RoomList rows:** room name plus a mentions badge (`mentions > 0`), ordered as the API returns them. Ruling: `RoomSummary` has no unread count, so mentions stand in for the unread dot.
  - **GameCard:** the street art (`/game-art/street-map.webp`, plain `<img>`), the title "Hollow Creek", the line "Tonight's case: The Tuesday Takings", and a Play link styled with `buttonClass({ variant: "amber" })`.
- [ ] **Step 4: Write a failing test in `Sidebar.test.tsx`:** `"has a home link"` expects a link with accessible name `Home` and `href="/"`.
- [ ] **Step 5: Implement the home link.** Add a lucide `Home` icon `Link` to the Sidebar top row, using the footer icon-link class. `MobileNav` reuses `Sidebar`, so phones get it too.
- [ ] **Step 6: Add `/game-art/*` to the expected behaviours** in `infra/lib/web.test.ts`.
- [ ] **Step 7: Run** `npm -w web test` and `npm -w infra test -- web.test.ts`. Expected: PASS.
- [ ] **Step 8: Commit:** `feat(web): home page with rooms and Hollow Creek card`

### Task 2: Case file, the Tuesday Takings, and the engine

**Files:**
- Create: `services/src/games/case.ts` (types plus `validateCase`)
- Create: `services/src/games/cases/tuesday-takings.ts`
- Create: `services/src/games/engine.ts`
- Test: `services/src/games/case.test.ts`, `services/src/games/engine.test.ts`

**Interfaces (produced, used by Tasks 3, 5 and 7):**
```ts
type ClueId = string; type ResidentId = "theo" | "mara" | "ines" | "pell"; type DeductionId = string;
type LocationId = "clockshop" | "lantern" | "post" | "board";
type Clue = { id: ClueId; title: string; kind: "message" | "document" | "object" | "testimony"; body: string;
  foundAt?: LocationId;                                // examinable here; testimony clues have no foundAt
  unlockedBy?: { present: ClueId; to: ResidentId } | { claimBroken: string } };
type Claim = { id: string; text: string; false: boolean; brokenBy: ClueId[] };
type Resident = { id: ResidentId; name: string; location: LocationId; persona: string; knows: string[];
  claims: Claim[]; suggested: [string, string, string]; clearedBy?: DeductionId };
type Link = { id: DeductionId; clues: [ClueId, ClueId]; text: string };
type CaseFile = { id: string; title: string; intro: string; locations: { id: LocationId; name: string }[];
  residents: Resident[]; clues: Clue[]; links: Link[]; culprit: ResidentId; proofSets: DeductionId[][];
  hidden: { phrase: string; safeAfter: ClueId }[] };
function validateCase(c: CaseFile): string[];          // empty = valid and solvable
type PlayState = { caseId: string; clock: number /* minutes since 00:00, starts 1080 */; found: ClueId[];
  examined: ClueId[]; deductions: DeductionId[]; broken: string[]; cold: ResidentId[]; calls: number;
  transcript: Partial<Record<ResidentId, { from: "you" | "them"; text: string }[]>>;
  status: "open" | "solved" | "closed"; accusations: { who: ResidentId; deductions: DeductionId[]; result: "wrong" | "unproven" | "solved" }[] };
type Action =
  | { kind: "examine"; clue: ClueId }
  | { kind: "ask"; to: ResidentId; text: string }      // suggested questions are sent as text too
  | { kind: "present"; to: ResidentId; clue: ClueId }
  | { kind: "confront"; to: ResidentId; claim: string; clue: ClueId }
  | { kind: "link"; a: ClueId; b: ClueId }
  | { kind: "accuse"; who: ResidentId; deductions: DeductionId[] };
type Effect = { speak?: { to: ResidentId; instruction?: "concede" | "deny" | "cold" }; deduction?: Link; unlocked?: ClueId[]; note?: string };
function newPlay(c: CaseFile): PlayState;
function applyAction(c: CaseFile, s: PlayState, a: Action): { state: PlayState; effect: Effect };   // throws ValidationError
```

**Case content (the builder writes the prose; Aman reviews it in Task 8):**
- **Setting:** on Tuesday the post office takings (42 crowns, banded in "Hollow Creek Post" paper wrappers) vanished overnight. The player investigates Wednesday evening.
- **The truth:**
  - Theo borrowed the spare key from Mara's clock-shop hook to rub out his own unpaid 6-crown parcel debt in the ledger.
  - He left the door on the latch at 22:35.
  - Old Pell, on his round, found it open around 22:40, took the tin, burned the wrappers in his brazier, and wrote "P.O. locked ✓ 22:45" in his round book.
- **Clues:**

  | ID | Clue | How it's found |
  |---|---|---|
  | `phone` | Mara's phone: Theo's texts 21:58–22:16, one deleted at 22:14 | clock shop |
  | `ledger` | A rubbed-out line, rewritten as "no entries"; under the lamp the old line reads "Theo B., parcel debt 6 crowns" | post office |
  | `hook` | The spare key, back on the wrong hook | clock shop |
  | `drawer` | The tin is gone and the drawer wasn't forced | post office |
  | `roundbook` | Pell's book: "P.O. locked ✓ 22:45" | notice board |
  | `wrappers` | Half-burned wrapper bands in the brazier | notice board |
  | `latch` | Theo's confession ("left it on the latch at 22:35") | unlocked when `theo-bed` is broken |
  | `banding` | Ines: "42 crowns, banded in our wrappers, at 19:30" | unlocked by presenting `drawer` to Ines |

- **Lies:**
  - `theo-bed`: "closed at ten, straight to bed". False, broken by `phone` or `ledger`.
  - `pell-locked`: "checked the post office at 22:45, locked tight". False, broken by `latch`.
- **Deductions (links):**
  - `d-debt` = `phone` + `ledger` (Theo's secret was his debt, not the money)
  - `d-open` = `latch` + `drawer`
  - `d-pell-lied` = `roundbook` + `latch`
  - `d-banding` = `wrappers` + `banding`
- **Solution:**
  - `culprit: "pell"`
  - `proofSets: [["d-pell-lied", "d-banding"]]`
  - who clears whom: Theo `clearedBy: "d-debt"`, Mara `"d-debt"`, Ines `"d-open"`
- **Hidden phrases:** `brazier`/`wrappers` stay hidden until `wrappers` is found, `on the latch` until `latch`, and `debt` until `ledger`.

- [ ] **Step 1: Write failing tests in `case.test.ts`.**
  - `"the Tuesday Takings is valid"`: `validateCase(tuesdayTakings)` equals `[]`.
  - `validateCase` rejects:
    - an unknown clue in `brokenBy`
    - a proof clue that can't be reached (it has no `foundAt` and no `unlockedBy`)
    - an innocent resident without a reachable `clearedBy`
    - a `proofSets` entry that clears the culprit
- [ ] **Step 2: Write failing tests in `engine.test.ts`.** Every value comes from Global Constraints.
  - `newPlay` starts at clock `1080` with nothing found.
  - Examine:
    - a clue at a location adds it to `found` and costs 5 minutes
    - examining it again costs 0
    - examining a testimony clue throws `ValidationError`
  - `ask` costs 10, returns `effect.speak`, and increments `calls`. A text of 201 characters throws `ValidationError` and charges nothing.
  - `present` of `drawer` to `ines` unlocks `banding`.
  - Confront:
    - confronting `theo-bed` with `phone` (found) adds `broken`, unlocks `latch`, and gives `speak.instruction` `"concede"`
    - with an unfound clue it throws `ValidationError`
    - with a clue not in `brokenBy` it gives `"deny"`
  - Link:
    - linking `phone` + `ledger` (both found) adds `d-debt` and returns `effect.deduction`
    - a non-matching pair returns `note: "doesn't add up"` and costs 0
    - linking a clue to itself throws `ValidationError`
  - Accuse:
    - accusing `pell` with `["d-pell-lied", "d-banding"]` gives status `solved`
    - accusing `pell` with `["d-pell-lied"]` gives result `unproven` and costs 60
    - accusing `theo` gives result `wrong`, costs 120, and adds `theo` to `cold`
    - accusing with an empty deduction list throws `ValidationError`
  - Clock:
    - an action that would pass `1440` closes the play (`status: "closed"`) and returns no `speak`
    - a closed or solved play rejects every action with `ValidationError`
  - A cold resident's `speak` carries `instruction: "cold"`.
  - Confronting a resident the player hasn't talked to yet (no transcript for them) throws `ValidationError`, because their claims haven't been heard.
- [ ] **Step 3: Run** `npm -w services test -- games/`. Expected: FAIL.
- [ ] **Step 4: Implement** `case.ts`, `cases/tuesday-takings.ts` and `engine.ts`. The engine is pure: no I/O and no `Date`. Reachability in `validateCase` is a fixed-point loop over `foundAt`, `unlockedBy` and claims that can be broken.
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Commit:** `feat(games): case file, Tuesday Takings and engine`

### Task 3: Resident prompt and leak guard

**Files:**
- Create: `services/src/games/resident.ts`
- Test: `services/src/games/resident.test.ts`
- Modify: `services/src/models/fake.ts` (a text-only branch for resident prompts, following the `NAME_PROMPT` pattern at `:83-91`)

**Interfaces:**
- Consumes: `CaseFile`, `PlayState`, `Effect["speak"]` from Task 2.
- Produces:
  ```ts
  export const RESIDENT_BRIEF: string;   // the system prompt opens with it; fake.ts matches system.startsWith(RESIDENT_BRIEF)
  export function residentRequest(c: CaseFile, s: PlayState, speak: NonNullable<Effect["speak"]>, playerLine: string): ModelRequest;
  export function leaks(c: CaseFile, s: PlayState, reply: string): boolean;
  export const DEFLECTION: Record<ResidentId, string>;   // the in-character fallback line
  ```

- [ ] **Step 1: Write failing tests.**
  - `residentRequest` for `mara`:
    - the system text contains Mara's `persona` and `knows`
    - it contains none of `"pell"` as the culprit, `proofSets`, or another resident's `knows`
  - For `pell`, the system text includes his own guilt facts.
  - `messages` holds at most the last 6 exchanges with that resident.
  - The request's `model` is `"claude-haiku-5-5"`, `cache` is `true`, and `tools` is `[]`.
  - `"concede"` adds the line telling the model the claim is broken and to admit it in character.
  - `leaks` is `true` for "the wrappers went in the brazier" before `wrappers` is found, `false` after, and case-insensitive.
  - With `MODEL_GATEWAY=fake`, a resident request returns plain text with no tool calls.
- [ ] **Step 2: Run** `npm -w services test -- games/resident models/fake`. Expected: FAIL.
- [ ] **Step 3: Implement.** Build the brief from these facts: plain speech, 1–3 sentences, never break character, never invent facts outside `knows`, and refuse "who did it" questions in character.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit:** `feat(games): resident prompts and leak guard`

### Task 4: Play repo and game budget

**Files:**
- Create: `services/src/games/repo.ts`
- Test: `services/src/games/repo.int.test.ts` (Floci)

**Interfaces (produced):**
```ts
// Keys: play {pk:`PLAYER#${userId}`, sk:`PLAY#${playId}`} holds PlayState + version + startedAt + costMicros
//       pool {pk:"GAME#budget", sk:`USAGE#${monthKey(now)}`} with costMicros
export function gameRepo(): {
  start(userId: string, play: PlayState, now: Date): Promise<string>;          // returns playId (randomUUID)
  get(userId: string, playId: string): Promise<{ state: PlayState; version: number; costMicros: number } | null>;
  save(userId: string, playId: string, state: PlayState, version: number, addCostMicros: number): Promise<void>; // throws Conflict on version mismatch
  poolSpent(now: Date): Promise<number>;
  spendPool(micros: number, now: Date): Promise<void>;
  latest(userId: string): Promise<{ playId: string; state: PlayState } | null>;
};
export const GAME_POOL_MICROS = 10_000_000;
```
- **Daily limit:** `countTowardsRate(\`RATE#game#${userId}\`, { windowSec: 86_400, max: 3, message: "That's 3 cases today. Come back tomorrow, constable." })`.

- [ ] **Step 1: Write failing int tests.**
  - start, then get, round-trips the state
  - `save` with a stale version throws `Conflict`
  - `spendPool` then `poolSpent` returns the sum within the month
  - `latest` returns the newest play
- [ ] **Step 2: Run** `npm run floci:up && npm run deploy:local && npm -w services run test:int -- games/repo`. Expected: FAIL.
- [ ] **Step 3: Implement** with `docClient()` and `tableName()`. `save` uses `ConditionExpression: "#v = :v"`, sets `version + 1`, and sets `finishedAt` the first time `status` leaves `"open"`. `startedAt` and `finishedAt` are the gate's start and finish times.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit:** `feat(games): play repo and monthly game pool`

### Task 5: Games handler and API

**Files:**
- Create: `services/src/games/handler.ts`
- Create: `services/src/games/view.ts`
- Test: `services/src/games/handler.test.ts`, `services/src/games/view.test.ts`

**Routes (JWT):**
- `GET /game` returns `{ case: CasePublic; latest: PlayView | null; open: boolean }`.
- `POST /game/plays` returns 201 `PlayView`. It responds 409 when the pool is spent (`"Hollow Creek is closed until next month."`) or the daily limit is hit.
- `GET /game/plays/{playId}` returns `PlayView`. It responds 404 when the play isn't the caller's.
- `POST /game/plays/{playId}/actions` takes the body `Action` and returns `{ view: PlayView; reply?: { from: ResidentId; text: string }; effect: Omit<Effect, "speak"> }`.

**Interfaces (produced, used by Task 7):**
```ts
type CasePublic = { id; title; intro; locations; residents: { id; name; location; suggested }[] };
type PlayView = { playId; clock; status; found: Clue[]; deductions: Link[]; broken: string[]; cold: ResidentId[];
  claims: Partial<Record<ResidentId, { id: string; text: string }[]>>;   // every claim of each resident the player has talked to (has a transcript)
  transcript: PlayState["transcript"]; accusations: PlayState["accusations"];
  truth?: { culprit: ResidentId; timeline: string } };                  // only when status !== "open"
export function toView(c: CaseFile, playId: string, s: PlayState): PlayView;
```

**Action flow:**
1. Load the play.
2. Run `applyAction`.
3. If `effect.speak`:
   1. Check `calls ≤ 45` and that the pool isn't spent. Otherwise return the closed or deflection text without a model call.
   2. Call `callModel(residentRequest(...))`.
   3. If `leaks`, retry once, then fall back to `DEFLECTION`.
   4. Add the reply to the transcript and add the cost.
4. `save` with the version.
5. `spendPool`.

- [ ] **Step 1: Write failing tests.**
  - `view.test.ts`: an open play's view has no `truth` and no unfound clue bodies, and its JSON never contains `"pell"` as the culprit or any `proofSets` ID. A solved play's view includes `truth`.
  - `handler.test.ts` (with `docClient().send` spied on and `MODEL_GATEWAY=fake`), following `schedules/handler.test.ts`:
    - starting with a spent pool gives 409 with the closed text
    - `ask` returns the fake reply and charges 10 minutes
    - a reply that leaks twice returns `DEFLECTION.mara`
    - a stale version gives 409
    - another user's play gives 404
    - a 201-character `ask` gives 400
    - an action on a closed play gives 400
- [ ] **Step 2: Run** `npm -w services test -- games/`. Expected: FAIL.
- [ ] **Step 3: Implement** `makeHandler(deps)` in the `rooms/handler.ts` shape, using `callerFromEvent`, `parseBody`, `switch (event.routeKey)` and `errorResponse`. Model calls go through the shared `callModel`/`models()` path. The caller's cost comes from `usage.costMicros`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit:** `feat(games): games API`

### Task 6: Infra and BFF wiring

**Files:**
- Create: `infra/lib/games.ts`, `infra/lib/games.test.ts`
- Modify: `infra/lib/runs.ts` (`:66` also return `modelKeys`)
- Modify: `infra/lib/core-stack.ts` (call `addGames`)
- Modify: `infra/lib/runs.test.ts` (`:51`, the secret readers include `games`)
- Modify: `infra/lib/rooms.test.ts` (`:50-56`, only if its table-writer list counts prefix-scoped writers)
- Modify: `web/lib/server/forward.ts` (`ROUTES`)

**Interfaces:**
- Produces: `addGames(stack: CoreStack, modelKeys: secretsmanager.ISecret)`.
  - It creates `stack.addFunction("games", "games/handler.ts", { timeout: Duration.seconds(25), environment: { MODEL_GATEWAY, MODEL_KEYS_SECRET } })`.
  - Its table policy is limited by `dynamodb:LeadingKeys` (plus the `Null` guard, like `auth.ts:26-31`) to `PLAYER#*`, `GAME#*` and `RATE#game#*`.
  - It adds the four JWT routes from Task 5.

- [ ] **Step 1: Write failing `games.test.ts`.**
  - the exact route list, each with JWT (`jwtRoutesOf`)
  - table actions are allowed only under the 3 leading-key prefixes
  - the function can read the model-keys secret
  - timeout is 25 s
- [ ] **Step 2: Run** `npm -w infra test -- games runs rooms`. Expected: FAIL.
- [ ] **Step 3: Implement.** Return `modelKeys` from `addRuns`, add `addGames`, and add `["GET","/game"]`, `["POST","/game/plays"]`, `["GET","/game/plays/:x"]` and `["POST","/game/plays/:x/actions"]` to `ROUTES`.
- [ ] **Step 4: Run** `npm test` and `npm run check`. Expected: PASS, with knip and tsc clean.
- [ ] **Step 5: Commit:** `feat(infra): games Lambda and routes`

### Task 7: The `/play` screens

**Files:**
- Create: `web/app/play/page.tsx` (server, `serverApi("/game")`)
- Create: `web/app/play/layout.tsx` (fonts through `next/font/google` for the 4 faces)
- Create: `web/lib/client/game.ts`:
  - `startPlay(): Promise<PlayView>`
  - `act(playId: string, a: Action): Promise<ActionResult>`
- Create: `web/lib/game-types.ts` (mirrors Task 5's `CasePublic`, `PlayView`, `Action`, `ActionResult`)
- Create, in `web/components/game/`:
  - `PlayScreen.tsx` (client state machine across map, location, talk, desk and accuse)
  - `TownMap.tsx` (`street-map.webp` with 4 hotspots, and the clockmaker's wall clock showing `clock`)
  - `Location.tsx` (a crop of the street per location, residents present, clues to examine)
  - `Talk.tsx` (portrait, transcript, 3 suggested questions, free text with a live 200-character counter, Present and Confront pickers)
  - `Desk.tsx`:
    - evidence tray: found, examined and unfound outlines for all 8
    - evidence bags
    - notebook: deductions written stroke by stroke when `effect.deduction` arrives
    - drag one clue onto another to link
  - `Accuse.tsx`
  - `CaseCard.tsx` (clock used, clues, questions, wrong accusations, verdict, truth timeline, and "Save card" as a PNG drawn on a canvas)
  - `TopBar.tsx` (home icon to `/`, clock, evidence count)
- Test: `web/components/game/*.test.tsx` (jsdom)

**Interfaces:**
- Consumes the Task 5 routes through `bff("/bff/api/game/...")`, and art from Task 8 (it ships with placeholders of the right size until Task 8 lands).

- [ ] **Step 1: Write failing tests.**
  - `PlayScreen` with a stub `act`:
    - choosing a suggested question calls `act` with `{kind:"ask"}` and shows the reply
    - typing 201 characters disables Send
  - `Desk`: dropping `phone` on `ledger` calls `act({kind:"link",a:"phone",b:"ledger"})`, and a returned `deduction` renders its text in the notebook.
  - `Accuse`: Confirm is disabled until a suspect and at least 2 deductions are chosen.
  - `CaseCard`: with `truth` present it shows the culprit's name.
  - `TopBar` has a `Home` link to `/` and shows `21:40` for clock `1300`.
  - A 409 closed response renders "Hollow Creek is closed until next month."
- [ ] **Step 2: Run** `npm -w web test -- components/game`. Expected: FAIL.
- [ ] **Step 3: Implement**, following the desk mock (`.superpowers/brainstorm/42607-1795989575/content/evidence-desk-v3.html`) and its review (`.superpowers/brainstorm/evidence-desk-v3-review.md`) items 1, 2, 4, 5, 6, 9 and 10:
  - player-driven linking
  - a visible 22:17 source
  - shadows from one lamp
  - the deleted message as the focus
  - the tray
  - a handwriting map
  - ledger larger than the phone

  Motion uses the existing `MotionProvider` and respects reduced motion. Keyboard: Esc goes back, Tab moves to the next clue, and every control has a visible focus style.
- [ ] **Step 4: Run** `npm -w web test` and `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(web): Hollow Creek play screens`

### Task 8: Art and Aman's review gate

**Files:**
- Create: `web/public/game-art/` with `portrait-{theo,mara,ines,pell}.webp`, `loc-{clockshop,lantern,post,board}.webp` (crops of the street), `desk.webp`, `bag-film.webp` (alpha) and `paper-*.webp`
- Create: `.superpowers/brainstorm/hollow-creek-lookdev/portraits.py` and `desk.py` (build scripts stay out of the app)

- [ ] **Step 1: Render the art in Blender 5.2.** Reuse `street.py` and the overclocked `lib.py` lighting. Follow the render rules:
  - one job at a time through `overclocked-studio/tools/render-lock.mjs`
  - drafts at scale 50
  - check each draft with the flicker scan
- [ ] **Step 2: Convert to WebP with ffmpeg.** Check sizes: the map plus the first view under 1.5 MB in total.
- [ ] **Step 3: Gate.** Show Aman the art sheet and the case text (residents, claims, clues, solution). Apply his notes before friends play.
- [ ] **Step 4: Commit:** `feat(web): Hollow Creek art`

### Task 9: Gate report and launch

**Files:**
- Create: `scripts/src/game-report.ts` (reads the `PLAYER#*` play items, prints the gate numbers)
- Test: `scripts/src/game-report.test.ts`

**Interfaces:**
- Produces `report(plays: (PlayState & { costMicros: number })[])`, returning `{ plays, finishedPct, solvedPct, avgCostUsd, avgQuestions, leakSuspects: string[] }`. `leakSuspects` lists transcripts where an innocent's line contains the culprit's name next to `took`/`stole`.

- [ ] **Step 1: Write failing tests:** `finishedPct` counts `solved` and `closed` as finished, and `avgCostUsd` is `costMicros / 1e6` averaged.
- [ ] **Step 2: Implement and run.** Expected: PASS.
- [ ] **Step 3: Deploy** through the normal pipeline. The new IAM statements hit the `CheckBroadening` gate, so Aman approves only the statements in Task 6. Then run a live smoke test: start a play, ask once, examine once.
- [ ] **Step 4: Commit:** `feat(scripts): Hollow Creek gate report`
