// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bff, BffError } from "@/lib/client/bff";
import { NEW_SKILL_MD, readSkillDraft, saveSkillDraft } from "@/lib/client/skills";
import { roomSkill } from "./fixtures";
import { SkillEditor } from "./SkillEditor";

const fake = vi.hoisted(() => ({ navigate: vi.fn(), toast: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: fake.refresh }) }));
vi.mock("@/lib/client/bff", async (original) => ({ ...await original<object>(), bff: vi.fn() }));
vi.mock("@/components/shell/NavPending", () => ({ useNavigate: () => fake.navigate }));
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => fake.toast }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
});

const FILES = { "SKILL.md": "---\nname: pr-review\n---\nSteps", "docs/checklist.md": "- tests" };
const editNew = () => render(<SkillEditor roomId="r1" base={0} initial={{ "SKILL.md": NEW_SKILL_MD }} />);
const editExisting = () => render(<SkillEditor roomId="r1" name="pr-review" base={3} initial={FILES} />);
const area = (path: string) => screen.getByRole("textbox", { name: path }) as HTMLTextAreaElement;
const type = (path: string, text: string) => fireEvent.change(area(path), { target: { value: text } });

function addPath(kind: "file" | "folder", path: string) {
  fireEvent.click(screen.getByRole("button", { name: `New ${kind}` }));
  const input = screen.getByRole("textbox", { name: `New ${kind} path` });
  fireEvent.change(input, { target: { value: path } });
  fireEvent.keyDown(input, { key: "Enter" });
}

describe("SkillEditor", () => {
  it("starts a new skill from a SKILL.md to fill in, and creates it", async () => {
    vi.mocked(bff).mockResolvedValueOnce({ skill: roomSkill("triage") });
    editNew();
    expect(area("SKILL.md").value).toBe(NEW_SKILL_MD);
    type("SKILL.md", "---\nname: triage\n---\n");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Create skill" })));
    expect(bff).toHaveBeenCalledWith("/bff/api/rooms/r1/skills", { body: { files: { "SKILL.md": "---\nname: triage\n---\n" } } });
    expect(fake.navigate).toHaveBeenCalledWith("/r/r1/skill/triage");
    expect(readSkillDraft("r1", undefined)).toBeNull();
  });

  it("adds a file in a new folder and opens it", () => {
    editNew();
    addPath("folder", "docs");
    expect(screen.getByRole("button", { name: "docs" }).getAttribute("aria-current")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "New file" }));
    const input = screen.getByRole("textbox", { name: "New file path" }) as HTMLInputElement;
    expect(input.value).toBe("docs/");
    fireEvent.change(input, { target: { value: "docs/notes.md" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(area("docs/notes.md").value).toBe("");
  });

  it("says why a path can't be used and keeps the field open", () => {
    editNew();
    addPath("file", "../x.md");
    expect(screen.getByRole("alert").textContent).toBe("Use a path inside the skill, like docs/notes.md.");
    fireEvent.keyDown(screen.getByRole("textbox", { name: "New file path" }), { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "New file path" })).toBeNull();
  });

  it("renames and deletes files, but never SKILL.md", () => {
    editExisting();
    expect(screen.queryByRole("button", { name: "Rename SKILL.md" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete SKILL.md" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Rename checklist.md" }));
    const input = screen.getByRole("textbox", { name: "New path for checklist.md" }) as HTMLInputElement;
    expect(input.value).toBe("docs/checklist.md");
    fireEvent.change(input, { target: { value: "docs/review.md" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(area("docs/review.md").value).toBe("- tests");
    fireEvent.click(screen.getByRole("button", { name: "Delete review.md" }));
    expect(screen.queryByRole("button", { name: "review.md" })).toBeNull();
  });

  it("saves a new version once something changed", async () => {
    vi.mocked(bff).mockResolvedValueOnce({ version: { version: 4 } });
    editExisting();
    const save = screen.getByRole("button", { name: "Save version" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    type("SKILL.md", "---\nname: pr-review\n---\nMore steps");
    expect(save.disabled).toBe(false);
    await act(async () => fireEvent.click(save));
    expect(bff).toHaveBeenCalledWith("/bff/api/rooms/r1/skills/pr-review", {
      method: "PUT", body: { files: { ...FILES, "SKILL.md": "---\nname: pr-review\n---\nMore steps" }, base: 3 },
    });
    expect(fake.toast).toHaveBeenCalledWith("Saved pr-review v4");
    expect(fake.navigate).toHaveBeenCalledWith("/r/r1/skill/pr-review");
  });

  it("keeps the edits when saving fails", async () => {
    vi.mocked(bff).mockRejectedValueOnce(new Error("Something went wrong."));
    editExisting();
    type("SKILL.md", "changed");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save version" })));
    expect(fake.toast).toHaveBeenCalledWith("Something went wrong.", "error");
    expect(readSkillDraft("r1", "pr-review")?.files["SKILL.md"]).toBe("changed");
  });

  it("says when someone saved a newer version first, keeps the edits, and offers to reload", async () => {
    vi.mocked(bff).mockRejectedValueOnce(new BffError(409, "Someone saved a newer version of pr-review. Reload to see it."));
    editExisting();
    type("SKILL.md", "mine");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save version" })));
    expect(screen.getByRole("alert").textContent).toContain("Someone saved a newer version of pr-review.");
    expect(fake.toast).not.toHaveBeenCalled();
    expect(readSkillDraft("r1", "pr-review")?.files["SKILL.md"]).toBe("mine");
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(fake.refresh).toHaveBeenCalled();
  });

  it("keeps unsaved edits in the browser and brings them back, until discarded", () => {
    const first = editExisting();
    type("SKILL.md", "half done");
    first.unmount();
    editExisting();
    expect(area("SKILL.md").value).toBe("half done");
    expect(screen.getByText("Restored your unsaved changes.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(area("SKILL.md").value).toBe(FILES["SKILL.md"]);
    expect(readSkillDraft("r1", "pr-review")).toBeNull();
  });

  it("says when restored edits were made on an older version", () => {
    saveSkillDraft("r1", "pr-review", { base: 2, files: { "SKILL.md": "old edit" }, folders: [] });
    editExisting();
    expect(screen.getByText(
      "Restored the changes you hadn't saved when this skill was at v2. v3 has been saved since: saving now replaces it with your files.",
    )).toBeTruthy();
  });

  it("indents with Tab, and lets Tab move on after Escape", () => {
    editExisting();
    const box = area("SKILL.md");
    box.setSelectionRange(0, 0);
    fireEvent.keyDown(box, { key: "Tab" });
    expect(box.value).toBe(`  ${FILES["SKILL.md"]}`);
    fireEvent.keyDown(box, { key: "Escape" });
    expect(fireEvent.keyDown(box, { key: "Tab" })).toBe(true);
  });
});
