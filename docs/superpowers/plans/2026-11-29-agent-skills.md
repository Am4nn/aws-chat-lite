# Agent skills: implementation plan

**Spec:** `docs/superpowers/specs/2026-11-29-agent-skills-design.md` (approved by Aman 2026-11-29). The spec is binding; this plan fixes the contracts so several agents can build in parallel.

## Global constraints
- `CLAUDE.md`: TDD, least code, why-comments only, standard patterns, `npm run check` + unit tests green.
- Never touch real AWS. Don't run Floci or smoke locally; CI runs `*.int.test.ts` and smoke on push. Add int tests for repo code and a smoke check per user-facing flow.
- Low-memory machine with parallel agents: while iterating run only the test files you touch; run `npm run check` and your workspaces' unit tests once before your final push.
- IAM: minimal, pinned in infra tests (`infra/lib/*.test.ts`), cdk-nag compliance passing.
- Learn doc `docs/learn/16-agent-skills.md` (task S1 starts it; others append their part).
- Each task works on its own branch from `skills` in its own worktree and pushes it; the controller merges.

## Contracts (all tasks code against these; change only with a note in your report)

### Types (`services/src/skills/model.ts`, task S1 owns)
```ts
export type SkillScope = "room" | "global";
export type SkillFile = { path: string; size: number; type: string; sha256: string };
export type SkillMeta = { skillId: string; name: string; description: string; requires: ToolKind[]; scope: SkillScope;
  roomId?: string; latest: number; createdBy: string; createdAt: string; deprecated?: boolean };
export type SkillVersion = { skillId: string; version: number; files: SkillFile[]; createdBy: string; createdAt: string;
  approvedBy?: string; private?: boolean };
/** A room's view of one skill: its own, or an install of a global skill pinned at a version. */
export type RoomSkill = { name: string; skillId: string; source: "room" | "global"; pinned: number; latest: number;
  description: string; requires: ToolKind[]; agents: string[] /* agentIds granted */ };
export const SKILL_LIMITS = { files: 100, totalBytes: 5_000_000, fileBytes: 1_000_000, nameMax: 64, descriptionMax: 300,
  perRoom: 50, perAgent: 20 } as const;
```
`ToolKind` gains `"skills"` (agent may draft skills via `skill_save`; off by default) — task S6 adds it.

### Keys (`services/src/lib/keys.ts`)
- `SKILL#<skillId>` / `META` → SkillMeta; `SKILL#<skillId>` / `VER#<n padded 6>` → SkillVersion.
- `ROOM#<roomId>` / `SKILL#<name>` → { skillId, source, pinned } (name unique per room via `attribute_not_exists`).
- Agent item `ROOM#<roomId>` / `AGENT#<agentId>` gains `skills: string set` (room skill names).
- `GLOBALSKILL#<name>` / `META` → { skillId } (global name index); `GLOBALSKILLS` / `SKILL#<name>` → catalog row.
- `SKILLDRAFT#<draftId>` / `META` → { roomId, skillId?, name, files, by, source: "editor"|"zip"|"github"|"agent", private?, expiresAt (TTL) }.
- `PUBLISHREQ` / `<createdAt>#<requestId>` → { roomId, skillId, version, by, status }.
- Run item gains `skillVersions: Record<name, { skillId, version }>` fixed at run start.

### S3 (files bucket)
`skills/<skillId>/v<n>/<path>` immutable; `skill-drafts/<draftId>/<path>` (30-day lifecycle); zip staging `staging/skills/<uploadId>.zip` (existing staging lifecycle).

### Repo (`services/src/skills/repo.ts`, S1 owns) — used by S2, S4, S6
```ts
skillsRepo(): {
  listRoom(roomId): Promise<RoomSkill[]>;
  get(roomId, name): Promise<RoomSkill | null>;
  createRoomSkill(user, roomId, files: Record<path, string>): Promise<RoomSkill>;       // parses SKILL.md
  saveVersion(user, roomId, name, files: Record<path, string>, opts?: { private?: boolean; approvedBy?: string }): Promise<SkillVersion>;
  readFile(skillId, version, path): Promise<string | null>;
  versionFiles(skillId, version): Promise<SkillFile[]>;
  setAgents(user, roomId, name, agentIds: string[]): Promise<void>;
  grantedTo(roomId, agentId): Promise<RoomSkill[]>;
  remove(user, roomId, name): Promise<void>;
  rollback(user, roomId, name, version): Promise<void>;
}
parseSkillMd(text): { name, description, requires, body }   // throws ValidationError in plain sentences
validateTree(files: { path, size, bytes }[]): void            // SKILL_LIMITS, no .., no absolute, no symlinks, UTF-8 text
```
Only room owners/admins may call the mutating methods (reuse the room role checks).

