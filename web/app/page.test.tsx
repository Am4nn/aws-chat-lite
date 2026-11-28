import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Me } from "@/lib/types";

const me = vi.hoisted(() => ({ current: {} as Partial<Me> }));
vi.mock("@/lib/server/api", () => ({
  serverApi: async (path: string) => (path === "/me" ? me.current : { rooms: [] }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), useRouter: () => ({}) }));

const { default: Home } = await import("./page");
const html = async (who: Partial<Me>) => {
  me.current = who;
  return renderToStaticMarkup(await Home({ searchParams: Promise.resolve({}) }));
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
