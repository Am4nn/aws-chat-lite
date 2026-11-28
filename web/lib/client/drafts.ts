/**
 * Unsent composer text, one per chat or thread, kept for the tab's life. Storage can be full or blocked (a private
 * window), and a lost draft isn't worth an error, so failures are ignored.
 */
const keyOf = (id: string) => `draft:${id}`;

export function readDraft(id: string): string {
  try {
    return sessionStorage.getItem(keyOf(id)) ?? "";
  } catch {
    return "";
  }
}

export function saveDraft(id: string, text: string) {
  try {
    if (text) sessionStorage.setItem(keyOf(id), text);
    else sessionStorage.removeItem(keyOf(id));
  } catch {}
}