### HTTP API (BFF path `/bff/api/rooms/{roomId}/skills...`, Lambda `skills`)
- `GET /rooms/{roomId}/skills` → `{ skills: RoomSkill[] }`
- `POST /rooms/{roomId}/skills` body `{ files: Record<path,string> }` → `{ skill: RoomSkill }`
- `GET /rooms/{roomId}/skills/{name}` → `{ skill: RoomSkill, versions: { version, createdBy, createdAt }[], files: SkillFile[] }` (files of `?version=` or pinned)
- `GET /rooms/{roomId}/skills/{name}/file?path=&version=` → `{ text }`
- `PUT /rooms/{roomId}/skills/{name}` body `{ files }` → `{ version: SkillVersion }` (save new version)
- `PUT /rooms/{roomId}/skills/{name}/agents` body `{ agentIds }` → 204
- `POST /rooms/{roomId}/skills/{name}/rollback` body `{ version }` → 204
- `DELETE /rooms/{roomId}/skills/{name}` → 204
- `POST /rooms/{roomId}/skills/uploads` → presigned POST for a zip `{ url, fields, uploadId }`; `POST /rooms/{roomId}/skills/uploads/{uploadId}` → validates and returns `{ draftId, files: SkillFile[], name, description }`; `POST /rooms/{roomId}/skills/drafts/{draftId}/approve` body `{ asName? }` → `{ skill }`; `DELETE .../drafts/{draftId}` → 204; `GET .../drafts/{draftId}/file?path=` → `{ text }`
- Global (S4): `GET /skills/library` → `{ skills: (SkillMeta & { versions })[] }`; `GET /skills/library/{name}` (+ `?version=`); `GET /skills/library/{name}/file?path=&version=`; `POST /rooms/{roomId}/skills/install` body `{ name, version, asName?, agentIds }`; `POST /rooms/{roomId}/skills/{name}/update` body `{ version }`; `GET /rooms/{roomId}/skills/{name}/diff?from=&to=` → `{ files: { path, change: "added"|"removed"|"changed", before?, after? }[] }`; `POST /rooms/{roomId}/skills/{name}/publish` → `{ requestId }`; admin: `GET /skills/requests`, `POST /skills/requests/{id}/approve` body `{ asName? }`, `POST /skills/requests/{id}/reject` body `{ reason }`, `POST /skills/library/{name}/deprecate`; GitHub import: `POST /rooms/{roomId}/skills/imports` body `{ url }` → `{ draftId, ... }` (same draft review flow).
Errors: existing ValidationError/Forbidden/NotFound → plain sentences.

## Tasks (parallel waves)

### Wave 1 (start together)
- **S1 Backend core** (branch `skills-core`): model, keys, repo, parse/validate, skills Lambda + routes (room routes above, uploads + drafts + approve), zip validator (sync in the API call is fine), audit entries, infra (Lambda, routes, IAM: skills Lambda Get/Put on `skills/*`, `skill-drafts/*`, `staging/skills/*`, Delete on `skills/*`; lifecycle on `skill-drafts/`), BFF passthrough if the web needs it, learn doc 16 start. Int tests for repo.
- **S2 Agent runtime** (branch `skills-runtime`): prompt listing of granted skills (`systemPrompt` gets `skills`), `skill_read` tool (built-in, read-only, never asks; checks the grant; private versions refused for non-privateOk models; mentions missing `requires` tools), brief wording per spec Calls 2, run start fixes `skillVersions`, sandbox copies granted skills into `.skills/<name>/` and `.skills` added to `SKIPPED_DIRS`, run Lambda IAM `s3:GetObject` on `skills/*`, thread step row label "Using <name>" for `skill_read`. Code against the repo contract; mock it in unit tests (S1 merges first).
- **S3 Web room skills** (branch `skills-web`): Room → Skills panel (In this room tab), skill page (file tree + preview, versions + rollback, Used by switches, Needs warnings, delete), **skill editor** (file tree add/rename/delete files+folders, text editor, Save version, local unsaved draft), zip upload flow with draft review screen, Agent form → Skills switches (via `PUT .../agents`), thread step row display for `skill_read`. Code against the HTTP contract; mock `bff`.

### Wave 2 (start when S1 is merged)
- **S4 Global library backend** (branch `skills-global`): `admins` Cognito group claim helper (like `isCreator`) + `npm run grant -- <user> admins` works, catalog, install/pin/update/diff, publish requests + admin approve/reject/deprecate, GitHub import (fetch public folder → draft; durable workflow pattern the repo already uses, or Step Functions — builder's call), starter skills seeded at deploy (2-3, in repo as folders), audit, IAM.
- **S5 Global library web** (branch `skills-web-global`, after S3 merged): Browse library tab, library skill page, install dialog (version, local name on clash, agent checkboxes), Update available badge + diff view + Update/Stay, Share to library button, Library admin page (queue with file tree + diff, approve/reject with reason, rename on clash; catalog with deprecate), GitHub import form → draft review.

### Wave 3 (start when S2 is merged)
- **S6 Agent-made skills** (branch `skills-agent`): `ToolKind` `"skills"` (agent form switch, off by default), `skill_save` tool (write; always asks in every mode — add to the floor in `asksFirst`), drafts from agents (private flag from thread taint), approval card showing every file of the draft (web), approve → new version; `agent_create`/`agent_edit` may grant skills only within owner/admin rights; delegate helpers use their own grants.

## Merge order
S1 → S2 → S3 → S4 → S5 → S6, each merged into `skills` with CI green; then the final whole-branch review, then master + deploy (IAM gate: only the statements listed above).
