import { GetObjectCommand } from "@aws-sdk/client-s3";
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import type { User } from "../lib/auth.js";
import { docClient, queryAll, tableName } from "../lib/db.js";
import { ValidationError } from "../lib/errors.js";
import { roomKey, roomSkillKey, skillMetaKey, skillVersionKey } from "../lib/keys.js";
import { filesBucket, missingObject, objects } from "../lib/s3.js";
import type { ToolKind } from "../threads/types.js";
import type { RoomSkill, SkillFile, SkillMeta } from "./model.js";

// A minimal stand-in for the room skills repo, coded to its contract; the full one replaces this file.

export function parseSkillMd(text: string): { name: string; description: string; requires: ToolKind[]; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) throw new ValidationError("SKILL.md must start with a frontmatter block.");
  const fields = Object.fromEntries(match[1]!.split(/\r?\n/).map((line) => {
    const at = line.indexOf(":");
    return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
  }));
  if (!fields.name || !fields.description) throw new ValidationError("SKILL.md needs a name and a description.");
  const requires = (fields.requires ?? "").replace(/[[\]]/g, "").split(",").map((s: string) => s.trim()).filter(Boolean) as ToolKind[];
  return { name: fields.name, description: fields.description, requires, body: match[2]! };
}

export function skillsRepo() {
  const db = docClient();
  const TableName = tableName();

  async function get(roomId: string, name: string): Promise<RoomSkill | null> {
    const { Item } = await db.send(new GetCommand({ TableName, Key: roomSkillKey(roomId, name), ConsistentRead: true }));
    if (!Item) return null;
    const meta = (await db.send(new GetCommand({ TableName, Key: skillMetaKey(String(Item.skillId)) }))).Item as SkillMeta;
    return {
      name, skillId: meta.skillId, source: Item.source, pinned: Item.pinned, latest: meta.latest,
      description: meta.description, requires: meta.requires, agents: [],
    };
  }

  return {
    get,

    async listRoom(roomId: string): Promise<RoomSkill[]> {
      const items = await queryAll({
        KeyConditionExpression: "pk = :pk AND begins_with(sk, :s)", ExpressionAttributeValues: { ":pk": roomKey(roomId), ":s": "SKILL#" },
      });
      return (await Promise.all(items.map((i) => get(roomId, String(i.sk).slice("SKILL#".length))))).filter((s) => s !== null);
    },

    async versionFiles(skillId: string, version: number): Promise<SkillFile[]> {
      const { Item } = await db.send(new GetCommand({ TableName, Key: skillVersionKey(skillId, version) }));
      return (Item?.files as SkillFile[] | undefined) ?? [];
    },

    async readFile(skillId: string, version: number, path: string): Promise<string | null> {
      try {
        const { Body } = await objects().send(new GetObjectCommand({ Bucket: filesBucket(), Key: `skills/${skillId}/v${version}/${path}` }));
        return await Body!.transformToString();
      } catch (e) {
        if (missingObject(e)) return null;
        throw e;
      }
    },

    async setAgents(_user: User, _roomId: string, _name: string, _agentIds: string[]): Promise<void> {
      throw new Error("not implemented");
    },

    async createDraft(_user: User, _roomId: string, _files: { path: string; bytes: Uint8Array }[], _source: "zip" | "github"):
      Promise<{ draftId: string; files: SkillFile[]; name: string; description: string }> {
      throw new Error("not implemented");
    },
  };
}
