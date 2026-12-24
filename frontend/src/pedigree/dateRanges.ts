/**
 * Partial dates ("2007", "2007-03", "2007-03-14"): reading them, the age
 * at death drawn under a symbol, and arithmetic for the editor warnings.
 * A partial date stands for every day it could
 * be, so each comparison asks what is certain: 2007 is not certainly before
 * 2007-03-14, and someone born in 1950 is 55 or 56 in 2006. A check flags
 * only what holds for every day the dates could be.
 */
const DAY = 86_400_000;

export interface PartialDate { y: number; m?: number; d?: number }

/** "2007", "2007-03" or "2007-03-14" (often only the year of death is known); anything else is undefined. */
export function parsePartialDate(text: string): PartialDate | undefined {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(text);
  if (!m) return undefined;
  const y = +m[1]!, mo = m[2] ? +m[2] : undefined, d = m[3] ? +m[3] : undefined;
  if (mo !== undefined && (mo < 1 || mo > 12)) return undefined;
  // Day 0 of the next month is the last day of this one, so 2026-02-29 and 2026-04-31 are refused.
  if (d !== undefined && (d < 1 || d > new Date(Date.UTC(y, mo!, 0)).getUTCDate())) return undefined;
  return { y, ...(mo ? { m: mo } : {}), ...(d ? { d } : {}) };
}

/**
 * Age on a day (of death, or today) from two full dates: "72y", or "4 mo"
 * under a year, "5 d" under a month. Undefined when either date lacks a month
 * or day (a year alone leaves the age a year out) or the day is before birth.
 */
export function ageOn(birth: PartialDate, day: PartialDate): string | undefined {
  if (birth.m === undefined || birth.d === undefined || day.m === undefined || day.d === undefined) return undefined;
  const before = day.m < birth.m || (day.m === birth.m && day.d < birth.d);
  const years = day.y - birth.y - (before ? 1 : 0);
  if (years >= 1) return `${years}y`;
  const months = (day.y - birth.y) * 12 + day.m - birth.m - (day.d < birth.d ? 1 : 0);
  if (months >= 1) return `${months} mo`;
  const days = Math.round((Date.UTC(day.y, day.m - 1, day.d) - Date.UTC(birth.y, birth.m - 1, birth.d)) / DAY);
  return days >= 0 ? `${days} d` : undefined;
}

/** A partial date as it is stored: "1980-04-03", "1980-04" or "1980". */
export function storedDate({ y, m, d }: PartialDate): string {
  return [String(y).padStart(4, "0"), ...[m, d].flatMap(n => (n === undefined ? [] : [String(n).padStart(2, "0")]))].join("-");
}

/** The first and last day a partial date could be, as days since 1970-01-01 (UTC). */
export function dayRange(d: PartialDate): [number, number] {
  const day = (y: number, m: number, dd: number) => Math.round(Date.UTC(y, m, dd) / DAY);
  if (d.m === undefined) return [day(d.y, 0, 1), day(d.y, 11, 31)];
  if (d.d === undefined) return [day(d.y, d.m - 1, 1), day(d.y, d.m, 0)];
  const one = day(d.y, d.m - 1, d.d);
  return [one, one];
}

/** Whether `a` is certainly before `b` (every day `a` could be is before every day `b` could be). */
export function certainlyBefore(a: PartialDate, b: PartialDate): boolean {
  return dayRange(a)[1] < dayRange(b)[0];
}

/** Whole years from day `from` to day `to` (both days since 1970-01-01), as an age is counted. */
function wholeYears(from: number, to: number): number {
  const a = new Date(from * DAY), b = new Date(to * DAY);
  let years = b.getUTCFullYear() - a.getUTCFullYear();
  if (b.getUTCMonth() < a.getUTCMonth() || (b.getUTCMonth() === a.getUTCMonth() && b.getUTCDate() < a.getUTCDate())) years--;
  return years;
}

/**
 * The least and greatest age in whole years someone born on `birth` could
 * be on `at`. Born 1950, at 2006: 55 to 56.
 */
export function ageRange(birth: PartialDate, at: PartialDate): { min: number; max: number } {
  const [bFirst, bLast] = dayRange(birth);
  const [aFirst, aLast] = dayRange(at);
  return { min: wholeYears(bLast, aFirst), max: wholeYears(bFirst, aLast) };
}

/** The least number of days between two partial dates, in either order (0 when they could be the same day). */
export function minDaysApart(a: PartialDate, b: PartialDate): number {
  const [aFirst, aLast] = dayRange(a);
  const [bFirst, bLast] = dayRange(b);
  return Math.max(0, bFirst - aLast, aFirst - bLast);
}

/** A date as a full partial date, for "today". */
export function partialDateOf(date: Date): PartialDate {
  return { y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate() };
}

/** The same date `years` later; 29 February becomes 28 February in a common year. */
export function addYears(d: PartialDate, years: number): PartialDate {
  if (d.m === 2 && d.d === 29) return { y: d.y + years, m: 2, d: 28 };
  return { ...d, y: d.y + years };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A stored date with its month as a word, "3 April 1980", or undefined when it has no month or is not a date. */
export function spelledDate(stored: string): string | undefined {
  const date = parsePartialDate(stored.trim());
  if (!date?.m) return undefined;
  return `${date.d ? `${date.d} ` : ""}${MONTHS[date.m - 1]} ${date.y}`;
}
