import { Duration } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import type { CoreStack } from "./core-stack.js";

/**
 * The detective game: one Lambda behind the JWT authorizer. Each player's plays, the month's shared model-spend pool
 * and the per-player rate counter live under three key prefixes, so the function gets only the actions each needs
 * there. The Null condition stops a request without a key from passing ForAllValues trivially.
 */
export function addGames(stack: CoreStack, modelKeys: secretsmanager.ISecret) {
  const { prefix, modelGateway } = stack.stageConfig;
  const fn = stack.addFunction("games", "games/handler.ts", {
    timeout: Duration.seconds(25),
    environment: { MODEL_GATEWAY: modelGateway, MODEL_KEYS_SECRET: `${prefix}-model-keys` },
  });
  for (const [keys, actions] of [
    ["PLAYER#*", ["GetItem", "PutItem", "UpdateItem", "Query"]],
    ["GAME#*", ["GetItem", "UpdateItem"]],
    ["RATE#game#*", ["UpdateItem"]],
  ] as const) {
    fn.addToRolePolicy(new iam.PolicyStatement({
      actions: actions.map((a) => `dynamodb:${a}`),
      resources: [stack.table.tableArn],
      conditions: { "ForAllValues:StringLike": { "dynamodb:LeadingKeys": [keys] }, Null: { "dynamodb:LeadingKeys": "false" } },
    }));
  }
  modelKeys.grantRead(fn);

  stack.route("GET", "/game", fn);
  stack.route("POST", "/game/plays", fn);
  stack.route("GET", "/game/plays/{playId}", fn);
  stack.route("POST", "/game/plays/{playId}/actions", fn);
}
