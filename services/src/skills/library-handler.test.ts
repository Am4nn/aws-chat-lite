import { beforeEach, describe, expect, it, vi } from "vitest";
import { Conflict } from "../lib/errors.js";
import { handler } from "./library-handler.js";

const skill = { skillId: "g1", name: "pr-review", latest: 2, versions: [{ version: 1 }, { version: 2 }] };
const library = {
  list: vi.fn(async () => [skill]),
  files: vi.fn(async (..._a: unknown[]) => ({ skill, version: 2, files: [{ path: "SKILL.md" }] })),
  file: vi.fn(async (..._a: unknown[]) => "text"),
  deprecate: vi.fn(async (..._a: unknown[]) => {}),
};
const installs = {
  install: vi.fn(async (..._a: unknown[]) => ({ name: "pr-review" })),
  update: vi.fn(async (..._a: unknown[]) => {}),
  diff: vi.fn(async (..._a: unknown[]) => [{ path: "SKILL.md", change: "changed" }]),
};
const publish = {
  request: vi.fn(async (..._a: unknown[]) => "q1"),
  list: vi.fn(async () => [{ requestId: "q1" }]),
  file: vi.fn(async (..._a: unknown[]) => "text"),
  diff: vi.fn(async (..._a: unknown[]) => []),
  approve: vi.fn(async (..._a: unknown[]): Promise<unknown> => skill),
  reject: vi.fn(async (..._a: unknown[]) => {}),
};
const importFromGitHub = vi.fn(async (..._a: unknown[]) => ({ draftId: "d1", name: "pdf", description: "PDFs.", files: [] }));
vi.mock("./library.js", () => ({ libraryRepo: () => library }));
vi.mock("./installs.js", () => ({ installsRepo: () => installs }));
vi.mock("./publish.js", () => ({ publishRepo: () => publish }));
vi.mock("./drafts.js", () => ({ draftsRepo: () => ({ fromGitHub: (...a: unknown[]) => importFromGitHub(...a) }) }));

beforeEach(() => vi.clearAllMocks());

const ann = { userId: "u1", username: "ann" };
const ev = (routeKey: string, o: { body?: unknown; params?: Record<string, string>; query?: Record<string, string>; admin?: boolean } = {}) => ({
  routeKey,
  body: o.body === undefined ? undefined : JSON.stringify(o.body),
  pathParameters: o.params ?? {},
  queryStringParameters: o.query,
  requestContext: { authorizer: { jwt: { claims: { sub: "u1", "cognito:username": "ann", ...(o.admin && { "cognito:groups": "[admins]" }) } } } },
}) as any;

async function call(...args: Parameters<typeof ev>) {
  const res = await handler(ev(...args));
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body as string) : undefined };
}

