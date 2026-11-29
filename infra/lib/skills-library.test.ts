import { describe, it, expect } from "vitest";
import { fnNamed, jwtRoutesOf, statementsOf, template } from "./test-templates.js";

const ROUTES = [
  "GET /skills/library", "GET /skills/library/{name}", "GET /skills/library/{name}/file", "POST /skills/library/{name}/deprecate",
  "POST /rooms/{roomId}/skills/install", "POST /rooms/{roomId}/skills/{name}/update", "GET /rooms/{roomId}/skills/{name}/diff",
  "POST /rooms/{roomId}/skills/{name}/publish", "POST /rooms/{roomId}/skills/imports",
  "GET /skills/requests", "GET /skills/requests/{requestId}/diff", "GET /skills/requests/{requestId}/file",
  "POST /skills/requests/{requestId}/approve", "POST /skills/requests/{requestId}/reject",
];

/** Each files-bucket object pattern the function may touch, with its actions. */
const s3Rights = (name: string) => Object.fromEntries(statementsOf(fnNamed(name))
  .filter((s: any) => JSON.stringify(s.Resource).includes("Files"))
  .flatMap((s: any) => [s.Resource].flat().map((r: any) => [r["Fn::Join"][1].at(-1), [s.Action].flat().sort()])));

describe("skills library", () => {
  it("one Lambda serves the library routes, all behind the JWT authorizer, with time to fetch a GitHub folder", () => {
    const fn = fnNamed("cl-local-skills-library");
    expect(jwtRoutesOf(fn.logicalId).sort()).toEqual([...ROUTES].sort());
    expect(fn.props.Timeout).toBe(25);
    expect(fn.props.Environment.Variables.FILES_BUCKET).toBeDefined();
  });

  it("the library Lambda reads and copies skill versions and writes imported drafts, and nothing else in the bucket", () => {
    expect(s3Rights("cl-local-skills-library")).toEqual({
      "/skills/*": ["s3:GetObject", "s3:PutObject"],
      "/skill-drafts/*": ["s3:PutObject"],
    });
  });

  it("the seed Lambda only writes skill versions, has no route, and is named in an output for the deploy to invoke", () => {
    const fn = fnNamed("cl-local-skills-seed");
    expect(s3Rights("cl-local-skills-seed")).toEqual({ "/skills/*": ["s3:PutObject"] });
    expect(jwtRoutesOf(fn.logicalId)).toEqual([]);
    expect(fn.props.Timeout).toBe(60);
    expect(template().findOutputs("SkillsSeedFnName").SkillsSeedFnName.Value).toEqual({ Ref: fn.logicalId });
  });

  it("the seed Lambda reaches only the library's items: the catalog, its name guards and the skills' own partitions", () => {
    const onTable = statementsOf(fnNamed("cl-local-skills-seed")).filter((s: any) => JSON.stringify(s.Resource).includes("Main"));
    expect(onTable).toHaveLength(1);
    const [items] = onTable;
    expect([items.Action].flat().sort()).toEqual(["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"]);
    expect(items.Condition).toEqual({
      "ForAllValues:StringLike": { "dynamodb:LeadingKeys": ["GLOBALSKILLS", "GLOBALSKILL#*", "SKILL#*"] },
      Null: { "dynamodb:LeadingKeys": "false" },
    });
    expect(JSON.stringify(items.Resource)).not.toContain("index");
  });
});
