// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bff, BffError } from "@/lib/client/bff";
import { uploadSkillZip } from "@/lib/client/skills";
import type { SkillDraft } from "@/lib/types";
import { roomSkill, skillFile } from "./fixtures";
import { SkillsPage } from "./SkillsPage";

const fake = vi.hoisted(() => ({ navigate: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/client/bff", async (original) => ({ ...await original<object>(), bff: vi.fn() }));
vi.mock("@/lib/client/skills", async (original) => ({ ...await original<object>(), uploadSkillZip: vi.fn() }));
vi.mock("@/components/shell/NavPending", () => ({ useNavigate: () => fake.navigate }));
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => fake.toast }));

const DRAFT: SkillDraft = { draftId: "d1", name: "pr-review", description: "Review a PR", files: [skillFile("SKILL.md"), skillFile("docs/checklist.md")] };

beforeEach(() => {
  vi.mocked(bff).mockImplementation(async (path) => {
    if (path.endsWith("/approve")) return { skill: roomSkill("pr-review-2") };
    if (path.includes("/file")) return { text: "# Steps" };
    return {};
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function upload(draft = DRAFT) {
  vi.mocked(uploadSkillZip).mockResolvedValueOnce(draft);
  const zip = new File(["x"], "pr-review.zip", { type: "application/zip" });
  await act(async () => fireEvent.change(screen.getByLabelText("Skill zip"), { target: { files: [zip] } }));
  expect(uploadSkillZip).toHaveBeenCalledWith("r1", zip);
}

describe("SkillsPage", () => {
  it("lists the skills, with New skill and Upload .zip for owners and admins", () => {
    render(<SkillsPage roomId="r1" skills={[roomSkill("notes")]} canManage />);
    expect(screen.getByRole("link", { name: /notes/ }).getAttribute("href")).toBe("/r/r1/skill/notes");
    expect(screen.getByRole("link", { name: "New skill" }).getAttribute("href")).toBe("/r/r1/skills/new");
    expect(screen.getByRole("button", { name: "Upload .zip" })).toBeTruthy();
  });

  it("gives members the list only", () => {
    render(<SkillsPage roomId="r1" skills={[]} canManage={false} />);
    expect(screen.getByText("No skills yet. Owners and admins add them.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "New skill" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Upload .zip" })).toBeNull();
  });

  it("shows an uploaded zip's files for review, and opens the skill once approved", async () => {
    vi.mocked(bff).mockImplementation(async (path) => (path.endsWith("/approve") ? { skill: roomSkill("pr-review") } : { text: "# Steps" }));
    render(<SkillsPage roomId="r1" skills={[]} canManage />);
    await upload();
    expect(screen.getByRole("heading", { level: 1, name: "Review pr-review" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "checklist.md" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Steps" })).toBeTruthy();
    expect(bff).toHaveBeenCalledWith("/bff/api/rooms/r1/skills/drafts/d1/file?path=SKILL.md");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Approve" })));
    expect(bff).toHaveBeenCalledWith("/bff/api/rooms/r1/skills/drafts/d1/approve", { body: {} });
    expect(fake.navigate).toHaveBeenCalledWith("/r/r1/skill/pr-review");
  });

  it("asks for a name of its own when the room already has a skill by that name", async () => {
    render(<SkillsPage roomId="r1" skills={[roomSkill("pr-review")]} canManage />);
    await upload();
    const name = screen.getByLabelText("Name in this room") as HTMLInputElement;
    expect(name.value).toBe("pr-review-2");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Approve" })));
    expect(bff).toHaveBeenCalledWith("/bff/api/rooms/r1/skills/drafts/d1/approve", { body: { asName: "pr-review-2" } });
    expect(fake.navigate).toHaveBeenCalledWith("/r/r1/skill/pr-review-2");
  });

  it("asks for a name when the server says it's taken", async () => {
    vi.mocked(bff).mockImplementation(async (path) => {
      if (path.endsWith("/approve")) throw new BffError(409, "This room already has a skill named pr-review.");
      return { text: "" };
    });
    render(<SkillsPage roomId="r1" skills={[]} canManage />);
    await upload();
    expect(screen.queryByLabelText("Name in this room")).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Approve" })));
    expect(fake.toast).toHaveBeenCalledWith("This room already has a skill named pr-review.", "error");
    expect(screen.getByLabelText("Name in this room")).toBeTruthy();
  });

  it("throws the draft away on Discard and goes back to the list", async () => {
    render(<SkillsPage roomId="r1" skills={[roomSkill("notes")]} canManage />);
    await upload();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Discard" })));
    expect(bff).toHaveBeenCalledWith("/bff/api/rooms/r1/skills/drafts/d1", { method: "DELETE", body: {} });
    expect(screen.getByRole("link", { name: /notes/ })).toBeTruthy();
  });

  it("says why a zip was refused", async () => {
    vi.mocked(uploadSkillZip).mockRejectedValueOnce(new BffError(400, "SKILL.md needs a description."));
    render(<SkillsPage roomId="r1" skills={[]} canManage />);
    const zip = new File(["x"], "bad.zip");
    await act(async () => fireEvent.change(screen.getByLabelText("Skill zip"), { target: { files: [zip] } }));
    expect(fake.toast).toHaveBeenCalledWith("SKILL.md needs a description.", "error");
    expect(screen.getByRole("heading", { level: 1, name: "Skills" })).toBeTruthy();
  });
});
