// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bff } from "@/lib/client/bff";
import { NewThread } from "./NewThread";

const fake = vi.hoisted(() => ({
  composer: {} as Record<string, any>,
  pill: {} as Record<string, any>,
  navigate: vi.fn(),
  uploads: {
    uploads: [{ id: "u1", key: "rooms/r1/u1/f/cat.png" }],
    take: () => [{ key: "rooms/r1/u1/f/cat.png", name: "cat.png", size: 10, type: "image/png", url: "blob:cat" }],
  },
}));
vi.mock("@/lib/client/bff", async (original) => ({ ...await original<object>(), bff: vi.fn() }));
vi.mock("@/lib/client/ThreadsProvider", () => ({ useThreads: () => ({ apply: () => {} }) }));
vi.mock("@/lib/client/ModelsProvider", () => ({ useModelPick: () => [undefined, () => {}] }));
vi.mock("@/components/overlays/Toast", () => ({ useToast: () => () => {} }));
vi.mock("@/components/shell/NavPending", () => ({ useNavigate: () => fake.navigate }));
vi.mock("@/components/chat/useUploads", () => ({ useUploads: () => fake.uploads }));
vi.mock("@/components/chat/Composer", () => ({ Composer: (props: Record<string, any>) => ((fake.composer = props), null) }));
vi.mock("@/components/chat/ModelPill", () => ({ ModelPill: (props: Record<string, any>) => ((fake.pill = props), null) }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("NewThread", () => {
  it("sends the files attached to the first message with it, and the pill knows the thread will be private", async () => {
    vi.mocked(bff).mockResolvedValueOnce({ thread: { threadId: "t1", number: 4 } });
    render(<NewThread roomId="r1" me={{ userId: "u1", username: "aman" } as never} members={[]} archived={false} />);
    expect(fake.composer.uploads).toBe(fake.uploads);
    render(fake.composer.pill);
    expect(fake.pill.taint).toEqual(["attachment"]);
    await act(async () => fake.composer.onSend("what is this?"));
    expect(bff).toHaveBeenCalledWith("/bff/api/rooms/r1/threads", {
      body: {
        text: "what is this?", clientId: expect.any(String), model: undefined, agentId: "agent",
        attachments: [{ key: "rooms/r1/u1/f/cat.png", name: "cat.png", size: 10, type: "image/png" }],
      },
    });
    await waitFor(() => expect(fake.navigate).toHaveBeenCalledWith("/r/r1/t/4", { replace: true }));
  });
});
