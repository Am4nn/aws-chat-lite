// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Attachment } from "@/lib/types";
import { MessageAttachments, UploadChip } from "./Attachments";

const image = (name: string): Attachment => ({ key: `k/${name}`, name, size: 10, type: "image/png", url: `https://s3/${name}?sig=1` });

afterEach(cleanup);

describe("MessageAttachments", () => {
  it("opens a clicked image in the viewer, which steps through the message's other images", () => {
    render(<MessageAttachments attachments={[image("a.png"), image("b.png")]} />);
    fireEvent.click(screen.getByRole("link", { name: "Open b.png" }));
    const dialog = screen.getByRole("dialog", { name: "b.png" });
    fireEvent.keyDown(dialog, { key: "ArrowRight" });
    expect(screen.getByRole("dialog", { name: "a.png" })).toBeTruthy();
  });

  it("keeps a modified click for the browser, so the image still opens in a new tab", () => {
    render(<MessageAttachments attachments={[image("a.png")]} />);
    const link = screen.getByRole("link", { name: "Open a.png" });
    expect(link.getAttribute("href")).toBe("https://s3/a.png?sig=1");
    fireEvent.click(link, { ctrlKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("grows the composer's remove button to a 32px hit area on touch screens", () => {
    render(<UploadChip upload={{ file: new File(["x"], "a.txt"), key: "k" } as never} onRemove={() => {}} />);
    expect(screen.getByRole("button", { name: "Remove a.txt" }).className).toContain("[@media(pointer:coarse)]:size-8");
  });
});
