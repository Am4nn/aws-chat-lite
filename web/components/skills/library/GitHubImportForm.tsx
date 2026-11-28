"use client";

import { useState, type FormEvent } from "react";
import { bff, errorText } from "@/lib/client/bff";
import type { SkillDraft } from "@/lib/skills";
import { Button } from "@/components/ui/Button";
import { panelInput } from "@/components/ui/Field";

/** A folder in a public repository, the only kind the server fetches. */
const FOLDER_URL = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/tree\/\S+$/;

/**
 * Imports a skill folder from a public GitHub repository. The server fetches and checks it, and the result is a draft:
 * `onDraft` hands it to the review screen, since importing alone doesn't make it a version.
 */
export function GitHubImportForm({ roomId, onDraft, onCancel }: { roomId: string; onDraft: (draft: SkillDraft) => void; onCancel: () => void }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const trimmed = url.trim();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onDraft(await bff<SkillDraft>(`/bff/api/rooms/${roomId}/skills/imports`, { body: { url: trimmed } }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="github-skill-url" className="text-xs font-medium text-text-3">Folder on GitHub</label>
        <input
          id="github-skill-url" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus spellCheck={false} inputMode="url"
          placeholder="https://github.com/owner/repo/tree/main/skills/name" className={`${panelInput} h-10 font-mono`}
        />
      </div>
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="primary" busy={busy} disabled={!FOLDER_URL.test(trimmed)}>Import</Button>
      </div>
    </form>
  );
}
