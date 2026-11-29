import { fileURLToPath } from "node:url";
import { CfnOutput, Duration } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type * as s3 from "aws-cdk-lib/aws-s3";
import type { CoreStack } from "./core-stack.js";

const STARTER_SKILLS = fileURLToPath(new URL("../../skills-starter", import.meta.url));

/**
 * The global skill library: one Lambda for browsing, installs, publish requests, the admins' queue and GitHub
 * imports, and a seed Lambda that the deploy invokes once it is done to put the starter skills into the library.
 * Skill versions are immutable objects under `skills/`; reaching GitHub needs no IAM, only the internet.
 */
export function addSkillsLibrary(stack: CoreStack, files: s3.IBucket) {
  // An import fetches up to 100 files from GitHub, inside API Gateway's 30 s ceiling.
  const fn = stack.addFunction("skills-library", "skills/library-handler.ts", {
    tableAccess: true, timeout: Duration.seconds(25), environment: stack.filesEnvironment(files),
  });
  // Approving a share copies a version's objects, which needs Get on the source and Put on the copy, both in skills/.
  fn.addToRolePolicy(new iam.PolicyStatement({ actions: ["s3:GetObject", "s3:PutObject"], resources: [files.arnForObjects("skills/*")] }));
  fn.addToRolePolicy(new iam.PolicyStatement({ actions: ["s3:PutObject"], resources: [files.arnForObjects("skill-drafts/*")] }));
  for (const path of ["/skills/library", "/skills/library/{name}", "/skills/library/{name}/file", "/rooms/{roomId}/skills/{name}/diff",
    "/skills/requests", "/skills/requests/{requestId}/diff", "/skills/requests/{requestId}/file"]) stack.route("GET", path, fn);
  for (const path of ["/skills/library/{name}/deprecate", "/rooms/{roomId}/skills/install", "/rooms/{roomId}/skills/{name}/update",
    "/rooms/{roomId}/skills/{name}/publish", "/rooms/{roomId}/skills/imports", "/skills/requests/{requestId}/approve",
    "/skills/requests/{requestId}/reject"]) stack.route("POST", path, fn);

  // A deploy step rather than a CloudFormation custom resource: CDK's custom-resource Lambdas call AWS on port 443,
  // which Floci doesn't serve, and a failed custom resource leaves a Floci stack it can't roll back.
  const seed = stack.addFunction("skills-seed", "skills/seed.ts", {
    timeout: Duration.seconds(60), environment: stack.filesEnvironment(files),
    bundling: {
      minify: true,
      // The starter folders travel inside the bundle; node does the copy so it runs the same in cmd and bash.
      commandHooks: {
        beforeBundling: () => [],
        beforeInstall: () => [],
        afterBundling: (_inputDir: string, outputDir: string) => [
          `node -e "require('node:fs').cpSync(process.argv[1], process.argv[2], { recursive: true })" "${STARTER_SKILLS}" "${outputDir}/skills-starter"`,
        ],
      },
    },
  });
  seed.addToRolePolicy(new iam.PolicyStatement({ actions: ["s3:PutObject"], resources: [files.arnForObjects("skills/*")] }));
  // The seed only reads and writes library items: the catalog's partition, the global name guards and each skill's
  // own partition. The Null condition stops a request without a key from passing ForAllValues trivially.
  seed.addToRolePolicy(new iam.PolicyStatement({
    actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"],
    resources: [stack.table.tableArn],
    conditions: {
      "ForAllValues:StringLike": { "dynamodb:LeadingKeys": ["GLOBALSKILLS", "GLOBALSKILL#*", "SKILL#*"] }, Null: { "dynamodb:LeadingKeys": "false" },
    },
  }));
  new CfnOutput(stack, "SkillsSeedFnName", { value: seed.functionName });
}
