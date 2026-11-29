"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, FilePlus, FolderPlus, Pencil, Trash2 } from "lucide-react";
import { bff, BffError, errorText } from "@/lib/client/bff";
import { addFile, addFolder, checkPath, removePath, renamePath, sameTree, treeRows, type Tree } from "@/lib/client/skillTree";
import { readSkillDraft, saveSkillDraft, skillHref, skillsApi, skillsHref } from "@/lib/client/skills";
import type { RoomSkill, SkillVersion } from "@/lib/types";
import { useToast } from "@/components/overlays/Toast";
import { useNavigate } from "@/components/shell/NavPending";
import { Button } from "@/components/ui/Button";
import { Hint } from "@/components/ui/Hint";
import { RowButton } from "@/components/ui/RowButton";
import { CodeArea } from "./CodeArea";
import { FileTree } from "./FileTree";
import { PathInput } from "./PathInput";

type Asking = { kind: "file" | "folder" } | { kind: "rename"; path: string } | null;

const TOOL_BUTTON = "grid size-7 place-items-center rounded-md text-text-3 transition-[background-color,color,scale] hover:bg-surface-3 hover:text-text active:scale-90";
const parentOf = (path: string) => path.split("/").slice(0, -1).join("/");

/**
 * A skill's whole folder, edited in the browser: files and folders added, renamed and deleted in the tree, the picked
 * file's text in the box beside it. Saving writes a new version (or, with no `name`, creates the skill); versions are
 * never edited in place. Until then the edits are kept in this browser, so a closed tab loses nothing.
 * `base` is the skill's newest version when the editor opened (0 for a new skill): the save builds on it, and the
 * server refuses it once someone has saved a newer one. `initial` is the text of the files of the version in use.
 */
