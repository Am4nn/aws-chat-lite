type KeyLike = { key: string; ctrlKey: boolean; metaKey: boolean; target: unknown };
type ElementLike = { tagName?: string; closest?: (selector: string) => unknown } | null;

const isTyping = (el: ElementLike) => ["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName ?? "") || !!el?.closest?.("[contenteditable]");

/** A bare `/` focuses the composer, unless someone is typing somewhere, where it is just a slash. */
export const isComposerShortcut = (e: KeyLike): boolean => e.key === "/" && !e.ctrlKey && !e.metaKey && !isTyping(e.target as ElementLike);

/**
 * Ctrl K (Cmd K on a Mac) toggles the command palette. While someone is typing in another field the shortcut is left
 * alone, so it never steals a keystroke from them; inside the palette's own input it still closes the palette.
 */
export function isPaletteShortcut(e: KeyLike): boolean {
  if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey)) return false;
  const el = e.target as ElementLike;
  const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName ?? "");
  return !typing || !!el?.closest?.("[cmdk-root]");
}
