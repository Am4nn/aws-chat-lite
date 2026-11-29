import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { callerFromEvent } from "../lib/auth.js";
import { NotFound, ValidationError } from "../lib/errors.js";
import { errorResponse, json, parseBody } from "../lib/http.js";
import { requireMember } from "../rooms/membership.js";
import { draftsRepo } from "./drafts.js";
import { skillName } from "./model.js";
import { skillsRepo } from "./repo.js";

type Event = APIGatewayProxyEventV2WithJWTAuthorizer;

function fileMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Object.values(raw).every((t) => typeof t === "string")) {
    throw new ValidationError("files maps each path to its text.");
  }
  return raw as Record<string, string>;
}

function agentIds(raw: unknown): string[] {
  if (!Array.isArray(raw) || !raw.every((id) => typeof id === "string")) throw new ValidationError("agentIds is a list of agent ids.");
  return raw;
}

function versionNumber(raw: unknown): number {
  const n = typeof raw === "string" ? Number(raw) : raw;
  if (!Number.isInteger(n) || (n as number) < 1) throw new ValidationError("A version is a whole number from 1.");
  return n as number;
}

/**
 * A room's skills: one Lambda behind the HTTP API's JWT authorizer. Every member reads them; the repos check that
 * whoever changes one owns or administers the room. Zipped skills come in as drafts that an owner or admin reviews.
 */
export async function handler(event: Event): Promise<APIGatewayProxyStructuredResultV2> {
  const { roomId = "", name = "", uploadId = "", draftId = "" } = event.pathParameters ?? {};
  const query = event.queryStringParameters ?? {};
  const parsed = parseBody(event);
  if (parsed === null) return json(400, { error: "Body must be JSON." });
  const body = parsed as Record<string, unknown>;
  try {
    const user = callerFromEvent(event);
    const skills = skillsRepo();
    const drafts = draftsRepo();
    /** The skill as a member sees it, and the version a request means: the one asked for, or the pinned one. */
    const readable = async () => {
      await requireMember(roomId, user.userId);
      const skill = await skills.get(roomId, name);
      if (!skill) throw new NotFound("No such skill.");
      return { skill, version: query.version === undefined ? skill.pinned : versionNumber(query.version) };
    };
    switch (event.routeKey) {
      case "GET /rooms/{roomId}/skills":
        await requireMember(roomId, user.userId);
        return json(200, { skills: await skills.listRoom(roomId) });
      case "POST /rooms/{roomId}/skills":
        return json(201, { skill: await skills.createRoomSkill(user, roomId, fileMap(body.files)) });
      case "GET /rooms/{roomId}/skills/{name}": {
        const { skill, version } = await readable();
        const [shown, all] = await Promise.all([skills.version(skill.skillId, version), skills.versions(skill.skillId)]);
        if (!shown) throw new NotFound("No such version.");
        const versions = all.map(({ version, createdBy, createdAt }) => ({ version, createdBy, createdAt }));
        return json(200, { skill, versions, files: shown.files });
      }
      case "GET /rooms/{roomId}/skills/{name}/file": {
        const { skill, version } = await readable();
        const text = await skills.readFile(skill.skillId, version, query.path ?? "");
        if (text === null) throw new NotFound("No such file.");
        return json(200, { text });
      }
      case "PUT /rooms/{roomId}/skills/{name}":
        return json(200, { version: await skills.saveVersion(user, roomId, name, fileMap(body.files), {}, versionNumber(body.base)) });
      case "PUT /rooms/{roomId}/skills/{name}/agents":
        await skills.setAgents(user, roomId, name, agentIds(body.agentIds));
        return { statusCode: 204 };
      case "POST /rooms/{roomId}/skills/{name}/rollback":
        await skills.rollback(user, roomId, name, versionNumber(body.version));
        return { statusCode: 204 };
      case "DELETE /rooms/{roomId}/skills/{name}":
        await skills.remove(user, roomId, name);
        return { statusCode: 204 };
      case "POST /rooms/{roomId}/skills/uploads":
        return json(200, await drafts.presignUpload(user, roomId));
      case "POST /rooms/{roomId}/skills/uploads/{uploadId}":
        return json(200, await drafts.fromUpload(user, roomId, uploadId));
      case "GET /rooms/{roomId}/skills/drafts/{draftId}/file":
        return json(200, { text: await drafts.readFile(user, roomId, draftId, query.path ?? "") });
      case "POST /rooms/{roomId}/skills/drafts/{draftId}/approve": {
        const asName = body.asName === undefined ? undefined : skillName(body.asName);
        return json(201, { skill: await drafts.approve(user, roomId, draftId, asName) });
      }
      case "DELETE /rooms/{roomId}/skills/drafts/{draftId}":
        await drafts.discard(user, roomId, draftId);
        return { statusCode: 204 };
      default:
        return json(404, { error: "No such route." });
    }
  } catch (e) {
    return errorResponse(e);
  }
}
