import type { Action, ActionResult, PlayView } from "@/lib/game-types";
import { bff } from "./bff";

export const startPlay = () => bff<PlayView>("/bff/api/game/plays", { method: "POST" });

export const act = (playId: string, a: Action) =>
  bff<ActionResult>(`/bff/api/game/plays/${encodeURIComponent(playId)}/actions`, { body: a });
