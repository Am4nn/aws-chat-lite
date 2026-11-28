// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bff } from "@/lib/client/bff";
import type { LibrarySkillDetail, SkillFile } from "@/lib/skills";
import type { Agent } from "@/lib/types";
import { LibrarySkillPage } from "./LibrarySkillPage";

vi.mock("@/lib/client/bff", () => ({ bff: vi.fn(), errorText: String }));
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => () => {} }));

const file = (path: string): SkillFile => ({ path, size: 10, type: "text/markdown", sha256: "x" });
const detail = (over: Partial<LibrarySkillDetail["skill"]> = {}, files = [file("SKILL.md"), file("scripts/run.py")]): LibrarySkillDetail => ({
  skill: {
    skillId: "s1", name: "pr-review", description: "Review a PR against our checklist", requires: ["github"], scope: "global",
    latest: 3, createdBy: "aman", createdAt: "2026-11-20T10:00:00Z", ...over,
  },
  versions: [3, 2, 1].map((version) => ({ version, createdBy: "aman", createdAt: "2026-11-20T10:00:00Z" })),
  files,
});
const mockedBff = vi.mocked(bff);
let current = detail();
// The panel cache outlives a test, so each test reads a skill of its own.
let name = "";
let n = 0;

beforeEach(() => {
  name = `skill-${++n}`;
  current = detail({ name });
  mockedBff.mockImplementation(async (path) => {
    if (path.includes("/file?")) return { text: `text of ${new URL(path, "http://x").searchParams.get("path")}` };
    return current;
  });
});
afterEach(() => {
  cleanup();
  mockedBff.mockReset();
});

const show = (over: Partial<Parameters<typeof LibrarySkillPage>[0]> = {}) =>
  render(
    <LibrarySkillPage
      roomId="r1" name={name} agents={[{ agentId: "a0", name: "agent" } as Agent]} taken={[]} canInstall
      onBack={() => {}} onInstalled={() => {}} {...over}
    />,
  );

describe("LibrarySkillPage", () => {
  it("shows the skill's needs and its SKILL.md, and opens another file from the tree", async () => {
    show();
    expect(await screen.findByText("Review a PR against our checklist")).toBeTruthy();
    expect(screen.getByText("GitHub")).toBeTruthy();
    expect((await screen.findByLabelText("Contents of SKILL.md")).textContent).toBe("text of SKILL.md");
    expect(mockedBff).toHaveBeenCalledWith(`/bff/api/skills/library/${name}/file?path=SKILL.md&version=3`);
    fireEvent.click(screen.getByRole("button", { name: "run.py" }));
    expect((await screen.findByLabelText("Contents of scripts/run.py")).textContent).toBe("text of scripts/run.py");
  });

  it("shows an older version's files when one is picked", async () => {
    show();
    await screen.findByLabelText("Contents of SKILL.md");
    fireEvent.change(screen.getByRole("combobox", { name: "Version" }), { target: { value: "1" } });
    await vi.waitFor(() => expect(mockedBff).toHaveBeenCalledWith(`/bff/api/skills/library/${name}?version=1`));
    await vi.waitFor(() => expect(mockedBff).toHaveBeenCalledWith(`/bff/api/skills/library/${name}/file?path=SKILL.md&version=1`));
  });

  it("installs the version on screen", async () => {
    show();
    await screen.findByLabelText("Contents of SKILL.md");
    fireEvent.change(screen.getByRole("combobox", { name: "Version" }), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    const dialog = screen.getByRole("dialog", { name: `Install ${name}` });
    expect((dialog.querySelector("select") as HTMLSelectElement).value).toBe("2");
  });

  it("offers no install to a member, nor for a deprecated skill, which says what that means", async () => {
    show({ canInstall: false });
    await screen.findByText("Review a PR against our checklist");
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
    cleanup();
    current = detail({ name, deprecated: true });
    show();
    expect(await screen.findByText("Deprecated. Rooms that have it keep it.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
  });

  it("goes back to the library", async () => {
    const onBack = vi.fn();
    show({ onBack });
    fireEvent.click(screen.getByRole("button", { name: "Back to library" }));
    expect(onBack).toHaveBeenCalled();
  });
});
