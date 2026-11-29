import { afterEach, describe, expect, it, vi } from "vitest";
import { GetCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../lib/db.js";
import { Conflict, Forbidden, Gone } from "../lib/errors.js";
import { approvalsRepo } from "./repo.js";

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1" });

afterEach(() => vi.restoreAllMocks());

const failed = Object.assign(new Error("failed"), { name: "ConditionalCheckFailedException" });
const stored = { runId: "run1", roomId: "r1", step: 3, status: "approved", by: "aman", callbackId: "cb1" };

/** Answers each command from `reply`; every call is recorded. */
const fakeTable = (reply: (c: unknown) => unknown) =>
  vi.spyOn(docClient(), "send").mockImplementation((async (c: unknown) => reply(c)) as never);
const updates = (send: ReturnType<typeof fakeTable>) =>
  send.mock.calls.map(([c]) => c).filter((c) => c instanceof UpdateCommand) as UpdateCommand[];
const isMember = (c: unknown) => c instanceof GetCommand && String(c.input.Key?.sk).startsWith("MEMBER#");

describe("decide", () => {
  const bea = { userId: "u2", username: "bea" };

  it("records the decision only while the approval is pending and unexpired", async () => {
    const send = fakeTable((c) => {
      if (isMember(c)) return { Item: { role: "member" } };
      if (c instanceof GetCommand) return { Item: { ...stored, status: "pending" } };
      return { Attributes: { ...stored, status: "denied", by: "bea" } };
    });
    expect(await approvalsRepo().decide(bea, "run1", 3, "deny")).toEqual({ status: "denied", by: "bea", callbackId: "cb1" });
    const [update] = updates(send);
    expect(update.input).toMatchObject({
      Key: { pk: "RUN#run1", sk: "APPROVAL#0003" },
      ConditionExpression: "#status = :pending AND expiresAt > :now",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":pending": "pending", ":decision": "denied", ":by": "bea" },
    });
  });

  it("stores who approved by id as well as name, so what the call makes can be theirs", async () => {
    const send = fakeTable((c) => {
      if (isMember(c)) return { Item: { role: "member" } };
      if (c instanceof GetCommand) return { Item: { ...stored, status: "pending" } };
      return { Attributes: { ...stored, by: "bea", byId: "u2" } };
    });
    await approvalsRepo().decide(bea, "run1", 3, "approve");
    const [update] = updates(send);
    expect(update.input.UpdateExpression).toBe("SET #status = :decision, #by = :by, byId = :byId");
    expect(update.input.ExpressionAttributeValues).toMatchObject({ ":decision": "approved", ":by": "bea", ":byId": "u2" });
  });

  it("lets only the room's owner and admins approve a call that needs one, while any member may deny it", async () => {
    let role = "member";
    fakeTable((c) => {
      if (isMember(c)) return { Item: { role } };
      if (c instanceof GetCommand) return { Item: { ...stored, status: "pending", managersOnly: true } };
      return { Attributes: stored };
    });
    await expect(approvalsRepo().decide(bea, "run1", 3, "approve")).rejects.toThrow(new Forbidden("Only the room's owner and admins can approve this."));
    await expect(approvalsRepo().decide(bea, "run1", 3, "deny")).resolves.toMatchObject({ status: "denied" });
    role = "admin";
    await expect(approvalsRepo().decide(bea, "run1", 3, "approve")).resolves.toMatchObject({ status: "approved" });
  });

  it("names the winner when someone decided first", async () => {
    fakeTable((c) => {
      if (isMember(c)) return { Item: { role: "member" } };
      if (c instanceof GetCommand) return { Item: stored };
      throw failed;
    });
    await expect(approvalsRepo().decide(bea, "run1", 3, "deny")).rejects.toThrow(new Conflict("Already approved by aman."));
  });

  it("refuses someone outside the approval's room", async () => {
    const send = fakeTable((c) => (isMember(c) ? {} : { Item: stored }));
    await expect(approvalsRepo().decide(bea, "run1", 3, "approve")).rejects.toBeInstanceOf(Forbidden);
    expect(updates(send)).toHaveLength(0);
  });

  it("refuses a decision from anyone without a member item, an agent's pseudo-user included", async () => {
    const send = fakeTable((c) => (isMember(c) ? {} : { Item: { ...stored, status: "pending" } }));
    await expect(approvalsRepo().decide({ userId: "agent", username: "scout" }, "run1", 3, "approve"))
      .rejects.toThrow("Only members of this room can approve.");
    expect(updates(send)).toHaveLength(0);
  });

  it("refuses a decision in an archived room", async () => {
    const send = fakeTable((c) => (isMember(c) ? { Item: { role: "admin", archived: true } } : { Item: { ...stored, status: "pending" } }));
    await expect(approvalsRepo().decide(bea, "run1", 3, "approve")).rejects.toEqual(new Gone("This room is archived."));
    expect(updates(send)).toHaveLength(0);
  });
});

describe("open", () => {
  const request = {
    runId: "run1", roomId: "r1", threadId: "t1", step: 3, call: { id: "c", name: "github_comment", input: {} },
    title: "Comment?", callbackId: "cb2", expiresAt: "2026-11-11T12:00:00.000Z",
  };

  it("puts a pending item once", async () => {
    const send = fakeTable(() => ({}));
    expect(await approvalsRepo().open(request)).toMatchObject({ status: "pending", callbackId: "cb2" });
    const put = send.mock.calls[0][0] as PutCommand;
    expect(put.input.ConditionExpression).toBe("attribute_not_exists(sk)");
  });

  it("hands a retried request the item it already put, never writing it again", async () => {
    const send = fakeTable((c) => {
      if (c instanceof PutCommand) throw failed;
      return { Item: { ...request, callbackId: "cb1", status: "pending" } };
    });
    expect(await approvalsRepo().open(request)).toMatchObject({ callbackId: "cb1", status: "pending" });
    expect(updates(send)).toEqual([]);
  });

  it("returns an item decided already as it is", async () => {
    fakeTable((c) => {
      if (c instanceof GetCommand) return { Item: stored };
      throw failed;
    });
    expect(await approvalsRepo().open(request)).toMatchObject({ status: "approved", by: "aman" });
  });
});

describe("cancel", () => {
  it("returns the callback whether or not the stop won, so the waiting run always wakes to read it", async () => {
    fakeTable(() => ({ Attributes: { ...stored, status: "cancelled" } }));
    expect(await approvalsRepo().cancel("run1", 3, "bea")).toBe("cb1");
    fakeTable((c) => {
      if (c instanceof GetCommand) return { Item: stored };
      throw failed;
    });
    expect(await approvalsRepo().cancel("run1", 3, "bea")).toBe("cb1");
  });
});
