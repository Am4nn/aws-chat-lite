import type { Line } from "@/lib/game-types";

/** The player's own lines that narrate an act, such as showing evidence, rather than asking something: "(You show them …)". */
export const isStageDirection = (line: Line) => line.from === "you" && line.text.startsWith("(");
