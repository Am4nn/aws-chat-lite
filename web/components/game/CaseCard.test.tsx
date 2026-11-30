// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CaseCard } from "./CaseCard";
import { kase, openView } from "./fixtures";

afterEach(cleanup);

describe("CaseCard", () => {
  it("names the culprit and tells what really happened", () => {
    const view = openView({ status: "solved", clock: 1300, truth: { culprit: "pell", timeline: "22:40  The tin is taken.\n22:45  The book is ticked." } });
    render(<CaseCard kase={kase} view={view} onNewCase={() => {}} />);
    expect(screen.getByText("Old Pell")).toBeTruthy();
    expect(screen.getByText("The book is ticked.")).toBeTruthy();
  });
});
