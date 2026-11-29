import * as iam from "aws-cdk-lib/aws-iam";
import type * as s3 from "aws-cdk-lib/aws-s3";
import type { CoreStack } from "./core-stack.js";

const OBJECT_ACTIONS = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"];

/**
 * The room's files: an index in the table and the bytes in the files bucket, behind one Lambda on the HTTP API. The
 * files Lambda signs uploads into staging and copies them into the room; the run Lambda's sandbox reads and writes
 * room files directly, but never sees anyone's staged upload.
 */
export function addFiles(stack: CoreStack, files: s3.Bucket) {
  const fn = stack.addFunction("files", "workspace/handler.ts", { tableAccess: true, environment: stack.filesEnvironment(files) });
  stack.allowBroadcast(fn);
  // Object-level actions only, without ListBucket: nothing here needs to browse the bucket.
  fn.addToRolePolicy(new iam.PolicyStatement({
    actions: OBJECT_ACTIONS, resources: [files.arnForObjects("staging/*"), files.arnForObjects("workspaces/*")],
  }));

  const { runFn } = stack.runs;
  runFn.addToRolePolicy(new iam.PolicyStatement({ actions: OBJECT_ACTIONS, resources: [files.arnForObjects("workspaces/*")] }));
  // An agent's post copies room images to attachments of its own: CopyObject reads the source (covered above) and
  // writes only the agent's attachment prefix, never a member's upload, which it deletes again if the post fails. The
  // post's links are signed for the browser.
  runFn.addToRolePolicy(new iam.PolicyStatement({
    actions: ["s3:PutObject", "s3:DeleteObject"], resources: [files.arnForObjects("rooms/*/agent/*")],
  }));
  // A run reads its agent's skills and copies them into its sandbox. An agent's skill_save writes a draft, and once an
  // owner or admin approves its card, the run saves the draft as a new version: under a new prefix, so no version
  // already written is ever changed.
  runFn.addToRolePolicy(new iam.PolicyStatement({
    actions: ["s3:GetObject", "s3:PutObject"], resources: [files.arnForObjects("skills/*"), files.arnForObjects("skill-drafts/*")],
  }));
  for (const [name, value] of Object.entries(stack.filesEnvironment(files))) runFn.addEnvironment(name, value);

  stack.route("GET", "/rooms/{roomId}/files", fn);
  stack.route("POST", "/rooms/{roomId}/files/uploads", fn);
  stack.route("PUT", "/rooms/{roomId}/files", fn);
  stack.route("GET", "/rooms/{roomId}/files/download", fn);
  stack.route("DELETE", "/rooms/{roomId}/files", fn);
}
