import Link from "next/link";
import { buttonClass } from "@/components/ui/Button";

export function GameCard() {
  return (
    <section aria-labelledby="game-heading" className="overflow-hidden rounded-xl border border-line bg-surface-1">
      <img src="/game-art/street-map.webp" alt="" className="aspect-video w-full object-cover" />
      <div className="flex items-center gap-4 p-4">
        <div className="min-w-0 flex-1">
          <h2 id="game-heading" className="font-display text-lg font-bold">Hollow Creek</h2>
          <p className="text-sm text-text-2">Tonight's case: The Tuesday Takings</p>
        </div>
        <Link href="/play" className={buttonClass({ variant: "amber" })}>Play</Link>
      </div>
    </section>
  );
}
