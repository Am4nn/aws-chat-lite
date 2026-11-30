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
});
