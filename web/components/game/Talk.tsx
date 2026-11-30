"use client";

import { useEffect, useRef, useState } from "react";
import type { Action, ActionResult, CasePublic, PlayView, ResidentId } from "@/lib/game-types";
import { useEscape } from "@/lib/client/useEscape";
import { Reveal } from "./Reveal";

const MAX_QUESTION = 200;
const SPOKEN_WORD_MS = 45;

type Picker = "present" | "confront";

/** A conversation with one resident: their portrait, what's been said, and the verbs (ask, present, confront). */
export function Talk({ kase, view, who, act }: {
  kase: CasePublic; view: PlayView; who: ResidentId; act: (a: Action) => Promise<ActionResult | null>;
}) {
  const resident = kase.residents.find((r) => r.id === who)!;
  const place = kase.locations.find((l) => l.id === resident.location)?.name;
  const lines = view.transcript[who] ?? [];
  const claims = view.claims[who] ?? [];
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [spoken, setSpoken] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState<string[]>([]);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [claim, setClaim] = useState<string | null>(null);
  const log = useRef<HTMLOListElement>(null);
  useEscape(picker !== null, () => setPicker(null));

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [lines.length, pending]);

  const send = async (a: Action) => {
    setPicker(null);
    setClaim(null);
    setPending(true);
    const r = await act(a);
    setPending(false);
    if (r?.reply) setSpoken(r.reply.text);
    setUnlocked(r?.effect.unlocked ?? []);
    return r;
  };

  const ask = async (text: string) => {
    if (await send({ kind: "ask", to: who, text })) setQuestion("");
  };

  const asked = new Set(lines.filter((l) => l.from === "you").map((l) => l.text));
  const tooLong = question.length > MAX_QUESTION;
  const newlyFound = view.found.filter((c) => unlocked.includes(c.id));

  return (
    <div className="hc-talk">
      <img src={`/game-art/loc-${resident.location}.webp`} alt="" className="hc-talk-backdrop" />
      <figure className="hc-portrait">
        <img src={`/game-art/portrait-${who}.webp`} alt={`Portrait of ${resident.name}`} width={800} height={1000} />
        <figcaption><strong>{resident.name}</strong><span>{place}</span></figcaption>
      </figure>

      <section className="hc-sheet" aria-label={`Interview with ${resident.name}`}>
        <header className="hc-sheet-head">
          <p className="hc-form-head">Interview notes</p>
          <h1>{resident.name}</h1>
          {view.cold.includes(who) && <p className="hc-sheet-cold">holds a grudge since your wrong charge</p>}
        </header>

        <ol ref={log} className="hc-log" aria-live="polite">
          {lines.length === 0 && <li className="hc-pencil">Ask a question, or show {resident.name} what you&apos;ve found. Each costs ten minutes.</li>}
          {lines.map((line, i) => {
            const stage = line.from === "you" && line.text.startsWith("(");
            const isNew = line.from === "them" && i === lines.length - 1 && line.text === spoken;
            return (
              <li key={i} className={stage ? "is-stage" : line.from === "you" ? "is-you" : "is-them"}>
                {line.from === "them" && <span className="hc-log-who">{resident.name}</span>}
                {isNew ? <Reveal text={line.text} wordMs={SPOKEN_WORD_MS} /> : line.text}
              </li>
            );
          })}
          {pending && <li className="hc-log-pending">{resident.name} thinks it over<span aria-hidden>…</span></li>}
        </ol>

        {newlyFound.length > 0 && (
          <p role="status" className="hc-unlocked">New evidence: {newlyFound.map((c) => c.title).join(", ")}. It&apos;s on your desk.</p>
        )}

        <div className="hc-asks">
          {resident.suggested.map((q) => (
            <button key={q} type="button" className="hc-ask" disabled={pending} onClick={() => void ask(q)} data-asked={asked.has(q) || undefined}>
              <span aria-hidden className="hc-box" />{q}
            </button>
          ))}
        </div>

        <form className="hc-own" onSubmit={(e) => { e.preventDefault(); void ask(question.trim()); }}>
          <input aria-label="Your question" placeholder="Ask your own…" value={question} onChange={(e) => setQuestion(e.target.value)} />
          <span className={tooLong ? "hc-count is-over" : "hc-count"}>{question.length}/{MAX_QUESTION}</span>
          <button type="submit" className="hc-small-stamp" disabled={pending || tooLong || !question.trim()}>Ask</button>
        </form>

        <div className="hc-verbs">
          <button type="button" className="hc-small-stamp" aria-expanded={picker === "present"} disabled={pending} onClick={() => setPicker(picker === "present" ? null : "present")}>
            Present evidence
          </button>
          <button type="button" className="hc-small-stamp" aria-expanded={picker === "confront"} disabled={pending} onClick={() => setPicker(picker === "confront" ? null : "confront")}>
            Confront a claim
          </button>
          <span className="hc-pencil">10 min each</span>
        </div>

        {picker && (
          <div className="hc-picker" role="group" aria-label={picker === "present" ? "Show which evidence?" : "Confront which claim?"}>
            {picker === "confront" && !claim && (
              claims.length === 0 ? <p className="hc-pencil">{resident.name} hasn&apos;t claimed anything yet. Ask first.</p> : (
                <>
                  <p className="hc-form-label">On record</p>
                  {claims.map((c) => (
                    <button key={c.id} type="button" className="hc-claim" onClick={() => setClaim(c.id)} data-broken={view.broken.includes(c.id) || undefined}>
                      “{c.text}”
                    </button>
                  ))}
                </>
              )
            )}
            {(picker === "present" || claim) && (
              view.found.length === 0 ? <p className="hc-pencil">You haven&apos;t bagged anything yet.</p> : (
                <>
                  <p className="hc-form-label">{claim ? "Hold up which evidence?" : "Show which evidence?"}</p>
                  <div className="hc-picker-tags">
                    {view.found.map((c) => (
                      <button
                        key={c.id} type="button" className="hc-mini-tag"
                        onClick={() => void send(claim ? { kind: "confront", to: who, claim, clue: c.id } : { kind: "present", to: who, clue: c.id })}
                      >
                        {c.title}
                      </button>
                    ))}
                  </div>
                </>
              )
            )}
          </div>
        )}
      </section>
    </div>
  );
}
