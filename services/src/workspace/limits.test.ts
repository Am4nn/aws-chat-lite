import { describe, expect, it } from "vitest";
import { sandboxCostMicros, SKIPPED_DIRS } from "./limits.js";

describe("SKIPPED_DIRS", () => {
  it("never syncs the skills' copies back to the room", () => {
    expect(SKIPPED_DIRS).toContain(".skills");
  });

  // Seen live: the sandbox's own IPython profile and Node scaffolding showed up in a room's files.
  it("never syncs the sandbox's own interpreter folders", () => {
    expect(SKIPPED_DIRS).toEqual(expect.arrayContaining([".ipython", "nodejs-js-execution", "nodejs-ts-execution"]));
  });
});

describe("sandboxCostMicros", () => {
  it("charges at least one second and rounds up", () => {
    expect(sandboxCostMicros(0)).toBe(61);
    expect(sandboxCostMicros(1000)).toBe(61);
    expect(sandboxCostMicros(1001)).toBe(122);
  });
});
