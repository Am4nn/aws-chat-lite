/**
 * Room skills through the BFF, between an owner and a member: who may change a skill, what every member reads, a new
 * version and a rollback, a grant to the built-in agent, and a delete that takes the grant with it.
 */
import type { Page } from "puppeteer-core";
import { bff, check } from "./smoke-page.js";

type Person = { page: Page; name: string };

const skillMd = (description: string) => `---\nname: pr-review\ndescription: ${description}\n---\nRead the diff, then the tests.`;

export async function skillChecks(stamp: number, owner: Person, guest: Person) {
  const A = owner.page;
  const B = guest.page;
  const { roomId } = (await bff(A, "/bff/api/rooms", "POST", { name: `skills ${stamp}` })).body as { roomId: string };
  const { code } = (await bff(A, `/bff/api/rooms/${roomId}/invite`, "POST", {})).body;
  await bff(B, `/bff/api/invites/${code}/accept`, "POST", {});
  const base = `/bff/api/rooms/${roomId}/skills`;

  const refused = await bff(B, base, "POST", { files: { "SKILL.md": skillMd("Review a PR") } });
  check(refused.status === 403, `a member can't create a skill (${refused.status})`);
  const created = await bff(A, base, "POST", { files: { "SKILL.md": skillMd("Review a PR"), "checklist.md": "1. Tests pass" } });
  check(created.status === 201 && created.body.skill?.pinned === 1, `the owner creates a skill at v1 (${created.status})`);
  const listed = await bff(B, base);
  check(listed.body.skills?.[0]?.name === "pr-review", "a member sees the room's skills");
  const file = await bff(B, `${base}/pr-review/file?path=checklist.md`);
  check(file.body.text === "1. Tests pass", "a member reads a skill's file");

  const saved = await bff(A, `${base}/pr-review`, "PUT", { files: { "SKILL.md": skillMd("Review a PR with care") }, base: 1 });
  check(saved.body.version?.version === 2, "saving makes v2");
  await bff(A, `${base}/pr-review/rollback`, "POST", { version: 1 });
  const detail = await bff(A, `${base}/pr-review`);
  check(detail.body.skill?.pinned === 1 && detail.body.skill?.latest === 2 && detail.body.versions?.length === 2,
    "a rollback pins v1 and keeps v2 in the history");

  await bff(A, `${base}/pr-review/agents`, "PUT", { agentIds: ["agent"] });
  check((await bff(A, `${base}/pr-review`)).body.skill?.agents?.includes("agent"), "the owner grants the skill to @agent");
  const deleted = await bff(A, `${base}/pr-review`, "DELETE");
  const agents = (await bff(A, `/bff/api/rooms/${roomId}/agents`)).body.agents as { agentId: string; skills?: string[] }[];
  check(deleted.status === 204 && !agents.find((a) => a.agentId === "agent")?.skills?.length, "deleting a skill takes its grants with it");
}
