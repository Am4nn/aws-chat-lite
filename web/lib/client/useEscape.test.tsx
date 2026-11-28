// @vitest-environment jsdom
import { fireEvent, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useEscape } from "./useEscape";

describe("useEscape", () => {
  it("hands Escape to the layer opened last, then to the one under it once that closes", () => {
    const under = vi.fn();
    const top = vi.fn();
    renderHook(() => useEscape(true, under));
    const opened = renderHook(({ active }) => useEscape(active, top), { initialProps: { active: true } });

    fireEvent.keyDown(window, { key: "Escape" });
    expect(top).toHaveBeenCalledOnce();
    expect(under).not.toHaveBeenCalled();

    opened.rerender({ active: false });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(under).toHaveBeenCalledOnce();
    expect(top).toHaveBeenCalledOnce();
  });
});
