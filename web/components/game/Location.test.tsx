// @vitest-environment jsdom
import { act as flush, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ActionResult } from "@/lib/game-types";
import { Location } from "./Location";
import { kase, ledger, openView } from "./fixtures";

afterEach(cleanup);

const never = () => new Promise<ActionResult | null>(() => {});

describe("Location", () => {
  it("keeps focus on the clue being examined while the town clock moves", () => {
    render(<Location kase={kase} view={openView()} place="post" act={never} onTalk={() => {}} />);
    const drawer = screen.getByRole("button", { name: /The drawer/ });
    drawer.focus();
    fireEvent.click(drawer);
    expect(document.activeElement).toBe(drawer);
    expect(drawer.getAttribute("aria-busy")).toBe("true");
  });

  it("holds Tab inside the clue card, and gives focus back to the clue when it closes", async () => {
    render(<Location kase={kase} view={openView({ found: [ledger] })} place="post" act={never} onTalk={() => {}} />);
    const tag = screen.getByRole("button", { name: /The ledger/ });
    tag.focus();
    await flush(async () => fireEvent.click(tag));

    const dialog = screen.getByRole("dialog", { name: "The ledger" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const bagIt = screen.getByRole("button", { name: "Bag it" });
    expect(document.activeElement).toBe(bagIt);
    // fireEvent returns false once the handler has kept the browser from moving focus out of the card.
    expect(fireEvent.keyDown(bagIt, { key: "Tab" })).toBe(false);
    expect(fireEvent.keyDown(bagIt, { key: "Tab", shiftKey: true })).toBe(false);
    expect(document.activeElement).toBe(bagIt);

    fireEvent.click(bagIt);
    expect(document.activeElement).toBe(tag);
  });
});
