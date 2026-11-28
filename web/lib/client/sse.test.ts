import { describe, expect, it } from "vitest";
import { createSseParser } from "./sse";

describe("createSseParser", () => {
  it("joins a frame split across chunks and skips comments", () => {
    const p = createSseParser();
    expect(p.push('id: 1\nevent: run\ndata: {"a"')).toEqual([]);
    expect(p.push(":1}\n\n: ka\n\n")).toEqual([{ id: "1", event: "run", data: '{"a":1}' }]);
  });

  it("parses CRLF the same", () => {
    expect(createSseParser().push('id: 2\r\nevent: run\r\ndata: {}\r\n\r\n')).toEqual([{ id: "2", event: "run", data: "{}" }]);
  });
  it("parses a CRLF whose \\r and \\n arrive in different chunks", () => {
    const p = createSseParser();
    expect(p.push("id: 3\r\ndata: {}\r")).toEqual([]);
    expect(p.push("\n\r")).toEqual([]);
    expect(p.push("\n")).toEqual([{ id: "3", event: "message", data: "{}" }]);
  });
  it("handles a chunk cut inside the blank-line separator", () => {
    const p = createSseParser();
    expect(p.push("id: 1\ndata: x\n")).toEqual([]);
    expect(p.push("\nid: 2\ndata: y\n\n")).toEqual([
      { id: "1", event: "message", data: "x" },
      { id: "2", event: "message", data: "y" },
    ]);
  });
});
