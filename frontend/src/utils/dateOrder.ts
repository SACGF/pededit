import { parsePartialDate } from "../pedigree/dateRanges";

/**
 * The order dates are typed and shown in on the Person tab (#300). Dates are
 * always stored as "YYYY", "YYYY-MM" or "YYYY-MM-DD"; this only decides how a
 * field reads "03/04/1980" and writes it back. A preference of the person
 * typing, so it is kept per browser (localStorage `dateOrder`), like the key
 * position, and never saved with a pedigree. "auto" is the order the
 * browser's region uses.
 *
 * Text drawn on the chart does not follow it: a figure is read by people
 * elsewhere, and "2026-07-01" means one day to all of them.
 */
export type DateOrder = "dmy" | "mdy" | "ymd";
export type DateOrderSetting = "auto" | DateOrder;

const KEY = "dateOrder";

export const DATE_ORDER_LABELS: Record<DateOrder, string> = {
  dmy: "DD/MM/YYYY",
  mdy: "MM/DD/YYYY",
  ymd: "YYYY-MM-DD",
};

/** The order a region writes dates in: day first for "en-AU", month first for "en-US". */
export function localeDateOrder(locale: string | undefined): DateOrder {
  if (!locale) return "ymd";
  try {
    // The Gregorian calendar and Latin digits, so only the order comes from the region.
    const parts = new Intl.DateTimeFormat(locale, { year: "numeric", month: "2-digit", day: "2-digit", calendar: "gregory", numberingSystem: "latn" })
      .formatToParts(new Date(2000, 0, 2)).map(p => p.type);
    const at = (t: Intl.DateTimeFormatPartTypes) => parts.indexOf(t);
    if (at("year") < at("day")) return "ymd";
    return at("day") < at("month") ? "dmy" : "mdy";
  } catch {
    return "ymd";
  }
}

export function browserDateOrder(): DateOrder {
  return localeDateOrder(typeof navigator === "undefined" ? undefined : navigator.language);
}

const listeners = new Set<() => void>();
/** Holds the choice for this page when the browser refuses storage. */
let chosen: DateOrderSetting | undefined;

export function readDateOrderSetting(): DateOrderSetting {
  if (chosen) return chosen;
  try {
    const v = localStorage.getItem(KEY);
    return v !== null && v in DATE_ORDER_LABELS ? (v as DateOrder) : "auto";
  } catch {
    return "auto";
  }
}

export function writeDateOrderSetting(v: DateOrderSetting): void {
  chosen = v;
  try { localStorage.setItem(KEY, v); } catch { /* storage unavailable */ }
  listeners.forEach(l => l());
}

/** Calls `listener` when the setting changes; the return value stops it. */
export function subscribeDateOrder(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const orderOf = (setting: DateOrderSetting): DateOrder => (setting === "auto" ? browserDateOrder() : setting);

/** The order now, for text made outside a component (the editor warnings). */
export function currentDateOrder(): DateOrder {
  return orderOf(readDateOrderSetting());
}

const two = (n: string) => n.padStart(2, "0");

/**
 * What was typed, as a stored date: "-", "/" and "." all separate, and a
 * day or month may be one digit. Four digits first is always year, month,
 * day; otherwise the year is last and `order` says which of the others is
 * the day. Undefined when it is not a date, or when that would be a guess:
 * "03/04/1980" under "ymd", which does not say, and "03/14/1980" under
 * "dmy", where day and month are never swapped to make a date.
 */
export function typedDate(text: string, order: DateOrder): string | undefined {
  const parts = text.trim().split(/\s*[-/.]\s*/);
  if (parts.length > 3 || !parts.every(p => /^\d+$/.test(p))) return undefined;
  const yearFirst = parts[0]!.length === 4;
  let ordered = parts;
  if (!yearFirst) {
    if (parts.length === 3 && order === "ymd") return undefined;
    ordered = [...parts].reverse();
    if (parts.length === 3 && order === "mdy") ordered = [parts[2]!, parts[0]!, parts[1]!];
  }
  const iso = ordered.map((p, i) => (i === 0 ? p : two(p))).join("-");
  return parsePartialDate(iso) ? iso : undefined;
}

/** A stored date as a field shows it: "14/03/1980", "03/1980" or "1980". Text that is not a date is unchanged. */
export function shownDate(stored: string, order: DateOrder): string {
  const text = stored.trim();
  if (order === "ymd" || !parsePartialDate(text)) return stored;
  const [y, m, d] = text.split("-");
  if (!m) return y!;
  if (!d) return `${m}/${y}`;
  return order === "dmy" ? `${d}/${m}/${y}` : `${m}/${d}/${y}`;
}
