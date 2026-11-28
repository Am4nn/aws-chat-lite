// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bff } from "@/lib/client/bff";
import type { Agent } from "@/lib/types";
import { LibraryTab } from "./LibraryTab";

const toasts = vi.hoisted(() => vi.fn());
vi.mock("@/lib/client/bff", () => ({ bff: vi.fn(), errorText: String }));
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => toasts }));

const mockedBff = vi.mocked(bff);
const installed = { name: "lint", skillId: "s1", source: "global", pinned: 1, latest: 1, description: "", requires: [], agents: [] };

afterEach(() => {
  cleanup();
  mockedBff.mockReset();
});

describe("LibraryTab", () => {
  it("opens a skill from the list, installs it and comes back to the list", async () => {
    mockedBff.mockImplementation(async (path, init) => {
      if (init?.body) return { skill: installed };
      if (path === "/bff/api/skills/library") return { skills: [{ ...installed, scope: "global", createdBy: "a", createdAt: "", versions: [] }] };
      if (path.includes("/file?")) return { text: "---" };
      return {
        skill: { skillId: "s1", name: "lint", description: "Lint it", requires: [], scope: "global", latest: 1, createdBy: "a", createdAt: "" },
        versions: [{ version: 1, createdBy: "a", createdAt: "" }], files: [],
      };
    });
    const onInstalled = vi.fn();
    render(<LibraryTab roomId="r1" agents={[{ agentId: "a0", name: "agent" } as Agent]} taken={[]} canInstall isAdmin={false} onInstalled={onInstalled} />);
    fireEvent.click(await screen.findByRole("button", { name: "Open lint" }));
    fireEvent.click(await screen.findByRole("button", { name: "Install" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Install" }).at(-1)!);
    await vi.waitFor(() => expect(onInstalled).toHaveBeenCalledWith(installed));
    expect(toasts).toHaveBeenCalledWith("lint installed");
    expect(await screen.findByRole("searchbox", { name: "Search the library" })).toBeTruthy();
  });
});
