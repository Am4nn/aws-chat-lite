// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Message } from "@/lib/types";
import { MessageList } from "./MessageList";
import type { Row, RowActions, RowContext } from "./MessageRow";

vi.mock("@/lib/client/ThreadsProvider", () => ({ useThreads: () => ({ byId: () => undefined }) }));

beforeAll(() => {
  globalThis.ResizeObserver = class { observe() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const noop = () => {};
const actions = new Proxy({}, { get: () => noop }) as RowActions;
const ctx: RowContext = { meId: "me", role: "member", members: [], timeZone: "UTC", readOnly: false };
const row = (seq: number): Row => ({
  key: `s${seq}`,
  message: {
    roomId: "r", chatId: "c", seq, authorId: "ben", authorName: "ben", text: `message ${seq}`, createdAt: "2026-11-12T04:53:00Z",
    attachments: [], reactions: {}, mentions: [], everyone: false,
  } satisfies Message,
});

function list(props: { firstUnread?: number; pinned?: boolean; unseen?: number } = {}) {
  return render(
    <MessageList
      rows={[row(1), row(2), row(3)]} ctx={ctx} actions={actions} fresh={new Set()} hasOlder={false} hasNewer={false}
      loadingOlder={false} olderFailed={false} jump={null} unseen={props.unseen ?? 0} pinned={props.pinned ?? true}
      firstUnread={props.firstUnread} intro={null}
      onLoadOlder={noop} onLoadNewer={noop} onPinnedChange={noop} onShowLatest={noop}
    />,
  );
}

describe("MessageList", () => {
  it("draws a New line above the first message I hadn't read when I opened the chat", () => {
    list({ firstUnread: 2 });
    const line = screen.getByRole("separator", { name: "New messages" });
    expect((line.nextElementSibling as HTMLElement).dataset.seq).toBe("2");
  });

  it("draws no New line when everything was read", () => {
    list();
    expect(screen.queryByRole("separator", { name: "New messages" })).toBeNull();
  });

  it("offers a way back to the newest message whenever I'm scrolled up, counting the ones I haven't seen", () => {
    list();
    expect(screen.queryByRole("button", { name: /Latest|new message/ })).toBeNull();
    cleanup();
    list({ pinned: false });
    expect(screen.getByRole("button", { name: "Latest" })).toBeTruthy();
    cleanup();
    list({ pinned: false, unseen: 3 });
    expect(screen.getByRole("button", { name: "3 new messages" })).toBeTruthy();
  });
});
