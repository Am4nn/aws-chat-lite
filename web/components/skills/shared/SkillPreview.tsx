import { Bar } from "@/components/ui/Skeleton";

/** One skill file's text as written. The box keeps its height while the text loads, so the page doesn't jump. */
export function SkillPreview({ path, text }: { path: string; text: string | null }) {
  const box = "h-72 rounded-[10px] border border-line bg-output";
  if (text === null) {
    return (
      <div aria-busy="true" aria-label={`Loading ${path}`} className={`${box} flex flex-col gap-2 p-3 motion-safe:animate-pulse`}>
        <Bar className="h-3 w-2/3" />
        <Bar className="h-3 w-1/2" />
        <Bar className="h-3 w-3/5" />
      </div>
    );
  }
  return (
    <pre
      aria-label={`Contents of ${path}`} tabIndex={0}
      className={`${box} overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-[12px] leading-relaxed text-output-text`}
    >
      {text}
    </pre>
  );
}
