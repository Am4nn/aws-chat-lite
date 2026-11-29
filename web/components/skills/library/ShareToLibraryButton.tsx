"use client";

import { useState } from "react";
import { Check, Globe } from "lucide-react";
import { bff, errorText } from "@/lib/client/bff";
import { useToast } from "@/components/overlays/Toast";
import { Button } from "@/components/ui/Button";

/** Sends the version of a room skill the room uses (after a rollback, not the newest) to the global library, where an app admin approves or rejects it. */
export function ShareToLibraryButton({ roomId, name }: { roomId: string; name: string }) {
  const toast = useToast();
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");

  async function share() {
    setState("busy");
    try {
      await bff(`/bff/api/rooms/${roomId}/skills/${name}/publish`, { body: {} });
      setState("sent");
      toast("Sent to the library for an admin's review");
    } catch (e) {
      setState("idle");
      toast(errorText(e), "error");
    }
  }

  if (state === "sent") {
    return <Button size="sm" disabled><Check aria-hidden="true" size={13} />Sent for review</Button>;
  }
  return (
    <Button size="sm" busy={state === "busy"} onClick={share}><Globe aria-hidden="true" size={13} />Share to library</Button>
  );
}
