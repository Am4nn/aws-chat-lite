"use client";

import { useLayoutEffect, useRef } from "react";

const INDENT = "  ";

/**
 * A plain text box for a skill's file, in monospace. Tab indents, as it does in any code editor; so that the keyboard
 * can still leave the box, Tab right after Escape moves focus on as usual.
 */
export function CodeArea({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const escaped = useRef(false);
  const caret = useRef<number | null>(null);

  // The new value replaces the box's text, which puts the caret at its end; it goes back to just after the indent.
  useLayoutEffect(() => {
    if (caret.current === null) return;
    box.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  return (
    <textarea
      ref={box} aria-label={label} value={value} spellCheck={false} autoCapitalize="none" autoComplete="off"
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        const leaving = escaped.current;
        escaped.current = e.key === "Escape";
        if (e.key !== "Tab" || e.shiftKey || leaving) return;
        e.preventDefault();
        const { selectionStart: start, selectionEnd: end } = e.currentTarget;
        caret.current = start + INDENT.length;
        onChange(value.slice(0, start) + INDENT + value.slice(end));
      }}
      className="block min-h-[420px] w-full resize-y bg-transparent p-3 font-mono text-[12.5px] leading-[1.6] text-text outline-none"
    />
  );
}
