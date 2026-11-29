import { describe, expect, it, vi } from "vitest";
import type { Me } from "@/lib/types";

const me = vi.hoisted(() => ({ current: {} as Me }));
vi.mock("@/lib/server/api", () => ({ serverApi: async () => me.current }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));
vi.mock("@/components/skills/admin/LibraryAdmin", () => ({ LibraryAdmin: () => null }));

const { default: LibraryAdminPage } = await import("./page");

describe("Library admin page", () => {
  it("is not there for anyone outside the admins group", async () => {
    me.current = { userId: "u1", username: "bea", isCreator: true, isAdmin: false };
    await expect(LibraryAdminPage()).rejects.toThrow("not found");
  });
  it("opens for an admin", async () => {
    me.current = { userId: "u1", username: "aman", isCreator: true, isAdmin: true };
    expect(await LibraryAdminPage()).toBeTruthy();
  });
});
