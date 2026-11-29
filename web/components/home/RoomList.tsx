import Link from "next/link";
import type { RoomSummary } from "@/lib/types";

export function RoomList({ rooms }: { rooms: RoomSummary[] }) {
  return (
    <section aria-labelledby="rooms-heading">
      <h2 id="rooms-heading" className="mb-2 text-[11.5px] font-semibold text-text-3">Your rooms</h2>
      <ul className="flex flex-col gap-1">
        {rooms.map((room) => (
          <li key={room.roomId}>
            <Link
              href={`/r/${room.roomId}`}
              className="flex items-center gap-2 rounded-[10px] border border-line bg-surface-1 px-3.5 py-3 text-sm transition-[background-color,border-color] hover:border-line-hover hover:bg-surface-2"
            >
              <span className="min-w-0 flex-1 truncate">{room.name}</span>
              {room.mentions > 0 && (
                <span className="rounded-full bg-amber px-1.5 text-[11px] font-semibold text-amber-ink" aria-label={`${room.mentions} mentions`}>
                  {room.mentions}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
