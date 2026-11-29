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

## Global library

### What was built
A catalog of skills every room can install from, curated by app admins.

- **Admins** are a Cognito group, `admins`, granted like creators: `npm run grant -- <username> admins` (sign out and in
  again for the new token). `/me` says `isAdmin`, so the web shows the Library admin page only to them.
- **Browse and install**: anyone signed in lists the library and reads any version's files. A room's owner or admin
  installs a skill at a version (the latest by default), under a local name when the room already uses the name, and
  ticks which agents get it, all in one transaction: an agent that can't take another skill leaves nothing installed.
  The install is pinned; **Update** re-pins it, and a diff shows what changed between two versions (a file too big to
  come with the diff is loaded on its own, so nothing is approved unseen). **Uninstall** removes the pointer and its
  grants; the library keeps the skill.
- **Local names live in the room.** The library's files are shared by every room that installs them, so an install
  under a local name keeps the library's SKILL.md as it is. The room's pointer holds the name: listings, grants and the
  sandbox folder use it, and `skill_read` shows SKILL.md with its `name:` line rewritten to it. An admin's approval under
  another library name is different: that version is the library's own, so its SKILL.md is rewritten in S3.
- **Share to library**: a room's owner or admin asks to share the version the room uses (a rollback can put it behind
  the latest). An admin sees the queue
  with each request's files and a diff against the library version it would follow, then approves (renaming it when the
  name is taken) or rejects with a reason. Deprecating hides a skill from new installs; it is never deleted.
- **Import from GitHub**: a link to a folder in a public repo becomes a draft, reviewed and approved like an uploaded zip.
- **Starter skills**: `skills-starter/` in the repo (pr-review, meeting-notes-to-tasks, csv-summary with a sandbox
  script) is put into the library after every deploy.
- Every change to a room's skills is a line in its activity log. An admin's decision on a request is written in the
  same transaction as the decision, so a request is never decided without its line.

### Things worth knowing
- **Pinning is the anti-auto-update.** An install is the same room pointer as a room's own skill, with `source: "global"`
  and the `pinned` version (and that version's description), so a new library version never changes what a room's agents
  read. The room sees "Update available" and chooses. This is how package managers treat lock files, and how
  Anthropic's Skills API and AgentCore's registry treat versions.
- **Immutable versions need a writer lock.** A version's files live under `skills/<skillId>/v<n>/` and are never
  overwritten, but two admins approving at once would both compute the same next number and could overwrite each
  other's files before either transaction commits. A short lease on the catalog row (`SET writing = now + 60 s` if
  absent or expired) serializes writers; a writer that crashes only blocks that skill until the lease runs out. The
  final transaction checks `latest = :prev` too, so the version item and the pointer to it move together.
- **A request snapshots, an approval copies.** The request stores the version's file manifest, so the admin reviews
  exactly what will be published, and a version can't change under the request because versions never change.
  Approval copies the objects inside S3 (CopyObject, no bytes through the Lambda) and records the decision with a
  `status = pending` condition in the same transaction that creates the library version: two clicks can't publish twice.
- **Names stay unique by a name item.** `GLOBALSKILL#<name>` is written with `attribute_not_exists`, the standard
  single-table way to enforce a unique attribute. A second share of the same room skill becomes the next version of the
  library skill it was shared as (the catalog row remembers its source), not a clash.
- **Private content never leaves the room.** A version an agent drafted from a thread holding private content is
  marked private, and sharing it is refused.
- **Admin checks read the token.** The JWT authorizer has verified the token, so the Lambda trusts its `cognito:groups`
  claim. A group change takes effect at the next sign-in, which is the usual trade-off of claims in tokens.
- **Seeding is a deploy step, not a custom resource.** The seed Lambda carries `skills-starter/` in its bundle and is
  idempotent: it creates what's missing, adds a version when a starter's files changed, and never touches an
  admin-approved skill of the same name. The pipeline and `deploy:local` invoke it once the stack is up and fail when it
  fails. A CloudFormation custom resource would run it inside the deploy, but CDK's custom-resource Lambdas call AWS on
  port 443, which Floci doesn't serve, and a failed custom resource leaves a Floci stack it can't roll back.
- **GitHub import is one API call.** Unauthenticated GitHub API calls are limited to 60 an hour per address, shared by
  every Lambda behind the same IP. So the import lists the repo once (`git/trees/<ref>?recursive=1`), checks the folder
  against the skill limits by the listed sizes before downloading anything, and fetches the files from
  raw.githubusercontent.com, which that limit doesn't count, eight at a time with retries. A skill is at most 100 files
  and 5 MB, which fits in one invocation, so it runs inside the API call (like the zip check) rather than as a durable
  workflow that the browser would have to poll. A branch whose name has a slash can't be told apart from its folders in
  the link; use a tag or commit.
- **Least privilege.** The library Lambda may get and put objects under `skills/*` and only put under `skill-drafts/*`;
  the seed may only put under `skills/*`; the pipeline step may invoke only the seed function. Reaching GitHub needs no
  IAM.

## Agent-made skills
An agent with the **Draft skills** switch (off by default, like the room tools) gets `skill_save`: it hands in a whole
skill folder, a new skill or the next version of one it was granted, and a note on what changed.
- **Always asks, whatever the mode.** A skill becomes the prompt of every agent granted it, so `asksFirst` puts
  `skill_save` on the hard floor next to deletes. Bypass doesn't skip it.
- **Only owners and admins approve.** The approval item carries `managersOnly`, set from the tool, and `decide` checks
  the member's role before the conditional write. Any member may still deny. The card is the same approval flow as
  every other write: the durable run waits on a callback, and the decision wakes it.
- **The card shows the draft, not the model's input.** The gate checks the folder by the same rules as an upload, then
  stores it as a draft (`SKILLDRAFT#<id>`, `source: "agent"`, files under `skill-drafts/`). The pinned input that runs
  once approved is the draft's id, its manifest and the version it builds on; the card reads each file from the draft.
  The approved call saves that draft through the same repo methods a member uses, by the agent and approved by the
  member. If someone saved a newer version while the card waited, the save is refused instead of quietly replacing it.
- **Private stays private.** A draft made in a thread holding private content is marked private, and so is its version:
  models kept from private content never get it in a listing or through `skill_read`.
- **Granting stays a person's choice.** A new skill reaches no agent until an owner or admin grants it. `agent_create`
  and `agent_edit` may list skills, but only room skills the calling agent was granted itself, the same "never more
  than yourself" rule as tool kinds and delegates. A `delegate` helper uses its own agent's grants.
- **IAM.** The run Lambda gains Put on `skill-drafts/*` and `skills/*`, Get on drafts: a version goes under a new
  prefix, so nothing already written is changed.
