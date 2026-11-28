import { describe, expect, it, vi } from "vitest";
import type { PushSender } from "../send.js";
import type { PushJob, StoredSubscription } from "../types.js";
import { deliver, type DeliveryDeps } from "./handler.js";

const sub = (userId: string, id = `${userId}-phone`): StoredSubscription => ({
  id, userId, createdAt: "2026-11-11T10:00:00.000Z", endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys: { p256dh: "p", auth: "a" },
});

/** A room `dev` whose members are `memberIds`, each with the devices in `devices`. */
function fakeDeps(opts: { memberIds?: string[]; devices?: StoredSubscription[]; archived?: boolean; result?: (s: StoredSubscription) => "ok" | "gone" | "failed" } = {}) {
  const { memberIds = ["aman", "bea"], devices = [sub("aman"), sub("bea")], archived = false, result = () => "ok" as const } = opts;
  const sent: { to: string; title: string }[] = [];
  const send: PushSender = async (s, note) => {
    sent.push({ to: s.id, title: note.title });
    return result(s);
  };
  const deps = {
    room: vi.fn(async () => ({ name: "dev", archived, memberIds })),
    place: vi.fn(async () => ({ name: "general" })),
    repo: {
      forUsers: vi.fn(async (ids: string[]) => devices.filter((d) => ids.includes(d.userId))),
      remove: vi.fn(async () => {}),
      failed: vi.fn(async () => {}),
      delivered: vi.fn(async () => {}),
    },
    sender: async () => send,
  } satisfies DeliveryDeps;
  return { deps, sent };
}

const mention: PushJob = {
  kind: "mention", roomId: "R", chatId: "C", seq: 3, authorName: "bea", text: "@aman @cy hi", everyone: false, userIds: ["aman", "cy"],
};

describe("deliver", () => {
  it("tells only targets who are still members", async () => {
    const { deps, sent } = fakeDeps({ devices: [sub("aman"), sub("cy")] });
    await deliver(mention, deps);
    expect(deps.repo.forUsers).toHaveBeenCalledWith(["aman"]);
    expect(sent).toEqual([{ to: "aman-phone", title: "bea mentioned you in #general" }]);
  });

  it("sends to every device, forgets the ones the push service says are gone and counts each failure or success", async () => {
    const [phone, laptop, old] = [sub("aman"), sub("aman", "aman-laptop"), sub("aman", "aman-old")];
    const { deps, sent } = fakeDeps({ devices: [phone, laptop, old], result: (s) => (s === old ? "gone" : s === laptop ? "failed" : "ok") });
    await deliver(mention, deps);
    expect(sent.map((s) => s.to)).toEqual(["aman-phone", "aman-laptop", "aman-old"]);
    expect(deps.repo.remove.mock.calls).toEqual([["aman", "aman-old"]]);
    expect(deps.repo.failed.mock.calls).toEqual([[laptop]]);
    expect(deps.repo.delivered.mock.calls).toEqual([[phone]]);
  });

  it("an approval reaches the thread's people who are still members, or every member when none are (a schedule's run)", async () => {
    const approval = (userIds: string[]): PushJob => ({ kind: "approval", roomId: "R", threadId: "T", number: 7, runId: "RUN", step: 3, title: "Comment", userIds });
    const { deps, sent } = fakeDeps({ memberIds: ["aman", "bea", "cy"] });
    deps.place.mockResolvedValue({ name: "pr-check" });
    await deliver(approval(["bea", "gone"]), deps);
    expect(deps.repo.forUsers).toHaveBeenLastCalledWith(["bea"]);
    expect(sent.map((s) => s.title)).toEqual(["#pr-check needs approval"]);
    await deliver(approval(["schedule", "agent"]), deps);
    expect(deps.repo.forUsers).toHaveBeenLastCalledWith(["aman", "bea", "cy"]);
    deps.repo.forUsers.mockClear();
    const { userIds, ...queuedBeforeUserIds } = approval([]);
    await deliver(queuedBeforeUserIds as PushJob, deps);
    expect(deps.repo.forUsers).toHaveBeenLastCalledWith(["aman", "bea", "cy"]);
  });

  it("an archived room, or a chat that's gone, sends nothing", async () => {
    const archived = fakeDeps({ archived: true });
    await deliver(mention, archived.deps);
    const removed = fakeDeps();
    removed.deps.place.mockResolvedValue(undefined as never);
    await deliver(mention, removed.deps);
    expect([...archived.sent, ...removed.sent]).toEqual([]);
  });

  it("never throws: a failed delivery is logged", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps } = fakeDeps();
    deps.room.mockRejectedValue(new Error("throttled"));
    await expect(deliver(mention, deps)).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
