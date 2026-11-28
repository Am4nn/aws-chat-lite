import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { roomsRepo } from "../rooms/repo.js";
import { putBytes } from "../workspace/storage.js";
import { draftsRepo } from "./drafts.js";
import { skillsRepo } from "./repo.js";
import { zipKey } from "./storage.js";
import { zip } from "./testing/zip.js";

// Runs against DynamoDB and S3 on Floci: npm run floci:up && npm run deploy:local, then npm -w services run test:int.
const user = (name: string) => ({ userId: randomUUID(), username: name });
const SKILL = "---\nname: notes\ndescription: Meeting notes to tasks\n---\nList each task with its owner.";

async function uploaded(roomId: string, uploader: { userId: string }) {
  const uploadId = randomUUID();
  const bytes = zip([{ name: "notes/SKILL.md", data: SKILL, deflate: true }, { name: "notes/template.md", data: "- [ ] task (owner)" }]);
  await putBytes(zipKey(roomId, uploader.userId, uploadId), bytes, "application/zip");
  return uploadId;
}

describe("zipped skill drafts on Floci", () => {
  it("unpacks an upload into a draft an owner reviews, then approves as a room skill", async () => {
    const owner = user("owner");
    const { roomId } = await roomsRepo().createRoom(owner, "Drafts");
    const drafts = draftsRepo();
    const draft = await drafts.fromUpload(owner, roomId, await uploaded(roomId, owner));
    expect(draft).toMatchObject({ name: "notes", description: "Meeting notes to tasks" });
    expect(draft.files.map((f) => f.path)).toEqual(["SKILL.md", "template.md"]);
    expect(await drafts.readFile(owner, roomId, draft.draftId, "template.md")).toBe("- [ ] task (owner)");

    const skill = await drafts.approve(owner, roomId, draft.draftId);
    expect(skill).toMatchObject({ name: "notes", pinned: 1 });
    expect(await skillsRepo().readFile(skill.skillId, 1, "template.md")).toBe("- [ ] task (owner)");
    expect(await skillsRepo().version(skill.skillId, 1)).toMatchObject({ createdBy: "owner", approvedBy: "owner" });
    await expect(drafts.approve(owner, roomId, draft.draftId)).rejects.toThrow("That draft is gone; upload the skill again.");
  });

  it("asks for another name when the room already has the draft's, and refuses someone else's upload", async () => {
    const owner = user("owner");
    const rooms = roomsRepo();
    const { roomId } = await rooms.createRoom(owner, "Drafts");
    const admin = user("ada");
    await rooms.acceptInvite((await rooms.rotateInvite(roomId, owner.userId)).code, admin);
    await rooms.setRole(roomId, owner.userId, admin.userId, "admin");
    const drafts = draftsRepo();
    await expect(drafts.fromUpload(admin, roomId, await uploaded(roomId, owner))).rejects.toThrow("That upload isn't there; try again.");

    await drafts.approve(owner, roomId, (await drafts.fromUpload(owner, roomId, await uploaded(roomId, owner))).draftId);
    const again = await drafts.fromUpload(owner, roomId, await uploaded(roomId, owner));
    await expect(drafts.approve(owner, roomId, again.draftId)).rejects.toThrow("notes is already a skill in this room.");
    expect(await drafts.approve(owner, roomId, again.draftId, "notes-2")).toMatchObject({ name: "notes-2" });
  });
});
