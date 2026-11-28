// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bff } from "@/lib/client/bff";
import type { LibrarySkill } from "@/lib/skills";
import { BrowseLibrary } from "./BrowseLibrary";

vi.mock("@/lib/client/bff", () => ({ bff: vi.fn(), errorText: String }));
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => () => {} }));

const skill = (name: string, description: string, over: Partial<LibrarySkill> = {}): LibrarySkill => ({
  skillId: `s-${name}`, name, description, requires: [], scope: "global", latest: 1, createdBy: "aman",
  createdAt: "2026-11-20T10:00:00Z", versions: [], ...over,
});
const mockedBff = vi.mocked(bff);

beforeEach(() => {
  mockedBff.mockResolvedValue({ skills: [
    skill("meeting-notes", "Turn meeting notes into tasks", { deprecated: true }),
    skill("pr-review", "Review a PR against our checklist", { latest: 3 }),
  ] });
});
afterEach(() => {
  cleanup();
  mockedBff.mockReset();
});

describe("BrowseLibrary", () => {
  it("lists the library's skills with their latest version, deprecated ones last and marked", async () => {
    render(<BrowseLibrary onOpen={() => {}} />);
    const cards = await screen.findAllByRole("button", { name: /^Open / });
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual(["Open pr-review", "Open meeting-notes"]);
    expect(cards[0].textContent).toContain("Review a PR against our checklist");
    expect(cards[0].textContent).toContain("v3");
    expect(cards[1].textContent).toContain("Deprecated");
    expect(mockedBff).toHaveBeenCalledWith("/bff/api/skills/library");
  });

  it("searches names and descriptions", async () => {
    render(<BrowseLibrary onOpen={() => {}} />);
    await screen.findByText("pr-review");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the library" }), { target: { value: "TASKS" } });
    expect(screen.queryByText("pr-review")).toBeNull();
    expect(screen.getByText("meeting-notes")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByText("No match.")).toBeTruthy();
  });

  it("opens a skill", async () => {
    const onOpen = vi.fn();
    render(<BrowseLibrary onOpen={onOpen} />);
    fireEvent.click(await screen.findByRole("button", { name: "Open pr-review" }));
    expect(onOpen).toHaveBeenCalledWith("pr-review");
  });

  it("links admins, and only admins, to the library admin page", async () => {
    render(<BrowseLibrary onOpen={() => {}} isAdmin />);
    expect((await screen.findByRole("link", { name: "Library admin" })).getAttribute("href")).toBe("/admin/skills");
    cleanup();
    render(<BrowseLibrary onOpen={() => {}} />);
    await screen.findByText("pr-review");
    expect(screen.queryByRole("link", { name: "Library admin" })).toBeNull();
  });

  it("says when the library is empty", async () => {
    mockedBff.mockResolvedValue({ skills: [] });
    render(<BrowseLibrary onOpen={() => {}} />);
    expect(await screen.findByText("No skills in the library yet.")).toBeTruthy();
  });
});
