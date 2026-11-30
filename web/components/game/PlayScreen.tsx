"use client";

import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { motion } from "motion/react";
import { errorText } from "@/lib/client/bff";
import { act, startPlay } from "@/lib/client/game";
import { useEscape } from "@/lib/client/useEscape";
import type { Action, Game, LocationId, PlayView, ResidentId } from "@/lib/game-types";
import { dur, easeOut } from "@/lib/motion";
import { Accuse } from "./Accuse";
import { CaseCard } from "./CaseCard";
import { EVENING_STARTS } from "./clock";
import { CaseFolder } from "./CaseFolder";
import { Desk } from "./Desk";
import { Location } from "./Location";
import { Talk } from "./Talk";
import { TopBar } from "./TopBar";
import { TownMap } from "./TownMap";

type Scene = { at: "street" } | { at: "place"; place: LocationId } | { at: "talk"; who: ResidentId } | { at: "desk" } | { at: "accuse" };

const BACK_LABEL: Record<Scene["at"], string> = {
  street: "", place: "Back to the street", talk: "Back outside", desk: "Back to the street", accuse: "Back to the desk",
};

/** The game: which screen you're on, the play as the server last told it, and every action sent through one place. */
export function PlayScreen({ game }: { game: Game }) {
  const kase = game.case;
  const [view, setView] = useState<PlayView | null>(game.latest);
  const [scene, setScene] = useState<Scene>({ at: "street" });
  const [error, setError] = useState<string | null>(null);

  const run = async (a: Action) => {
    if (!view) return null;
    setError(null);
    try {
      const r = await act(view.playId, a);
      setView(r.view);
      return r;
    } catch (e) {
      setError(errorText(e));
      return null;
    }
  };

  const start = async () => {
    setError(null);
    try {
      setView(await startPlay());
      setScene({ at: "street" });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const back = () => setScene((s) => {
    if (s.at === "talk") return { at: "place", place: kase.residents.find((r) => r.id === s.who)!.location };
    return s.at === "accuse" ? { at: "desk" } : { at: "street" };
  });
  const playing = view?.status === "open";
  useEscape(playing && scene.at !== "street", back);

  const notice = error && <p role="alert" className="hc-notice">{error}</p>;

  if (!view) {
    return (
      <div className="hc-game">
        <TopBar title={kase.title} clock={EVENING_STARTS} bagged={0} />
        <main className="hc-stage"><CaseFolder kase={kase} open={game.open} onStart={start} /></main>
        {notice}
      </div>
    );
  }

  if (!playing) {
    return (
      <div className="hc-game">
        <TopBar title={kase.title} clock={view.clock} bagged={view.found.length} />
        <main className="hc-stage is-scroll"><CaseCard kase={kase} view={view} onNewCase={start} /></main>
        {notice}
      </div>
    );
  }

  return (
    <div className="hc-game">
      <TopBar
        title={kase.title} clock={view.clock} bagged={view.found.length}
        at={scene.at === "desk" || scene.at === "accuse" ? "desk" : "street"} onGo={(at) => setScene({ at })}
      />
      <motion.main
        key={scene.at === "place" ? scene.place : scene.at === "talk" ? scene.who : scene.at}
        className={scene.at === "street" ? "hc-stage" : "hc-stage is-scroll"}
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: dur.base, ease: easeOut }}
      >
        {scene.at === "street" && <TownMap kase={kase} view={view} onVisit={(place) => setScene({ at: "place", place })} />}
        {scene.at === "place" && <Location kase={kase} view={view} place={scene.place} act={run} onTalk={(who) => setScene({ at: "talk", who })} />}
        {scene.at === "talk" && <Talk kase={kase} view={view} who={scene.who} act={run} />}
        {scene.at === "desk" && <Desk kase={kase} view={view} act={run} onAccuse={() => setScene({ at: "accuse" })} />}
        {scene.at === "accuse" && <Accuse kase={kase} view={view} act={run} />}
        {scene.at !== "street" && (
          <button type="button" className="hc-back" onClick={back}><ArrowLeft aria-hidden size={14} />{BACK_LABEL[scene.at]}<kbd>Esc</kbd></button>
        )}
      </motion.main>
      {notice}
    </div>
  );
}
