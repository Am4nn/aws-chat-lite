import { randomUUID } from "node:crypto";
import { DeleteCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { docClient, tableName } from "../lib/db.js";
import { skillDraftKey } from "../lib/keys.js";
import type { SkillFile } from "./model.js";
import { draftObjectKey, findText, putFiles } from "./storage.js";

/** As long as the bucket keeps a draft's files. */
const DRAFT_DAYS = 30;

/** `private`: an agent drafted it in a thread holding private content, so its version will be private too. */
export type Draft = {
  roomId: string; name: string; description: string; files: SkillFile[]; by: string; source: "zip" | "github" | "agent";
  private?: boolean; ttl: number;
};

/**
 * A skill folder waiting for an owner's or admin's review: an upload, an import or an agent's draft. It is stored apart
 * from the room's skills, its files under `skill-drafts/` and its item in the table, so nothing of it reaches a prompt
 * until it is approved. A draft nobody decides on expires with its files.
 */
export async function writeDraft(draft: Omit<Draft, "ttl">, text: Record<string, string>): Promise<string> {
  const draftId = randomUUID();
  await putFiles((path) => draftObjectKey(draftId, path), text, draft.files);
  const ttl = Math.floor(Date.now() / 1000) + DRAFT_DAYS * 86_400;
  await docClient().send(new PutCommand({ TableName: tableName(), Item: { ...skillDraftKey(draftId), ...draft, ttl } }));
  return draftId;
}

/** The draft's files by path, or null once any of them has expired. */
export async function draftTexts(draftId: string, files: SkillFile[]): Promise<Record<string, string> | null> {
  const texts = await Promise.all(files.map((f) => findText(draftObjectKey(draftId, f.path))));
  if (texts.includes(null)) return null;
  return Object.fromEntries(files.map((f, i) => [f.path, texts[i]!]));
}

/** Its files expire with the bucket's rule for drafts. */
export async function dropDraft(draftId: string): Promise<void> {
  await docClient().send(new DeleteCommand({ TableName: tableName(), Key: skillDraftKey(draftId) }));
}
