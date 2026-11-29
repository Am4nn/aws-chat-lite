import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Me, RoomSummary } from "@/lib/types";

const me = vi.hoisted(() => ({ current: {} as Partial<Me> }));
const rooms = vi.hoisted(() => ({ current: [] as RoomSummary[] }));
const redirect = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server/api", () => ({
  serverApi: async (path: string) => (path === "/me" ? me.current : { rooms: rooms.current }),
}));
vi.mock("next/navigation", () => ({ redirect, useRouter: () => ({}) }));

const { default: Home } = await import("./page");
const room = (roomId: string, name: string, mentions = 0): RoomSummary => ({ roomId, name, role: "member", mentions });
const html = async (who: Partial<Me>, list: RoomSummary[] = [], params: Record<string, string> = {}) => {
  me.current = who;
  rooms.current = list;
  return renderToStaticMarkup(await Home({ searchParams: Promise.resolve(params) }));
};

describe("Home with no rooms", () => {
  it("lets someone waiting for an invite sign out", async () => {
    const page = await html({ username: "aman", isCreator: false });
    expect(page).toContain("Ask someone for an invite link");
    expect(page).toMatch(/<button[^>]*>.*Sign out<\/button>/);
  });
  it("offers someone without an invite an email to the admin asking for their own room", async () => {
    const page = await html({ username: "kira", isCreator: false });
    expect(page).toContain("or ask the admin for a room of your own");
    const link = page.match(/<a[^>]*href="(mailto:[^"]*)"[^>]*>.*?Request a room<\/a>/);
    expect(link).not.toBeNull();
    const url = new URL(link![1].replaceAll("&amp;", "&"));
    expect(url.pathname).toBe("admin@amanarya.com");
    expect(url.searchParams.get("subject")).toBe("Room request from kira");
  });
  it("shows no room request to a creator", async () => {
    expect(await html({ username: "aman", isCreator: true })).not.toContain("Request a room");
  });
  it("lets a creator sign out beside the create form", async () => {
    const page = await html({ username: "aman", isCreator: true });
    expect(page).toContain("Create room");
    expect(page).toMatch(/<button[^>]*>.*Sign out<\/button>/);
  });
});

beforeEach(() => redirect.mockClear());

describe("Home with rooms", () => {
  it("shows rooms, not a redirect", async () => {
    const page = await html({ username: "aman" }, [room("r1", "Studio", 2), room("r2", "Garage")]);
    expect(page).toMatch(/href="\/r\/r1"[^>]*>.*Studio/);
    expect(page).toMatch(/href="\/r\/r2"[^>]*>.*Garage/);
    expect(redirect).not.toHaveBeenCalled();
  });
  it("shows a mentions badge only for rooms that have mentions", async () => {
    const page = await html({ username: "aman" }, [room("r1", "Studio", 2), room("r2", "Garage")]);
    expect(page).toContain("2 mentions");
    expect(page.match(/mentions/g)).toHaveLength(1);
  });
  it("creators see Create room with rooms", async () => {
    expect(await html({ username: "aman", isCreator: true }, [room("r1", "Studio")])).toContain("Create room");
  });
  it.each(["mcpError", "githubError"])("sign-in results still reach a room (%s)", async (key) => {
    await html({ username: "aman" }, [room("r1", "Studio")], { [key]: "denied" });
    expect(redirect).toHaveBeenCalledWith(`/r/r1?${key}=denied`);
  });
});

describe("Home for an admin who is not a creator", () => {
  it("offers Create room, not a room request", async () => {
    const page = await html({ username: "aman", isCreator: false, isAdmin: true });
    expect(page).toContain("Create room");
    expect(page).not.toContain("Request a room");
  });
});

describe("Home game card", () => {
  it("is shown to everyone", async () => {
    for (const [who, list] of [
      [{ username: "a", isCreator: false }, []], [{ username: "a", isCreator: true }, []], [{ username: "a", isCreator: false }, [room("r1", "Studio")]],
    ] as const) {
      const page = await html(who, [...list]);
      expect(page).toContain('href="/play"');
      expect(page).toContain("Hollow Creek");
    }
  });
});
