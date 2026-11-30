import { describe, it, expect } from "vitest";
import { fnNamed, jwtRoutesOf, statementsOf } from "./test-templates.js";

const ROUTES = ["GET /game", "POST /game/plays", "GET /game/plays/{playId}", "POST /game/plays/{playId}/actions"];

describe("games API", () => {
  it("one Lambda serves the game routes, behind the JWT authorizer", () => {
    expect(jwtRoutesOf(fnNamed("cl-local-games").logicalId).sort()).toEqual([...ROUTES].sort());
  });

  it("touches the table only under its three key prefixes, each with the actions it needs", () => {
    const rights = statementsOf(fnNamed("cl-local-games"))
      .filter((s: any) => [s.Action].flat().some((a: string) => a.startsWith("dynamodb:")) && s.Condition)
      .map((s: any) => {
        expect(s.Condition.Null).toEqual({ "dynamodb:LeadingKeys": "false" });
        return [s.Condition["ForAllValues:StringLike"]["dynamodb:LeadingKeys"], [s.Action].flat().sort()];
      });
    expect(rights.sort()).toEqual([
      [["GAME#*"], ["dynamodb:GetItem", "dynamodb:UpdateItem"]],
      [["PLAYER#*"], ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"]],
      [["RATE#game#*"], ["dynamodb:UpdateItem"]],
    ].sort());
  });

  it("has no unconditioned table access", () => {
    const open = statementsOf(fnNamed("cl-local-games"))
      .filter((s: any) => [s.Action].flat().some((a: string) => a.startsWith("dynamodb:")) && !s.Condition);
    expect(open).toEqual([]);
  });

  it("reads the model keys, names the gateway and fits inside API Gateway's 30 s", () => {
    const { props } = fnNamed("cl-local-games");
    expect(props.Environment.Variables).toMatchObject({ MODEL_KEYS_SECRET: "cl-local-model-keys" });
    expect(props.Environment.Variables.MODEL_GATEWAY).toBeDefined();
    expect(props.Timeout).toBe(25);
  });
});
