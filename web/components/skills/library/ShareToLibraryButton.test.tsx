// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bff } from "@/lib/client/bff";
import { ShareToLibraryButton } from "./ShareToLibraryButton";

const toasts = vi.hoisted(() => vi.fn());
vi.mock("@/lib/client/bff", () => ({ bff: vi.fn(), errorText: (e: Error) => e.message }));
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => toasts }));

const mockedBff = vi.mocked(bff);

afterEach(() => {
  cleanup();
  mockedBff.mockReset();
  toasts.mockReset();
});

describe("ShareToLibraryButton", () => {
  it("sends the skill for an admin's review, then says it was sent", async () => {
    mockedBff.mockResolvedValue({ requestId: "q1" });
    render(<ShareToLibraryButton roomId="r1" name="pr-review" />);
    fireEvent.click(screen.getByRole("button", { name: "Share to library" }));
    const sent = await screen.findByRole("button", { name: "Sent for review" });
    expect((sent as HTMLButtonElement).disabled).toBe(true);
    expect(mockedBff).toHaveBeenCalledWith("/bff/api/rooms/r1/skills/pr-review/publish", { body: {} });
    expect(toasts).toHaveBeenCalledWith("Sent to the library for an admin's review");
  });

  it("says why when the request is refused, and can be tried again", async () => {
    mockedBff.mockRejectedValue(new Error("This version is already waiting for review."));
    render(<ShareToLibraryButton roomId="r1" name="pr-review" />);
    fireEvent.click(screen.getByRole("button", { name: "Share to library" }));
    await vi.waitFor(() => expect(toasts).toHaveBeenCalledWith("This version is already waiting for review.", "error"));
    expect((screen.getByRole("button", { name: "Share to library" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
