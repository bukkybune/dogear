// Calendar-day math for work authorization. Every date here is a calendar
// day, "YYYY-MM-DD", never an instant. Days are turned into day numbers
// (whole days since 1970-01-01, read as UTC), so arithmetic is plain integer
// math: no time zone and no daylight-saving change can add or lose a day.
// Counting a range is a subtraction, never a loop over its days.

export type CalendarDay = string; // "YYYY-MM-DD"

// Inclusive on both ends: { start: "2026-02-01", end: "2026-02-01" } is 1 day.
export type DayRange = { start: CalendarDay; end: CalendarDay };

const MS_PER_DAY = 86_400_000;
const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

// True for a real calendar day in the YYYY-MM-DD shape (rejects 2026-02-30).
export function isCalendarDay(value: string): boolean {
  const match = DAY_PATTERN.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function dayNumber(day: CalendarDay): number {
  if (!isCalendarDay(day)) throw new RangeError("Not a calendar day (YYYY-MM-DD).");
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) / MS_PER_DAY;
}

export function fromDayNumber(n: number): CalendarDay {
  return new Date(n * MS_PER_DAY).toISOString().slice(0, 10);
}

export function addDays(day: CalendarDay, n: number): CalendarDay {
  return fromDayNumber(dayNumber(day) + n);
}

// The same calendar day n months later. A day that does not exist in the
// target month rolls over (Feb 29, 2028 + 12 months = Mar 1, 2029), which
// makes "n months, minus one day" end on the last day before it.
export function addMonths(day: CalendarDay, n: number): CalendarDay {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1 + n, d)).toISOString().slice(0, 10);
}

// The same calendar day n months later, or the month's last day when that
// day does not exist (Nov 30 + 3 months = Feb 28). Never later than the
// target month, so a deadline computed with it is never late.
export function addMonthsClamped(day: CalendarDay, n: number): CalendarDay {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

// Days from start to end, both included; 0 when end is before start.
export function daysInclusive(start: CalendarDay, end: CalendarDay): number {
  return Math.max(0, dayNumber(end) - dayNumber(start) + 1);
}

// YYYY-MM-DD compares correctly as a string.
export const minDay = (a: CalendarDay, b: CalendarDay): CalendarDay => (a <= b ? a : b);
export const maxDay = (a: CalendarDay, b: CalendarDay): CalendarDay => (a >= b ? a : b);

// The days two ranges share, or null if none.
export function intersect(a: DayRange, b: DayRange): DayRange | null {
  const start = maxDay(a.start, b.start);
  const end = minDay(a.end, b.end);
  return start <= end ? { start, end } : null;
}

// Whether two ranges share a day. An open end (null) runs forever, so an
// open-ended range overlaps everything from its start on.
export function rangesOverlap(
  a: { start: CalendarDay; end: CalendarDay | null },
  b: { start: CalendarDay; end: CalendarDay | null },
): boolean {
  return (a.end === null || b.start <= a.end) && (b.end === null || a.start <= b.end);
}
