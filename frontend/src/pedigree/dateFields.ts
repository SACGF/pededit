import type { Individual, Pedigree } from "@pedigree-editor/layout-engine";
import { parsePartialDate, type PartialDate } from "./dateRanges";
import { currentDateOrder, shownDate } from "../utils/dateOrder";

/**
 * Every date recorded about a person, and what counts as one in it. A field
 * that holds a date is listed here: `validation.ts` makes a
 * "<field>-unparseable" warning for each, which the Person tab shows on the
 * field, and `__tests__/dateFields.test.tsx` fails when the JSON schema
 * describes a date that is not listed (or listed as a clinical detail with
 * `date: true`, whose warning is `unreadRecordedOnMessage`), or a listed
 * field whose warning does not reach its tab.
 */
export interface PersonDateField {
  field: "dob" | "dod" | "lmp";
  /** A year alone or a year and month is a date here (often all that is known of a death). */
  partial: boolean;
  /** What is drawn when the text is not read as a date. */
  ifUnread: string;
  /** A date of the right kind, for the message. */
  example: string;
}

export const PERSON_DATE_FIELDS: readonly PersonDateField[] = [
  { field: "dob", partial: true, ifUnread: "drawn as typed", example: "1935" },
  { field: "dod", partial: true, ifUnread: "not drawn", example: "2007" },
  { field: "lmp", partial: false, ifUnread: "drawn as typed", example: "2026-07-01" },
];

/** The date `text` stands for, or undefined when it is not one of the kind allowed. Blank is undefined. */
export function readDate(text: string | undefined, partial: boolean): PartialDate | undefined {
  const t = text?.trim();
  if (!t) return undefined;
  const date = parsePartialDate(t);
  return date && (partial || date.d !== undefined) ? date : undefined;
}

/** Text that is there but not read as a date. */
export function unreadDate(text: string | undefined, partial: boolean): boolean {
  return !!text?.trim() && !readDate(text, partial);
}

/** "Use a year (1935) or a date (14/03/1935)." or "Use a date (01/07/2026).": what a message asks for, in the browser's date order. */
export function dateAdvice({ partial, example }: Pick<PersonDateField, "partial" | "example">): string {
  const date = shownDate(partial ? `${example}-03-14` : example, currentDateOrder());
  return partial ? `Use a year (${example}) or a date (${date}).` : `Use a date (${date}).`;
}

/** The warning on a person's date field that is not read as a date, or null. */
export function unreadDateMessage(ind: Individual, f: PersonDateField): string | null {
  return unreadDate(ind[f.field], f.partial) ? `Not read as a date, so ${f.ifUnread}. ${dateAdvice(f)}` : null;
}

/**
 * The warning on the clinical details' date, or null. Living people's ages
 * are counted to it (`livingAgeDay`), so one that is not read changes them.
 */
export function unreadRecordedOnMessage(pedigree: Pedigree): string | null {
  if (!unreadDate(pedigree.clinicalDetails?.recordedOn, false)) return null;
  const ages = pedigree.canvasSettings?.showLivingAges ? " and ages are counted to today" : "";
  return `Not read as a date, so written in the key as typed${ages}. ${dateAdvice({ partial: false, example: "2026-11-12" })}`;
}
