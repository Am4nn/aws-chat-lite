import { randomUUID } from "node:crypto";
import { GetCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { bestEffort } from "../lib/best-effort.js";
import { conditionFailed, docClient, failedAt, tableName, transactWrite, type TransactItem } from "../lib/db.js";
import { Conflict, NotFound, ValidationError } from "../lib/errors.js";
import { GLOBAL_SKILLS, catalogKey, globalSkillNameKey, skillMetaKey, skillVersionKey } from "../lib/keys.js";
import type { ToolKind } from "../threads/types.js";
import { SKILL_LIMITS, type SkillFile, type SkillMeta, type SkillVersion } from "./model.js";
import { skillsRepo } from "./repo.js";

export type VersionSummary = { version: number; createdBy: string; createdAt: string; approvedBy?: string };
/** A global skill as the library shows it: its meta and the list of its versions. */
export type LibrarySkill = SkillMeta & { versions: VersionSummary[] };
/** The catalog row also remembers the room skill it was shared from, so the next share of it becomes a new version. */
type CatalogRow = LibrarySkill & { from?: { roomId: string; skillId: string } };
/** What a new global version is made of; its files are written to S3 by the caller. */
export type GlobalVersionInput = {
  name: string; description: string; requires: ToolKind[]; files: SkillFile[]; createdBy: string; approvedBy?: string;
  from?: CatalogRow["from"];
};
/** Puts a version's files under `skills/<skillId>/v<version>/` before its items make it visible. */
type WriteFiles = (skillId: string, version: number) => Promise<void>;

/** Longer than writing 5 MB of files takes, short enough that a crashed writer doesn't block the next for long. */
const LEASE_MS = 60_000;
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The S3 key of a file of one immutable skill version. */
export const skillObjectKey = (skillId: string, version: number, path: string) => `skills/${skillId}/v${version}/${path}`;

/** `raw` as a version of a skill whose newest is `latest`; none given means the latest. */
export function pickVersion(raw: unknown, latest: number): number {
  if (raw === undefined || raw === "") return latest;
  const version = Number(raw);
  if (!Number.isInteger(version) || version < 1 || version > latest) throw new ValidationError(`There's no version ${String(raw)} of this skill.`);
  return version;
}

export function checkSkillName(name: unknown): string {
  if (typeof name !== "string" || name.length > SKILL_LIMITS.nameMax || !NAME.test(name)) {
    throw new ValidationError(`A skill name is lowercase letters, digits and single hyphens, at most ${SKILL_LIMITS.nameMax} characters.`);
  }
  return name;
}

const entry = ({ pk: _pk, sk: _sk, from: _from, writing: _writing, ...skill }: Record<string, unknown>) => skill as LibrarySkill;

/**
 * The global skill library: a catalog that admins curate and every room can install from. Global skills are never
 * deleted, only deprecated, so rooms that installed one keep working.
 */
export function libraryRepo() {
  const db = docClient();
  const TableName = tableName();

  async function row(name: string): Promise<CatalogRow> {
    const { Item } = await db.send(new GetCommand({ TableName, Key: catalogKey(name), ConsistentRead: true }));
    if (!Item) throw new NotFound(`No library skill is called ${name}.`);
    return Item as CatalogRow;
  }

  async function rows(): Promise<CatalogRow[]> {
    const { Items = [] } = await db.send(new QueryCommand({ TableName, KeyConditionExpression: "pk = :pk", ExpressionAttributeValues: { ":pk": GLOBAL_SKILLS } }));
    return Items as CatalogRow[];
  }

  const versionItem = (skillId: string, version: number, input: GlobalVersionInput, createdAt: string) => {
    const item: SkillVersion = { skillId, version, files: input.files, createdBy: input.createdBy, createdAt, approvedBy: input.approvedBy };
    return { ...skillVersionKey(skillId, version), ...item };
  };

  return {
    async list(): Promise<LibrarySkill[]> {
      return (await rows()).map(entry);
    },

    get: async (name: string) => entry(await row(name)),

    /** The files of one version of a library skill, the latest unless `version` is given. */
    async files(name: string, version: unknown): Promise<{ skill: LibrarySkill; version: number; files: SkillFile[] }> {
      const skill = entry(await row(name));
      const picked = pickVersion(version, skill.latest);
      return { skill, version: picked, files: await skillsRepo().versionFiles(skill.skillId, picked) };
    },

    async file(name: string, version: unknown, path: string): Promise<string> {
      const skill = await row(name);
      const text = await skillsRepo().readFile(skill.skillId, pickVersion(version, skill.latest), path);
      if (text === null) throw new NotFound("No such file in that version.");
      return text;
    },

    /** The library skill a room skill was shared as before, if any. The catalog is one small partition. */
    async sharedFrom(roomSkillId: string): Promise<LibrarySkill | undefined> {
      const found = (await rows()).find((r) => r.from?.skillId === roomSkillId);
      return found && entry(found);
    },

    /** A new global skill at v1. `also` joins the same transaction, so a decision is recorded with what it made. */
    async create(input: GlobalVersionInput, writeFiles: WriteFiles, also: TransactItem[] = []): Promise<LibrarySkill> {
      const skillId = randomUUID();
      const createdAt = new Date().toISOString();
      await writeFiles(skillId, 1);
      const meta: SkillMeta = {
        skillId, name: input.name, description: input.description, requires: input.requires, scope: "global", latest: 1,
        createdBy: input.createdBy, createdAt,
      };
      const versions = [{ version: 1, createdBy: input.createdBy, createdAt, approvedBy: input.approvedBy }];
      try {
        await transactWrite([
          { Put: { TableName, Item: { ...globalSkillNameKey(input.name), skillId }, ConditionExpression: "attribute_not_exists(pk)" } },
          { Put: { TableName, Item: { ...skillMetaKey(skillId), ...meta } } },
          { Put: { TableName, Item: versionItem(skillId, 1, input, createdAt) } },
          { Put: { TableName, Item: { ...catalogKey(input.name), ...meta, versions, from: input.from } } },
          ...also,
        ]);
      } catch (e) {
        if (failedAt(e, 0)) throw new Conflict(`A library skill is already called ${input.name}; choose another name.`);
        throw e;
      }
      return { ...meta, versions };
    },

    /**
     * The next version of the library skill `name`. Versions are immutable, so two writers must never put files under
     * the same version number: a short lease on the catalog row serializes them, and a writer that dies holding it
     * only blocks the skill until the lease runs out.
     */
    async addVersion(name: string, input: GlobalVersionInput, writeFiles: WriteFiles, also: TransactItem[] = []): Promise<LibrarySkill> {
      const lease = { ExpressionAttributeNames: { "#writing": "writing" }, ExpressionAttributeValues: { ":until": Date.now() + LEASE_MS } };
      let current: CatalogRow;
      try {
        const { Attributes } = await db.send(new UpdateCommand({
          TableName, Key: catalogKey(name), UpdateExpression: "SET #writing = :until", ReturnValues: "ALL_NEW",
          ConditionExpression: "attribute_exists(pk) AND (attribute_not_exists(#writing) OR #writing < :now)",
          ExpressionAttributeNames: lease.ExpressionAttributeNames,
          ExpressionAttributeValues: { ...lease.ExpressionAttributeValues, ":now": Date.now() },
        }));
        current = Attributes as CatalogRow;
      } catch (e) {
        if (conditionFailed(e)) throw new Conflict(`Someone else is saving a version of ${name}; try again in a minute.`);
        throw e;
      }
      const { skillId, latest } = current;
      const version = latest + 1;
      const createdAt = new Date().toISOString();
      const summary: VersionSummary = { version, createdBy: input.createdBy, createdAt, approvedBy: input.approvedBy };
      const changes = { ":v": version, ":description": input.description, ":requires": input.requires };
      try {
        await writeFiles(skillId, version);
        await transactWrite([
          { Put: { TableName, Item: versionItem(skillId, version, input, createdAt), ConditionExpression: "attribute_not_exists(pk)" } },
          { Update: {
            TableName, Key: skillMetaKey(skillId), ConditionExpression: "latest = :prev",
            UpdateExpression: "SET latest = :v, description = :description, #requires = :requires",
            ExpressionAttributeNames: { "#requires": "requires" }, ExpressionAttributeValues: { ...changes, ":prev": latest },
          } },
          { Update: {
            TableName, Key: catalogKey(name), ConditionExpression: "#writing = :until",
            UpdateExpression: "SET latest = :v, description = :description, #requires = :requires, versions = list_append(versions, :summary) REMOVE #writing",
            ExpressionAttributeNames: { ...lease.ExpressionAttributeNames, "#requires": "requires" },
            ExpressionAttributeValues: { ...changes, ...lease.ExpressionAttributeValues, ":summary": [summary] },
          } },
          ...also,
        ]);
      } catch (e) {
        await bestEffort("library lease release", () => db.send(new UpdateCommand({
          TableName, Key: catalogKey(name), UpdateExpression: "REMOVE #writing", ConditionExpression: "#writing = :until", ...lease,
        })));
        throw e;
      }
      return { ...entry(current), latest: version, description: input.description, requires: input.requires, versions: [...current.versions, summary] };
    },

    /** Hides the skill from new installs; rooms that installed it keep their pinned version. */
    async deprecate(name: string): Promise<void> {
      const { skillId } = await row(name);
      const deprecate = { UpdateExpression: "SET deprecated = :yes", ExpressionAttributeValues: { ":yes": true } };
      await transactWrite([
        { Update: { TableName, Key: skillMetaKey(skillId), ...deprecate } },
        { Update: { TableName, Key: catalogKey(name), ...deprecate } },
      ]);
    },
  };
}
