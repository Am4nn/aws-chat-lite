import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RoomTagsContext } from "@/lib/client/roomTags";
import { AnswerText } from "./AnswerText";

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock("motion/react", async (actual) => ({ ...await actual<object>(), useReducedMotion: () => motion.reduced }));

const html = (text: string, streaming = false) =>
  renderToStaticMarkup(<AnswerText text={text} streaming={streaming} members={[{ userId: "u1", username: "aman" }]} />);

describe("AnswerText", () => {
  beforeEach(() => { motion.reduced = false; });

  it("links the room's chats but never a bare number, which an agent uses for issues and PRs as much as for threads", () => {
    const tags = { roomId: "r1", threads: [{ number: 1, name: "pr-check" }], chats: [{ chatId: "c1", name: "general" }] };
    const out = renderToStaticMarkup(
      <RoomTagsContext value={tags}><AnswerText text="Commented on #1; told #general" streaming={false} members={[]} /></RoomTagsContext>,
    );
    expect(out).not.toContain("/r/r1/t/1");
    expect(out).toContain("#1");
    expect(out).toMatch(/<a [^>]*href="\/r\/r1\/c\/c1"[^>]*>#general<\/a>/);
  });
  it("reads like a chat reply: the first line stays a paragraph, its markdown rendered", () => {
    const out = html("Yo @aman! Here's the rating for **chat-lite**:\n\n- fast");
    expect(out).not.toContain("<h2");
    expect(out).toContain("<strong>chat-lite</strong>");
    expect(out).toContain('<span class="mention text-lime">@aman</span>');
    expect(out).toMatch(/<li[^>]*>fast<\/li>/);
  });
  it("renders markdown while streaming, holding back only the word still arriving", () => {
    const out = html("Some **x** and a parti", true);
    expect(out).toContain("<strong>x</strong>");
    expect(out).not.toContain("**");
    expect(out).not.toContain("parti");
    expect(html("Some **x** and a parti")).toContain("parti");
  });
  it("fades in an answer that arrives in view, unless motion is reduced, and never one already there", () => {
    expect(html("hi", true)).toContain("opacity:0");
    expect(html("hi")).not.toContain("opacity:0");
    motion.reduced = true;
    expect(html("hi", true)).not.toContain("opacity:0");
  });
});
