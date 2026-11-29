# Step 16: Agent skills

## What was built
A skill is a folder of know-how an agent can use when it fits: a `SKILL.md` (frontmatter `name` and `description`,
then the instructions) plus any docs and scripts. It is the open Agent Skills layout, so a public skill imports as it
is. Room owners and admins create, edit, version, roll back and delete a room's skills, choose which agents use each
one, and upload a zipped skill folder that they review before it becomes a skill.

The backend:
- **Data** (one table): each skill's `SKILL#<id> / META` and its versions `SKILL#<id> / VER#000001…`, each version a
  manifest of paths, sizes, types and SHA-256s. The room points at each skill by name, `ROOM#<room> / SKILL#<name>`,
  with the version it uses (`pinned`) and that version's description. An agent's item holds the names it was granted as
  a string set.
- **Files** (the files bucket): `skills/<id>/v<n>/<path>`, written once and never overwritten. Zip uploads land in
  `staging/skills/<room>/<user>/`; an unpacked draft waits under `skill-drafts/<draft>/`, which a lifecycle rule clears
  after 30 days.
- **One Lambda**, `skills`, serves the room's skill routes. Every member reads; the repo checks the room role on every
  change (`manageSkills`: owner and admins).

## Things worth knowing
- **Immutable versions, rollback by pointer.** A new version is a new S3 prefix and a new item; nothing is edited in
  place. Rolling back moves the room's `pinned` pointer to an older version, so the history stays whole and an agent
  that is mid-run on a version keeps reading exactly that text.
- **Reserve, write, commit.** Two saves at the same moment must not write the same `v<n>` prefix, or one would
  overwrite the other's files. So a save first takes a number from an atomic counter (`ADD reserved 1`), writes the
  files under it, and then commits the version in a transaction whose condition is `latest < n`. The slower of two
  racing saves is refused with "just changed; try again" instead of silently replacing what the other saved: a
  lost-update guard. A crash between the steps leaves only a gap in the numbers and unreferenced files.
- **Names are unique per room by key, and the cap is a counter.** Creating a skill is one transaction: room META's
  `skillCount` goes up only below 50, and the `SKILL#<name>` item is written only if absent. Grants are capped at 20 per
  agent by a condition on the set's `size()`.
- **Grants go before the skill.** Deleting a skill first removes its name from every agent's set, then the skill. The
  other order could leave a stale grant that a later skill with the same name would inherit: a skill would appear in an
  agent without anyone choosing it.
- **A zip is untrusted input.** The reader parses the zip's central directory itself (no library) and checks every
  limit against the sizes it declares before inflating anything: at most 100 files, 1 MB each, 5 MB in all. Each file is
  inflated with its declared size as the ceiling, so a zip bomb fails fast instead of filling the Lambda's memory.
  Symlinks, encrypted entries, `..` and absolute paths are refused; macOS and Windows metadata (`__MACOSX/`,
  `.DS_Store`, `Thumbs.db`) is dropped; a zip of the folder itself is unwrapped. Skills hold UTF-8 text only, so every
  file can be read by an agent and edited in the browser without loss.
- **Importing is not approving.** An upload becomes a draft. An owner or admin reads its files on a review screen, and
  only their approval makes it a skill, recorded with who made the draft and who approved it. Nothing unreviewed
  reaches a prompt.
- **Least privilege in the bucket.** The skills Lambda gets Get and Put on `skills/*`, `skill-drafts/*` and
  `staging/skills/*`, and Delete only on `skills/*`, for deleting a whole room skill. It never lists the bucket: a
  version's manifest names every key it has to delete.

## How it compares
Anthropic's Skills API, OpenAI's Codex skills and AWS AgentCore's registry converged on the same shape: a folder with a
`SKILL.md`, a registry of immutable versions, loading in layers (names and descriptions in the prompt, the body on
demand, scripts only in a sandbox), review before publishing, and tool permissions checked on every call, never granted
by a skill. chat-lite follows that shape at the scale of a team room.
