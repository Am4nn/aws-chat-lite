import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { describe, expect, it } from "vitest";
import { docClient, tableName } from "../lib/db.js";
import { skillDraftKey } from "../lib/keys.js";
import { agentDraftTexts, dropAgentDraft, saveAgentDraft } from "./agent-drafts.js";

const files = { "SKILL.md": "---\nname: notes\ndescription: Notes.\n---\nWrite notes.", "docs/style.md": "Short lines." };
const manifest = Object.entries(files).map(([path, text]) => ({ path, size: text.length, type: "text/markdown", sha256: "x" }));
const stored = async (draftId: string) =>
  (await docClient().send(new GetCommand({ TableName: tableName(), Key: skillDraftKey(draftId), ConsistentRead: true }))).Item;

// Runs against DynamoDB and S3 on Floci: npm run floci:up && npm run deploy:local, then npm -w services run test:int
describe("agent skill drafts on Floci", () => {
  it("keeps an agent's draft apart from the room's skills, marked private, until it is dropped", async () => {
    const draftId = await saveAgentDraft({ roomId: "r-drafts", name: "notes", description: "Notes.", by: "@scout", private: true }, files, manifest);
    expect(await stored(draftId)).toMatchObject({ roomId: "r-drafts", name: "notes", source: "agent", private: true, by: "@scout", files: manifest });
    expect(await agentDraftTexts(draftId, manifest)).toEqual(files);

    await dropAgentDraft(draftId);
    expect(await stored(draftId)).toBeUndefined();
  });

  it("finds nothing once a draft's files are gone", async () => {
    expect(await agentDraftTexts("no-such-draft", manifest)).toBeNull();
  });
});
