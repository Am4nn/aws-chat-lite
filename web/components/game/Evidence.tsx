import type { Clue } from "@/lib/game-types";

/*
 * Each clue is drawn as the thing it is, from the words of its body: a phone shows the texts it quotes, a ledger page
 * the line written over the rubbed-out one and the time stamped beside it, a statement the words a resident said.
 */

const TIME = /\b\d{2}:\d{2}\b/g;
const quotes = (body: string) => [...body.matchAll(/"([^"]+)"/g)].map((m) => m[1]);

type Text = { time: string; text: string; deleted: boolean };
const texts = (body: string): Text[] =>
  [...body.matchAll(/(\d{2}:\d{2}) (?:"([^"]*)"|(This message was deleted))/g)].map((m) => ({ time: m[1], text: m[2] ?? m[3], deleted: !m[2] }));

/** The moment a clue pins down: the deleted text on a phone, otherwise the last time it mentions. */
export function keyTime(clue: Clue): string | undefined {
  return texts(clue.body).find((t) => t.deleted)?.time ?? clue.body.match(TIME)?.at(-1);
}

export function Evidence({ clue }: { clue: Clue }) {
  switch (clue.kind) {
    case "message":
      return <Phone clue={clue} />;
    case "document":
      return clue.body.includes(" · ") ? <RoundBook clue={clue} /> : <LedgerPage clue={clue} />;
    case "testimony":
      return <Statement clue={clue} />;
    default:
      return <PropertyCard clue={clue} />;
  }
}

function Phone({ clue }: { clue: Clue }) {
  const from = clue.body.match(/from ([A-Z]\w+)/)?.[1];
  return (
    <div className="hc-phone">
      <div className="hc-phone-screen">
        {from && <p className="hc-phone-who"><span aria-hidden>{from[0]}</span>{from}</p>}
        <ol>
          {texts(clue.body).map((t) => t.deleted ? (
            <li key={t.time} className="hc-text is-deleted">
              {t.text} · {t.time}
              <svg aria-hidden className="hc-grease-ring" viewBox="0 0 200 48" preserveAspectRatio="none">
                <path d="M14 30 C 10 10, 70 3, 120 5 S 196 14, 192 27 S 140 46, 84 45 S 4 40, 22 18" />
              </svg>
            </li>
          ) : (
            <li key={t.time} className="hc-text"><span>{t.text}</span><time>{t.time}</time></li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** The page someone rewrote: other entries as faint strokes, the old line ghosting under the scuff, the new hand on top. */
function LedgerPage({ clue }: { clue: Clue }) {
  const [written, ghost] = quotes(clue.body);
  const stamp = clue.body.match(TIME)?.[0];
  return (
    <div className="hc-ledger">
      <p className="hc-ledger-head">{clue.title}</p>
      <svg aria-hidden className="hc-ledger-entries" viewBox="0 0 300 90">
        <path d="M4 22 c8 -9 12 6 20 -2 s10 -6 16 1 c9 4 14 -7 24 -1 s18 2 26 -3 c6 -2 12 5 22 0 s14 -3 30 1" />
        <path d="M4 52 c10 -8 14 5 22 -1 s12 -7 20 0 c8 5 12 -6 26 0 s10 3 18 -2 c10 -4 16 4 40 -1" />
        <path d="M4 82 c6 -8 10 4 18 -1 s10 -5 16 1 c8 3 16 -5 26 0 s20 1 30 -2" />
      </svg>
      {(written || ghost) && (
        <p className="hc-ledger-edit">
          {ghost && <span className="hc-ghost">{ghost}</span>}
          <span aria-hidden className="hc-scuff" />
          {written && <span className="hc-newhand">{written}</span>}
        </p>
      )}
      {stamp && <span className="hc-stamp">{stamp}</span>}
    </div>
  );
}

/** A printed round sheet, its entries in the watchman's square capitals. */
function RoundBook({ clue }: { clue: Clue }) {
  // The entries follow the first ": " (a time's colon has no space after it).
  const entries = clue.body.slice(clue.body.indexOf(": ") + 2).replace(/\.$/, "").split(" · ");
  return (
    <div className="hc-roundbook">
      <p className="hc-roundbook-head">{clue.title}</p>
      <ol>{entries.map((e) => <li key={e}>{e.trim()}</li>)}</ol>
    </div>
  );
}

function PropertyCard({ clue }: { clue: Clue }) {
  return (
    <div className="hc-property">
      <p className="hc-property-head">Property</p>
      <p className="hc-property-title">{clue.title}</p>
      {quotes(clue.body).map((q) => <p key={q} className="hc-scrap">{q}</p>)}
    </div>
  );
}

/** What a resident gave up, taken down in the constable's notebook. */
function Statement({ clue }: { clue: Clue }) {
  const said = clue.body.match(/^([^:]+): "(.*)"$/s);
  return (
    <div className="hc-statement">
      <p className="hc-statement-who">{said ? `${said[1]} said:` : clue.title}</p>
      <p className="hc-statement-text">{said ? said[2] : clue.body}</p>
    </div>
  );
}
