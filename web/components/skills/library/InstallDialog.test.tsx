// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bff } from "@/lib/client/bff";
import type { Agent } from "@/lib/types";
import { InstallDialog } from "./InstallDialog";

vi.mock("@/lib/client/bff", () => ({ bff: vi.fn(), errorText: (e: Error) => e.message }));
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => () => {} }));

const agent = (agentId: string, name: string) => ({ agentId, name } as Agent);
const AGENTS = [agent("a0", "agent"), agent("a1", "reviewer")];
const mockedBff = vi.mocked(bff);
const installed = { name: "pr-review", skillId: "s1", source: "global", pinned: 2, latest: 3, description: "", requires: [], agents: ["a1"] };

afterEach(() => {
  cleanup();
  mockedBff.mockReset();
});

const open = (over: Partial<Parameters<typeof InstallDialog>[0]> = {}) => {
  const onInstalled = vi.fn();
  render(
    <InstallDialog
      open roomId="r1" name="pr-review" versions={[3, 2, 1]} version={3} agents={AGENTS} taken={[]}
      onClose={() => {}} onInstalled={onInstalled} {...over}
    />,
  );
  return onInstalled;
};

describe("InstallDialog", () => {
  it("installs the chosen version for the ticked agents, none ticked at first", async () => {
    mockedBff.mockResolvedValue({ skill: installed });
    const onInstalled = open();
    expect(screen.getByRole("dialog", { name: "Install pr-review" })).toBeTruthy();
    expect(screen.getAllByRole("checkbox").every((c) => !(c as HTMLInputElement).checked)).toBe(true);
    expect(screen.queryByRole("textbox", { name: "Name in this room" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Version" }), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "@reviewer" }));
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await vi.waitFor(() => expect(onInstalled).toHaveBeenCalledWith(installed));
    expect(mockedBff).toHaveBeenCalledWith("/bff/api/rooms/r1/skills/install", {
      body: { name: "pr-review", version: 2, agentIds: ["a1"] },
    });
  });

  it("calls the highest version the latest, whatever order the versions come in", () => {
    open({ versions: [1, 2, 3], version: 3 });
    const options = [...(screen.getByRole("combobox", { name: "Version" }) as HTMLSelectElement).options].map((o) => o.textContent);
    expect(options).toEqual(["v1", "v2", "v3 · latest"]);
  });

  it("takes a local name only by the server's rule", () => {
    open({ taken: ["pr-review"] });
    const install = screen.getByRole("button", { name: "Install" }) as HTMLButtonElement;
    fireEvent.change(screen.getByRole("textbox", { name: "Name in this room" }), { target: { value: "pr--review" } });
    expect(install.disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: "Name in this room" }), { target: { value: "pr-review-" } });
    expect(install.disabled).toBe(true);
  });

  it("asks for a local name when the room already uses this one", async () => {
    mockedBff.mockResolvedValue({ skill: { ...installed, name: "pr-review-2" } });
    open({ taken: ["pr-review"] });
    const install = screen.getByRole("button", { name: "Install" }) as HTMLButtonElement;
    const local = screen.getByRole("textbox", { name: "Name in this room" });
    expect(install.disabled).toBe(true);
    fireEvent.change(local, { target: { value: "Pr Review 2" } });
    expect((local as HTMLInputElement).value).toBe("pr-review-2");
    fireEvent.click(install);
    await vi.waitFor(() => expect(mockedBff).toHaveBeenCalledWith("/bff/api/rooms/r1/skills/install", {
      body: { name: "pr-review", version: 3, asName: "pr-review-2", agentIds: [] },
    }));
  });

  it("keeps the dialog open with the server's reason when it refuses", async () => {
    mockedBff.mockRejectedValue(new Error("This room has 50 skills, the most it can have."));
    const onInstalled = open();
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect((await screen.findByRole("alert")).textContent).toBe("This room has 50 skills, the most it can have.");
    expect(onInstalled).not.toHaveBeenCalled();
  });
});
