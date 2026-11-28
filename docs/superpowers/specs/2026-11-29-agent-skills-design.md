# Agent skills: design

Status: draft for Aman's approval, 2026-11-29.

## Why
Agents in a room have tools (what they can do) but no reusable know-how (how this team does things). Teams repeat the same instructions in every thread. Skills package that know-how so any agent can use it when it fits, at almost no token cost until then.

chat-lite is a learning project for AWS and system design, so the design follows what the industry converged on in 2025-26 (Anthropic's Skills API, OpenAI Codex skills, AWS AgentCore Registry, Microsoft's plugin registry): a folder package, a registry with immutable versions, loading in layers, scripts only in a sandbox, approval before publishing, and tool permissions checked on every call, never granted by a skill.

## Goals
- A skill is a **folder**: `SKILL.md` (frontmatter `name`, `description`, then the body) plus any docs, scripts and assets. Same layout as the open Agent Skills format, so public skills import as they are.
- Three levels: a **global library** (curated by app admins), **room skills** (installed from global, or the room's own), and **per-agent switches**.
- Loading in layers: an agent's prompt lists only its skills' names and descriptions; it reads `SKILL.md` and other files on demand; scripts run in the sandbox, and only their output enters the context.
- Immutable versions with pinning and an "Update available" prompt.
- Agents can draft or edit a room skill; a member approves it before it can be used.

## Non-goals
- A skill never grants permissions. What an agent may do is still its tool switches, the room's approval mode and the hard floor (`asksFirst`). A skill that says "post to #general" still goes through the `room_post` gate.
- No marketplace, ratings, payments or cross-account sharing.
- No semantic search over skills yet (lists are small); noted for later.
- No running skill scripts anywhere but the existing sandbox.

## Anti-goals (a failure even if it works)
- A skill silently changing under a room (auto-update).
- An agent turning on its own skills, or a skill appearing in an agent without a member choosing it.
- Prompt bloat: full skill text in every call.

## Decisions (Aman, 2026-11-29)
| Question | Decision |
|---|---|
| Who publishes to the global library | A room owner or admin **requests** publishing; an **app admin approves** in a review queue |
| Updates to an installed global skill | **Pinned** to the installed version; the room sees "Update available: vN" and chooses |
| Which agents get a newly installed skill | **Asked in the install dialog** (tick agents); none by default if no one is ticked |
| Agent-made skills | **Yes, with member approval** before the skill is usable |
| Who manages room skills (create, edit, roll back, grant to agents, install, approve agent drafts) | **Room owners and admins** |
| Authoring in step 1 | A **full file-tree editor** in the browser: create, rename, delete and edit any text file in the skill, then save a version |

## Calls made by Claude (check these)
1. **Sandbox placement:** granted skills are copied into the working directory under `.skills/<name>/`, added to the workspace sync's skipped folders, so they never come back as room files and edits there are thrown away. "Read-only" means "never synced". No new Sandbox method.
2. **Trust and privacy:**
   - `skill_read` results are framed as "a room skill, written or approved by its owners/admins" and the brief says to follow a granted skill's instructions while tool *results* stay data. The brief line about tool results is reworded so the two don't contradict.
   - A zip or GitHub import creates a **draft**; an owner/admin reviews its files on a review screen before it becomes a version. Importing alone isn't approval.
   - A version drafted by an agent in a thread holding private content is marked **private**: models that may not see private content get no listing for it and `skill_read` refuses it for them.
3. **Agent tools:** `skill_save` belongs to a new tool kind `skills`, off by default like the room tools. An agent may draft a new version of a room skill it is granted, or a new skill. `agent_create`/`agent_edit` may grant only skills the calling agent's creator could grant (owners/admins). A `delegate` helper uses its own grants.
4. **Names:** a room's skill names are unique. Installing a global skill whose name the room already uses asks for a local name in the install dialog. Global names are unique; when a publish request's name is taken, the admin renames it on approval. Keys use `skillId`; names are looked up through a name item.
5. **Deleting:** owners/admins can delete a room skill: its grants go, its item is tombstoned, and its S3 versions are deleted by the skills API (so that Lambda also gets `s3:DeleteObject` on `skills/*`). Drafts live under `skill-drafts/` with a 30-day lifecycle rule. Global skills are deprecated, never deleted, so installed rooms keep working.
6. **Versions in a run:** a run fixes the version of every granted skill when it starts (saved with the run), so retried steps and the sandbox copy see the same text even if someone saves a new version mid-run.

## Concepts and data
- **Skill**: identity `skillId`, a `name` (slug from `SKILL.md`, fixed after creation, unique per scope), a scope (`global` or a room), an owner.
- **Version**: an immutable snapshot of the folder, numbered 1, 2, 3… Each version has its files in S3 and a manifest (path, size, type, sha256) in DynamoDB.
- **Install** (room ← global): which global skill and which **pinned version** a room uses.
- **Grant** (agent ← room skill): which agents may use which room skills.
- **Draft**: a proposed new version (by a member or an agent) that is not usable until approved.
- **Publish request**: a room skill version submitted to the global library, waiting for an admin.

Single-table keys (proposal, the builder may refine):
- `SKILL#<skillId>` / `META`: name, scope, owner, latest version, status.
- `SKILL#<skillId>` / `VER#<n>`: manifest, created by, created at, approved by.
- `ROOM#<roomId>` / `SKILL#<name>`: the room's own skill or an install (global skillId + pinned version). The name is unique in the room, enforced by a conditional write.
- `ROOM#<roomId>` / `AGENT#<agentId>` gains `skills: string set` (names), next to its tool switches.
- `GLOBALSKILLS` / `SKILL#<name>`: the global catalog (one partition; small list).
- `PUBLISHREQ` / `<createdAt>#<id>`: the admin queue.

S3 (files bucket): `skills/<skillId>/v<n>/<path>`. Written once, never overwritten; a new version is a new prefix. Rollback means pinning an older version.

## How an agent uses a skill
1. **Prompt:** the system prompt lists the agent's granted skills: `- pr-review: Review a PR against our checklist`. Names and descriptions only.
2. **`skill_read(name, path?)`** (new built-in tool, read-only, never asks): returns `SKILL.md` by default, or another text file of that skill version. Its result is framed as a reviewed room skill, not tool data (see Calls 2): every version is written or approved by people.
3. **Scripts:** when the agent runs code in the sandbox, its granted skills' folders are present at `/skills/<name>/` (copied in from S3 at session start, read-only). `SKILL.md` tells it what to run. The sandbox keeps its own approval rule (internet access asks after room chat was read, and so on).
4. **The thread shows it:** a step row "📘 Using pr-review", with the files it read.
5. If a skill expects a tool the agent doesn't have (optional `requires:` list in the frontmatter, e.g. `sandbox`, `github`), the agent form and the skill page warn; at run time `skill_read` mentions it so the agent can say it can't.

## Adding skills
- **New skill**: create in the room and edit it in a new **skill editor**: a file tree (add, rename, delete files and folders) and a text editor for the selected file, with a "Save version" button that writes a new immutable version. Unsaved edits are a local draft in the browser.
- **Upload .zip**: presigned POST to staging, then a **validator Lambda** (on the S3 event or the API call) unpacks and checks:
  - exactly one `SKILL.md` at the root, with a `name` (lowercase, digits, hyphens, ≤ 64) and a `description` (≤ 300 chars);
  - ≤ 100 files, ≤ 5 MB unpacked, each file ≤ 1 MB;
  - no symlinks, no absolute or `..` paths, no hidden system files; text files are UTF-8;
  - then it writes the version's files and manifest. Rejections come back as plain sentences.
- **Import from GitHub**: a URL to a folder in a public repo (`github.com/<owner>/<repo>/tree/<ref>/<path>`). Fetched server-side, then the same validator. A durable workflow (Step Functions or the project's durable Lambda pattern) handles fetching many files with retries.
- **Agent-made**: a new `skill_save` tool (a write that **always asks**, in every mode, like agent setup from a private thread, because a skill becomes prompt text for other agents). The approval card shows every file in the draft. Approved → a new version of a room skill.

## Global library
- **Admins**: a new Cognito group `admins` (granted with the existing `npm run grant`). Admins see a **Library admin** page: the publish queue (file tree, diff against the previous version, approve or reject with a reason) and the catalog (deprecate a skill).
- **Publish request**: on a room skill's page, "Share to library" (room owners and admins). It submits that exact version. Approval copies it into a new global skill (or a new version of the global skill this room published before).
- **Starter skills**: a few seeded by the deploy (e.g. "write a PR review", "meeting notes to tasks"), so the library isn't empty.

## Installing and updating
- **Browse library** tab → skill page (file tree, preview, versions, `requires`) → **Install**: a dialog with the version (latest by default) and **checkboxes for the room's agents**.
- An installed skill is pinned. When the global skill has a newer version, the room's card shows **Update available: v3**, with a "What changed" diff and **Update** (re-pins) or **Stay**.
- A deprecated global skill keeps working for rooms that installed it, with a notice.
- Uninstall removes the install and its grants; it doesn't touch global data.

## UI summary
- **Room → Skills** panel (next to Agents and Apps): tabs **In this room** / **Browse library**; cards with name, one line, version, source (🌐 global, 🏠 room), "used by N agents", update badge; buttons **New skill**, **Upload .zip**, **Import from GitHub**.
- **Skill page**: file tree + preview, versions with rollback (room skills) or pin (installed), **Needs** (required tools), **Used by** (agent switches), **Share to library**.
- **Agent form → Skills**: switches for room skills, with a warning when a required tool is off.
- **Thread**: "Using <skill>" step rows.
- **Library admin** (admins only): queue + catalog.
- Same visual language as the rest of the app: calm, icons with `?` hints, no layout shift.

## Security and limits
- Every skill version is written or approved by a room owner/admin (room skills, imports, agent drafts) or approved by an app admin (global). Nothing unreviewed reaches a prompt.
- Skills don't change tool permissions; `asksFirst` and the hard floor apply to every call, whatever a skill says.
- Room members only read their room's skills and installed global ones; `skill_read` checks the agent holds a grant for that skill.
- IAM, least privilege: the run Lambda gets `s3:GetObject` on `skills/*`; the skills API Lambda gets Get/Put on `skills/*`, `skill-drafts/*` and staging, plus Delete on `skills/*` for deleting a whole room skill; the validator gets Get on staging and Put on `skill-drafts/*`. Versions are never edited in place; lifecycle rules clean staging and drafts.
- Audit log entries: skill created, version saved, draft approved or denied, installed, updated, granted, published, approved by admin.
- Caps: 50 skills per room, 20 granted per agent, prompt listing truncated to fit (names stay).

## Phasing (one plan, three shippable steps)
1. **Room skills**: data model, S3 versions, the skill editor (file tree + text editor), zip upload + validator, agent switches, `skill_read`, prompt listing, sandbox copy, run-fixed versions, thread step rows, audit.
2. **Global library**: `admins` group, publish requests + admin queue, browse + install dialog with agent ticks, pinning + update/diff, starter skills, GitHub import (draft + review).
3. **Agent-made skills**: `skill_save` (always asks), draft approval card with files.

## Left to the builder
- Exact key shapes, routes and component names, following the repo's patterns.
- Whether zip validation runs on the S3 event or synchronously in the API call.
- Whether GitHub import uses Step Functions or the project's existing durable workflow pattern.
- The starter skills' content.
- Learn doc `docs/learn/16-agent-skills.md` explaining the design and the industry comparison.
