import { afterEach, describe, expect, it, vi } from "vitest";
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../lib/db.js";
import { threadsRepo } from "./repo.js";

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1" });

afterEach(() => vi.restoreAllMocks());

const threadItem = (item: object | undefined) => vi.spyOn(docClient(), "send").mockResolvedValue({ Item: item } as never);

describe("threadsRepo.participants", () => {
  it("is the people the thread item records, read from that one item alone", async () => {
    const send = threadItem({ participants: new Set(["u-aman", "u-bea"]), createdBy: "u-aman" });
    expect(await threadsRepo().participants("R", 7)).toEqual(["u-aman", "u-bea"]);
    expect(send).toHaveBeenCalledTimes(1);
    expect((send.mock.calls[0][0] as GetCommand).input).toMatchObject({ Key: { pk: "ROOM#R", sk: expect.stringMatching(/^THREAD#/) }, ConsistentRead: true });
  });

  it("is the starter alone for a thread from before the set was kept, and nobody for a schedule's or a missing thread", async () => {
    threadItem({ createdBy: "u-aman" });
    expect(await threadsRepo().participants("R", 7)).toEqual(["u-aman"]);
    threadItem({ createdBy: "schedule" });
    expect(await threadsRepo().participants("R", 7)).toEqual([]);
    threadItem(undefined);
    expect(await threadsRepo().participants("R", 7)).toEqual([]);
  });
});
