import { useEffect, useState } from "react";
import { bff, errorText } from "@/lib/client/bff";
import { useToast } from "@/components/overlays/Toast";

/** One skill file's text from `url` (a `.../file?path=` route), null while it loads or when there is no url. */
export function useSkillText(url: string | null): string | null {
  const toast = useToast();
  const [loaded, setLoaded] = useState<{ url: string; text: string } | null>(null);
  useEffect(() => {
    if (!url) return;
    let current = true;
    bff<{ text: string }>(url).then(
      ({ text }) => current && setLoaded({ url, text }),
      (e) => current && toast(errorText(e), "error"),
    );
    return () => { current = false; };
  }, [url, toast]);
  return loaded?.url === url ? loaded.text : null;
}
