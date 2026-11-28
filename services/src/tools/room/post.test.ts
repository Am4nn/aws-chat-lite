import { beforeEach, describe, expect, it, vi } from "vitest";
import { Gone } from "../../lib/errors.js";
import type { RunEvent } from "../../threads/types.js";
import type { ToolEnv } from "../types.js";
import { postRefusal, postsMade, ROOM_POST } from "./post.js";

const fake = vi.hoisted(() => ({
  events: [] as unknown[],
  send: vi.fn(),
  broadcast: vi.fn(async () => {}),
  routeSend: vi.fn(),
  files: {} as Record<string, { path: string; size: number; contentType: string; objectKey: string }>,
  copy: vi.fn(async (_from: string, _to: string) => {}),
  deleted: vi.fn(async (_keys: string[]) => {}),
}));
vi.mock("../../rooms/repo.js", () => ({
  roomDirectory: async () => ({
    room: { roomId: "R", name: "Dev" },
    chats: [{ chatId: "C1", name: "general", lastSeq: 7, archived: false }, { chatId: "C2", name: "old", lastSeq: 1, archived: true }],
    threads: [{ threadId: "T12", number: 12, name: "pr-check" }],
    agents: [{ agentId: "agent", name: "agent" }, { agentId: "a-rev", name: "reviewer" }],
    members: [{ userId: "u1", username: "aman", role: "owner" }, { userId: "u2", username: "bea", role: "member" }],
  }),
}));
vi.mock("../../runs/repo.js", () => ({ runsRepo: () => ({ allEvents: async () => fake.events }) }));
vi.mock("../../chat/repo.js", () => ({ chatRepo: () => ({ send: fake.send }) }));
vi.mock("../../live/broadcast.js", () => ({ broadcastToRoom: fake.broadcast }));
vi.mock("../../workspace/repo.js", () => ({ workspaceRepo: () => ({ get: async (_room: string, path: string) => fake.files[path] }) }));
vi.mock("../../workspace/storage.js", () => ({ copyObject: fake.copy, deleteObjects: fake.deleted }));
vi.mock("../../threads/route.js", async (actual) => ({ ...await actual<object>(), routeSend: fake.routeSend }));

const env = {
  room: {
    roomId: "R", threadId: "T", threadNumber: 7, runId: "run7", agentId: "a-scout", agentName: "scout", tainted: false, postCap: 10,
  },
} as ToolEnv;

const started = (step: number, name: string, lane?: number) =>
  ({ type: "step.started", step, call: { id: `c${step}`, name, input: {} }, detail: "", seq: step, at: "", ...(lane && { lane }) }) as RunEvent;
const finished = (step: number, ok: boolean, lane?: number) =>
  ({ type: "step.finished", step, output: "", ms: 1, ok, seq: step, at: "", ...(lane && { lane }) }) as RunEvent;

const room = { agents: [{ name: "agent" }, { name: "reviewer" }], threads: [{ number: 12, name: "pr-check" }] };

beforeEach(() => {
  vi.clearAllMocks();
  fake.events = [];
  fake.files = {
    "images/cat.jpg": { path: "images/cat.jpg", size: 2048, contentType: "image/jpeg", objectKey: "workspaces/R/o1" },
    "art/logo.svg": { path: "art/logo.svg", size: 300, contentType: "image/svg+xml", objectKey: "workspaces/R/o2" },
    "big.png": { path: "big.png", size: 10_485_761, contentType: "image/png", objectKey: "workspaces/R/o3" },
  };
  fake.send.mockImplementation(async (user, input, admitted) => ({ ...input, ...admitted, seq: 8, authorId: user.userId, authorName: user.username }));
});

describe("postRefusal", () => {
  it("refuses a post that would reach an agent or a thread, or the whole room", () => {
    expect(postRefusal("hey @everyone", room)).toBe("Posts can't use @everyone.");
    expect(postRefusal("@reviewer can you look", room)).toBe("Posts can't mention agents (@reviewer). Hand work to an agent with delegate.");
    expect(postRefusal("see #12", room)).toBe("Posts can't tag threads (#12). Name the thread without the #.");
    expect(postRefusal("see #pr-check", room)).toBe("Posts can't tag threads (#pr-check). Name the thread without the #.");
  });

  it("lets people, chats and code through", () => {
    expect(postRefusal("@bea done, see #general and `@reviewer`", room)).toBeNull();
    expect(postRefusal("see #13", room)).toBeNull();
  });
});

describe("postsMade", () => {
  it("counts only posts that went out, in every lane", () => {
    expect(postsMade([
      started(1, "room_post"), finished(1, true), started(2, "room_post"), finished(2, false), started(3, "room_post", 1), finished(3, true, 1),
      started(4, "web_fetch"), finished(4, true),
    ])).toBe(2);
  });
});

