import { describe, expect, it } from "vitest";
import { sandboxCostMicros, SKIPPED_DIRS } from "./limits.js";

describe("SKIPPED_DIRS", () => {
  it("never syncs the skills' copies back to the room", () => {
    expect(SKIPPED_DIRS).toContain(".skills");
  });
});

describe("sandboxCostMicros", () => {
  it("charges at least one second and rounds up", () => {
    expect(sandboxCostMicros(0)).toBe(61);
    expect(sandboxCostMicros(1000)).toBe(61);
    expect(sandboxCostMicros(1001)).toBe(122);
  });
});
