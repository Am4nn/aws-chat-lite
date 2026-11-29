import { describe, it, expect } from "vitest";
import { fnNamed, jwtRoutesOf, statementsOf, template } from "./test-templates.js";

const ROUTES = [
  "GET /rooms/{roomId}/skills", "POST /rooms/{roomId}/skills", "GET /rooms/{roomId}/skills/{name}",
  "GET /rooms/{roomId}/skills/{name}/file", "PUT /rooms/{roomId}/skills/{name}", "PUT /rooms/{roomId}/skills/{name}/agents",
  "POST /rooms/{roomId}/skills/{name}/rollback", "DELETE /rooms/{roomId}/skills/{name}",
  "POST /rooms/{roomId}/skills/uploads", "POST /rooms/{roomId}/skills/uploads/{uploadId}",
  "GET /rooms/{roomId}/skills/drafts/{draftId}/file", "POST /rooms/{roomId}/skills/drafts/{draftId}/approve",
  "DELETE /rooms/{roomId}/skills/drafts/{draftId}",
];

/** Each S3 object pattern the function may touch (e.g. "/skills/*"), with its sorted actions. */
const s3Rights = (name: string) => {
  const rights: Record<string, string[]> = {};
  for (const s of statementsOf(fnNamed(name)).filter((st: any) => JSON.stringify(st.Resource).includes("Files"))) {
    for (const r of [s.Resource].flat()) {
      const pattern = r["Fn::Join"][1].at(-1);
      rights[pattern] = [...(rights[pattern] ?? []), ...[s.Action].flat()].sort();
    }
  }
  return rights;
};

describe("skills API", () => {
  it("one Lambda serves the room skill routes, behind the JWT authorizer", () => {
    expect(jwtRoutesOf(fnNamed("cl-local-skills").logicalId).sort()).toEqual([...ROUTES].sort());
  });

  it("reads and writes skill versions, drafts and zipped uploads, and deletes only a deleted skill's versions", () => {
    expect(s3Rights("cl-local-skills")).toEqual({
      "/skills/*": ["s3:DeleteObject", "s3:GetObject", "s3:PutObject"],
      "/skill-drafts/*": ["s3:GetObject", "s3:PutObject"],
      "/staging/skills/*": ["s3:GetObject", "s3:PutObject"],
    });
    const { props } = fnNamed("cl-local-skills");
    expect(props.Environment.Variables).toMatchObject({ S3_PUBLIC_ENDPOINT: "http://localhost:4566" });
    expect(props.Environment.Variables.FILES_BUCKET).toBeDefined();
    // Unpacking a 5 MB zip and writing up to 100 files has to finish inside API Gateway's 30 s.
    expect(props.Timeout).toBe(25);
  });

  // The library's two Lambdas have their own rights, pinned with them; the run writes only an agent's approved draft.
  it("no other function writes skills or drafts, or reads drafts or zipped uploads", () => {
    const pinned = ["cl-local-skills", "cl-local-skills-library", "cl-local-skills-seed", "cl-local-run"];
    const others = Object.values(template().findResources("AWS::Lambda::Function"))
      .map((f: any) => f.Properties.FunctionName).filter((n: string) => n?.startsWith("cl-local-") && !pinned.includes(n));
    expect(Object.entries(s3Rights("cl-local-run")).filter(([pattern]) => /skill/.test(pattern))).toEqual([
      ["/skills/*", ["s3:GetObject", "s3:PutObject"]], ["/skill-drafts/*", ["s3:GetObject", "s3:PutObject"]],
    ]);
    for (const name of others) {
      const rights = Object.entries(s3Rights(name)).filter(([pattern]) => /skill/.test(pattern));
      expect(rights.filter(([pattern, actions]) => pattern !== "/skills/*" || actions.some((a) => a !== "s3:GetObject")), name).toEqual([]);
    }
  });

  it("drafts nobody approved expire after 30 days", () => {
    const [bucket] = Object.values(template().findResources("AWS::S3::Bucket", { Properties: { BucketName: "cl-local-files" } })) as any[];
    expect(bucket.Properties.LifecycleConfiguration.Rules).toContainEqual(
      expect.objectContaining({ Prefix: "skill-drafts/", ExpirationInDays: 30, Status: "Enabled" }),
    );
  });
});
