// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bff } from "@/lib/client/bff";
import { roomSkill } from "./fixtures";
import { SkillsSection } from "./SkillsSection";

vi.mock("@/lib/client/bff", () => ({ bff: vi.fn(), errorText: String }));
vi.mock("@/lib/client/LiveProvider", () => ({ useLiveEvent: () => {} }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => toast }));

afterEach(() => {
  cleanup();
  vi.mocked(bff).mockReset();
});

describe("SkillsSection", () => {
  it("lists the room's skills, each linking to its page with its version and how many agents use it", async () => {
    vi.mocked(bff).mockResolvedValue({
      skills: [roomSkill("pr-review", { agents: ["scout", "critic"] }), roomSkill("notes", { source: "global", pinned: 1, latest: 2 })],
    });
    render(<SkillsSection roomId="r1" />);
    const link = await screen.findByRole("link", { name: /pr-review/ });
    expect(link.getAttribute("href")).toBe("/r/r1/skill/pr-review");
    expect(within(link).getByText("What pr-review is for")).toBeTruthy();
    expect(within(link).getByText("v3")).toBeTruthy();
    expect(within(link).getByRole("img", { name: "Used by 2 agents" })).toBeTruthy();
    expect(within(screen.getByRole("link", { name: /notes/ })).getByRole("img", { name: "From the library" })).toBeTruthy();
    expect(screen.getByText("2 of 50")).toBeTruthy();
    expect(bff).toHaveBeenCalledWith("/bff/api/rooms/r1/skills");
  });

  it("marks an installed skill the library has a newer version of, and one drafted from private content", async () => {
    vi.mocked(bff).mockResolvedValue({
      skills: [roomSkill("notes", { source: "global", pinned: 1, latest: 2 }), roomSkill("secret", { private: true }), roomSkill("plain")],
    });
    render(<SkillsSection roomId="r3" />);
    const notes = await screen.findByRole("link", { name: /notes/ });
    expect(within(notes).getByRole("img", { name: "Update available: v2" })).toBeTruthy();
    expect(within(screen.getByRole("link", { name: /secret/ })).getByRole("img", { name: /private content/ })).toBeTruthy();
    const plain = screen.getByRole("link", { name: /plain/ });
    expect(within(plain).queryByRole("img", { name: /Update available|private content/ })).toBeNull();
  });

  it("opens the skills page from its title row", async () => {
    vi.mocked(bff).mockResolvedValue({ skills: [] });
    render(<SkillsSection roomId="r2" />);
    expect(await screen.findByText("No skills yet.")).toBeTruthy();
    const title = screen.getByRole("heading", { level: 2, name: "Skills" }).parentElement!;
    expect(within(title).getByRole("link", { name: "Open skills" }).getAttribute("href")).toBe("/r/r2/skills");
  });
});
