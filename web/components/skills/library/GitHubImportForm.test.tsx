// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bff } from "@/lib/client/bff";
import { GitHubImportForm } from "./GitHubImportForm";

vi.mock("@/lib/client/bff", () => ({ bff: vi.fn(), errorText: (e: Error) => e.message }));

const mockedBff = vi.mocked(bff);
const URL_ = "https://github.com/anthropics/skills/tree/main/skills/pdf";
const draft = { draftId: "d1", name: "pdf", description: "Work with PDFs", files: [] };

afterEach(() => {
  cleanup();
  mockedBff.mockReset();
});

describe("GitHubImportForm", () => {
  it("imports a public folder and hands the draft on for review", async () => {
    mockedBff.mockResolvedValue(draft);
    const onDraft = vi.fn();
    render(<GitHubImportForm roomId="r1" onDraft={onDraft} onCancel={() => {}} />);
    const button = screen.getByRole("button", { name: "Import" }) as HTMLButtonElement;
    fireEvent.change(screen.getByRole("textbox", { name: "Folder on GitHub" }), { target: { value: "github.com/anthropics" } });
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: ` ${URL_} ` } });
    fireEvent.click(button);
    await vi.waitFor(() => expect(onDraft).toHaveBeenCalledWith(draft));
    expect(mockedBff).toHaveBeenCalledWith("/bff/api/rooms/r1/skills/imports", { body: { url: URL_ } });
  });

  it("shows the server's reason when the folder isn't a valid skill", async () => {
    mockedBff.mockRejectedValue(new Error("The folder has no SKILL.md at its root."));
    const onDraft = vi.fn();
    render(<GitHubImportForm roomId="r1" onDraft={onDraft} onCancel={() => {}} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: URL_ } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The folder has no SKILL.md at its root.");
    expect(onDraft).not.toHaveBeenCalled();
  });
});
