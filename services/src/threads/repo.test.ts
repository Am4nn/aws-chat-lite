import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../lib/db.js";
import { threadsRepo } from "./repo.js";

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1" });

afterEach(() => vi.restoreAllMocks());

describe("threadsRepo.participants", () => {
  it("is every person who wrote in the thread, once each, read from its messages' authors alone", async () => {
    const authors = [["schedule", "schedule"], ["u-aman", "aman"], ["agent", "agent"], ["u-bea", "bea"], ["u-aman", "aman"], ["agent", "scout"]];
    const send = vi.spyOn(docClient(), "send").mockResolvedValue({ Items: authors.map(([authorId, authorName]) => ({ authorId, authorName })) } as never);
    expect(await threadsRepo().participants("T")).toEqual([{ userId: "u-aman", username: "aman" }, { userId: "u-bea", username: "bea" }]);
    const { input } = send.mock.calls[0][0] as QueryCommand;
    expect(input).toMatchObject({
      KeyConditionExpression: "pk = :p AND begins_with(sk, :m)", ExpressionAttributeValues: { ":p": "CHAT#T", ":m": "MSG#" },
      ProjectionExpression: "authorId, authorName",
    });
  });
});
