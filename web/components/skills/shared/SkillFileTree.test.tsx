// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SkillFileTree } from "./SkillFileTree";
import { SkillPreview } from "./SkillPreview";

afterEach(cleanup);

describe("SkillFileTree", () => {
  it("shows folders as labels and files as buttons, marking the open one", () => {
    const onSelect = vi.fn();
    render(<SkillFileTree paths={["SKILL.md", "scripts/run.py"]} selected="SKILL.md" onSelect={onSelect} />);
    expect(screen.getByText("scripts").closest("button")).toBeNull();
    expect(screen.getByRole("button", { name: "SKILL.md" }).getAttribute("aria-current")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "run.py" }));
    expect(onSelect).toHaveBeenCalledWith("scripts/run.py");
  });

  it("names how each file changed when given marks", () => {
    render(<SkillFileTree paths={["SKILL.md", "old.md"]} selected="SKILL.md" onSelect={() => {}} marks={{ "SKILL.md": "changed", "old.md": "removed" }} />);
    expect(screen.getByRole("button", { name: "SKILL.md, changed" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "old.md, removed" })).toBeTruthy();
  });
});

describe("SkillPreview", () => {
  it("shows the file's text, or a placeholder of the same place while it loads", () => {
    const { rerender } = render(<SkillPreview path="SKILL.md" text={null} />);
    expect(screen.getByLabelText("Loading SKILL.md")).toBeTruthy();
    rerender(<SkillPreview path="SKILL.md" text={"---\nname: pr-review\n---"} />);
    expect(screen.getByLabelText("Contents of SKILL.md").textContent).toContain("name: pr-review");
  });
});
