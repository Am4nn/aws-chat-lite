type KeyLike = { key: string; ctrlKey: boolean; metaKey: boolean; defaultPrevented: boolean; target: unknown };
type ElementLike = {
  tagName?: string; closest?: (selector: string) => unknown; ownerDocument?: { querySelector: (selector: string) => unknown };
} | null;

const isTyping = (el: ElementLike) => ["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName ?? "") || !!el?.closest?.("[contenteditable]");

/**
 * A bare `/` focuses the composer, unless someone is typing somewhere, where it is just a slash. A dialog on top (the
 * image viewer, a modal) or a listener that already handled the key keeps it, since the composer is behind them.
 */
export function isComposerShortcut(e: KeyLike): boolean {
  const el = e.target as ElementLike;
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.defaultPrevented || isTyping(el)) return false;
  return !el?.ownerDocument?.querySelector('[aria-modal="true"]');
}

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
