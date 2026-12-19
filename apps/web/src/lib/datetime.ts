// Combine a calendar day and a wall-clock time into one exact instant, in a
// given IANA time zone (e.g. "America/New_York") or, by default, the user's.
// Used for interview times: "Jan 8, 2:00 PM" → "2027-01-08T19:00:00.000Z".
//
// Daylight saving time makes some wall times ambiguous:
// - Gap (spring forward): a time that does not exist, e.g. 2:30 AM on the
//   morning clocks jump from 2:00 to 3:00. It moves forward by the gap,
//   to 3:30 AM.
// - Overlap (fall back): a time that happens twice, e.g. 1:30 AM on the
//   morning clocks go from 2:00 back to 1:00. The first occurrence is used.
// Both match what JavaScript's Date does for the local zone, so passing no
// zone and passing the local zone give the same answer.

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

// The zone's offset from UTC, in ms, at a given instant.
function offsetAt(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wallAsUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return wallAsUtc - Math.floor(utcMs / 1000) * 1000;
}

export function zonedDateTimeToIso(day: string, time: string, timeZone?: string): string {
  const d = DAY.exec(day);
  const t = TIME.exec(time);
  if (!d || !t) throw new Error(`Expected YYYY-MM-DD and HH:MM, got "${day}" and "${time}"`);

  // No zone given: let Date use the local zone itself. Same gap and overlap
  // rules, and it can never disagree with the rest of the page (Intl can
  // report "Etc/Unknown" in odd environments while Date uses UTC).
  if (timeZone === undefined) {
    return new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2])).toISOString();
  }

  // The wall time written as if it were UTC.
  const wall = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));

  // The zone's offset just before and just after this wall time. Unless a
  // transition happens within 12 hours they are equal; around a transition
  // they are the old and new offsets.
  const before = offsetAt(wall - 12 * 3_600_000, timeZone);
  const after = offsetAt(wall + 12 * 3_600_000, timeZone);

  // Each candidate instant is valid if the zone really shows this wall time then.
  const valid = [...new Set([before, after])]
    .map((offset) => wall - offset)
    .filter((utc) => utc + offsetAt(utc, timeZone) === wall)
    .sort((a, b) => a - b);

  // Overlap: two valid instants, take the first. Normal: exactly one.
  // Gap: none; use the offset from before the jump, which lands the same
  // distance past the jump (2:30 → 3:30).
  const utc = valid[0] ?? wall - before;
  return new Date(utc).toISOString();
}

// The reverse, for filling edit forms: an instant as { day, time } in a zone.
export function isoToZonedParts(iso: string, timeZone?: string) {
  const pad = (n: number) => String(n).padStart(2, "0");
  if (timeZone === undefined) {
    const local = new Date(iso);
    return {
      day: `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`,
      time: `${pad(local.getHours())}:${pad(local.getMinutes())}`,
    };
  }
  const shifted = new Date(Date.parse(iso) + offsetAt(Date.parse(iso), timeZone));
  return {
    day: `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`,
    time: `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`,
  };
}
