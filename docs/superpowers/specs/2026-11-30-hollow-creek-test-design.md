# Hollow Creek, the test case: design

Status: draft for Aman's approval, 2026-11-30.

## Why
chat-lite already has the hard parts of an AI game: sign-in, agents that call models and tools, live streaming of replies, per-user budgets, and a serverless AWS stack with CI and a pipeline. Hollow Creek is a detective game built on top of them. A small town's residents are AI characters, and you, the new town constable, solve a crime by catching their lies with evidence.

AI mystery games already exist (Vaudeville, Murder Mystery Mayhem AI, Verbal Verdict, MystNight). They are chat-only, and players tire once they notice it's "just chat". Hollow Creek's long-term edge combines four things none of them have:
- culprits who really act and leave real traces
- cases checked to be solvable before players see them
- residents who remember and gossip about you
- solo and co-op play

This first build is a **test**: one hand-written case, to learn whether the core loop is fun before anything bigger is built. Everything else waits for that answer.

## Goals (this build)
- **A new home page after login (`/`), replacing today's redirect.** Today, users either jump straight into a room or land on the "No rooms yet" page. Instead, everyone lands on home:
  - **Your rooms:** a simple list, most recently active first, with an unread dot, shown when you're in at least one room.
  - **Create room:** shown to creators and admins, however many rooms they're in.
  - **Ask for an invite:** shown when you're in no rooms and can't create one. It keeps today's message and the "Request a room" email button.
  - **The Hollow Creek card:** shown to everyone, with the night street art, the current case's name and a **Play** button.
- **A home icon** (a small house) at the top of the sidebar in every room, in the game's top bar, and in the phone top bar. It leads back to `/`.
- **Play** opens Hollow Creek at `/play`. Players must be signed in with their normal account. Sign-up stays as it is, and no room is needed.
- **One hand-written case**, "The Tuesday Takings": the post office's day takings vanished overnight and the ledger was rubbed out and rewritten.
  - **Residents:** 4 suspects (Theo at The Lantern tavern, Mara the clockmaker, Ines at the post office, Old Pell the night watchman).
  - **Clues:** about 8.
  - **Lies:** 2 that can be broken.
  - **Solution:** exactly one culprit, provable from clues the player can find.
- **The core loop takes 15–25 minutes.**
  1. Visit places on the town map.
  2. Examine evidence.
  3. Talk to residents.
  4. Link clues in your notebook.
  5. Confront a resident's claim with evidence.
  6. Accuse with your reasoning.
- **Evidence verbs are the core; free chat is secondary.**
  - Each resident offers 3 suggested questions, and you can type your own.
  - **Present** shows a resident a clue.
  - **Confront** picks one of their earlier claims and a clue that breaks it.
  - **Link** joins two clues in the notebook.
  - **Accuse** names a suspect and attaches 2–3 linked deductions.
- **Town clock:** the case runs one evening, from 18:00 to midnight, which matches the night art.
  - Each question to a resident costs 10 minutes. That includes suggested questions, typed questions, Present and Confront, so the evening holds 36 at most. Examining a piece of evidence costs 5 minutes and makes no model call.
  - A wrong accusation costs 2 hours, and the accused resident turns cold for the rest of the case.
  - At midnight the case closes and the truth is revealed.
- **The aha moment:** linking two clues that really connect makes the notebook write the deduction line by line, with a pen sound and the 3-minute gap appearing. Linking two clues that don't connect gets a quiet "doesn't add up" note and costs 5 minutes, so that trying every pair isn't a strategy (free links were brute-forced in the AI playtest).
- **Case card at the end:** time on the clock, clues found, questions asked, wrong accusations and the verdict. It's shareable as an image, like a Wordle result.
- **Telemetry for the gate:** each playthrough records:
  - start and finish
  - clock used and questions asked
  - clues found and links made
  - wrong accusations
  - model cost in dollars

## Non-goals (this build)
These are all later phases, and each needs its own design:
- a daily case generator and solvability verifier
- culprits who act with real tools
- the 2.5D street
- memory and gossip that last across days
- co-op and replays
- murder cases
- mobile-first layouts

