// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useCopy } from "./useCopy";

const toast = vi.fn();
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => toast }));

afterEach(() => {
  vi.unstubAllGlobals();
  toast.mockClear();
});

describe("useCopy", () => {
  it("says it couldn't copy where the page has no clipboard (plain http)", async () => {
    vi.stubGlobal("navigator", { clipboard: undefined });
    const { result } = renderHook(() => useCopy());
    await act(() => result.current.copy("hello"));
    expect(toast).toHaveBeenCalledWith("Couldn't copy that.", "error");
    expect(result.current.copied).toBe(false);
  });

  it("marks the text copied once the clipboard has it", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { result } = renderHook(() => useCopy());
    await act(() => result.current.copy("hello"));
    expect(writeText).toHaveBeenCalledWith("hello");
    expect(result.current.copied).toBe(true);
  });
});
