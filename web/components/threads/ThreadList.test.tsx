// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ThreadSummary } from "@/lib/types";
import { ThreadList } from "./ThreadList";

const thread = {
  roomId: "r1", threadId: "t1", number: 1, name: "triage", agentId: "agent", status: "running", rev: 1, steps: 0, costMicros: 0,
  createdBy: "u1", lastActivityAt: new Date().toISOString(), archived: false, taint: [],
} satisfies ThreadSummary;
vi.mock("@/lib/client/ThreadsProvider", () => ({ useThreads: () => ({ threads: [thread] }) }));

afterEach(cleanup);

it("scrolls its rows under a header that stays put", () => {
  render(<ThreadList roomId="r1" canCreate timeZone="UTC" mentions={{}} />);
  const section = screen.getByRole("region", { name: "Agent threads" });
  expect(section.className).toContain("min-h-0");
  const list = screen.getByRole("list");
  expect(list.className).toMatch(/(^| )overflow-y-auto( |$)/);
  expect(list.className).toContain("scrollbar-subtle");
  expect(list.className).toContain("min-h-0");
  expect(list.contains(screen.getByRole("link", { name: "New thread" }))).toBe(false);
});
