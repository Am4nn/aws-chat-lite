import { randomUUID } from "node:crypto";
import { DeleteCommand, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { auditRepo } from "../audit/repo.js";
import type { User } from "../lib/auth.js";
import { docClient, tableName, withoutKeys } from "../lib/db.js";
import { NotFound, ValidationError } from "../lib/errors.js";
import { skillDraftKey } from "../lib/keys.js";
import { parseSkillMd, renameSkillMd, skillFile, validateTree, type RoomSkill, type SkillFile } from "./model.js";
import { requireManager, skillsRepo } from "./repo.js";
import { fetchFolder } from "./github-import.js";
import { draftObjectKey, findBytes, findText, presignZipUpload, putFiles, zipKey } from "./storage.js";
import { unzipSkill } from "./zip.js";

/** As long as the bucket keeps a draft's files. */
const DRAFT_DAYS = 30;
const UPLOAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FROM = { zip: "a .zip", github: "GitHub", agent: "an agent" } as const;

type Draft = { roomId: string; name: string; description: string; files: SkillFile[]; by: string; source: keyof typeof FROM; ttl: number };

const gone = () => new NotFound("That draft is gone; upload the skill again.");
const note = (roomId: string, user: User, detail: string) =>
  auditRepo().record(roomId, { at: new Date().toISOString(), actor: user.username, kind: "skill", detail });

/**
 * Skills that arrive as a folder (a zip today) become a draft first: unpacked, checked and stored apart from the
 * room's skills, so an owner or admin reads every file before any of it can reach an agent's prompt.
 */
export function draftsRepo() {
  const db = docClient();
  const TableName = tableName();

  /** TTL deletion can lag by days, hence the expiry check. */
  async function live(user: User, roomId: string, draftId: string): Promise<Draft> {
    await requireManager(roomId, user);
    const { Item } = await db.send(new GetCommand({ TableName, Key: skillDraftKey(draftId), ConsistentRead: true }));
    const draft = Item && withoutKeys<Draft>(Item);
    if (!draft || draft.roomId !== roomId || draft.ttl <= Date.now() / 1000) throw gone();
    return draft;
  }

  async function store(user: User, roomId: string, folder: { path: string; bytes: Uint8Array }[], source: Draft["source"]) {
    const text = validateTree(folder);
    const { name, description } = parseSkillMd(text["SKILL.md"]!);
    const files = Object.entries(text).map(([path, t]) => skillFile(path, t));
    const draftId = randomUUID();
    await putFiles((path) => draftObjectKey(draftId, path), text, files);
    const draft: Draft = { roomId, name, description, files, by: user.username, source, ttl: Math.floor(Date.now() / 1000) + DRAFT_DAYS * 86_400 };
    await db.send(new PutCommand({ TableName, Item: { ...skillDraftKey(draftId), ...draft } }));
    return { draftId, files, name, description };
  }

  /** An agent's draft is decided on its thread's card, where its run waits for the answer. */
  async function decidable(user: User, roomId: string, draftId: string): Promise<Draft> {
    const draft = await live(user, roomId, draftId);
    if (draft.source === "agent") throw new ValidationError("An agent's draft is approved or denied on its thread's card.");
    return draft;
  }

  return {
    async presignUpload(user: User, roomId: string) {
      await requireManager(roomId, user);
      return presignZipUpload(roomId, user.userId, randomUUID());
    },

    /** The upload is read from the caller's own staging key, so nobody can turn someone else's upload into a draft. */
    async fromUpload(user: User, roomId: string, uploadId: string) {
      await requireManager(roomId, user);
      const zip = UPLOAD_ID.test(uploadId) && await findBytes(zipKey(roomId, user.userId, uploadId));
      if (!zip) throw new ValidationError("That upload isn't there; try again.");
      return store(user, roomId, unzipSkill(Buffer.from(zip)), "zip");
    },

    /** The role is checked before anything is fetched, so nobody else can make the Lambda call GitHub. */
    async fromGitHub(user: User, roomId: string, url: unknown) {
      await requireManager(roomId, user);
      return store(user, roomId, await fetchFolder(url), "github");
    },

    async readFile(user: User, roomId: string, draftId: string, path: string): Promise<string> {
      const draft = await live(user, roomId, draftId);
      if (!draft.files.some((f) => f.path === path)) throw new NotFound("No such file.");
      const text = await findText(draftObjectKey(draftId, path));
      if (text === null) throw gone();
      return text;
    },

    /** A new room skill, by whoever made the draft and approved by the caller, under `asName` when its own is taken. */
    async approve(user: User, roomId: string, draftId: string, asName?: string): Promise<RoomSkill> {
      const draft = await decidable(user, roomId, draftId);
      const texts = await Promise.all(draft.files.map((f) => findText(draftObjectKey(draftId, f.path))));
      if (texts.includes(null)) throw gone();
      const files = Object.fromEntries(draft.files.map((f, i) => [f.path, texts[i]!]));
      if (asName) files["SKILL.md"] = renameSkillMd(files["SKILL.md"]!, asName);
      const skill = await skillsRepo().createRoomSkill(user, roomId, files, { createdBy: draft.by, approvedBy: user.username });
      await db.send(new DeleteCommand({ TableName, Key: skillDraftKey(draftId) }));
      await note(roomId, user, `approved the ${skill.name} draft from ${FROM[draft.source]}`);
      return skill;
    },

    /** Its files expire with the bucket's rule for drafts. */
    async discard(user: User, roomId: string, draftId: string): Promise<void> {
      const draft = await decidable(user, roomId, draftId);
      await db.send(new DeleteCommand({ TableName, Key: skillDraftKey(draftId) }));
      await note(roomId, user, `discarded the ${draft.name} draft from ${FROM[draft.source]}`);
    },
  };
}
