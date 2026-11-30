import Link from "next/link";
import { Home, NotebookPen, Store } from "lucide-react";
import { clockText } from "./clock";

type Place = "street" | "desk";

/** The strip above every screen: home, the case, where you are, the town clock and how much you've bagged. */
export function TopBar({ title, clock, bagged, at, onGo }: {
  title: string; clock: number; bagged: number; at?: Place | null; onGo?: (place: Place) => void;
}) {
  return (
    <header className="hc-topbar">
      <Link href="/" aria-label="Home" title="Home" className="hc-topbar-icon"><Home aria-hidden size={16} /></Link>
      <span className="hc-topbar-title">{title}</span>
      {onGo && (
        <nav aria-label="Go to" className="hc-topbar-nav">
          <button type="button" aria-pressed={at === "street"} onClick={() => onGo("street")}><Store aria-hidden size={14} />Street</button>
          <button type="button" aria-pressed={at === "desk"} onClick={() => onGo("desk")}><NotebookPen aria-hidden size={14} />Desk</button>
        </nav>
      )}
      <span className="hc-topbar-clock" title="Town clock"><time>{clockText(clock)}</time></span>
      <span className="hc-topbar-count">Evidence <b>{bagged}</b></span>
    </header>
  );
}
