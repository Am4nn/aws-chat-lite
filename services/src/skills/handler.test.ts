import { afterEach, describe, expect, it, vi } from "vitest";
import { Forbidden, NotFound } from "../lib/errors.js";
import { handler } from "./handler.js";

const skill = { name: "pr-review", skillId: "s1", source: "room", pinned: 2, latest: 3, description: "d", requires: [], agents: [] };
const file = { path: "SKILL.md", size: 1, type: "text/markdown", sha256: "x" };
const fakes = vi.hoisted(() => ({
  requireMember: vi.fn(async () => "member"),
  skills: {} as Record<string, ReturnType<typeof vi.fn>>,
  drafts: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock("../rooms/membership.js", () => ({ requireMember: fakes.requireMember }));
vi.mock("./repo.js", () => ({ skillsRepo: () => fakes.skills }));
vi.mock("./drafts.js", () => ({ draftsRepo: () => fakes.drafts }));

function reset() {
  Object.assign(fakes.skills, {
    listRoom: vi.fn(async () => [skill]),
    get: vi.fn(async (_r: string, name: string) => (name === "pr-review" ? skill : null)),
    version: vi.fn(async (_s: string, v: number) => (v <= 3 ? { skillId: "s1", version: v, files: [{ ...file, size: v }] } : null)),
    versions: vi.fn(async () => [1, 2, 3].map((v) => ({ version: v, createdBy: "ann", createdAt: "t", files: [file] }))),
    readFile: vi.fn(async (_s: string, _v: number, path: string) => (path === "SKILL.md" ? "text" : null)),
    createRoomSkill: vi.fn(async () => skill),
    saveVersion: vi.fn(async () => ({ skillId: "s1", version: 4 })),
    setAgents: vi.fn(async () => {}),
    rollback: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
  });
  Object.assign(fakes.drafts, {
    presignUpload: vi.fn(async () => ({ url: "http://s3", fields: {}, uploadId: "u" })),
    fromUpload: vi.fn(async () => ({ draftId: "d1", files: [file], name: "pr-review", description: "d" })),
    readFile: vi.fn(async () => "draft text"),
    approve: vi.fn(async () => skill),
    discard: vi.fn(async () => {}),
  });
}
reset();
afterEach(reset);

const ev = (routeKey: string, o: { body?: unknown; query?: Record<string, string>; params?: Record<string, string> } = {}) => ({
  routeKey,
  body: o.body === undefined ? undefined : JSON.stringify(o.body),
  pathParameters: { roomId: "r", ...o.params },
  queryStringParameters: o.query,
  requestContext: { authorizer: { jwt: { claims: { sub: "u1", "cognito:username": "ann" } } } },
}) as never;
const call = async (...a: Parameters<typeof ev>) => {
  const res = await handler(ev(...a));
  return { status: res.statusCode, body: res.body && JSON.parse(res.body) };
};
const ann = { userId: "u1", username: "ann" };
const named = { name: "pr-review" };

describe("skills API", () => {
  it("lists the room's skills to any member, and no one else", async () => {
    expect(await call("GET /rooms/{roomId}/skills")).toEqual({ status: 200, body: { skills: [skill] } });
    expect(fakes.requireMember).toHaveBeenCalledWith("r", "u1");
    fakes.requireMember.mockRejectedValueOnce(new NotFound("Room not found."));
    expect(await call("GET /rooms/{roomId}/skills")).toEqual({ status: 404, body: { error: "Room not found." } });
  });

  it("shows a skill with its versions and the files of the pinned version, or of the one asked for", async () => {
    const pinned = await call("GET /rooms/{roomId}/skills/{name}", { params: named });
    expect(pinned).toEqual({
      status: 200,
      body: { skill, versions: [1, 2, 3].map((v) => ({ version: v, createdBy: "ann", createdAt: "t" })), files: [{ ...file, size: 2 }] },
    });
    expect((await call("GET /rooms/{roomId}/skills/{name}", { params: named, query: { version: "3" } })).body.files).toEqual([{ ...file, size: 3 }]);
    expect(await call("GET /rooms/{roomId}/skills/{name}", { params: named, query: { version: "9" } })).toEqual({ status: 404, body: { error: "No such version." } });
    expect(await call("GET /rooms/{roomId}/skills/{name}", { params: named, query: { version: "x" } })).toMatchObject({ status: 400 });
    expect(await call("GET /rooms/{roomId}/skills/{name}", { params: { name: "nope" } })).toEqual({ status: 404, body: { error: "No such skill." } });
  });

  it("reads one file's text, from the pinned version unless asked", async () => {
    expect(await call("GET /rooms/{roomId}/skills/{name}/file", { params: named, query: { path: "SKILL.md" } })).toEqual({ status: 200, body: { text: "text" } });
    expect(fakes.skills.readFile).toHaveBeenCalledWith("s1", 2, "SKILL.md");
    expect(await call("GET /rooms/{roomId}/skills/{name}/file", { params: named, query: { path: "x.md", version: "1" } }))
      .toEqual({ status: 404, body: { error: "No such file." } });
  });

  it("creates, saves, grants, rolls back and deletes through the repo, which checks the caller's role", async () => {
    const files = { "SKILL.md": "s" };
    expect(await call("POST /rooms/{roomId}/skills", { body: { files } })).toEqual({ status: 201, body: { skill } });
    expect(fakes.skills.createRoomSkill).toHaveBeenCalledWith(ann, "r", files);
    expect(await call("PUT /rooms/{roomId}/skills/{name}", { params: named, body: { files, base: 3 } }))
      .toEqual({ status: 200, body: { version: { skillId: "s1", version: 4 } } });
    expect(fakes.skills.saveVersion).toHaveBeenCalledWith(ann, "r", "pr-review", files, {}, 3);
    expect(await call("PUT /rooms/{roomId}/skills/{name}/agents", { params: named, body: { agentIds: ["a1"] } })).toEqual({ status: 204, body: undefined });
    expect(fakes.skills.setAgents).toHaveBeenCalledWith(ann, "r", "pr-review", ["a1"]);
    expect(await call("POST /rooms/{roomId}/skills/{name}/rollback", { params: named, body: { version: 1 } })).toMatchObject({ status: 204 });
    expect(fakes.skills.rollback).toHaveBeenCalledWith(ann, "r", "pr-review", 1);
    expect(await call("DELETE /rooms/{roomId}/skills/{name}", { params: named })).toMatchObject({ status: 204 });
    fakes.skills.remove!.mockRejectedValueOnce(new Forbidden("Only the room's owner and admins can change its skills."));
    expect(await call("DELETE /rooms/{roomId}/skills/{name}", { params: named })).toMatchObject({ status: 403 });
  });

  it.each([
    ["POST /rooms/{roomId}/skills", { files: ["SKILL.md"] }, "files maps each path to its text."],
    ["PUT /rooms/{roomId}/skills/{name}", { files: { "SKILL.md": 3 }, base: 1 }, "files maps each path to its text."],
    ["PUT /rooms/{roomId}/skills/{name}", { files: { "SKILL.md": "s" } }, "A version is a whole number from 1."],
    ["PUT /rooms/{roomId}/skills/{name}/agents", { agentIds: "a1" }, "agentIds is a list of agent ids."],
    ["POST /rooms/{roomId}/skills/{name}/rollback", { version: 0 }, "A version is a whole number from 1."],
    ["POST /rooms/{roomId}/skills/drafts/{draftId}/approve", { asName: "Bad Name" }, "A skill's name uses a-z, 0-9 and dashes, up to 64 characters."],
  ])("refuses a malformed body for %s", async (route, body, error) => {
    expect(await call(route, { params: { ...named, draftId: "d1" }, body })).toEqual({ status: 400, body: { error } });
  });

  it("signs a zip upload, turns it into a draft, and lets an owner read, approve or discard it", async () => {
    expect(await call("POST /rooms/{roomId}/skills/uploads")).toEqual({ status: 200, body: { url: "http://s3", fields: {}, uploadId: "u" } });
    expect(await call("POST /rooms/{roomId}/skills/uploads/{uploadId}", { params: { uploadId: "u" } })).toMatchObject({ status: 200, body: { draftId: "d1" } });
    expect(fakes.drafts.fromUpload).toHaveBeenCalledWith(ann, "r", "u");
    const draft = { params: { draftId: "d1" } };
    expect(await call("GET /rooms/{roomId}/skills/drafts/{draftId}/file", { ...draft, query: { path: "SKILL.md" } })).toEqual({ status: 200, body: { text: "draft text" } });
    expect(await call("POST /rooms/{roomId}/skills/drafts/{draftId}/approve", { ...draft, body: { asName: "ours" } })).toEqual({ status: 201, body: { skill } });
    expect(fakes.drafts.approve).toHaveBeenCalledWith(ann, "r", "d1", "ours");
    expect(await call("DELETE /rooms/{roomId}/skills/drafts/{draftId}", draft)).toMatchObject({ status: 204 });
  });

  it("answers 404 for a route it doesn't serve and 400 for a body that isn't JSON", async () => {
    expect(await call("GET /nope")).toEqual({ status: 404, body: { error: "No such route." } });
    const res = await handler({ ...(ev("POST /rooms/{roomId}/skills") as object), body: "{" } as never);
    expect(res.statusCode).toBe(400);
  });
});
