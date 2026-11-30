// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { TopBar } from "./TopBar";

afterEach(cleanup);

describe("TopBar", () => {
  it("links home and shows the town clock", () => {
    render(<TopBar title="The Lost Bell" clock={1300} bagged={2} />);
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/");
    expect(screen.getByText("21:40")).toBeTruthy();
  });

  it("shows midnight as 24:00", () => {
    render(<TopBar title="The Lost Bell" clock={1440} bagged={0} />);
    expect(screen.getByText("24:00")).toBeTruthy();
  });
});
