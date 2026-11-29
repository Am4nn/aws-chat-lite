// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bff } from "@/lib/client/bff";
import type { RoomSkill } from "@/lib/types";
import { UpdateBanner } from "./UpdateBanner";

vi.mock("@/lib/client/bff", () => ({ bff: vi.fn(), errorText: String }));
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => () => {} }));

const mockedBff = vi.mocked(bff);
let n = 0;
const skill = (over: Partial<RoomSkill> = {}): RoomSkill => ({
  name: `pr-review-${++n}`, skillId: "s1", source: "global", pinned: 2, latest: 3, description: "", requires: [], agents: [], ...over,
});

afterEach(() => {
  cleanup();
  mockedBff.mockReset();
  localStorage.clear();
});

describe("UpdateBanner", () => {
  it("shows nothing for a room's own skill or one on the latest version", () => {
    const { container } = render(<UpdateBanner roomId="r1" skill={skill({ source: "room" })} onUpdated={() => {}} />);
    render(<UpdateBanner roomId="r1" skill={skill({ pinned: 3 })} onUpdated={() => {}} />);
    expect(container.textContent).toBe("");
    expect(screen.queryByText(/Update available/)).toBeNull();
  });

  it("shows what changed between the pinned and the latest version", async () => {
    const s = skill();
    mockedBff.mockResolvedValue({ files: [{ path: "SKILL.md", change: "changed", before: "old", after: "new" }] });
    render(<UpdateBanner roomId="r1" skill={s} onUpdated={() => {}} />);
    expect(screen.getByText("Update available: v3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "What changed" }));
    expect(await screen.findByRole("region", { name: "SKILL.md, changed" })).toBeTruthy();
    expect(mockedBff).toHaveBeenCalledWith(`/bff/api/rooms/r1/skills/${s.name}/diff?from=2&to=3`);
  });

  it("loads a file too big for the diff from the pinned and the latest version", async () => {
    const s = skill();
    mockedBff.mockImplementation(async (url) => (url.includes("/diff")
      ? { files: [{ path: "big.md", change: "changed", omitted: true }] }
      : { text: url.endsWith("version=2") ? "old" : "new" }));
    render(<UpdateBanner roomId="r1" skill={s} onUpdated={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "What changed" }));
    fireEvent.click(await screen.findByRole("button", { name: "Load big.md" }));
    await vi.waitFor(() => expect(mockedBff).toHaveBeenCalledWith(`/bff/api/rooms/r1/skills/${s.name}/file?path=big.md&version=3`));
    expect(mockedBff).toHaveBeenCalledWith(`/bff/api/rooms/r1/skills/${s.name}/file?path=big.md&version=2`);
  });

  it("re-pins to the latest version on Update", async () => {
    const s = skill();
    const onUpdated = vi.fn();
    mockedBff.mockResolvedValue({});
    render(<UpdateBanner roomId="r1" skill={s} onUpdated={onUpdated} />);
    fireEvent.click(screen.getByRole("button", { name: "Update" }));
    await vi.waitFor(() => expect(onUpdated).toHaveBeenCalledWith(3));
    expect(mockedBff).toHaveBeenCalledWith(`/bff/api/rooms/r1/skills/${s.name}/update`, { body: { version: 3 } });
  });

  it("stays quiet after Stay until a newer version comes out", () => {
    const s = skill();
    render(<UpdateBanner roomId="r1" skill={s} onUpdated={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    expect(screen.queryByText(/Update available/)).toBeNull();
    cleanup();
    render(<UpdateBanner roomId="r1" skill={s} onUpdated={() => {}} />);
    expect(screen.queryByText(/Update available/)).toBeNull();
    cleanup();
    render(<UpdateBanner roomId="r1" skill={{ ...s, latest: 4 }} onUpdated={() => {}} />);
    expect(screen.getByText("Update available: v4")).toBeTruthy();
  });
});
