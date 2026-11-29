// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bff } from "@/lib/client/bff";
import { SkillDiff } from "./SkillDiff";

vi.mock("@/lib/client/bff", () => ({ bff: vi.fn(), errorText: String }));
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => () => {} }));

const urls = (path: string) => ({ before: `/before/${path}`, after: `/after/${path}` });

afterEach(() => {
  cleanup();
  vi.mocked(bff).mockReset();
});

describe("SkillDiff", () => {
  it("shows each file's change, with lines taken out and put in", () => {
    const { container } = render(<SkillDiff files={[
      { path: "SKILL.md", change: "changed", before: "a\nold\nb", after: "a\nnew\nb" },
      { path: "scripts/run.py", change: "added", after: "print(1)" },
    ]} urls={urls} />);
    expect(screen.getByRole("region", { name: "SKILL.md, changed" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "scripts/run.py, added" })).toBeTruthy();
    expect([...container.querySelectorAll("del")].map((d) => d.textContent)).toEqual(["old"]);
    expect([...container.querySelectorAll("ins")].map((d) => d.textContent)).toEqual(["new", "print(1)"]);
  });

  it("folds a long run of unchanged lines, keeping a little context on each side", () => {
    const same = Array.from({ length: 20 }, (_, i) => `keep ${i}`).join("\n");
    render(<SkillDiff files={[{ path: "a.md", change: "changed", before: `${same}\nold`, after: `${same}\nnew` }]} urls={urls} />);
    expect(screen.getByText("18 unchanged lines")).toBeTruthy();
    expect(screen.queryByText("keep 0")).toBeNull();
    expect(screen.getByText("keep 19")).toBeTruthy();
  });

  it("says so when nothing changed", () => {
    render(<SkillDiff files={[]} urls={urls} />);
    expect(screen.getByText("No changes.")).toBeTruthy();
  });

  it("says when a file was too big to come with the diff, and loads both of its sides on request", async () => {
    vi.mocked(bff).mockImplementation(async (url) => ({ text: url.startsWith("/before") ? "a\nold" : "a\nnew" }));
    const { container } = render(<SkillDiff files={[{ path: "big.md", change: "changed", omitted: true }]} urls={urls} />);
    expect(screen.getByText("Too big to show with the other changes.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Load big.md" }));
    await vi.waitFor(() => expect(container.querySelector("del")?.textContent).toBe("old"));
    expect(container.querySelector("ins")?.textContent).toBe("new");
    expect(bff).toHaveBeenCalledWith("/before/big.md");
    expect(bff).toHaveBeenCalledWith("/after/big.md");
  });

  it("loads only the side an added or removed file has", async () => {
    vi.mocked(bff).mockResolvedValue({ text: "x" });
    render(<SkillDiff files={[{ path: "new.md", change: "added", omitted: true }]} urls={urls} />);
    fireEvent.click(screen.getByRole("button", { name: "Load new.md" }));
    await vi.waitFor(() => expect(bff).toHaveBeenCalledWith("/after/new.md"));
    expect(bff).toHaveBeenCalledTimes(1);
  });
});
