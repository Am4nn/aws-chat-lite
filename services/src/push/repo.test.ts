import { afterEach, describe, expect, it, vi } from "vitest";
import { DeleteCommand, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../lib/db.js";
import { subscriptionId } from "./endpoints.js";
import { pushRepo } from "./repo.js";

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1" });

afterEach(() => vi.restoreAllMocks());

const keys = { p256dh: "p", auth: "a" };
const stored = (n: number) => ({
  pk: "USER#u1", sk: `PUSH#s${n}`, id: `s${n}`, userId: "u1", endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys,
  createdAt: `2026-11-11T10:00:${String(n).padStart(2, "0")}.000Z`,
});

/** A table holding `items` under every user, recording writes. */
function fakeTable(items: object[]) {
  return vi.spyOn(docClient(), "send").mockImplementation((async (c: unknown) => (c instanceof QueryCommand ? { Items: items } : {})) as never);
}

describe("pushRepo", () => {
  it("saves a device under its endpoint's id", async () => {
    const send = fakeTable([]);
    const endpoint = "https://fcm.googleapis.com/fcm/send/abc";
    expect(await pushRepo().save("u1", { endpoint, keys })).toEqual({ id: subscriptionId(endpoint) });
    const put = send.mock.calls.map(([c]) => c).find((c) => c instanceof PutCommand) as PutCommand;
    expect(put.input.Item).toMatchObject({ pk: "USER#u1", sk: `PUSH#${subscriptionId(endpoint)}`, userId: "u1", endpoint, keys });
  });

  it("takes a browser over from the user who had it, so their pushes stop reaching it", async () => {
    const endpoint = "https://fcm.googleapis.com/fcm/send/shared";
    const id = subscriptionId(endpoint);
    const send = vi.spyOn(docClient(), "send").mockImplementation((async (c: unknown) => {
      if (c instanceof QueryCommand) return { Items: [] };
      if (c instanceof PutCommand && c.input.Item?.pk === `PUSHENDPOINT#${id}`) return { Attributes: { userId: "u2" } };
      return {};
    }) as never);
    await pushRepo().save("u1", { endpoint, keys });
    const deleted = send.mock.calls.map(([c]) => c).filter((c) => c instanceof DeleteCommand) as DeleteCommand[];
    expect(deleted.map((d) => d.input.Key)).toEqual([{ pk: "USER#u2", sk: `PUSH#${id}` }, { pk: `PUSHENDPOINT#${id}`, sk: "OWNER" }]);
    // The owner record now names u1, so only a record still naming u2 would go.
    expect(deleted[1]!.input.ExpressionAttributeValues).toEqual({ ":u": "u2" });
  });

  it("keeps a user's 10 newest devices", async () => {
    const send = fakeTable([3, 1, 11, 2, 4, 5, 6, 7, 8, 9, 10, 12].map(stored));
    await pushRepo().save("u1", { endpoint: "https://fcm.googleapis.com/fcm/send/12", keys });
    const deleted = send.mock.calls.map(([c]) => c).filter((c) => c instanceof DeleteCommand) as DeleteCommand[];
    expect(deleted.map((d) => d.input.Key).filter((k) => k?.pk === "USER#u1")).toEqual([{ pk: "USER#u1", sk: "PUSH#s1" }, { pk: "USER#u1", sk: "PUSH#s2" }]);
  });

  it("counts a device's failed sends in a row, only while it is the device that was read, and forgets it at the fifth", async () => {
    const send = fakeTable([]);
    const { pk, sk, ...sub } = stored(1);
    await pushRepo().failed({ ...sub, failures: 3 });
    const [put] = send.mock.calls.map(([c]) => c) as PutCommand[];
    expect(put.input.Item).toEqual({ pk, sk, ...sub, failures: 4 });
    expect(put.input.ConditionExpression).toBe("createdAt = :read");
    expect(put.input.ExpressionAttributeValues).toEqual({ ":read": sub.createdAt });
    send.mockClear();
    await pushRepo().failed({ ...sub, failures: 4 });
    expect(send.mock.calls.map(([c]) => c)).toEqual([expect.any(DeleteCommand), expect.any(DeleteCommand)]);
    expect((send.mock.calls[0][0] as DeleteCommand).input).toMatchObject({
      Key: { pk, sk }, ConditionExpression: "createdAt = :read", ExpressionAttributeValues: { ":read": sub.createdAt },
    });
    expect((send.mock.calls[1][0] as DeleteCommand).input).toMatchObject({ Key: { pk: "PUSHENDPOINT#s1", sk: "OWNER" } });
  });

  it("forgets whose browser a removed device was, unless someone else has taken it over since", async () => {
    const send = fakeTable([]);
    await pushRepo().remove("u1", "s1");
    const deletes = send.mock.calls.map(([c]) => (c as DeleteCommand).input);
    expect(deletes).toEqual([
      expect.objectContaining({ Key: { pk: "USER#u1", sk: "PUSH#s1" } }),
      expect.objectContaining({ Key: { pk: "PUSHENDPOINT#s1", sk: "OWNER" }, ConditionExpression: "userId = :u", ExpressionAttributeValues: { ":u": "u1" } }),
    ]);
    send.mockImplementation((async (c: DeleteCommand) => {
      if (c.input.Key?.sk === "OWNER") throw Object.assign(new Error("taken"), { name: "ConditionalCheckFailedException" });
      return {};
    }) as never);
    await expect(pushRepo().remove("u1", "s1")).resolves.toBeUndefined();
  });

  it("keeps a device saved again since it was read, even at the fifth failure", async () => {
    const send = fakeTable([]);
    send.mockRejectedValue(Object.assign(new Error("changed"), { name: "ConditionalCheckFailedException" }));
    const { pk, sk, ...sub } = stored(1);
    await expect(pushRepo().failed({ ...sub, failures: 4 })).resolves.toBeUndefined();
  });

  it("a send that works clears the count, and a device saved again or removed meanwhile is left alone", async () => {
    const send = fakeTable([]);
    const { pk, sk, ...sub } = stored(1);
    await pushRepo().delivered(sub);
    expect(send).not.toHaveBeenCalled();
    await pushRepo().delivered({ ...sub, failures: 2 });
    expect((send.mock.calls[0][0] as PutCommand).input).toMatchObject({ Item: { pk, sk, ...sub }, ConditionExpression: "createdAt = :read" });
    send.mockRejectedValue(Object.assign(new Error("changed"), { name: "ConditionalCheckFailedException" }));
    await expect(pushRepo().failed({ ...sub, failures: 1 })).resolves.toBeUndefined();
  });

  it("lists subscriptions without their table keys", async () => {
    fakeTable([stored(1)]);
    const { pk, sk, ...sub } = stored(1);
    expect(await pushRepo().forUsers(["u1"])).toEqual([sub]);
  });
});
