import { afterEach, describe, expect, it, vi } from "vitest";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../lib/db.js";
import { NotFound } from "../lib/errors.js";
import { schedulesRepo } from "./repo.js";

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1" });

vi.mock("../rooms/membership.js", () => ({ requireMember: async () => "admin" }));
vi.mock("../live/broadcast.js", () => ({ roomChanged: async () => {} }));

afterEach(() => vi.restoreAllMocks());

const user = { userId: "u1", username: "aman" };
const input = { agentId: "agent", title: "Digest", prompt: "Digest the issues.", cadence: { kind: "daily", time: "09:00" }, chatId: "C1" };
const refusedAt = (index: number) => Object.assign(new Error("cancelled"), {
  name: "TransactionCanceledException", CancellationReasons: Array.from({ length: 3 }, (_, i) => ({ Code: i === index ? "ConditionalCheckFailed" : "None" })),
});

/** The chat's condition check in the transaction that `act` sends, which the table refuses as `refuse` says. */
async function chatCheck(act: () => Promise<unknown>, refuse?: Error) {
  const send = vi.spyOn(docClient(), "send").mockImplementation((async (c: unknown) => {
    if (c instanceof TransactWriteCommand && refuse) throw refuse;
    return { Item: { pk: "ROOM#R", sk: "SCHED#s1", scheduleId: "s1", createdBy: "u1" } };
  }) as never);
  const result = await act().then(() => null, (e: unknown) => e);
  const transaction = send.mock.calls.map(([c]) => c).find((c) => c instanceof TransactWriteCommand) as TransactWriteCommand;
  return { check: transaction.input.TransactItems!.find((i) => i.ConditionCheck)!.ConditionCheck!, result };
}

describe("schedulesRepo", () => {
  it("posts only into a people chat of the room that isn't archived, on create and on a move", async () => {
    for (const act of [() => schedulesRepo().create(user, "R", input), () => schedulesRepo().update(user, "R", "s1", { chatId: "C2" })]) {
      const { check } = await chatCheck(act);
      expect(check.ConditionExpression).toBe("roomId = :r AND attribute_not_exists(#kind) AND attribute_not_exists(archived)");
      vi.restoreAllMocks();
    }
  });

  it("says the chat is gone or archived when the check fails", async () => {
    const { result } = await chatCheck(() => schedulesRepo().create(user, "R", input), refusedAt(1));
    expect(result).toEqual(new NotFound("Chat not found or archived."));
  });
});
