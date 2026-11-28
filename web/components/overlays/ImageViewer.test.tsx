// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImageViewer, type ViewerImage } from "./ImageViewer";

const images: ViewerImage[] = [
  { url: "https://s3/a.png?sig=1", name: "a.png" },
  { url: "https://s3/b.png?sig=1", name: "b.png" },
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Opener({ start = 0 }: { start?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>open</button>
      {open && <ImageViewer images={images} start={start} onClose={() => setOpen(false)} />}
    </>
  );
}

function opened(start?: number) {
  render(<Opener start={start} />);
  const opener = screen.getByRole("button", { name: "open" });
  opener.focus();
  fireEvent.click(opener);
  return { opener, dialog: screen.getByRole("dialog") };
}

const shown = () => screen.getByRole("img").getAttribute("src");

describe("ImageViewer", () => {
  it("shows the image it opened on, and the arrow keys and buttons step through the others, wrapping round", () => {
    const { dialog } = opened(1);
    expect(shown()).toBe(images[1].url);
    fireEvent.keyDown(dialog, { key: "ArrowRight" });
    expect(shown()).toBe(images[0].url);
    fireEvent.keyDown(dialog, { key: "ArrowLeft" });
    expect(shown()).toBe(images[1].url);
    fireEvent.click(screen.getByRole("button", { name: "Previous image" }));
    expect(shown()).toBe(images[0].url);
    fireEvent.click(screen.getByRole("button", { name: "Next image" }));
    expect(shown()).toBe(images[1].url);
  });

  it("has no stepping for a single image", () => {
    render(<ImageViewer images={[images[0]]} start={0} onClose={() => {}} />);
    expect(screen.queryByRole("button", { name: "Next image" })).toBeNull();
  });

  it("moves focus in, keeps Tab inside, and hands focus back to what opened it on Escape", () => {
    const { opener, dialog } = opened();
    const close = screen.getByRole("button", { name: "Close" });
    expect(document.activeElement).toBe(close);
    const buttons = [...dialog.querySelectorAll("button")];
    buttons.at(-1)!.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(buttons.at(-1));

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("closes on a click outside the image, not on the image itself", () => {
    const { dialog } = opened();
    fireEvent.click(screen.getByRole("img"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(dialog);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("downloads the image under its own name", async () => {
    const fetched = vi.fn(async () => new Response(new Blob(["png"])));
    vi.stubGlobal("fetch", fetched);
    URL.createObjectURL = vi.fn(() => "blob:local");
    URL.revokeObjectURL = vi.fn();
    const saved = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("a.png");
      expect(this.href).toBe("blob:local");
    });
    opened();
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    expect(fetched).toHaveBeenCalledWith(images[0].url);
    saved.mockRestore();
  });
});
