// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bff } from "@/lib/client/bff";
import type { Member, SkillDetail } from "@/lib/types";
import { roomAgent, roomSkill, skillFile } from "./fixtures";
import { SkillView } from "./SkillView";

const fake = vi.hoisted(() => ({ navigate: vi.fn(), refresh: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/client/bff", async (original) => ({ ...await original<object>(), bff: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: fake.refresh }) }));
vi.mock("@/components/shell/NavPending", () => ({ useNavigate: () => fake.navigate }));
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => fake.toast }));
vi.mock("./library/UpdateBanner", () => ({
  UpdateBanner: ({ skill, onUpdated }: { skill: { name: string }; onUpdated: (v: number) => void }) =>
    <button onClick={() => onUpdated(4)}>Update {skill.name}</button>,
}));
vi.mock("./library/ShareToLibraryButton", () => ({ ShareToLibraryButton: ({ name }: { name: string }) => <button>Share {name}</button> }));

const AGENTS = [roomAgent("agent", { builtIn: true }), roomAgent("scout"), roomAgent("critic", { tools: ["sandbox", "github"] })];
const MEMBERS = [{ userId: "u1", username: "aman" }, { userId: "u2", username: "bea" }] as Member[];
const at = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const detail = (over: Partial<SkillDetail["skill"]> = {}): SkillDetail => ({
  skill: roomSkill("pr-review", { requires: ["sandbox", "github"], agents: ["scout"], ...over }),
  versions: [{ version: 3, createdBy: "u1", createdAt: at(2) }, { version: 2, createdBy: "u2", createdAt: at(30) }, { version: 1, createdBy: "u1", createdAt: at(50) }],
  files: [skillFile("SKILL.md")],
});
let n = 0;
let roomId = "";

