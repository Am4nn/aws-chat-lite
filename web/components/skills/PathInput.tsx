"use client";

import { useId, useState } from "react";
import { panelInput } from "@/components/ui/Field";

/** A path typed for a new or renamed file or folder. Enter takes it if `check` finds nothing wrong; Escape gives up. */
export function PathInput({ label, initial, check, onDone, onCancel }: {
  label: string; initial: string; check: (path: string) => string | null; onDone: (path: string) => void; onCancel: () => void;
}) {
  const [path, setPath] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  return (
    <div className="flex flex-col gap-1 p-1.5">
      <input
        autoFocus aria-label={label} aria-invalid={!!error} aria-describedby={error ? errorId : undefined}
        value={path} placeholder="docs/notes.md" autoComplete="off" autoCapitalize="none" spellCheck={false}
        onChange={(e) => { setPath(e.target.value); setError(null); }}
        onBlur={onCancel}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            // Handled here, so the phone overlay and anything else listening for Escape stay as they are.
            e.preventDefault();
            onCancel();
          } else if (e.key === "Enter") {
            e.preventDefault();
            const why = check(path);
            if (why) setError(why);
            else onDone(path.trim());
          }
        }}
        className={`${panelInput} h-8 font-mono text-[12.5px]`}
      />
      {error && <p id={errorId} role="alert" className="px-1 text-[11.5px] leading-snug text-danger">{error}</p>}
    </div>
  );
}