describe("skills library routes", () => {
  it("anyone signed in browses the library: a list, a skill with its versions and files, and a file", async () => {
    expect(await call("GET /skills/library")).toEqual({ status: 200, body: { skills: [skill] } });
    const one = await call("GET /skills/library/{name}", { params: { name: "pr-review" }, query: { version: "2" } });
    expect(one.body).toEqual({ skill: { skillId: "g1", name: "pr-review", latest: 2 }, versions: skill.versions, files: [{ path: "SKILL.md" }] });
    expect(library.files).toHaveBeenCalledWith("pr-review", "2");
    const file = await call("GET /skills/library/{name}/file", { params: { name: "pr-review" }, query: { path: "SKILL.md" } });
    expect(file.body).toEqual({ text: "text" });
    expect(library.file).toHaveBeenCalledWith("pr-review", undefined, "SKILL.md");
  });

  it("a room installs (201), updates (204), diffs and asks to publish (201)", async () => {
    const room = { roomId: "r", name: "pr-review" };
    const body = { name: "pr-review", version: 2, asName: "review", agentIds: ["a1"] };
    expect(await call("POST /rooms/{roomId}/skills/install", { params: room, body })).toEqual({ status: 201, body: { skill: { name: "pr-review" } } });
    expect(installs.install).toHaveBeenCalledWith(ann, "r", body);
    expect((await call("POST /rooms/{roomId}/skills/{name}/update", { params: room, body: { version: 2 } })).status).toBe(204);
    expect(installs.update).toHaveBeenCalledWith(ann, "r", "pr-review", 2);
    const diff = await call("GET /rooms/{roomId}/skills/{name}/diff", { params: room, query: { from: "1", to: "2" } });
    expect(diff.body).toEqual({ files: [{ path: "SKILL.md", change: "changed" }] });
    expect(installs.diff).toHaveBeenCalledWith(ann, "r", "pr-review", "1", "2");
    expect(await call("POST /rooms/{roomId}/skills/{name}/publish", { params: room, body: {} })).toEqual({ status: 201, body: { requestId: "q1" } });
  });

  it("imports a GitHub folder into a draft: 201", async () => {
    const res = await call("POST /rooms/{roomId}/skills/imports", { params: { roomId: "r" }, body: { url: "https://github.com/a/b/tree/main/x" } });
    expect(res).toEqual({ status: 201, body: { draftId: "d1", name: "pdf", description: "PDFs.", files: [] } });
    expect(importFromGitHub).toHaveBeenCalledWith(ann, "r", "https://github.com/a/b/tree/main/x");
  });

  it("the admin routes are for app admins only", async () => {
    const admin = [
      ["GET /skills/requests", {}], ["GET /skills/requests/{requestId}/diff", { params: { requestId: "q1" } }],
      ["GET /skills/requests/{requestId}/file", { params: { requestId: "q1" }, query: { path: "SKILL.md" } }],
      ["POST /skills/requests/{requestId}/approve", { params: { requestId: "q1" }, body: {} }],
      ["POST /skills/requests/{requestId}/reject", { params: { requestId: "q1" }, body: { reason: "No." } }],
      ["POST /skills/library/{name}/deprecate", { params: { name: "pr-review" } }],
    ] as const;
    for (const [route, o] of admin) expect((await call(route, o)).status, route).toBe(403);
    expect([...Object.values(publish), library.deprecate].filter((f) => f.mock.calls.length)).toEqual([]);
  });

  it("admins work the queue and the catalog", async () => {
    expect(await call("GET /skills/requests", { admin: true })).toEqual({ status: 200, body: { requests: [{ requestId: "q1" }] } });
    expect((await call("GET /skills/requests/{requestId}/diff", { admin: true, params: { requestId: "q1" } })).body).toEqual({ files: [] });
    expect((await call("GET /skills/requests/{requestId}/file", { admin: true, params: { requestId: "q1" }, query: { path: "SKILL.md" } })).body).toEqual({ text: "text" });
    expect(publish.file).toHaveBeenCalledWith("q1", "SKILL.md");
    const approved = await call("POST /skills/requests/{requestId}/approve", { admin: true, params: { requestId: "q1" }, body: { asName: "pr-check" } });
    expect(approved).toEqual({ status: 200, body: { skill } });
    expect(publish.approve).toHaveBeenCalledWith(ann, "q1", "pr-check");
    expect((await call("POST /skills/requests/{requestId}/reject", { admin: true, params: { requestId: "q1" }, body: { reason: "No." } })).status).toBe(204);
    expect(publish.reject).toHaveBeenCalledWith(ann, "q1", "No.");
    expect((await call("POST /skills/library/{name}/deprecate", { admin: true, params: { name: "pr-review" } })).status).toBe(204);
  });

  it("plain-sentence errors keep their status; a file route needs its path; bad JSON is a 400", async () => {
    publish.approve.mockRejectedValueOnce(new Conflict("That request was already decided."));
    expect(await call("POST /skills/requests/{requestId}/approve", { admin: true, params: { requestId: "q1" }, body: {} }))
      .toEqual({ status: 409, body: { error: "That request was already decided." } });
    expect((await call("GET /skills/library/{name}/file", { params: { name: "pr-review" } })).status).toBe(400);
    const res = await handler({ ...ev("POST /rooms/{roomId}/skills/install", { params: { roomId: "r" } }), body: "{" });
    expect(res.statusCode).toBe(400);
  });
});
