// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Chat } from "@/lib/types";
import { Sidebar } from "./Sidebar";

const chat = (chatId: string, name: string, archived = false): Chat => ({ chatId, name, lastSeq: 0, unread: 0, mentions: 0, muted: false, archived });
const CHATS = [chat("c1", "general"), chat("c2", "random"), chat("c3", "old", true)];

function sidebar(opts: { canManage?: boolean; activeChatId?: string } = {}) {
  const handlers = { onRename: vi.fn(), onArchive: vi.fn(), onMute: vi.fn(), onCollapse: vi.fn() };
  render(
    <Sidebar
      chats={CHATS} me={{ userId: "u1", username: "aman", isCreator: true, isAdmin: false }} roomId="r1" canManage={opts.canManage ?? false}
      switcher={null} threads={<section aria-label="Agent threads" />} budget={null} activeChatId={opts.activeChatId} newChatIds={new Set()}
      onPalette={() => {}} onNewChat={() => {}} onSignOut={() => {}} {...handlers}
    />,
  );
  return handlers;
}

const chatsList = () => within(screen.getByRole("list", { name: "Chats" }));
const menuFor = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: `Options for #${name}` }));
  // A menu just closed may still be fading out, so the newest is the one that opened.
  return within(screen.getAllByRole("menu").at(-1)!);
};

afterEach(cleanup);

describe("Sidebar", () => {
  it("has a home link", () => {
    sidebar();
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/");
  });
  it("grows its icon buttons to a 32px hit area on touch screens", () => {
    sidebar({ canManage: true });
    for (const name of ["New chat", "Options for #general"]) {
      expect(screen.getByRole("button", { name }).className).toContain("[@media(pointer:coarse)]:size-8");
    }
  });
  it("hides itself from a button that only wide screens show (a phone closes the drawer instead)", () => {
    const { onCollapse } = sidebar();
    const hide = screen.getByRole("button", { name: "Hide sidebar" });
    expect(hide.className).toContain("max-md:hidden");
    fireEvent.click(hide);
    expect(onCollapse).toHaveBeenCalledOnce();
  });

  it("lists Chats before Agent threads, each half sized to its rows and scrolling in itself", () => {
    sidebar({ canManage: true });
    const chats = screen.getByRole("list", { name: "Chats" });
    const threads = screen.getByRole("region", { name: "Agent threads" });
    expect(chats.compareDocumentPosition(threads) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const scroller = chats.parentElement!;
    expect(scroller.className).toMatch(/(^| )overflow-y-auto( |$)/);
    expect(scroller.className).toContain("scrollbar-subtle");
    expect(scroller.className).toContain("min-h-0");
    // The archived list scrolls with the chats, not on its own.
    expect(within(scroller).getByRole("button", { name: "Archived chats · 1" })).toBeTruthy();

    const halves = [chats.closest("section")!, threads.parentElement!];
    for (const half of halves) expect(half.className.split(" ")).toEqual(expect.arrayContaining(["basis-[content]", "h-[calc(50%-10px)]"]));
    expect(halves[0].parentElement).toBe(halves[1].parentElement);
    expect(halves[0].parentElement!.className).toContain("min-h-0 flex-1");
  });

  it("opens Connected apps inside this room, so the sidebar stays", () => {
    sidebar();
    expect(screen.getByRole("link", { name: "Connected apps" }).getAttribute("href")).toBe("/r/r1/apps");
  });
});

describe("Sidebar chats", () => {
  it("leaves archived chats out of the list, and a member gets no way to them but a link or search", () => {
    sidebar();
    expect(chatsList().getAllByRole("link").map((a) => a.textContent)).toEqual(["general", "random"]);
    expect(screen.queryByRole("button", { name: /Archived/ })).toBeNull();
    expect(menuFor("random").queryByRole("menuitem", { name: /Rename|Archive/ })).toBeNull();
  });

  it("gives an admin a closed Archived list that opens to unarchive", () => {
    const { onArchive } = sidebar({ canManage: true });
    const toggle = screen.getByRole("button", { name: "Archived chats · 1" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("list", { name: "Archived chats" })).toBeNull();
    fireEvent.click(toggle);
    expect(within(screen.getByRole("list", { name: "Archived chats" })).getByRole("link").textContent).toBe("old");
    fireEvent.click(menuFor("old").getByRole("menuitem", { name: "Unarchive" }));
    expect(onArchive).toHaveBeenCalledWith(CHATS[2], false);
  });

  it("opens a row's menu upward when the sidebar has no room for it below, so Unarchive isn't cut off", () => {
    sidebar({ canManage: true, activeChatId: "c3" });
    const nav = screen.getByRole("navigation", { name: "Room" });
    nav.getBoundingClientRect = () => ({ top: 0, bottom: 500 }) as DOMRect;
    const button = screen.getByRole("button", { name: "Options for #old" });
    button.getBoundingClientRect = () => ({ top: 440, bottom: 468 }) as DOMRect;
    fireEvent.click(button);
    expect(screen.getByRole("menu").style.bottom).toBe(`${window.innerHeight - 440 + 4}px`);
    fireEvent.click(button);
    button.getBoundingClientRect = () => ({ top: 100, bottom: 128 }) as DOMRect;
    fireEvent.click(button);
    expect(screen.getAllByRole("menu").at(-1)!.style.top).toBe("132px");
  });

  it("floats a row's menu over the page, so the scrolling chat list can't clip it, and closes it on scroll", () => {
    sidebar({ canManage: true });
    menuFor("random");
    expect(screen.getByRole("menu").className).toContain("fixed");
    fireEvent.scroll(screen.getByRole("list", { name: "Chats" }).parentElement!);
    expect(screen.getByRole("button", { name: "Options for #random" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("opens the Archived list when the open chat is in it", () => {
    sidebar({ canManage: true, activeChatId: "c3" });
    expect(screen.getByRole("list", { name: "Archived chats" })).toBeTruthy();
  });

  it("lets an admin rename any chat and archive any but the room's first", () => {
    const { onRename, onArchive } = sidebar({ canManage: true });
    expect(menuFor("general").queryByRole("menuitem", { name: "Archive" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    expect(onRename).toHaveBeenCalledWith(CHATS[0]);
    fireEvent.click(menuFor("random").getByRole("menuitem", { name: "Archive" }));
    expect(onArchive).toHaveBeenCalledWith(CHATS[1], true);
  });
});
