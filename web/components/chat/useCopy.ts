import { useEffect, useState } from "react";
import { useToast } from "@/components/overlays/Toast";

const COPIED_MS = 1500;

/** Copies text to the clipboard; `copied` stays true for a moment afterwards, so the button can say it worked. */
export function useCopy() {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  // The clipboard exists only on secure pages (https or localhost), so on plain http there is none to call.
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      toast("Couldn't copy that.", "error");
    }
  }
  return { copied, copy };
}
