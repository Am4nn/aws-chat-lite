// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bff, BffError } from "@/lib/client/bff";
import type { ApprovalMode } from "@/lib/types";
import { RoomSettings } from "./RoomSettings";

const toasts = vi.hoisted(() => vi.fn());
vi.mock("@/lib/client/bff", async (original) => ({ ...await original<object>(), bff: vi.fn() }));
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => toasts }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function settings(onModeChange = vi.fn()) {
  render(
    <RoomSettings
      roomId="r1" approvalTimeoutMin={60} approvalMode="ask" postCap={10} manage
      onChange={() => {}} onModeChange={onModeChange} onCapChange={() => {}}
    />,
  );
  return onModeChange;
}

const pressed = (label: string) => screen.getByRole("button", { name: label }).getAttribute("aria-pressed");

describe("RoomSettings", () => {
  it("shows the whole approvals label, with the mode buttons on a line of their own under it", () => {
    settings();
    const label = screen.getByText("Agent approvals");
    expect(label.className).not.toContain("truncate");
    expect(label.parentElement!.contains(screen.getByRole("group", { name: "Agent approvals" }))).toBe(false);
    expect(label.parentElement!.contains(screen.getByRole("button", { name: /^Ask: / }))).toBe(true);
  });

  it("switches the mode at once and sends one change, however often it is pressed while that is on its way", async () => {
    let answer!: (v: { approvalMode: ApprovalMode }) => void;
    vi.mocked(bff).mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const onModeChange = settings();
    fireEvent.click(screen.getByRole("button", { name: "Bypass" }));
    fireEvent.click(screen.getByRole("button", { name: "Bypass" }));
    fireEvent.click(screen.getByRole("button", { name: "Auto" }));
    expect(pressed("Bypass")).toBe("true");
    expect(bff).toHaveBeenCalledOnce();
    expect(bff).toHaveBeenCalledWith("/bff/api/rooms/r1/approval-mode", { method: "PUT", body: { mode: "bypass" } });
    await act(async () => answer({ approvalMode: "bypass" }));
    expect(onModeChange).toHaveBeenCalledWith("bypass");
  });

  it("goes back to the mode it had when the change is refused", async () => {
    vi.mocked(bff).mockRejectedValueOnce(new BffError(403, "Only an admin can change this."));
    const onModeChange = settings();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Auto" })));
    expect(pressed("Ask")).toBe("true");
    expect(onModeChange).not.toHaveBeenCalled();
    expect(toasts).toHaveBeenCalledWith("Only an admin can change this.", "error");
  });
});
