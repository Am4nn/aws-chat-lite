// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bff } from "@/lib/client/bff";
import type { LibrarySkill, PublishRequest, SkillFile } from "@/lib/types";
import { LibraryAdmin } from "./LibraryAdmin";

const toasts = vi.hoisted(() => vi.fn());
vi.mock("@/lib/client/bff", () => ({ bff: vi.fn(), errorText: (e: Error) => e.message }));
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => toasts }));

const file = (path: string): SkillFile => ({ path, size: 10, type: "text/markdown", sha256: "x" });
const request = (requestId: string, name: string, over: Partial<PublishRequest> = {}): PublishRequest => ({
  requestId, roomId: "r1", skillId: `s-${name}`, name, description: `About ${name}`, version: 2, by: "bea",
  createdAt: "2026-11-28T10:00:00Z", files: [file("SKILL.md"), file("notes.md")], ...over,
});
const skill = (name: string, over: Partial<LibrarySkill> = {}): LibrarySkill => ({
  skillId: `g-${name}`, name, description: "", requires: [], scope: "global", latest: 1, createdBy: "aman",
  createdAt: "2026-11-20T10:00:00Z", versions: [], ...over,
});
const mockedBff = vi.mocked(bff);

beforeEach(() => {
  mockedBff.mockImplementation(async (path, init) => {
    if (init?.body) return {};
    if (path === "/bff/api/skills/requests") {
      return { requests: [request("q1", "pr-review"), request("q2", "notes", { globalName: "team-notes", globalLatest: 1 })] };
    }
    if (path === "/bff/api/skills/requests/q2/diff") {
      return { files: [{ path: "SKILL.md", change: "changed", before: "old", after: "new" }, { path: "notes.md", change: "changed", omitted: true }] };
    }
    if (path === "/bff/api/skills/library") return { skills: [skill("pr-review", { createdBy: "kira" }), skill("notes")] };
    if (path.endsWith("/diff")) return { files: [{ path: "SKILL.md", change: "changed", before: "old", after: "new" }] };
    if (path.includes("/file?")) return { text: "unchanged notes" };
    throw new Error(`unexpected ${path}`);
  });
});
afterEach(() => {
  cleanup();
  mockedBff.mockReset();
  toasts.mockReset();
});

const review = async (name: string) => {
  render(<LibraryAdmin />);
  fireEvent.click(await screen.findByRole("button", { name: `Review ${name}` }));
  return screen.findByRole("region", { name: `Review ${name}` });
};

describe("LibraryAdmin", () => {
  it("lists the requests waiting and the catalog", async () => {
    render(<LibraryAdmin />);
    expect(await screen.findByRole("button", { name: "Review pr-review" })).toBeTruthy();
    expect(screen.getByText("2 waiting")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Catalog" })).getAllByRole("listitem")).toHaveLength(2);
  });

  it("reviews a request's files: changed ones as a diff, the rest as they are", async () => {
    const box = await review("pr-review");
    expect(await within(box).findByRole("region", { name: "SKILL.md, changed" })).toBeTruthy();
    expect(mockedBff).toHaveBeenCalledWith("/bff/api/skills/requests/q1/diff");
    fireEvent.click(within(box).getByRole("button", { name: "notes.md" }));
    expect((await within(box).findByLabelText("Contents of notes.md")).textContent).toBe("unchanged notes");
    expect(mockedBff).toHaveBeenCalledWith("/bff/api/skills/requests/q1/file?path=notes.md");
  });

  it("loads a changed file too big for the diff from the library's version and the request's", async () => {
    const box = await review("notes");
    fireEvent.click(await within(box).findByRole("button", { name: "notes.md, changed" }));
    fireEvent.click(within(box).getByRole("button", { name: "Load notes.md" }));
    await vi.waitFor(() => expect(mockedBff).toHaveBeenCalledWith("/bff/api/skills/library/team-notes/file?path=notes.md&version=1"));
    expect(mockedBff).toHaveBeenCalledWith("/bff/api/skills/requests/q2/file?path=notes.md");
  });

  it("approves a request under its own name, taking it off the queue", async () => {
    const box = await review("notes");
    fireEvent.click(within(box).getByRole("button", { name: "Approve" }));
    await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Review notes" })).toBeNull());
    expect(mockedBff).toHaveBeenCalledWith("/bff/api/skills/requests/q2/approve", { body: {} });
    expect(screen.getByText("1 waiting")).toBeTruthy();
  });

  it("asks for a new name when a different library skill already has this one", async () => {
    const box = await review("pr-review");
    const approve = within(box).getByRole("button", { name: "Approve" }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    expect(within(box).getByText("Taken in the library")).toBeTruthy();
    fireEvent.change(within(box).getByRole("textbox", { name: "Publish as" }), { target: { value: "pr-review-team" } });
    fireEvent.click(approve);
    await vi.waitFor(() => expect(mockedBff).toHaveBeenCalledWith("/bff/api/skills/requests/q1/approve", { body: { asName: "pr-review-team" } }));
  });

  it("rejects with a reason", async () => {
    const box = await review("notes");
    fireEvent.click(within(box).getByRole("button", { name: "Reject" }));
    const dialog = screen.getByRole("dialog", { name: "Reject notes?" });
    const send = within(dialog).getByRole("button", { name: "Reject" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Reason" }), { target: { value: "Too specific to one team." } });
    fireEvent.click(send);
    await vi.waitFor(() => expect(mockedBff).toHaveBeenCalledWith("/bff/api/skills/requests/q2/reject", { body: { reason: "Too specific to one team." } }));
    await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Review notes" })).toBeNull());
  });

  it("deprecates a catalog skill after a confirm", async () => {
    render(<LibraryAdmin />);
    fireEvent.click(await screen.findByRole("button", { name: "Deprecate notes" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Deprecate notes?" })).getByRole("button", { name: "Deprecate" }));
    await vi.waitFor(() => expect(mockedBff).toHaveBeenCalledWith("/bff/api/skills/library/notes/deprecate", { body: {} }));
    expect(await screen.findByText("Deprecated")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Deprecate notes" })).toBeNull();
  });
});
