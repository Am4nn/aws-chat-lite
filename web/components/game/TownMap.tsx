"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import type { CasePublic, LocationId, PlayView } from "@/lib/game-types";

/** Where each place stands on the street render, in percent of the image (1600 x 900). */
const SPOTS: Record<LocationId, { left: number; top: number; width: number; height: number }> = {
  clockshop: { left: 21.3, top: 43, width: 18.3, height: 35 },
  lantern: { left: 39.7, top: 22, width: 24.6, height: 56 },
  post: { left: 64.4, top: 34.5, width: 18.7, height: 43.5 },
  board: { left: 83.4, top: 48, width: 9.8, height: 31 },
};

/** The town clock painted over the clockmaker's wall clock, whose face is centred at (480, 464) in the render. */
function WallClock({ minutes }: { minutes: number }) {
  const hour = ((minutes / 60) % 12) * 30;
  const minute = (minutes % 60) * 6;
  return (
    <svg aria-hidden className="hc-wallclock" viewBox="-50 -50 100 100">
      <circle r="47" className="hc-wallclock-face" />
      {Array.from({ length: 12 }, (_, i) => <line key={i} y1="-40" y2="-33" transform={`rotate(${i * 30})`} />)}
      <line y2="-22" className="hc-wallclock-hour" transform={`rotate(${hour})`} />
      <line y2="-34" className="hc-wallclock-minute" transform={`rotate(${minute})`} />
      <circle r="3" className="hc-wallclock-pin" />
    </svg>
  );
}

export function TownMap({ kase, view, onVisit }: { kase: CasePublic; view: PlayView; onVisit: (place: LocationId) => void }) {
  const street = useRef<HTMLDivElement>(null);
  // On a phone the street is wider than the screen; open it on the middle of the high street, not its far end.
  useEffect(() => {
    const el = street.current;
    if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, []);
  return (
    <div ref={street} className="hc-street-scroll">
      <div className="hc-street">
        <img src="/game-art/street-map.webp" alt="Hollow Creek's high street at night" className="hc-street-art" width={1600} height={900} />
        <WallClock minutes={view.clock} />
        {kase.locations.map((place) => {
          const spot = SPOTS[place.id];
          const people = kase.residents.filter((r) => r.location === place.id).map((r) => r.name);
          const toExamine = kase.clues.filter((c) => c.foundAt === place.id && !view.found.some((f) => f.id === c.id)).length;
          return (
            <button
              key={place.id} type="button" className="hc-spot" onClick={() => onVisit(place.id)}
              style={{ left: `${spot.left}%`, top: `${spot.top}%`, width: `${spot.width}%`, height: `${spot.height}%` } as CSSProperties}
            >
              <span className="hc-spot-tag">
                <span className="hc-spot-name">{place.name}</span>
                <span className="hc-spot-sub">{[...people, toExamine > 0 && `${toExamine} to examine`].filter(Boolean).join(" · ")}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
