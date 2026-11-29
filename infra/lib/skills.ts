import { Duration } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type * as s3 from "aws-cdk-lib/aws-s3";
import type { CoreStack } from "./core-stack.js";

/**
 * A room's skills: one Lambda behind the HTTP API's JWT authorizer. Versions live in the files bucket under
 * `skills/`, written once and never overwritten; zipped skills arrive in staging and are unpacked into a draft under
 * `skill-drafts/` until an owner or admin approves them. Deleting a room's skill deletes its versions' files, which is
 * the only delete it may do.
 */
export function addSkills(stack: CoreStack, files: s3.Bucket) {
  // Unpacking a 5 MB zip and writing up to 100 files has to finish inside API Gateway's 30 s.
  const fn = stack.addFunction("skills", "skills/handler.ts", {
    tableAccess: true, timeout: Duration.seconds(25), environment: stack.filesEnvironment(files),
  });
  fn.addToRolePolicy(new iam.PolicyStatement({
    actions: ["s3:GetObject", "s3:PutObject"],
    resources: [files.arnForObjects("skills/*"), files.arnForObjects("skill-drafts/*"), files.arnForObjects("staging/skills/*")],
  }));
  fn.addToRolePolicy(new iam.PolicyStatement({ actions: ["s3:DeleteObject"], resources: [files.arnForObjects("skills/*")] }));

  stack.route("GET", "/rooms/{roomId}/skills", fn);
  stack.route("POST", "/rooms/{roomId}/skills", fn);
  stack.route("GET", "/rooms/{roomId}/skills/{name}", fn);
  stack.route("GET", "/rooms/{roomId}/skills/{name}/file", fn);
  stack.route("PUT", "/rooms/{roomId}/skills/{name}", fn);
  stack.route("PUT", "/rooms/{roomId}/skills/{name}/agents", fn);
  stack.route("POST", "/rooms/{roomId}/skills/{name}/rollback", fn);
  stack.route("DELETE", "/rooms/{roomId}/skills/{name}", fn);
  stack.route("POST", "/rooms/{roomId}/skills/uploads", fn);
  stack.route("POST", "/rooms/{roomId}/skills/uploads/{uploadId}", fn);
  stack.route("GET", "/rooms/{roomId}/skills/drafts/{draftId}/file", fn);
  stack.route("POST", "/rooms/{roomId}/skills/drafts/{draftId}/approve", fn);
  stack.route("DELETE", "/rooms/{roomId}/skills/drafts/{draftId}", fn);
}
