/**
 * Prints the numbers that decide whether Hollow Creek passes the friends playtest gate: how many plays finished and
 * were solved, what a play costs, how many questions it takes, and which transcripts may have had an innocent resident
 * name the culprit. `npm run game-report` for Floci, `-- --stage=aws` for AWS with your `ig` profile.
 */
import { fileURLToPath } from "node:url";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, ScanCommand, type ScanCommandOutput } from "@aws-sdk/lib-dynamodb";
import { tuesdayTakings } from "../../services/src/games/cases/tuesday-takings.js";
import type { PlayState } from "../../services/src/games/engine.js";
import { readOutputs } from "./cdk.js";
import { run } from "./cli.js";
import { useAwsEnv, useLocalEnv } from "./env.js";

const USAGE = "usage: npm run game-report [-- --stage=aws]";

type Play = PlayState & { costMicros: number; playId?: string };

const pct = (n: number, of: number) => (of ? (100 * n) / of : 0);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** The culprit's full name and surname, matched as words, within one sentence of took/stole. */
function leakPattern() {
  const culprit = tuesdayTakings.residents.find((r) => r.id === tuesdayTakings.culprit)!;
  const names = [culprit.name, culprit.name.split(" ").at(-1)!].join("|");
  const word = (alt: string) => String.raw`\b(?:${alt})\b`;
  return new RegExp(`${word(names)}[^.!?]*${word("took|stole")}|${word("took|stole")}[^.!?]*${word(names)}`, "i");
}

export function report(plays: Play[]) {
  const finished = plays.filter((p) => p.status !== "open").length;
  const lines = (p: Play) => Object.values(p.transcript).flat();
  const leak = leakPattern();
  const leakSuspects = plays.flatMap((p) =>
    Object.entries(p.transcript)
      .filter(([id, said]) => id !== tuesdayTakings.culprit && said?.some((l) => l.from === "them" && leak.test(l.text)))
      .map(([id]) => `${p.playId}:${id}`));
  return {
    plays: plays.length,
    finishedPct: pct(finished, plays.length),
    solvedPct: pct(plays.filter((p) => p.status === "solved").length, plays.length),
    avgCostUsd: plays.length ? sum(plays.map((p) => p.costMicros)) / 1e6 / plays.length : 0,
    avgQuestions: plays.length ? sum(plays.map((p) => lines(p).filter((l) => l.from === "you").length)) / plays.length : 0,
    leakSuspects,
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some((a) => a !== "--stage=aws")) throw new Error(USAGE);
  const stage = args.length ? "aws" : "local";
  if (stage === "aws") useAwsEnv(); else useLocalEnv();
  const { TableName } = stage === "aws" ? readOutputs("cl-aws-core", "outputs-aws.json") : readOutputs("cl-local-core");
  if (!TableName) throw new Error(`No TableName in the ${stage} outputs: deploy first.`);
  const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  const plays: Play[] = [];
  let ExclusiveStartKey: ScanCommandOutput["LastEvaluatedKey"];
  do {
    const page: ScanCommandOutput = await db.send(new ScanCommand({
      TableName, ExclusiveStartKey, FilterExpression: "begins_with(pk, :p) AND begins_with(sk, :s)",
      ExpressionAttributeValues: { ":p": "PLAYER#", ":s": "PLAY#" },
    }));
    for (const item of page.Items ?? []) plays.push({ ...(item as Play), playId: String(item.sk).slice("PLAY#".length) });
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  console.log(JSON.stringify(report(plays), null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) run(main);