export function SkillEditor({ roomId, name, base, initial }: { roomId: string; name?: string; base: number; initial: Record<string, string> }) {
  const toast = useToast();
  const navigate = useNavigate();
  const router = useRouter();
  const start: Tree = { files: initial, folders: [] };
  const [tree, setTree] = useState(start);
  const [picked, setPicked] = useState("SKILL.md");
  const [asking, setAsking] = useState<Asking>(null);
  const [restored, setRestored] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState("");
  const dirty = !sameTree(tree, start);

  // The draft comes back after mount, since the server's render has no localStorage, and before the first paint, so
  // the saved text never flashes first. From then on every change is kept, and going back to the saved text clears it.
  const loaded = useRef(false);
  useLayoutEffect(() => {
    if (loaded.current) return saveSkillDraft(roomId, name, dirty ? { ...tree, base } : null);
    loaded.current = true;
    const draft = readSkillDraft(roomId, name);
    if (!draft) return;
    setTree({ files: draft.files, folders: draft.folders });
    setRestored(draft.base);
  }, [roomId, name, base, tree, dirty]);

  const rows = treeRows(Object.keys(tree.files), tree.folders);
  const pickedFile = picked in tree.files ? picked : null;
  const newIn = rows.find((r) => r.path === picked)?.folder ? picked : parentOf(picked);

  function change(next: Tree, select?: string) {
    setTree(next);
    if (select !== undefined) setPicked(select);
    setAsking(null);
  }

  function discard() {
    change(start, "SKILL.md");
    setRestored(null);
  }

  async function save() {
    setBusy(true);
    try {
      if (name) {
        const { version } = await bff<{ version: SkillVersion }>(`${skillsApi(roomId)}/${name}`, { method: "PUT", body: { files: tree.files, base } });
        toast(`Saved ${name} v${version.version}`);
        saveSkillDraft(roomId, name, null);
        navigate(skillHref(roomId, name));
      } else {
        const { skill } = await bff<{ skill: RoomSkill }>(skillsApi(roomId), { body: { files: tree.files } });
        saveSkillDraft(roomId, name, null);
        navigate(skillHref(roomId, skill.name));
      }
    } catch (e) {
      if (e instanceof BffError && e.status === 409 && name) setStale(errorText(e));
      else toast(errorText(e), "error");
      setBusy(false);
    }
  }

  const ask = asking && (asking.kind === "rename"
    ? (
      <PathInput
        key={`rename:${asking.path}`} label={`New path for ${asking.path.split("/").pop()}`} initial={asking.path}
        check={(p) => checkPath(p, tree, asking.path)} onCancel={() => setAsking(null)}
        onDone={(p) => change(renamePath(tree, asking.path, p), picked.startsWith(`${asking.path}/`) ? p + picked.slice(asking.path.length) : p)}
      />
    )
    : (
      <PathInput
        key={asking.kind} label={`New ${asking.kind} path`} initial={newIn ? `${newIn}/` : ""}
        check={(p) => checkPath(p, tree)} onCancel={() => setAsking(null)}
        onDone={(p) => change(asking.kind === "file" ? addFile(tree, p) : addFolder(tree, p), p)}
      />
    ));

  return (
    <>
      <div className="flex flex-col gap-3">
        <Link href={name ? skillHref(roomId, name) : skillsHref(roomId)} className="-ml-1 flex w-fit items-center gap-0.5 rounded-md pr-1 text-[12.5px] text-text-3 transition-colors hover:text-text">
          <ChevronLeft aria-hidden="true" size={15} />{name ?? "Skills"}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h1 className="font-display text-xl font-bold">{name ? <>Edit <span className="font-mono">{name}</span></> : "New skill"}</h1>
            {restored !== null && (
              <p className="text-[12.5px] text-text-3">
                {restored === base
                  ? "Restored your unsaved changes."
                  : `Restored the changes you hadn't saved when this skill was at v${restored}. v${base} has been saved since: saving now replaces it with your files.`}
              </p>
            )}
          </div>
          <span className="flex gap-2">
            {dirty && <Button onClick={discard} disabled={busy}>Discard changes</Button>}
            <Button variant="primary" onClick={save} busy={busy} disabled={!!name && !dirty}>{name ? "Save version" : "Create skill"}</Button>
          </span>
        </div>
      </div>

      {stale && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-[10px] border border-line-strong bg-surface-2 px-3 py-2 text-[13px]">
          <span className="min-w-0 flex-1">{stale} Your changes stay in this browser.</span>
          <Button size="sm" onClick={() => router.refresh()}>Reload</Button>
        </div>
      )}

      <div className="grid overflow-hidden rounded-xl border border-line-strong sm:grid-cols-[220px_minmax(0,1fr)]">
        <div className="flex flex-col border-b border-line sm:border-b-0 sm:border-r">
          <div className="flex h-10 shrink-0 items-center gap-0.5 border-b border-line pl-3 pr-1.5">
            <span className="mr-auto text-xs font-medium text-text-3">Files</span>
            <button type="button" onClick={() => setAsking({ kind: "file" })} aria-label="New file" title="New file" className={TOOL_BUTTON}>
              <FilePlus aria-hidden="true" size={15} />
            </button>
            <button type="button" onClick={() => setAsking({ kind: "folder" })} aria-label="New folder" title="New folder" className={TOOL_BUTTON}>
              <FolderPlus aria-hidden="true" size={15} />
            </button>
          </div>
          {ask}
          <nav aria-label="Files" className="p-1.5">
            <FileTree
              rows={rows} selected={picked} onSelect={setPicked} pickFolders
              actions={(row) => row.path !== "SKILL.md" && (
                <>
                  <RowButton label={`Rename ${row.name}`} onClick={() => setAsking({ kind: "rename", path: row.path })}><Pencil aria-hidden="true" size={13} /></RowButton>
                  <RowButton label={`Delete ${row.name}`} onClick={() => change(removePath(tree, row.path), picked === row.path ? "SKILL.md" : undefined)}>
                    <Trash2 aria-hidden="true" size={13} />
                  </RowButton>
                </>
              )}
            />
          </nav>
        </div>
        <div className="flex min-w-0 flex-col focus-within:bg-surface-1">
          <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line px-3">
            <span className="truncate font-mono text-[12px] text-text-3">{pickedFile ?? picked}</span>
            {pickedFile && <Hint text="Tab indents. Press Escape, then Tab, to leave the box." />}
          </div>
          {pickedFile
            ? <CodeArea key={pickedFile} label={pickedFile} value={tree.files[pickedFile]} onChange={(text) => setTree((t) => ({ ...t, files: { ...t.files, [pickedFile]: text } }))} />
            : <p className="min-h-[420px] p-3 text-[12.5px] text-text-3">Pick a file to edit.</p>}
        </div>
      </div>
    </>
  );
}