## Anti-goals (a failure even if it works)
- **Just chat.** Typing questions should never be the only way forward.
- **Leaks.** You can't solve the case by asking a resident "who did it?". A resident never knows or says what their character doesn't know.
- **Unfair cases.** The case can't be solved by a lucky guess, and the right answer can't be unprovable.
- **Generic UI.** No AI-slop interface: no generic dashboard panels, glows, gradients or default fonts. Every screen is an object from the town's world.
- **Runaway cost.** A playthrough's model cost has a hard cap.

## Decisions (Aman, 2026-11-30)
| Question | Decision |
|---|---|
| Concept | A living town of AI residents. Mostly cozy crimes (theft, forgery, sabotage, secrets), with rare murder as a big event later |
| Player | The new town constable |
| First build | A small test: one hand-written case. Then generator and verifier, tool-run crimes, 2.5D street, memory and gossip, co-op, replays, in that order, only if the test passes |
| Rhythm (later) | A daily case for everyone, the same town every day, a different culprit, residents remember you |
| Modes (later) | Solo and co-op, player's choice |
| Wrong accusation | Costs time (2 hours) and trust (the accused holds a grudge); retry allowed |
| Ambition | Showcase first (learning and reels); a daily product only if friends get hooked |
| Platform | Desktop first, playable on phones |
| Where it lives | Inside chat-lite: same site, same AWS stack, a separate game section |
| Sign-in | Required (the existing chat-lite login) |
| Home page | After login everyone lands on a new home page: room list (≥1 room), Create room (creators/admins), ask for an invite (no rooms, not a creator), and a Hollow Creek Play card for all. A home icon in every room leads back |
| Budget | Up to $25 a month for AI and AWS together |
| Look | Warm, Blender-lit world (the street look test) and an in-world desk UI (the desk mock), with the art review's fixes |
| Case time | One evening, 18:00 to midnight (matches the night art) |
| Art for the test | Minimal but full quality: street map, crops as locations, 4 portraits, desk renders; Aman reviews |
| Right culprit, weak proof | "Not enough proof": costs 1 hour, no grudge |
| Game budget | A $10 monthly pool for all players, out of the $25 (Claude's call) |

## The case file (the single source of truth)
The case is a typed file (JSON validated by a schema), written by hand for this build and generated later. It holds:
- **Timeline:** what really happened, minute by minute.
- **Residents:** for each one:
  - persona, voice and where they are during the day
  - **what they know**, as a list of facts
  - their **claims**: what they will say, true or false
  - for each false claim, the clue IDs that break it
- **Clues:** ID, kind (message, deleted message, ledger edit, object or testimony), where it's found, what it shows, and how to present it on the desk.
- **Links:** the clue pairs that make a deduction, and the deduction text the notebook writes.
- **Solution:** the culprit, and the sets of linked deductions that prove it. Any one complete set is enough to win.

Rules the engine enforces:
- **Residents only know what the file says they know.** A resident's prompt is built only from their own entry and public facts. Innocent residents don't know who the culprit is, so they can't leak it.
- **The engine, not the model, decides when a lie breaks.** It happens only when the player confronts that claim with one of its breaking clues. The engine then tells the model to concede in character, and the model only voices the outcome.
- **The engine, not the model, decides what links and what wins.**
- **Leak guard:** the server holds each reply until it's complete. Replies are short, so that's about a second. It then checks the reply with a text match against facts the player hasn't found yet, such as the culprit's name tied to the crime or hidden clue contents. There is no second model call. A reply that leaks is regenerated once, then replaced with an in-character deflection. The browser types out the approved reply.
- **A test proves the hand-written case is solvable and has one answer:** every non-culprit suspect is ruled out by findable clues.

## Screens (desktop first, playable on phones)
1. **Town map.** The Blender street render (night) with clickable places: the clockmaker, The Lantern, the post office, and Old Pell's spot by the notice board. The clockmaker's big wall clock shows the town clock. There is no 3D in this build.
2. **Location.** The place, who's there, and the evidence you can examine.
3. **Talk.** A conversation with one resident:
   - their portrait and name
   - 3 suggested questions, plus a text box for your own
   - **Present** and **Confront** buttons that open your evidence
   - replies stream in live
4. **Desk.** Evidence bags on a warm wooden desk under one lamp, an evidence tray showing all clues (examined, not yet examined, not found) and the spiral notebook. Drag one clue onto another to link them.
5. **Accuse.** Pick a suspect, attach 2–3 deductions from the notebook, confirm. Naming the right culprit with deductions that don't prove it gets "not enough proof": it costs 1 hour, no grudge, and you keep investigating.
6. **Case card.** The result, plus the full timeline of what really happened.

The desk follows the approved mock (`evidence-desk-v3.html` in the brainstorm folder) and its review:
- one light source, with shadows that match it
- a warm desk that matches the street
- one handwriting per character
- the key contradiction as the focus
- the player making the link

Paper, bag and desk textures come from Blender renders or scanned textures, not CSS-only imitations.

**Art for this build (minimal, full quality; Aman reviews each piece):**
- the street render as the map
- crops of it as the four location views
- 4 resident portraits rendered in Blender in the street's style
- a desk plate and evidence-bag overlay rendered in Blender under one lamp
- paper textures

There are no separate interior scenes.

## Cost and models
- **Residents use a cheap, fast model** from the existing catalogue (Haiku-class). The case file prefix is cached. The prompt keeps only the last 6 exchanges with that resident, plus the facts the player has established.
- **Rough cost:** at most 36 questions per playthrough. With caching that's a few cents on a Haiku-class model (verify at build time against current prices).
- **Hard caps:** at most 45 model calls per playthrough, counting leak retries (the clock allows 36 questions), and at most 3 playthroughs per user per day.
- **A separate game budget.** One monthly pool of **$10** (out of the $25) covers all players, in its own usage item. chat-lite's budget module is keyed to rooms and stays untouched. When the pool is spent, the town shows "Hollow Creek is closed until next month", in the game's style.

## Performance
- **The test build is light:** images, HTML and CSS. Target: the town map's first view under 1.5 MB, 60 fps scrolling and dragging on an average laptop and a mid-range phone.
- **Later, for the 2.5D street,** these become hard requirements:
  - baked lighting, low-poly, no live shadows
  - fake reflections
  - pixel ratio capped on phones
  - download under about 3 MB
  - 60 fps tested on a real mid-range phone before shipping
  - a 2D parallax-layer fallback for weak devices

## Success gate (decides whether the rest gets built)
5–8 friends play the case. The test passes when:
- at least 70% finish
- at least one asks for the next case unprompted
- the average model cost per playthrough is under $0.10
- no transcript shows a leak (an innocent naming the culprit, or a hidden fact told early)

## Calls made by Claude (check these)
1. **Game conversations are game data, not chat threads.** Rooms are invite-only and threads carry room permissions, so conversations get their own DynamoDB items (`PLAYER#<userId>` / `CASE#<caseId>` for progress, plus a conversation item per resident). They reuse the model gateway, streaming, budgets and auth.
2. **Residents get no tools in this build.** Their only output is in-character speech. All game state changes (clock, clues, broken lies, links, verdict) happen in the game engine on the server, never through model tool calls, so the model can't cheat or be talked into changing state.
3. **The game engine runs server-side.** It is the authority for clock, clues, links and verdict. The browser can't mark a clue found or a lie broken by itself.
4. **The case content is part of the build.** Aman reviews the case text (residents, clues, lies, solution) before friends play.
5. **Free text has a length limit** (200 characters) and costs 10 minutes like any question, so spamming the model costs the player clock time.
6. **The street render becomes the town map's background**, with buildings as hotspots, so this build uses the approved world art without any 3D work.

## Left to the builder
- Exact DynamoDB keys and API routes, following chat-lite's patterns
- Animation details of the notebook writing
- The suggested-question wording
- Asset pipeline details for textures
- How the case card image is rendered
