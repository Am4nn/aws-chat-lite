// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMarkRead } from "./useMarkRead";

const request = vi.fn();
const socket = { request };
let status = "open";
vi.mock("@/lib/client/LiveProvider", () => ({ useLive: () => socket, useLiveStatus: () => status }));

type Args = Parameters<typeof useMarkRead>[0];
const args = (over: Partial<Args> = {}): Args => ({ roomId: "r1", chatId: "t1", newest: 5, atNewest: true, ...over });

beforeEach(() => { vi.useFakeTimers(); request.mockReset().mockResolvedValue({}); status = "open"; });
afterEach(() => vi.useRealTimers());

describe("useMarkRead", () => {
  it("reads up to the newest message once the chat has been in view for a moment", async () => {
    renderHook(() => useMarkRead(args()));
    expect(request).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(request).toHaveBeenCalledWith("read", { roomId: "r1", chatId: "t1", seq: 5 });
  });

  it("waits while scrolled up or while the socket is down", async () => {
    renderHook(() => useMarkRead(args({ atNewest: false })));
    status = "connecting";
    renderHook(() => useMarkRead(args()));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(request).not.toHaveBeenCalled();
  });

  it("tries again after a refusal", async () => {
    request.mockRejectedValueOnce(new Error("no"));
    renderHook(() => useMarkRead(args()));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(request).toHaveBeenCalledTimes(2);
  });
});
