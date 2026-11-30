import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { subFromEvent } from "../lib/auth.js";
import { bestEffort } from "../lib/best-effort.js";
import { Conflict, NotFound } from "../lib/errors.js";
import { errorResponse, json, parseBody } from "../lib/http.js";
import { callModel } from "../runs/steps.js";
import type { ResidentId } from "./case.js";
import { tuesdayTakings as game } from "./cases/tuesday-takings.js";
import { applyAction, newPlay, type Action, type Effect, type PlayState } from "./engine.js";
import { countTodaysPlay, GAME_POOL_MICROS, gameRepo } from "./repo.js";
import { DEFLECTION, leaks, residentRequest } from "./resident.js";
import { publicCase, toView } from "./view.js";

type Event = APIGatewayProxyEventV2WithJWTAuthorizer;
type GameRepo = ReturnType<typeof gameRepo>;

/** The clock allows 36 questions; the rest of the cap is room for leak retries. */
const MAX_CALLS = 45;
const CLOSED = "Hollow Creek is closed until next month.";

/**
 * Games API: one Lambda, routed by API Gateway's routeKey. The engine changes the play; this handler only loads it,
 * voices the resident the engine asked to speak, and saves it with the version it read.
 */
export function makeHandler(repo: GameRepo) {
  const poolOpen = async (now: Date) => (await repo.poolSpent(now)) < GAME_POOL_MICROS;

  async function load(userId: string, playId: string) {
    const play = await repo.get(userId, playId);
    if (!play) throw new NotFound("No such case.");
    return play;
  }

  /**
   * The resident's reply and what its calls cost. A reply naming something the player hasn't found is asked for once
   * more, then replaced by the resident's deflection, so a leak costs the player a question but reveals nothing.
   */
  async function voice(s: PlayState, speak: NonNullable<Effect["speak"]>, now: Date) {
    let costMicros = 0;
    if (s.calls > MAX_CALLS) return { text: DEFLECTION[speak.to], costMicros };
    // Other players' calls may have used up the pool since this action was let in.
    if (!(await poolOpen(now))) return { text: CLOSED, costMicros };
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt > 1) {
        if (s.calls >= MAX_CALLS) break;
        s.calls += 1;
      }
      const reply = await callModel(residentRequest(game, s, speak));
      costMicros += reply.usage?.costMicros ?? 0;
      if (reply.failed) break;
      const text = reply.text.trim();
      if (text && !leaks(game, s, text)) return { text, costMicros };
    }
    return { text: DEFLECTION[speak.to], costMicros };
  }

  async function act(userId: string, playId: string, action: Action) {
    const now = new Date();
    const play = await load(userId, playId);
    if (!(await poolOpen(now))) throw new Conflict(CLOSED);
    const { state, effect: { speak, ...effect } } = applyAction(game, play.state, action);
    let reply: { from: ResidentId; text: string } | undefined;
    let costMicros = 0;
    if (speak) {
      const voiced = await voice(state, speak, now);
      state.transcript[speak.to]!.push({ from: "them", text: voiced.text });
      reply = { from: speak.to, text: voiced.text };
      costMicros = voiced.costMicros;
    }
    try {
      await repo.save(userId, playId, state, play.version, costMicros);
    } finally {
      // The calls were made whether or not the save wins, so the pool pays for them either way; a failed spend is only
      // logged, so it never hides the save's own error.
      if (costMicros > 0) await bestEffort("game pool spend", () => repo.spendPool(costMicros, now));
    }
    return { view: toView(game, playId, state), ...(reply && { reply }), effect };
  }

  return async (event: Event): Promise<APIGatewayProxyStructuredResultV2> => {
    const playId = event.pathParameters?.playId ?? "";
    const body = parseBody(event);
    if (body === null) return json(400, { error: "Body must be JSON." });
    try {
      const userId = subFromEvent(event);
      switch (event.routeKey) {
        case "GET /game": {
          const latest = await repo.latest(userId);
          return json(200, {
            case: publicCase(game), latest: latest && toView(game, latest.playId, latest.state), open: await poolOpen(new Date()),
          });
        }
        case "POST /game/plays": {
          const now = new Date();
          if (!(await poolOpen(now))) throw new Conflict(CLOSED);
          await countTodaysPlay(userId);
          const state = newPlay(game);
          return json(201, toView(game, await repo.start(userId, state, now), state));
        }
        case "GET /game/plays/{playId}":
          return json(200, toView(game, playId, (await load(userId, playId)).state));
        case "POST /game/plays/{playId}/actions":
          return json(200, await act(userId, playId, body as Action));
        default:
          return json(404, { error: "No such route." });
      }
    } catch (e) {
      return errorResponse(e);
    }
  };
}

// Built on first use, so tests can import makeHandler without a table configured.
let liveHandler: ReturnType<typeof makeHandler> | undefined;
export const handler = (event: Event) => (liveHandler ??= makeHandler(gameRepo()))(event);
