import { randomUUID } from "node:crypto";
import { DeleteCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { docClient, tableName } from "../lib/db.js";
import { skillDraftKey } from "../lib/keys.js";
import type { SkillFile } from "./model.js";
import { draftObjectKey, findText, putFiles } from "./storage.js";

/** As long as the bucket keeps a draft's files. */
const DRAFT_DAYS = 30;

type Proposal = { roomId: string; name: string; description: string; by: string; private: boolean };

/**
 * A skill an agent drafted, waiting on its thread's approval card: stored apart from the room's skills, so nothing of
 * it reaches a prompt until an owner or admin approves. One drafted in a thread holding private content is marked so,
 * and its version will be too. A draft nobody decides on expires with its files.
 */
export async function saveAgentDraft(p: Proposal, text: Record<string, string>, files: SkillFile[]): Promise<string> {
  const draftId = randomUUID();
  await putFiles((path) => draftObjectKey(draftId, path), text, files);
  await docClient().send(new PutCommand({
    TableName: tableName(),
    Item: {
      ...skillDraftKey(draftId), roomId: p.roomId, name: p.name, description: p.description, files, by: p.by, source: "agent",
      ...(p.private && { private: true }), ttl: Math.floor(Date.now() / 1000) + DRAFT_DAYS * 86_400,
    },
  }));
  return draftId;
}

/** The draft's files by path, or null once any of them has expired. */
export async function agentDraftTexts(draftId: string, files: SkillFile[]): Promise<Record<string, string> | null> {
  const texts = await Promise.all(files.map((f) => findText(draftObjectKey(draftId, f.path))));
  if (texts.includes(null)) return null;
  return Object.fromEntries(files.map((f, i) => [f.path, texts[i]!]));
}

/** Its files expire with the bucket's rule for drafts. */
export async function dropAgentDraft(draftId: string): Promise<void> {
  await docClient().send(new DeleteCommand({ TableName: tableName(), Key: skillDraftKey(draftId) }));
}
