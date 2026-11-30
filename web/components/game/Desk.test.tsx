// @vitest-environment jsdom
import { act as flush, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/lib/game-types";
import { Desk } from "./Desk";
import { confession, deduction, kase, ledger, openView, phone } from "./fixtures";

afterEach(cleanup);

const view = openView({ found: [phone, ledger] });
const bag = (title: string) => screen.getByRole("button", { name: new RegExp(`^${title}`) });

function drag(from: HTMLElement, to: HTMLElement) {
  fireEvent.pointerDown(from, { pointerType: "mouse", button: 0, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 90, clientY: 60 });
  fireEvent.pointerUp(to, { pointerType: "mouse", clientX: 300, clientY: 60 });
  fireEvent.pointerUp(window, { pointerType: "mouse" });
}

describe("Desk", () => {
  it("links the clue dropped onto another, and the notebook writes the deduction", async () => {
    const found = deduction("d1", "Theo asked for the key, then his own debt vanished from the ledger.");
    const act = vi.fn(async (): Promise<ActionResult> => ({ view: { ...view, deductions: [found] }, effect: { deduction: found } }));
    render(<Desk kase={kase} view={view} act={act} onAccuse={() => {}} />);

    await flush(async () => drag(bag("Mara's phone"), bag("The ledger")));

    expect(act).toHaveBeenCalledWith({ kind: "link", a: "phone", b: "ledger" });
    expect(await screen.findByText(found.text)).toBeTruthy();
  });

  it("links two clues picked one after the other, for touch and keyboard", async () => {
    const act = vi.fn(async (): Promise<ActionResult> => ({ view, effect: { note: "doesn't add up" } }));
    render(<Desk kase={kase} view={view} act={act} onAccuse={() => {}} />);

    fireEvent.click(bag("The ledger"));
    await flush(async () => fireEvent.click(bag("Mara's phone")));

    expect(act).toHaveBeenCalledWith({ kind: "link", a: "ledger", b: "phone" });
    expect(await screen.findByText("doesn't add up")).toBeTruthy();
  });

  it("writes out only a new deduction; ones already in the notebook are plain text", () => {
    const old = deduction("d0", "An older line of reasoning.");
    render(<Desk kase={kase} view={{ ...view, deductions: [old] }} act={vi.fn()} onAccuse={() => {}} />);
    expect(screen.getByText(old.text).className).not.toContain("sr-only");
  });

  it("keeps an outline in the tray for every clue still to examine", () => {
    render(<Desk kase={kase} view={view} act={vi.fn()} onAccuse={() => {}} />);
    expect(screen.getByRole("listitem", { name: /The drawer, not examined/ })).toBeTruthy();
  });

  it("says how much is left to uncover by talking, without naming it", () => {
    const { rerender } = render(<Desk kase={kase} view={view} act={vi.fn()} onAccuse={() => {}} />);
    expect(screen.getByText("2 more to uncover by talking")).toBeTruthy();
    rerender(<Desk kase={kase} view={{ ...view, found: [phone, ledger, confession] }} act={vi.fn()} onAccuse={() => {}} />);
    expect(screen.getByText("1 more to uncover by talking")).toBeTruthy();
  });

  it("counts an object turned up by talking as uncovered, not only testimony", () => {
    const ash: typeof confession = { id: "wrappers", title: "Ash", kind: "object", body: "Burned bands." };
    render(<Desk kase={kase} view={{ ...view, found: [phone, ledger, ash] }} act={vi.fn()} onAccuse={() => {}} />);
    expect(screen.getByText("1 more to uncover by talking")).toBeTruthy();
  });

  it("drops the line once everything residents can give up has been found", () => {
    const count = { ...confession, id: "banding", title: "A count" };
    render(<Desk kase={kase} view={{ ...view, found: [phone, ledger, confession, count] }} act={vi.fn()} onAccuse={() => {}} />);
    expect(screen.queryByText(/more to uncover/)).toBeNull();
  });
});
