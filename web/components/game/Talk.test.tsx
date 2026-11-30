// @vitest-environment jsdom
import { act as flush, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/lib/game-types";
import { Talk } from "./Talk";
import { kase, openView, phone } from "./fixtures";

afterEach(cleanup);

const view = openView({ found: [phone] });
const never = () => new Promise<ActionResult | null>(() => {});

describe("Talk", () => {
  it("keeps focus on a suggested question while its answer is on the way", () => {
    render(<Talk kase={kase} view={view} who="theo" act={never} />);
    const question = screen.getByRole("button", { name: "When did you close?" });
    question.focus();
    fireEvent.click(question);
    expect(document.activeElement).toBe(question);
    expect(question.getAttribute("aria-disabled")).toBe("true");
  });

  it("leaves a typed question alone when a suggested one is asked", async () => {
    const act = vi.fn(async (): Promise<ActionResult> => ({ view, effect: {} }));
    render(<Talk kase={kase} view={view} who="theo" act={act} />);
    const box = screen.getByRole("textbox", { name: "Your question" }) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "Half written" } });
    await flush(async () => fireEvent.click(screen.getByRole("button", { name: "Who came by?" })));
    expect(box.value).toBe("Half written");
  });

  it("returns focus to Present evidence when the picker is put away with Escape or its own button", () => {
    render(<Talk kase={kase} view={view} who="theo" act={never} />);
    const present = screen.getByRole("button", { name: "Present evidence" });

    fireEvent.click(present);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.activeElement).toBe(present);

    fireEvent.click(present);
    screen.getByRole("button", { name: "Mara's phone" }).focus();
    fireEvent.click(present);
    expect(document.activeElement).toBe(present);
  });

  it("after showing evidence, moves on to the question box rather than back to Present evidence", async () => {
    const act = vi.fn(async (): Promise<ActionResult> => ({ view, effect: {} }));
    render(<Talk kase={kase} view={view} who="theo" act={act} />);

    fireEvent.click(screen.getByRole("button", { name: "Present evidence" }));
    await flush(async () => fireEvent.click(screen.getByRole("button", { name: "Mara's phone" })));

    expect(act).toHaveBeenCalledWith({ kind: "present", to: "theo", clue: "phone" });
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Your question" }));
  });
});
