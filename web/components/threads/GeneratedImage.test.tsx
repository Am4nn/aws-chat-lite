// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bffOrNull } from "@/lib/client/bff";
import { GeneratedImages } from "./GeneratedImage";

vi.mock("@/lib/client/bff", () => ({ bffOrNull: vi.fn(), errorText: String }));

const image = { path: "images/7-12-1-fox.png", aspect: "1:1" as const };
const signed = vi.mocked(bffOrNull);

afterEach(() => {
  cleanup();
  signed.mockReset();
  vi.useRealTimers();
});

describe("GeneratedImage", () => {
  it("a picture that fails to load says so instead of leaving an empty box", async () => {
    signed.mockResolvedValue({ url: "https://s3/fox.png?sig=1" });
    render(<GeneratedImages roomId="r1" images={[image]} />);
    fireEvent.error(await screen.findByRole("img"));
    expect(screen.getByText("This image couldn't load.")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  // A signed link lasts an hour, and a thread can stay open far longer.
  it("signs the full-size link again before it expires, without reloading the picture", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    signed.mockResolvedValueOnce({ url: "https://s3/fox.png?sig=1" }).mockResolvedValue({ url: "https://s3/fox.png?sig=2" });
    render(<GeneratedImages roomId="r1" images={[image]} />);
    const link = await screen.findByRole("link", { name: "Open 7-12-1-fox.png" });
    expect(link.getAttribute("href")).toBe("https://s3/fox.png?sig=1");

    await act(async () => vi.advanceTimersByTime(50 * 60_000));
    expect(link.getAttribute("href")).toBe("https://s3/fox.png?sig=2");
    expect(screen.getByRole("img").getAttribute("src")).toBe("https://s3/fox.png?sig=1");
  });

  it("opens the full-size picture in the viewer, which steps through the run's other images", async () => {
    signed.mockImplementation(async (url: string) => ({ url: `https://s3/${url.includes("owl") ? "owl" : "fox"}.png?sig=1` }));
    render(<GeneratedImages roomId="r1" images={[image, { path: "images/owl.png", aspect: "1:1" }]} />);
    fireEvent.click(await screen.findByRole("link", { name: "Open 7-12-1-fox.png" }));
    const dialog = screen.getByRole("dialog", { name: "7-12-1-fox.png" });
    fireEvent.keyDown(dialog, { key: "ArrowRight" });
    expect(screen.getByRole("dialog", { name: "owl.png" }).querySelector("img")!.getAttribute("src")).toBe("https://s3/owl.png?sig=1");
  });

  it("retries a picture that failed, signing its link again in case the first one expired", async () => {
    signed.mockResolvedValueOnce({ url: "https://s3/fox.png?sig=1" }).mockResolvedValue({ url: "https://s3/fox.png?sig=2" });
    render(<GeneratedImages roomId="r1" images={[image]} />);
    fireEvent.error(await screen.findByRole("img"));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect((await screen.findByRole("img")).getAttribute("src")).toBe("https://s3/fox.png?sig=2");
  });

  it("offers no retry for a picture deleted from the room's files, since trying again can't bring it back", async () => {
    signed.mockResolvedValue(null);
    render(<GeneratedImages roomId="r1" images={[image]} />);
    expect(await screen.findByText("This image is no longer in the room's files.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("names a picture by its file, not its path", async () => {
    signed.mockResolvedValue({ url: "https://s3/fox.png?sig=1" });
    render(<GeneratedImages roomId="r1" images={[image]} />);
    expect((await screen.findByRole("img")).getAttribute("alt")).toBe("7-12-1-fox.png");
    expect(screen.getByRole("link", { name: "Open 7-12-1-fox.png" })).toBeTruthy();
  });
});