beforeEach(() => {
  // File texts are cached by URL for the page's life, so each test reads a room of its own.
  roomId = `r${++n}`;
  vi.mocked(bff).mockImplementation(async (path) => (path.includes("/file") ? { text: "# Steps" } : {}));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const show = (over: { canManage?: boolean; viewing?: number; detail?: SkillDetail } = {}) =>
  render(<SkillView roomId={roomId} detail={over.detail ?? detail()} viewing={over.viewing} agents={AGENTS} members={MEMBERS} canManage={over.canManage ?? true} />);
const api = (rest = "") => `/bff/api/rooms/${roomId}/skills/pr-review${rest}`;

describe("SkillView", () => {
  it("heads the page with the skill's name, line and version, and Edit for owners and admins", () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "pr-review" })).toBeTruthy();
    expect(screen.getByText("What pr-review is for")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Edit" }).getAttribute("href")).toBe(`/r/${roomId}/skill/pr-review/edit`);
    expect(screen.getByRole("link", { name: "Skills" }).getAttribute("href")).toBe(`/r/${roomId}/skills`);
  });

  it("previews the files of the version in use", async () => {
    show();
    expect(await screen.findByRole("heading", { name: "Steps" })).toBeTruthy();
    expect(bff).toHaveBeenCalledWith(api("/file?path=SKILL.md&version=3"));
  });

  it("lists the tools it needs, and warns about each agent using it without them", () => {
    show();
    const needs = screen.getByRole("region", { name: "Needs" });
    expect(within(needs).getByText("Sandbox")).toBeTruthy();
    expect(within(needs).getByText("GitHub")).toBeTruthy();
    expect(screen.getByRole("button", { name: "@scout doesn't have Sandbox, GitHub." })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /@critic doesn't have/ })).toBeNull();
  });

  it("turns the skill on for an agent at once, and back if the server refuses", async () => {
    show();
    const critic = screen.getByRole("switch", { name: "@critic" });
    await act(async () => fireEvent.click(critic));
    expect(bff).toHaveBeenCalledWith(api("/agents"), { method: "PUT", body: { agentIds: ["scout", "critic"] } });
    expect(critic.getAttribute("aria-checked")).toBe("true");

    vi.mocked(bff).mockRejectedValueOnce(new Error("Something went wrong."));
    const scout = screen.getByRole("switch", { name: "@scout" });
    await act(async () => fireEvent.click(scout));
    expect(bff).toHaveBeenLastCalledWith(api("/agents"), { method: "PUT", body: { agentIds: ["critic"] } });
    expect(scout.getAttribute("aria-checked")).toBe("true");
    expect(fake.toast).toHaveBeenCalledWith("Something went wrong.", "error");
  });

  it("lists the versions by who saved them, and goes back to an older one", async () => {
    show();
    const versions = screen.getByRole("region", { name: "Versions" });
    expect(within(versions).getByText("in use")).toBeTruthy();
    expect(within(versions).getByText("by bea · 1d ago")).toBeTruthy();
    expect(within(versions).getByRole("link", { name: "View v2" }).getAttribute("href")).toBe(`/r/${roomId}/skill/pr-review?version=2`);
    await act(async () => fireEvent.click(within(versions).getByRole("button", { name: "Use v2" })));
    expect(bff).toHaveBeenCalledWith(api("/rollback"), { body: { version: 2 } });
    expect(fake.refresh).toHaveBeenCalled();
    expect(fake.toast).toHaveBeenCalledWith("pr-review now uses v2");
  });

  it("marks an older version being viewed and previews its files", async () => {
    show({ viewing: 2 });
    expect(screen.getByText("Viewing v2")).toBeTruthy();
    await screen.findByRole("heading", { name: "Steps" });
    expect(bff).toHaveBeenCalledWith(api("/file?path=SKILL.md&version=2"));
  });

  it("deletes the skill once confirmed and goes back to the list", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Delete skill" }));
    const dialog = screen.getByRole("dialog", { name: "Delete pr-review?" });
    expect(within(dialog).getByText(/1 agent loses it/)).toBeTruthy();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Delete skill" })));
    expect(bff).toHaveBeenCalledWith(api(), { method: "DELETE", body: {} });
    expect(fake.navigate).toHaveBeenCalledWith(`/r/${roomId}/skills`, { replace: true });
  });

  it("shows members who uses it, with nothing to change", () => {
    show({ canManage: false });
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete skill" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Use v/ })).toBeNull();
    const usedBy = screen.getByRole("region", { name: "Used by" });
    expect(within(usedBy).getByText("@scout")).toBeTruthy();
    expect(within(usedBy).queryByText("@critic")).toBeNull();
  });

  it("lets owners and admins uninstall a library skill, which the library keeps", async () => {
    show({ detail: detail({ source: "global" }) });
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Uninstall" }));
    const dialog = screen.getByRole("dialog", { name: "Uninstall pr-review?" });
    expect(within(dialog).getByText(/1 agent loses it/)).toBeTruthy();
    expect(within(dialog).getByText(/The library keeps it/)).toBeTruthy();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Uninstall" })));
    expect(bff).toHaveBeenCalledWith(api(), { method: "DELETE", body: {} });
    expect(fake.toast).toHaveBeenCalledWith("pr-review uninstalled");
    expect(fake.navigate).toHaveBeenCalledWith(`/r/${roomId}/skills`, { replace: true });
    cleanup();
    show({ detail: detail({ source: "global" }), canManage: false });
    expect(screen.queryByRole("button", { name: "Uninstall" })).toBeNull();
  });

  it("marks a version drafted from private content", () => {
    show({ detail: detail({ private: true }) });
    expect(screen.getByRole("button", { name: /private content/ })).toBeTruthy();
  });

  it("offers owners and admins to share the room's own skill to the library", () => {
    show();
    expect(screen.getByRole("button", { name: "Share pr-review" })).toBeTruthy();
    cleanup();
    show({ canManage: false });
    expect(screen.queryByRole("button", { name: "Share pr-review" })).toBeNull();
    cleanup();
    show({ detail: detail({ source: "global" }) });
    expect(screen.queryByRole("button", { name: "Share pr-review" })).toBeNull();
  });

  it("an installed library skill offers its newer version to owners and admins, and refreshes once updated", () => {
    show({ detail: detail({ source: "global", pinned: 3, latest: 4 }) });
    fireEvent.click(screen.getByRole("button", { name: "Update pr-review" }));
    expect(fake.refresh).toHaveBeenCalled();
    cleanup();
    show({ detail: detail({ source: "global", pinned: 3, latest: 4 }), canManage: false });
    expect(screen.queryByRole("button", { name: "Update pr-review" })).toBeNull();
  });
});
