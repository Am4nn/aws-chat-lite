import type { ReactNode } from "react";

/** The skills pages' column: wide enough for a file tree beside its preview, scrolling as one page. */
export function PageColumn({ children }: { children: ReactNode }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[880px] flex-col gap-6 px-4 pb-10 pt-8 sm:px-7">{children}</div>
    </div>
  );
}
