// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SkillDiff } from "./SkillDiff";

afterEach(cleanup);

describe("SkillDiff", () => {
  it("shows each file's change, with lines taken out and put in", () => {
    const { container } = render(<SkillDiff files={[
      { path: "SKILL.md", change: "changed", before: "a\nold\nb", after: "a\nnew\nb" },
      { path: "scripts/run.py", change: "added", after: "print(1)" },
    ]} />);
    expect(screen.getByRole("region", { name: "SKILL.md, changed" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "scripts/run.py, added" })).toBeTruthy();
    expect([...container.querySelectorAll("del")].map((d) => d.textContent)).toEqual(["old"]);
    expect([...container.querySelectorAll("ins")].map((d) => d.textContent)).toEqual(["new", "print(1)"]);
  });

  it("folds a long run of unchanged lines, keeping a little context on each side", () => {
    const same = Array.from({ length: 20 }, (_, i) => `keep ${i}`).join("\n");
    render(<SkillDiff files={[{ path: "a.md", change: "changed", before: `${same}\nold`, after: `${same}\nnew` }]} />);
    expect(screen.getByText("18 unchanged lines")).toBeTruthy();
    expect(screen.queryByText("keep 0")).toBeNull();
    expect(screen.getByText("keep 19")).toBeTruthy();
  });

  it("says so when nothing changed", () => {
    render(<SkillDiff files={[]} />);
    expect(screen.getByText("No changes.")).toBeTruthy();
  });
});
