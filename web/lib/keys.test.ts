import { describe, it, expect } from "vitest";
import { isComposerShortcut, isPaletteShortcut } from "./keys";

type Key = { key?: string; ctrlKey?: boolean; metaKey?: boolean; tag?: string; palette?: boolean; handled?: boolean; dialog?: boolean };
const key = (o: Key) => ({
  key: o.key ?? "k",
  ctrlKey: !!o.ctrlKey,
  metaKey: !!o.metaKey,
  defaultPrevented: !!o.handled,
  target: {
    tagName: o.tag ?? "BODY",
    closest: (sel: string) => (o.palette && sel === "[cmdk-root]" ? {} : null),
    ownerDocument: { querySelector: (sel: string) => (o.dialog && sel === '[aria-modal="true"]' ? {} : null) },
  },
});

describe("isPaletteShortcut", () => {
  it("Ctrl K and Cmd K open the palette", () => {
    expect(isPaletteShortcut(key({ ctrlKey: true }))).toBe(true);
    expect(isPaletteShortcut(key({ metaKey: true, key: "K" }))).toBe(true);
  });
  it("K alone does nothing", () => expect(isPaletteShortcut(key({}))).toBe(false));
  it("is ignored while typing in another field, but works inside the palette", () => {
    expect(isPaletteShortcut(key({ ctrlKey: true, tag: "TEXTAREA" }))).toBe(false);
    expect(isPaletteShortcut(key({ ctrlKey: true, tag: "INPUT" }))).toBe(false);
    expect(isPaletteShortcut(key({ ctrlKey: true, tag: "INPUT", palette: true }))).toBe(true);
  });
});

describe("isComposerShortcut", () => {
  it("/ outside a field focuses the composer", () => expect(isComposerShortcut(key({ key: "/" }))).toBe(true));
  it("is ignored while typing, with a modifier, or on another key", () => {
    expect(isComposerShortcut(key({ key: "/", tag: "TEXTAREA" }))).toBe(false);
    expect(isComposerShortcut(key({ key: "/", tag: "INPUT" }))).toBe(false);
    expect(isComposerShortcut(key({ key: "/", ctrlKey: true }))).toBe(false);
    expect(isComposerShortcut(key({ key: "a" }))).toBe(false);
  });
  it("is ignored once something else handled the key, or while a dialog covers the composer", () => {
    expect(isComposerShortcut(key({ key: "/", handled: true }))).toBe(false);
    expect(isComposerShortcut(key({ key: "/", dialog: true }))).toBe(false);
  });
});
