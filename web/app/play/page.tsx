import { PlayScreen } from "@/components/game/PlayScreen";
import type { Game } from "@/lib/game-types";
import { serverApi } from "@/lib/server/api";

export default async function Play() {
  return <PlayScreen game={await serverApi<Game>("/game")} />;
}
