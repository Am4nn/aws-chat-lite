// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bff } from "@/lib/client/bff";
import { SkillFiles } from "./SkillFiles";

vi.mock("@/lib/client/bff", () => ({ bff: vi.fn(), errorText: String }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => toast }));

const TEXTS: Record<string, string> = {
  "SKILL.md": "---\nname: pr-review\ndescription: Review a PR\n---\n\n# Checklist\n\n- tests pass\n",
  "scripts/run.py": "print('# not a heading')\n",
};
const PATHS = ["scripts/run.py", "SKILL.md"];
let base = "";
let n = 0;

beforeEach(() => {
  // File texts are cached by URL for the page's life, so each test reads a skill of its own.
  base = `/skills/s${++n}/file?path=`;
  vi.mocked(bff).mockImplementation(async (path) => ({ text: TEXTS[decodeURIComponent(path.slice(base.length))] }));
});
afterEach(() => {
  cleanup();
  vi.mocked(bff).mockReset();
});

const show = (diff?: Parameters<typeof SkillFiles>[0]["diff"]) =>
  render(<SkillFiles paths={PATHS} fileUrl={(p) => base + encodeURIComponent(p)} diff={diff} />);

describe("SkillFiles", () => {
  it("opens on SKILL.md, its frontmatter shown as is and its body as markdown", async () => {
    show();
    expect(await screen.findByRole("heading", { name: "Checklist" })).toBeTruthy();
    expect(screen.getByText(/name: pr-review/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "SKILL.md" }).getAttribute("aria-current")).toBe("true");
  });

  it("shows any other text file as code, under its folder", async () => {
    show();
    expect(screen.getByText("scripts")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "run.py" }));
    expect(await screen.findByText("print('# not a heading')")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "not a heading" })).toBeNull();
    expect(bff).toHaveBeenCalledWith(`${base}scripts%2Frun.py`);
  });

  it("with a diff, marks the changed files in the tree and shows one as its diff instead of fetching it", async () => {
    show({ files: [{ path: "scripts/run.py", change: "changed", before: "a", after: "b" }], urls: () => ({ before: null, after: null }) });
    fireEvent.click(screen.getByRole("button", { name: "run.py, changed" }));
    expect(screen.getByRole("region", { name: "scripts/run.py, changed" })).toBeTruthy();
    expect(bff).not.toHaveBeenCalledWith(`${base}scripts%2Frun.py`);
  });
});
