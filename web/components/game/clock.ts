/** The evening the case runs in starts at 18:00 on the town clock. */
export const EVENING_STARTS = 18 * 60;

const pad = (n: number) => String(n).padStart(2, "0");

/** The town clock as a 24-hour time. Midnight, when the case closes, reads 24:00 so it never looks like a new day. */
export const clockText = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** How much of the evening has gone, such as "3 h 40 min". */
export function eveningUsed(clock: number) {
  const used = clock - EVENING_STARTS;
  const hours = Math.floor(used / 60);
  return [hours > 0 && `${hours} h`, (used % 60 > 0 || hours === 0) && `${used % 60} min`].filter(Boolean).join(" ");
}
