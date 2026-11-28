import { describe, expect, it, vi } from "vitest";
import { findText, presignZipUpload, versionObjectKey } from "./storage.js";

const answer = vi.hoisted(() => ({ next: undefined as unknown }));
vi.mock("../lib/s3.js", async (real) => ({
  ...await real<typeof import("../lib/s3.js")>(),
  objects: () => ({
    send: async () => {
      if (answer.next instanceof Error) throw answer.next;
      return { Body: { transformToByteArray: async () => new TextEncoder().encode(String(answer.next)) } };
    },
  }),
}));

Object.assign(process.env, {
  AWS_ACCESS_KEY_ID: "test", AWS_SECRET_ACCESS_KEY: "test", AWS_REGION: "us-east-1", FILES_BUCKET: "cl-test-files",
});

describe("skill storage", () => {
  it("keeps each version under a prefix of its own", () => {
    expect(versionObjectKey("s1", 3, "docs/a.md")).toBe("skills/s1/v3/docs/a.md");
  });

  it("signs a zip upload into staging under the room and uploader, which S3 holds to 5 MB", async () => {
    const form = await presignZipUpload("r", "u", "up1");
    expect(form).toMatchObject({ uploadId: "up1", fields: { key: "staging/skills/r/u/up1.zip" } });
    const { conditions } = JSON.parse(Buffer.from(form.fields.Policy!, "base64").toString("utf8"));
    expect(conditions).toContainEqual(["content-length-range", 1, 5_000_000]);
  });

  it("reads a file's text, and null for a file that isn't there, whichever way S3 says so", async () => {
    answer.next = "héllo";
    expect(await findText("skills/s1/v1/SKILL.md")).toBe("héllo");
    answer.next = Object.assign(new Error("denied"), { $metadata: { httpStatusCode: 403 } });
    expect(await findText("skills/s1/v1/x")).toBeNull();
    answer.next = Object.assign(new Error("gone"), { name: "NoSuchKey", $metadata: { httpStatusCode: 404 } });
    expect(await findText("skills/s1/v1/x")).toBeNull();
    answer.next = Object.assign(new Error("throttled"), { $metadata: { httpStatusCode: 503 } });
    await expect(findText("skills/s1/v1/x")).rejects.toThrow("throttled");
  });
});
