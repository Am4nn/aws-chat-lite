// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Accuse } from "./Accuse";
import { deduction, kase, openView } from "./fixtures";

afterEach(cleanup);

const view = openView({ deductions: [deduction("d1", "First line of reasoning."), deduction("d2", "Second line of reasoning.")] });

describe("Accuse", () => {
  it("allows the charge only with a suspect and at least two deductions", () => {
    const act = vi.fn(async () => null);
    render(<Accuse kase={kase} view={view} act={act} />);
    const confirm = () => screen.getByRole("button", { name: /^Charge/ }) as HTMLButtonElement;

    expect(confirm().disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /Old Pell/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /First line/ }));
    expect(confirm().disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /Second line/ }));
    expect(confirm().disabled).toBe(false);

    fireEvent.click(confirm());
    expect(act).toHaveBeenCalledWith({ kind: "accuse", who: "pell", deductions: ["d1", "d2"] });
  });

  it("an unproven charge says which strand is still loose", async () => {
    const charged = { ...view, accusations: [{ who: "pell" as const, deductions: ["d1", "d2"], result: "unproven" as const }] };
    const act = vi.fn(async () => ({ view: charged, effect: { note: "Nothing ties the money to him yet." } }));
    render(<Accuse kase={kase} view={view} act={act} />);
    fireEvent.click(screen.getByRole("radio", { name: /Old Pell/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /First line/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Second line/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Charge/ }));
    expect((await screen.findByRole("status")).textContent).toBe("Not enough proof to hold Old Pell. One hour lost. Nothing ties the money to him yet.");
  });
});
