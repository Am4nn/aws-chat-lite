import { describe, expect, it } from "vitest";
import { lineDiff } from "./lineDiff";

describe("lineDiff", () => {
  it("keeps shared lines and marks what was taken out and put in", () => {
    expect(lineDiff("a\nb\nc", "a\nB\nc\nd")).toEqual([
      { op: "same", text: "a" },
      { op: "del", text: "b" },
      { op: "add", text: "B" },
      { op: "same", text: "c" },
      { op: "add", text: "d" },
    ]);
  });
  it("treats a missing side as empty", () => {
    expect(lineDiff(undefined, "x")).toEqual([{ op: "add", text: "x" }]);
    expect(lineDiff("x", undefined)).toEqual([{ op: "del", text: "x" }]);
  });
  it("shows a file too long to match line by line as all out, then all in", () => {
    const big = Array.from({ length: 3000 }, (_, i) => `line ${i}`).join("\n");
    const rows = lineDiff(big, `${big}\nmore`);
    expect(rows).toHaveLength(6001);
    expect(rows[0].op).toBe("del");
    expect(rows[6000]).toEqual({ op: "add", text: "more" });
  });
});
