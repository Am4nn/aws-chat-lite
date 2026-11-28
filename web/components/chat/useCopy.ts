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
  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(() => setCopied(true), () => toast("Couldn't copy that.", "error"));
  return { copied, copy };
}
