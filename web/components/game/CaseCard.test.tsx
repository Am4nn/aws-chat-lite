// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { saveCardImage } from "./cardImage";
import { CaseCard } from "./CaseCard";
import { kase, openView } from "./fixtures";

vi.mock("./cardImage", () => ({ saveCardImage: vi.fn() }));

afterEach(cleanup);

const ended = openView({ status: "closed", clock: 1440, truth: { culprit: "pell", timeline: "22:40  The tin is taken." } });
const stat = (label: string) => screen.getByText(label).nextElementSibling?.textContent;

describe("CaseCard", () => {
  it("names the culprit and tells what really happened", () => {
    const view = openView({ status: "solved", clock: 1300, truth: { culprit: "pell", timeline: "22:40  The tin is taken.\n22:45  The book is ticked." } });
    render(<CaseCard kase={kase} view={view} onNewCase={() => {}} />);
    expect(screen.getByText("Old Pell")).toBeTruthy();
    expect(screen.getByText("The book is ticked.")).toBeTruthy();
  });

  it("counts only questions asked, not the stage directions for showing evidence", () => {
    const transcript = { theo: [
      { from: "you" as const, text: "When did you close?" }, { from: "them" as const, text: "Ten." },
      { from: "you" as const, text: "(You show them Mara's phone.)" }, { from: "them" as const, text: "Oh." },
    ] };
    render(<CaseCard kase={kase} view={{ ...ended, transcript }} onNewCase={() => {}} />);
    expect(stat("Questions asked")).toBe("1");
  });

  it("says so in the game when the card can't be saved", async () => {
    vi.mocked(saveCardImage).mockRejectedValue(new Error("canvas blocked"));
    render(<CaseCard kase={kase} view={ended} onNewCase={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Save card/ }));
    expect(await screen.findByRole("status")).toBeTruthy();
  });
});
