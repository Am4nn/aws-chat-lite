import { lineDiff, type DiffLine } from "@/lib/client/skillFiles";
import type { SkillDiffFile } from "@/lib/skills";

/** Unchanged lines kept on each side of a change, so it reads in place. */
const CONTEXT = 2;

type Row = DiffLine | { op: "fold"; count: number };

/** Long runs of unchanged lines fold into one row, keeping a little context next to each change. */
function fold(lines: DiffLine[]): Row[] {
  const rows: Row[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].op !== "same") {
      rows.push(lines[i++]);
      continue;
    }
    let end = i;
    while (end < lines.length && lines[end].op === "same") end++;
    const keepStart = i === 0 ? 0 : CONTEXT;
    const keepEnd = end === lines.length ? 0 : CONTEXT;
    const hidden = end - i - keepStart - keepEnd;
    if (hidden > 1) {
      rows.push(...lines.slice(i, i + keepStart), { op: "fold", count: hidden }, ...lines.slice(end - keepEnd, end));
    } else {
      rows.push(...lines.slice(i, end));
    }
    i = end;
  }
  return rows;
}

// Each line keeps its height when blank, and its +/- gutter is drawn by CSS so copied text stays the file's own.
const LINE = "block min-h-lh whitespace-pre-wrap break-words pr-3 pl-6 -indent-3 no-underline before:inline-block before:w-3";

/** What changed in a skill between two versions, file by file. */
export function SkillDiff({ files }: { files: SkillDiffFile[] }) {
  if (!files.length) return <p className="text-[12.5px] text-text-3">No changes.</p>;
  return (
    <div className="flex flex-col gap-3">
      {files.map((f) => (
        <section key={f.path} aria-label={`${f.path}, ${f.change}`} className="overflow-hidden rounded-[10px] border border-line bg-output">
          <h3 className="flex h-8 items-center gap-2 border-b border-line px-3 font-mono text-[12px]">
            <span className="truncate">{f.path}</span>
            <span className="ml-auto shrink-0 font-sans text-[11px] text-text-3">{f.change}</span>
          </h3>
          <div className="max-h-80 overflow-auto py-1.5 font-mono text-[12px] leading-relaxed">
            {fold(lineDiff(f.before, f.after)).map((row, i) => {
              if (row.op === "fold") return <span key={i} className={`${LINE} text-text-3`}>{row.count} unchanged lines</span>;
              if (row.op === "add") return <ins key={i} className={`${LINE} bg-lime-wash text-lime-soft before:content-['+']`}>{row.text}</ins>;
              if (row.op === "del") return <del key={i} className={`${LINE} bg-danger-wash text-danger before:content-['-']`}>{row.text}</del>;
              return <span key={i} className={`${LINE} text-output-text`}>{row.text}</span>;
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