describe("room_post", () => {
  it("is a room write of its own kind", () => {
    expect([ROOM_POST.spec.name, ROOM_POST.kind, ROOM_POST.write]).toEqual(["room_post", "room_post", true]);
  });

  it("requires a chat and text (empty beside images)", () => {
    expect(ROOM_POST.spec.inputSchema).toMatchObject({ required: ["chat", "text"] });
  });

  it("refuses an empty or overlong post, then one past the room's cap, before anyone is asked", async () => {
    expect(await ROOM_POST.check!({ chat: "general", text: "  " }, env)).toBe("A post needs text or an image.");
    expect(await ROOM_POST.check!({ chat: "general", images: [] }, env)).toBe("A post needs text or an image.");
    expect(await ROOM_POST.check!({ chat: "general", text: "x".repeat(4001) }, env)).toBe("text must be at most 4000 characters");
    fake.events = Array.from({ length: 10 }, (_, i) => [started(i + 1, "room_post"), finished(i + 1, true)]).flat();
    expect(await ROOM_POST.check!({ chat: "general", text: "hi" }, env)).toBe("This run has made its 10 posts, the room's cap per run.");
    expect(await ROOM_POST.check!({ chat: "general", text: "hi" }, { ...env, room: { ...env.room, postCap: 11 } })).toBeNull();
  });

  it("refuses a thread, an unknown chat and an archived one", async () => {
    expect(await ROOM_POST.check!({ chat: "nope", text: "hi" }, env)).toBe("There's no chat #nope here. Chats: #general, #old.");
    expect(await ROOM_POST.check!({ chat: "old", text: "hi" }, env)).toBe("#old is archived.");
    expect(await ROOM_POST.check!({ chat: "pr-check", text: "hi" }, env)).toMatch(/^There's no chat #pr-check here/);
  });

  it("takes a chat by name with or without its #, and refuses a post that would route", async () => {
    expect(await ROOM_POST.check!({ chat: "#General", text: "hi" }, env)).toBeNull();
    expect(await ROOM_POST.check!({ chat: "general", text: "@reviewer look" }, env)).toMatch(/^Posts can't mention agents/);
  });

  it("posts as the agent, marked as an agent post from its thread, and never routes", async () => {
    const result = await ROOM_POST.run({ chat: "general", text: "Deploy done, @bea" }, env);
    expect(result).toEqual({ ok: true, output: "Posted in #general (message 8)." });
    expect(fake.send.mock.calls).toEqual([[
      { userId: "agent", username: "scout" },
      { roomId: "R", chatId: "C1", clientId: expect.stringMatching(/^agent-/), text: "Deploy done, @bea" },
      { text: "Deploy done, @bea", attachments: [] },
      { system: true, agentPost: { threadId: "T", number: 7 } },
    ]]);
    expect(fake.broadcast).toHaveBeenCalledWith("R", { type: "message.new", message: expect.objectContaining({ seq: 8, chatId: "C1" }) });
    expect(fake.routeSend).not.toHaveBeenCalled();
  });

  it("gives each post its own client id, so a tab keeps a run's posts apart", async () => {
    await ROOM_POST.run({ chat: "general", text: "one" }, env);
    await ROOM_POST.run({ chat: "general", text: "two" }, env);
    const [first, second] = fake.send.mock.calls.map((c) => c[1].clientId);
    expect(first).not.toBe(second);
  });

  it("tells the model when the chat was archived since the check", async () => {
    fake.send.mockRejectedValue(new Gone("This chat is archived."));
    expect(await ROOM_POST.run({ chat: "general", text: "hi" }, env)).toEqual({ ok: false, output: "This chat is archived." });
    expect(fake.broadcast).not.toHaveBeenCalled();
  });

  it("names the chat and what it posts on the step row and in the room's audit", () => {
    expect(ROOM_POST.detail({ chat: "#general", text: " Deploy done, @bea " })).toBe("#general: Deploy done, @bea");
    expect(ROOM_POST.detail({ chat: "general", text: "", images: ["images/cat.jpg", "b.png"] })).toBe("#general: images/cat.jpg, b.png");
    expect(ROOM_POST.detail({ chat: "general" })).toBe("#general");
  });

  it("asks with the chat and the start of the text", () => {
    expect(ROOM_POST.ask!({ chat: "general", text: "x".repeat(100) }, env)).toBe(`Post in #general: "${"x".repeat(80)}"?`);
  });

  describe("with room images", () => {
    it("takes images without text, and refuses a missing path, a non-image, an oversized one or too many", async () => {
      expect(await ROOM_POST.check!({ chat: "general", images: ["images/cat.jpg"] }, env)).toBeNull();
      expect(await ROOM_POST.check!({ chat: "general", text: "hi", images: ["images/dog.jpg"] }, env))
        .toBe("There's no room file images/dog.jpg. Give an image's path as the room's files list it, like images/cat.jpg.");
      expect(await ROOM_POST.check!({ chat: "general", images: ["art/logo.svg"] }, env))
        .toBe("art/logo.svg is image/svg+xml; a post can attach only PNG, JPEG, GIF or WebP images.");
      expect(await ROOM_POST.check!({ chat: "general", images: ["big.png"] }, env)).toBe("big.png is over 10 MB, the most a post's image can be.");
      expect(await ROOM_POST.check!({ chat: "general", images: Array(6).fill("images/cat.jpg") }, env)).toBe("A post can attach at most 5 images.");
    });

    it("copies each image to an attachment of the post, so it shows inline and outlives the room file", async () => {
      const result = await ROOM_POST.run({ chat: "general", text: "", images: ["images/cat.jpg"] }, env);
      expect(result).toEqual({ ok: true, output: "Posted in #general (message 8)." });
      const [[from, to]] = fake.copy.mock.calls as unknown as [string, string][];
      expect(from).toBe("workspaces/R/o1");
      expect(to).toMatch(/^rooms\/R\/agent\/[0-9a-f-]{36}\/cat\.jpg$/);
      expect(fake.send.mock.calls[0]![2]).toEqual({ text: "", attachments: [{ key: to, name: "cat.jpg", size: 2048, type: "image/jpeg" }] });
    });

    it("tells the model when an image went from the room's files since the check, and posts nothing", async () => {
      delete fake.files["images/cat.jpg"];
      expect(await ROOM_POST.run({ chat: "general", text: "hi", images: ["images/cat.jpg"] }, env))
        .toEqual({ ok: false, output: expect.stringMatching(/^There's no room file images\/cat\.jpg\./) });
      expect(fake.send).not.toHaveBeenCalled();
    });

    it("deletes the copies it made when the post then fails, so no attachment outlives it", async () => {
      fake.send.mockRejectedValue(new Gone("This chat is archived."));
      expect(await ROOM_POST.run({ chat: "general", text: "hi", images: ["images/cat.jpg"] }, env))
        .toEqual({ ok: false, output: "This chat is archived." });
      const [[, to]] = fake.copy.mock.calls as unknown as [string, string][];
      expect(fake.deleted).toHaveBeenCalledWith([to]);
    });

    it("deletes the copies already made when a later one fails", async () => {
      fake.files["b.png"] = { path: "b.png", size: 10, contentType: "image/png", objectKey: "workspaces/R/o4" };
      fake.copy.mockImplementation(async (from: string) => {
        if (from === "workspaces/R/o4") throw new Error("S3 is down");
      });
      await expect(ROOM_POST.run({ chat: "general", text: "hi", images: ["images/cat.jpg", "b.png"] }, env)).rejects.toThrow("S3 is down");
      const copied = (fake.copy.mock.calls as unknown as [string, string][]).find(([from]) => from === "workspaces/R/o1")![1];
      expect(fake.deleted).toHaveBeenCalledWith([copied]);
      expect(fake.send).not.toHaveBeenCalled();
    });

    it("pins each image's stored object into the approval, and refuses one replaced while it waited", async () => {
      const pinned = await ROOM_POST.pinned!({ chat: "general", text: "hi", images: ["images/cat.jpg"] }, env);
      expect(pinned).toEqual({ chat: "general", text: "hi", images: ["images/cat.jpg"], imageObjects: { "images/cat.jpg": "workspaces/R/o1" } });
      expect(await ROOM_POST.pinned!({ chat: "general", text: "hi" }, env)).toEqual({ chat: "general", text: "hi" });
      expect((await ROOM_POST.run(pinned, env)).ok).toBe(true);
      fake.copy.mockClear();
      fake.files["images/cat.jpg"] = { ...fake.files["images/cat.jpg"]!, objectKey: "workspaces/R/o9" };
      expect(await ROOM_POST.run(pinned, env)).toEqual({
        ok: false, output: "images/cat.jpg changed after the post was approved, so nothing was posted. Ask again to post the new one.",
      });
      expect(fake.copy).not.toHaveBeenCalled();
      expect(fake.send).toHaveBeenCalledOnce();
    });

    it("asks with the images it would attach", () => {
      expect(ROOM_POST.ask!({ chat: "general", text: "Here", images: ["images/cat.jpg", "b.png"] }, env))
        .toBe('Post in #general: "Here" with images/cat.jpg, b.png?');
      expect(ROOM_POST.ask!({ chat: "general", images: ["images/cat.jpg"] }, env)).toBe("Post in #general: images/cat.jpg?");
    });
  });
});
