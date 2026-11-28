# Room enhancements (2026-11-28)

Decided with Aman in chat. Evidence: room "Gola-Community" thread #1 (the agent asked to confirm a clear request, routed to Haiku, and could only post the image's path), and the notifications audit.

## Global constraints
- Follow `CLAUDE.md`: TDD, least code, why-comments only, `npm run check` and `npm test` green.
- Never run anything against real AWS. Do not run Floci or the smoke locally; CI runs them.
- Update the learn docs (`docs/learn/*.md`) where they describe changed behaviour.
- Commit on branch `enhance` with the repo's trailer lines.

## Task 1: Bypass lets posts from private threads through
`services/src/runs/tools.ts` `asksFirst`: in `bypass` mode a `room_post` no longer asks because the thread holds private content (attachment, GitHub, sandbox or MCP data). Everything else in the floor stays in every mode: destructive calls ask; outbound calls after `room_read` ask; `room_agents` from a private thread asks; `ask`/`auto` modes keep the private-thread post rule. Update the doc comment above `asksFirst`, the tests, any UI text that describes what Bypass still asks, and `docs/learn/15-room-agent-powers.md`.

## Task 2: Agents attach room images to posts
`room_post` (`services/src/tools/room/post.ts`) takes optional `images: string[]`: paths in the room's files (the workspace), at most the chat's attachment limit, each an image content type. Text may be empty when there are images. Each image is copied server-side (S3 CopyObject) to an attachment key, so the post shows it inline like a member's upload and outlives the file. Refuse, with a message the model can act on, a missing path, a non-image or too many. The ask text names the images. The tool description and `AGENT_BRIEF` say posts can attach room images. Grant the Lambda that runs room tools exactly the S3 access the copy needs (read on the workspace prefix, write on the attachments prefix), nothing wider. Make sure the web shows an agent post's attachments like any other.

## Task 3: Act on clear asks, and Sonnet for room actions
- `AGENT_BRIEF` (`services/src/runs/prompt.ts`): act on a clear request without asking to confirm; ask only when a choice would change the outcome and there's no sensible default; the thread's first message is the asker's request even though it was sent from a channel ("here" means that channel).
- `ROUTER_PROMPT` (`services/src/models/picks.ts`): asks to post, message or tag people, make images, or do anything in the room go to sonnet.

## Task 4: Thread mentions clear
Opening a thread (visible, scrolled to the newest) sends `read` like `ChatView` does, so its mentions leave the room total and the room dot. A mention in a thread of the current room shows where threads are listed until read. Tests for the read path and the badge.

## Task 5: Push reliability
- `web/public/sw.js`: handle `pushsubscriptionchange` by re-subscribing with the same server key and saving it (`PUT /me/push`); a push with no data or bad JSON still shows a generic notification.
- Delivery: also drop a device on 403 (key mismatch), and after 5 failed sends in a row (reset on success).

## Task 6: Who gets run and approval pushes
The thread's participants are its starter and every person who wrote in it. Run-end push goes to all participants except whoever stopped it. Approval push goes to the participants instead of the whole room, falling back to the whole room when a run has no human participant (a schedule).

## Task 7: Reply-to-you push
A message that replies to another person's message pushes "<author> replied to you in #chat" to that person, unless they wrote it themselves, already get a mention push for it, or left the room. Click opens the chat.
