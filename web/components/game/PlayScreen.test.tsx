// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BffError } from "@/lib/client/bff";
import { act, startPlay } from "@/lib/client/game";
import type { Action, ActionResult } from "@/lib/game-types";
import { PlayScreen } from "./PlayScreen";
import { kase, openView } from "./fixtures";

vi.mock("@/lib/client/game", () => ({ act: vi.fn(), startPlay: vi.fn() }));

const CLOSED = "Hollow Creek is closed until next month.";
const REPLY = "Ten sharp, constable. Same as every night.";

beforeEach(() => {
  vi.mocked(act).mockReset();
});
afterEach(cleanup);

function talkToTheo() {
  render(<PlayScreen game={{ case: kase, latest: openView(), open: true }} />);
  fireEvent.click(screen.getByRole("button", { name: /The Lantern/ }));
  fireEvent.click(screen.getByRole("button", { name: /Talk to Theo Bramble/ }));
}

describe("PlayScreen", () => {
  it("asks a suggested question and shows the reply", async () => {
    vi.mocked(act).mockImplementation(async (_playId: string, a: Action): Promise<ActionResult> => ({
      view: openView({ clock: 1090, transcript: { theo: [{ from: "you", text: a.kind === "ask" ? a.text : "" }, { from: "them", text: REPLY }] } }),
      reply: { from: "theo", text: REPLY },
      effect: {},
    }));
    talkToTheo();

    fireEvent.click(screen.getByRole("button", { name: "When did you close?" }));

    expect(act).toHaveBeenCalledWith("p1", { kind: "ask", to: "theo", text: "When did you close?" });
    expect(await screen.findByText(REPLY)).toBeTruthy();
  });

  it("won't send a question over 200 characters", () => {
    talkToTheo();
    const send = () => screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement;
    const box = screen.getByRole("textbox", { name: "Your question" });

    fireEvent.change(box, { target: { value: "a".repeat(200) } });
    expect(send().disabled).toBe(false);
    fireEvent.change(box, { target: { value: "a".repeat(201) } });
    expect(send().disabled).toBe(true);
    expect(screen.getByText("201/200")).toBeTruthy();
  });

  it("tells the player when the town is closed", async () => {
    vi.mocked(startPlay).mockRejectedValue(new BffError(409, CLOSED));
    render(<PlayScreen game={{ case: kase, latest: null, open: true }} />);

    fireEvent.click(screen.getByRole("button", { name: "Take the case" }));

    expect(await screen.findByText(CLOSED)).toBeTruthy();
  });
});
