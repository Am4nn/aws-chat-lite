import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { callerFromEvent, claimsFromEvent } from "../lib/auth.js";
import { Forbidden, ValidationError } from "../lib/errors.js";
import { errorResponse, json, parseBody } from "../lib/http.js";
import { isAdmin } from "../rooms/claims.js";
import { importFromGitHub } from "./github-import.js";
import { installsRepo } from "./installs.js";
import { libraryRepo } from "./library.js";
import { publishRepo } from "./publish.js";

type Event = APIGatewayProxyEventV2WithJWTAuthorizer;

const ADMIN_ROUTES = new Set([
  "GET /skills/requests", "GET /skills/requests/{requestId}/diff", "GET /skills/requests/{requestId}/file",
  "POST /skills/requests/{requestId}/approve", "POST /skills/requests/{requestId}/reject", "POST /skills/library/{name}/deprecate",
]);

/**
 * The global skill library: browsing it (anyone signed in), a room's installs, updates, diffs, publish requests and
 * GitHub imports (the room's owner and admins; any member may diff), and the admins' review queue and catalog. App
 * admins are a Cognito group, read from the token the JWT authorizer already verified.
 */
export async function handler(event: Event): Promise<APIGatewayProxyStructuredResultV2> {
  const { roomId = "", name = "", requestId = "" } = event.pathParameters ?? {};
  const query = event.queryStringParameters ?? {};
  const parsed = parseBody(event);
  if (parsed === null) return json(400, { error: "Body must be JSON." });
  const body = parsed as Record<string, unknown>;
  const path = () => {
    if (!query.path) throw new ValidationError("Say which file with ?path=.");
    return query.path;
  };
  try {
    const user = callerFromEvent(event);
    if (ADMIN_ROUTES.has(event.routeKey) && !isAdmin(claimsFromEvent(event))) throw new Forbidden("Only app admins curate the skill library.");
    switch (event.routeKey) {
      case "GET /skills/library":
        return json(200, { skills: await libraryRepo().list() });
      case "GET /skills/library/{name}": {
        const { skill: { versions, ...skill }, files } = await libraryRepo().files(name, query.version);
        return json(200, { skill, versions, files });
      }
      case "GET /skills/library/{name}/file":
        return json(200, { text: await libraryRepo().file(name, query.version, path()) });
      case "POST /skills/library/{name}/deprecate":
        await libraryRepo().deprecate(name);
        return { statusCode: 204 };
      case "POST /rooms/{roomId}/skills/install":
        return json(201, { skill: await installsRepo().install(user, roomId, body) });
      case "POST /rooms/{roomId}/skills/{name}/update":
        await installsRepo().update(user, roomId, name, body.version);
        return { statusCode: 204 };
      case "GET /rooms/{roomId}/skills/{name}/diff":
        return json(200, { files: await installsRepo().diff(user, roomId, name, query.from, query.to) });
      case "POST /rooms/{roomId}/skills/{name}/publish":
        return json(201, { requestId: await publishRepo().request(user, roomId, name) });
      case "POST /rooms/{roomId}/skills/imports":
        return json(201, await importFromGitHub(user, roomId, body.url));
      case "GET /skills/requests":
        return json(200, { requests: await publishRepo().list() });
      case "GET /skills/requests/{requestId}/diff":
        return json(200, { files: await publishRepo().diff(requestId) });
      case "GET /skills/requests/{requestId}/file":
        return json(200, { text: await publishRepo().file(requestId, path()) });
      case "POST /skills/requests/{requestId}/approve":
        return json(200, { skill: await publishRepo().approve(user, requestId, body.asName) });
      case "POST /skills/requests/{requestId}/reject":
        await publishRepo().reject(user, requestId, body.reason);
        return { statusCode: 204 };
      default:
        return json(404, { error: "No such route." });
    }
  } catch (e) {
    return errorResponse(e);
  }
}
