"use client";

import { useEffect } from "react";
import { useReducedMotion } from "motion/react";
import { penScratch } from "./pen";

/**
 * Text that appears word by word: a reply being spoken, or the notebook writing a deduction (`pen`, with its scratch).
 * Screen readers get the whole text at once, and reduced motion shows it straight away.
 */
export function Reveal({ text, wordMs, pen = false }: { text: string; wordMs: number; pen?: boolean }) {
  const reduced = useReducedMotion();
  const words = text.split(" ");
  useEffect(() => {
    if (pen && !reduced) return penScratch((words.length * wordMs) / 1000);
  }, [pen, reduced, words.length, wordMs]);
  if (reduced) return text;
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden className={pen ? "hc-reveal is-pen" : "hc-reveal"}>
        {words.map((word, i) => <span key={i} style={{ animationDelay: `${i * wordMs}ms` }}>{word} </span>)}
      </span>
    </>
  );
}
