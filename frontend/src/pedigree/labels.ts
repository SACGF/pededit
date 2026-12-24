/**
 * Name labels under symbols. Slots are 80px apart (68px compact) and a
 * long name at a fixed width runs into its neighbours, so names wrap onto up
 * to two lines at the slot width and are cut with an ellipsis beyond that.
 * The full name stays in the data and shows under the hover pill. Framework-free
 * and shared by the canvas, `svgExporter`, `uShapeExporter` and the lint.
 *
 * A pedigree can ask for one line instead (`canvasSettings.nameLabels`
 * "truncate"). That applies to the canvas only, where hovering gives the full
 * name; exports cannot be hovered, so they always wrap.
 */

import type { Individual, NameLabelMode, Pedigree } from "@pedigree-editor/layout-engine";
import { onsetsOf } from "./onset";
import { tagCanvasText, tagsOf } from "./tags";
import { tagPaint } from "./tagFills";
import { branchOf } from "./collapse";
import { evaluationsOf, evaluationParts, evaluationText } from "./evaluation";
import { notationOf } from "./notation";
import type { NotationEdition } from "@pedigree-editor/layout-engine";
import { assignedAtBirthText } from "./gender";
import { inbreedingLabel } from "./relatedness";
import { DECEASED_OVERHANG } from "./constants";
import { ageOn, ageRange, parsePartialDate, partialDateOf, type PartialDate } from "./dateRanges";
import { pregnancyTexts } from "./lifeStatus";

export const LABEL_FONT_SIZE = 10;
/** Rough sans-serif advance (px) per character at LABEL_FONT_SIZE. */
export const LABEL_CHAR_WIDTH = 5.8;
/**
 * The same in bold, for the name: the first thing under the symbol, in
 * bold, unless the name is a pedigree number (`NameWeight`). Measured in
 * chromium, bold sans-serif is about 8% wider than regular.
 */
export const NAME_CHAR_WIDTH = 6.3;

/**
 * How a name is written under the symbol: "bold" for a person's name,
 * "regular" when it is a pedigree number (a de-identified figure), as
 * numbers are in published figures.
 */
export type NameWeight = "bold" | "regular";

/** Advance per character of a name in `weight`. */
export function nameCharWidth(weight: NameWeight = "bold"): number {
  return weight === "bold" ? NAME_CHAR_WIDTH : LABEL_CHAR_WIDTH;
}
/** Height (px) of a line of text under a symbol, on the canvas and in figures. */
export const LABEL_LINE_HEIGHT = 13;
export const MAX_LABEL_LINES = 2;
/**
 * How far (px) below its baseline a line of small text is taken to reach
 * (descenders), where a box is put round it: the text under a symbol, a
 * couple's label, a copy number.
 */
export const DESCENDER_DROP = 3;
/** Fewest characters a label is given room for, however narrow the slot. */
const MIN_LABEL_CHARS = 4;
/**
 * Gap (px) left between a label and the slot's edges, both sides together.
 * 5 so that a compact slot (68px) holds ten bold letters: at 6px it held
 * nine, and a ten-letter first name broke one letter from its end.
 */
const LABEL_SLOT_GAP = 5;
export const ELLIPSIS = "…";

/** The pedigree's name label setting; anything absent or unrecognised is "wrap". */
export function nameLabelMode(pedigree: Pick<Pedigree, "canvasSettings">): NameLabelMode {
  return pedigree.canvasSettings?.nameLabels === "truncate" ? "truncate" : "wrap";
}

/** Lines a name may take on the canvas in each mode. */
export function canvasLabelLines(mode: NameLabelMode): number {
  return mode === "truncate" ? 1 : MAX_LABEL_LINES;
}

/** True when `lines` (from wrapLabel) leave out part of `text`. */
export function isLabelCut(lines: string[], text: string | undefined): boolean {
  const squash = (s: string) => s.replace(/\s+/g, "");
  return squash(lines.join("")) !== squash(text ?? "");
}

/** Estimated rendered width (px) of a line of label text (`charWidth` per character, regular text by default). */
export function textWidth(text: string, charWidth = LABEL_CHAR_WIDTH): number {
  return text.length * charWidth;
}

/** Widest a label may be under a symbol in a slot `slotWidth` px wide: a small gap each side. */
export function labelMaxWidth(slotWidth: number): number {
  return Math.max(LABEL_CHAR_WIDTH * MIN_LABEL_CHARS, slotWidth - LABEL_SLOT_GAP);
}

/**
 * Break `text` into at most `maxLines` lines no wider than `maxWidth` px:
 * greedy word wrap, a word wider than a line is split by characters, and
 * whatever does not fit is dropped from the last line with an ellipsis.
 * Empty text gives no lines. `charWidth` is the advance per character
 * (`NAME_CHAR_WIDTH` for a bold name).
 */
export function wrapLabel(text: string | undefined, maxWidth: number, maxLines = MAX_LABEL_LINES, charWidth = LABEL_CHAR_WIDTH): string[] {
  const clean = (text ?? "").trim().replace(/\s+/g, " ");
  if (!clean) return [];
  // The small allowance keeps a width that is a whole number of characters (63 / 6.3) from rounding down.
  const maxChars = Math.max(1, Math.floor(maxWidth / charWidth + 1e-6));
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  const push = (line: string) => { lines.push(line); current = ""; };
  for (let w = 0; w < words.length; w++) {
    let word = words[w]!;
    while (word.length > 0) {
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length <= maxChars) { current = candidate; word = ""; continue; }
      if (current) { push(current); continue; }
      // A single word wider than a line: split it.
      push(word.slice(0, maxChars));
      word = word.slice(maxChars);
    }
    if (lines.length >= maxLines) {
      const rest = [word, ...words.slice(w + 1)].filter(Boolean);
      // Splitting a long word can push past maxLines: keep only maxLines.
      if (rest.length || current || lines.length > maxLines) return truncate(lines.slice(0, maxLines), maxChars, [current, ...rest].filter(Boolean).join(" "));
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;
  return truncate(lines.slice(0, maxLines), maxChars, lines.slice(maxLines).join(" "));
}

/** Mark the last line as cut, keeping it within maxChars. */
function truncate(lines: string[], maxChars: number, _dropped: string): string[] {
  const last = lines[lines.length - 1]!;
  const kept = last.length + 1 > maxChars ? last.slice(0, Math.max(1, maxChars - 1)).trimEnd() : last;
  return [...lines.slice(0, -1), kept + ELLIPSIS];
}

/** The text of the name label: the name alone. The pedigree number has its own line, last in `detailLines`. */
export function nameLabelText(ind: Individual): string | undefined {
  return ind.name;
}

/** Width (px) of the widest of several label lines (`charWidth` per character, regular text by default). */
export function linesWidth(lines: string[], charWidth = LABEL_CHAR_WIDTH): number {
  return lines.reduce((w, l) => Math.max(w, textWidth(l, charWidth)), 0);
}

/**
 * The text under the name, as sections in NSGC order (2008, Fig. 1
 * instructions: age or year of birth or death, then evaluation, then the
 * pedigree number), each cut to the label width:
 *
 *   0. `pregnancy`: a pregnancy's or loss's gestational age ("20 wk"), the sex
 *      and how it was found ("female by US") and,
 *      for a pregnancy, "LMP: 2026-07-01" (`pregnancyTexts`, up to two
 *      lines each, as the date alone fills a slot): the age of
 *      someone not yet born, so first, as NSGC draws it;
 *   1. `age`: the free-text age when set, otherwise birth and death
 *      (`ageLines`: "b. 1978", "d. 72y", or "b. 1935" over "d. 2007"), as
 *      the standard prefers a year or age to a full date;
 *   2. `onset`: one line per age of onset;
 *   3. `gender`: the sex assigned at birth ("AMAB", "AFAB", "UAAB") under
 *      a symbol drawn by gender identity, then "VSC" for a variation in
 *      sex characteristics (NSGC 2022);
 *   3a. `karyotype`: the karyotype when known ("47,XY,+21"), up to two
 *      lines broken after a comma (`karyotypeLines`). NSGC 2008 writes it
 *      under a pregnancy after the gestational age, and 2022 as a result
 *      under the symbol, so it comes before the evaluations;
 *   4. `evaluation`: each evaluation, "BRCA1 ... +", up to two
 *      lines each;
 *   5. `tags`: the person's text tags ("+/-"), on one line wrapped to the
 *      width, each in its colour (`runs`). NSGC 2022 writes a genotype as
 *      a result under the symbol, so they follow the evaluations;
 *   6. `inbreeding`: the inbreeding coefficient ("F = 1/16") of someone
 *      whose parents are related, when the pedigree draws coefficients
 *      (#86). NSGC has no place for it; it goes with what was worked
 *      out about the person, above the number that only locates them;
 *   7. `notes`: the person's notes, unless the pedigree hides them
 *      (`canvasSettings.showNotes` false). NSGC's list has no comment
 *      line, so they go after everything recorded or worked out about the
 *      person and above the number, in full or up to `NOTE_LINES` lines
 *      (`canvasSettings.notesLength`, `noteLines`);
 *   8. `number`: the pedigree number ("II-3") when `numbers` has one,
 *      which callers pass only when the pedigree shows numbers.
 *
 * A collapsed-branch group symbol has only its sex at birth codes and its number. Shared by the canvas, both
 * SVG exporters and the lints through the glyph's `detailLines`.
 */
export interface DetailSection {
  key: "pregnancy" | "age" | "onset" | "gender" | "karyotype" | "evaluation" | "tags" | "inbreeding" | "notes" | "number";
  lines: string[];
  /** Lines drawn in more than one colour, one entry per line: the text tags. */
  runs?: TextRun[][];
}

/** A piece of a line under the symbol drawn in its own colour. */
export interface TextRun {
  text: string;
  color: string;
}

/** What is written under someone with a variation in sex characteristics (NSGC 2022). */
export const VSC_TEXT = "VSC";

export function detailSections(ind: Individual, maxWidth: number, pedigree: Pedigree, numbers?: Map<string, string>): DetailSection[] {
  const number: DetailSection = { key: "number", lines: wrapLabel(numbers?.get(ind.id), maxWidth, 1) };
  const branch = branchOf(pedigree, ind.id);
  if (branch) return [{ key: "gender", lines: wrapLabel(branch.assignedAtBirth, maxWidth, 1) }, number];
  return [
    { key: "pregnancy", lines: pregnancyTexts(ind).flatMap(l => wrapLabel(l, maxWidth)) },
    { key: "age", lines: ageLines(ind, livingAgeDay(pedigree)).flatMap(l => wrapLabel(l, maxWidth, 1)) },
    { key: "onset", lines: onsetLines(ind, pedigree, maxWidth) },
    { key: "gender", lines: [...wrapLabel(assignedAtBirthText(ind, pedigree), maxWidth, 1), ...(ind.vsc ? [VSC_TEXT] : [])] },
    { key: "karyotype", lines: karyotypeLines(ind.karyotype, maxWidth) },
    { key: "evaluation", lines: evaluationLines(ind, maxWidth, notationOf(pedigree)) },
    tagSection(ind, pedigree, maxWidth),
    { key: "inbreeding", lines: wrapLabel(inbreedingLabel(pedigree, ind.id), maxWidth, 1) },
    { key: "notes", lines: showsNotes(pedigree) ? noteLines(ind.notes, maxWidth, noteLineLimit(pedigree)) : [] },
    number,
  ];
}

/** Every line under the name, top to bottom. */
export function detailLines(sections: DetailSection[]): string[] {
  return sections.flatMap(s => s.lines);
}

/**
 * The coloured pieces of each line of `detailLines`, by line index, for the
 * lines drawn in colour (the text tags). Empty when every line is plain black.
 */
export function detailRuns(sections: DetailSection[]): Record<number, TextRun[]> {
  const out: Record<number, TextRun[]> = {};
  let k = 0;
  for (const s of sections) {
    s.runs?.forEach((runs, i) => { out[k + i] = runs; });
    k += s.lines.length;
  }
  return out;
}

/**
 * The text tags under the name: one line with every tag, a space between
 * them, wrapped to `maxWidth` at the tags (a tag wider than a line is cut).
 * Each tag keeps its colour, after the monochrome setting, since the colour
 * matches the key.
 */
export function tagSection(ind: Individual, pedigree: Pedigree, maxWidth: number): DetailSection {
  const tags = tagsOf(ind, pedigree).filter(t => t.style === "text");
  const runs: TextRun[][] = [];
  let line: TextRun[] = [];
  const lineText = (rs: TextRun[]) => rs.map(r => r.text).join(" ");
  for (const tag of tags) {
    const text = wrapLabel(tagCanvasText(tag), maxWidth, 1)[0];
    if (!text) continue;
    const run = { text, color: tagPaint(tag, pedigree).color };
    if (line.length > 0 && textWidth(lineText([...line, run])) > maxWidth) {
      runs.push(line);
      line = [];
    }
    line.push(run);
  }
  if (line.length > 0) runs.push(line);
  return runs.length > 0 ? { key: "tags", lines: runs.map(lineText), runs } : { key: "tags", lines: [] };
}

/**
 * True when the detail block runs past one age line (a birth and a death
 * line count as two; a pregnancy's gestational age is its age line). A two-line name plus one age line clears the sibship bar of the person's children; anything
 * more can reach it, so the block then gets a white backing (a `<rect>`
 * behind the text) and the bar shows a gap under the text instead of
 * running through it.
 */
export function detailsBacked(sections: DetailSection[]): boolean {
  const ageLike = (s: DetailSection) => s.key === "age" || s.key === "pregnancy";
  const ageLineCount = sections.filter(ageLike).reduce((n, s) => n + s.lines.length, 0);
  return ageLineCount > 1 || sections.some(s => !ageLike(s) && s.lines.length > 0);
}

/**
 * The age lines, NSGC 2008 Fig. 1: "age, or year of birth /
 * death", a year or an age rather than a full date, for privacy. The full
 * dates stay in the data, the edit panel and the CSV.
 *
 *   - the free-text age when set ("d. 60s"), alone;
 *   - deceased with full dates of birth and death: the age at death alone,
 *     "d. 72y" ("d. 4 mo", "d. 5 d" under a year or a month);
 *   - living, with a date of birth and `livingOn` (the day to count to,
 *     `livingAgeDay`): the age alone, "48y", or "~48y" when a year or month
 *     of birth leaves it a year out (`livingAge`);
 *   - otherwise "b. 1935" and "d. 2007", each when known, on two lines when
 *     both are (one line, "b. 1935, d. 2007", is wider than a slot).
 *
 * A date of birth that does not start with a year (the age range a
 * de-identified export puts there) is shown as it is. A date of death
 * counts only while the person is marked deceased, and only when it reads
 * as a year, year-month or full date.
 */
export function ageLines(ind: Pick<Individual, "age" | "dob" | "dod" | "deceased" | "lifeStatus">, livingOn?: PartialDate): string[] {
  const age = ind.age?.trim();
  if (age) return [age];
  const dobText = ind.dob?.trim();
  const birth = dobText ? parsePartialDate(dobText) : undefined;
  const death = ind.deceased && ind.dod ? parsePartialDate(ind.dod.trim()) : undefined;
  const atDeath = birth && death ? ageOn(birth, death) : undefined;
  if (atDeath) return [`d. ${atDeath}`];
  const living = birth && livingOn && !ind.deceased && !ind.lifeStatus ? livingAge(birth, livingOn) : undefined;
  if (living) return [living];
  const lines: string[] = [];
  if (dobText) lines.push(birth ? `b. ${birth.y}` : dobText);
  if (death) lines.push(`d. ${death.y}`);
  return lines;
}

/** Before an age that may be a year too high, as only the year or month of birth is known. */
const APPROXIMATE = "~";

/**
 * A living person's age on a day. A year or month of birth gives the age
 * they reach by the end of it, marked "~" unless the birthday has certainly
 * passed. Undefined, so the year of birth is drawn, when they could be under
 * a year old: "~1y" might be a newborn.
 */
function livingAge(birth: PartialDate, on: PartialDate): string | undefined {
  if (birth.d !== undefined) return ageOn(birth, on);
  const { min, max } = ageRange(birth, on);
  if (min < 1) return undefined;
  return `${min === max ? "" : APPROXIMATE}${max}y`;
}

/**
 * The day living people's ages are counted to, when the pedigree draws them
 * (`canvasSettings.showLivingAges`, #301): the date it was recorded, so that a
 * saved chart's ages stay true to it, else today.
 */
export function livingAgeDay(pedigree: Pedigree, today = new Date()): PartialDate | undefined {
  if (!pedigree.canvasSettings?.showLivingAges) return undefined;
  const recorded = parsePartialDate(pedigree.clinicalDetails?.recordedOn?.trim() ?? "");
  return recorded?.d !== undefined ? recorded : partialDateOf(today);
}

/**
 * For the key: the day the ages drawn were counted to, and whether any is
 * approximate. Undefined when no one drawn has a worked-out living age.
 */
export function agesAsOf(drawn: Pedigree): { day: PartialDate; approximate: boolean } | undefined {
  const day = livingAgeDay(drawn);
  if (!day) return undefined;
  const workedOut = drawn.individuals.filter(i => !branchOf(drawn, i.id))
    .map(i => ({ age: ageLines(i, day).join(), without: ageLines(i).join() }))
    .filter(({ age, without }) => age !== without);
  return workedOut.length > 0 ? { day, approximate: workedOut.some(({ age }) => age.startsWith(APPROXIMATE)) } : undefined;
}

/** True for a typed age that is an age at death ("d. 72", "died 72"), which never goes out of date. */
export function isAgeAtDeath(age: string): boolean {
  return /^\s*(d\b|died\b|dec)/i.test(age);
}

/**
 * When the typed ages of the living people drawn were entered (#301): the
 * first and last day, and whether some have no day recorded. Undefined when
 * none has one.
 */
export function agesEntered(drawn: Pedigree): { first: string; last: string; someUnknown: boolean } | undefined {
  const typed = drawn.individuals.filter(i => i.age?.trim() && !i.deceased && !i.lifeStatus && !isAgeAtDeath(i.age));
  // Stored dates sort as text.
  const days = typed.flatMap(i => (i.ageEnteredOn && parsePartialDate(i.ageEnteredOn) ? [i.ageEnteredOn] : [])).sort();
  if (days.length === 0) return undefined;
  return { first: days[0]!, last: days[days.length - 1]!, someUnknown: days.length < typed.length };
}

/** The age lines as one string ("b. 1935, d. 2007"), for the edit panel's hint. */
export function ageText(ind: Individual, pedigree: Pedigree): string | undefined {
  const lines = ageLines(ind, livingAgeDay(pedigree));
  return lines.length ? lines.join(", ") : undefined;
}

/**
 * Age of onset lines, one per condition: "onset 40s" for the affected
 * status, the tag's canvas text then the age ("BC 45y") for a condition tag.
 * When a line is too wide the tag text is cut first, so the age survives.
 */
export function onsetLines(ind: Individual, pedigree: Pedigree, maxWidth: number): string[] {
  return onsetsOf(ind, pedigree).map(({ tag, onset }) => {
    const head = tag ? tagCanvasText(tag) : "onset";
    const full = `${head} ${onset}`;
    if (textWidth(full) <= maxWidth) return full;
    const room = maxWidth - textWidth(` ${onset}`);
    if (room < textWidth(`xx${ELLIPSIS}`)) return wrapLabel(onset, maxWidth, 1)[0]!;
    return `${wrapLabel(head, room, 1)[0]} ${onset}`;
  });
}

/**
 * Evaluation lines. A variant name rarely fits one slot, so
 * each evaluation may wrap onto a second line and is cut with an ellipsis
 * beyond that, never losing the result:
 *
 *  - NSGC 2022 (default): "BRCA1 c.5266dupC +", the detail then the result
 *    ("BRCA1" / "c.5266dupC +"); a cut keeps the mark at the end of the
 *    last line. Nothing recorded: no line.
 *  - NSGC 2008: "E+ (BRCA1 c.5266dupC)", "E1+", "E2-" when there are
 *    several; the E and its result come first, so they always show.
 */
export function evaluationLines(ind: Individual, maxWidth: number, notation: NotationEdition = "nsgc2022"): string[] {
  const evs = evaluationsOf(ind);
  if (notation === "nsgc2008") {
    return evs.flatMap((ev, i) => wrapLabel(evaluationText(ev, notation, i, evs.length), maxWidth, EVALUATION_LINES).slice(0, EVALUATION_LINES));
  }
  return evs.flatMap(ev => {
    const { detail, mark } = evaluationParts(ev);
    if (!detail) return mark ? [mark] : [];
    const whole = mark ? `${detail} ${mark}` : detail;
    const lines = wrapLabel(whole, maxWidth, EVALUATION_LINES);
    if (!mark || lines.join(" ") === whole) return lines;
    // Too long: cut the detail, keeping room for " +" on the last line.
    const cut = wrapLabel(detail, maxWidth, EVALUATION_LINES);
    const lastChars = Math.max(1, Math.floor((maxWidth - textWidth(` ${mark}`)) / LABEL_CHAR_WIDTH));
    let last = cut[cut.length - 1]!;
    if (last.length > lastChars) {
      last = `${last.replace(/\u2026$/, "").slice(0, Math.max(1, lastChars - 1)).trimEnd()}${ELLIPSIS}`;
    }
    return [...cut.slice(0, -1), `${last} ${mark}`];
  });
}

/** True when the pedigree draws people's notes under their symbols (`canvasSettings.showNotes`). */
export function showsNotes(pedigree: Pick<Pedigree, "canvasSettings">): boolean {
  return pedigree.canvasSettings?.showNotes !== false;
}

/** Lines a person's notes may take under the symbol when the pedigree cuts them (`notesLength` "twoLines"). */
export const NOTE_LINES = 2;

/**
 * Lines a person's notes may take under the symbol in this pedigree: no
 * limit unless `canvasSettings.notesLength` is "twoLines", then
 * `NOTE_LINES`. With no limit the rows below move down to make room (see
 * `rowYs` in scene.ts).
 */
export function noteLineLimit(pedigree: Pick<Pedigree, "canvasSettings">): number {
  return pedigree.canvasSettings?.notesLength === "twoLines" ? NOTE_LINES : Infinity;
}

/**
 * A person's notes as lines under the symbol: each line of the notes
 * wrapped to `maxWidth`, at most `maxLines` in all, the last cut with an
 * ellipsis when anything is left out. Blank lines are skipped.
 */
export function noteLines(notes: string | null | undefined, maxWidth: number, maxLines = NOTE_LINES): string[] {
  const paragraphs = (notes ?? "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const lines: string[] = [];
  for (let i = 0; i < paragraphs.length; i++) {
    lines.push(...wrapLabel(paragraphs[i], maxWidth, maxLines - lines.length));
    if (lines.length >= maxLines && i < paragraphs.length - 1) {
      const last = lines[lines.length - 1]!;
      return last.endsWith(ELLIPSIS) ? lines : truncate(lines, Math.max(1, Math.floor(maxWidth / LABEL_CHAR_WIDTH)), "");
    }
  }
  return lines;
}

/**
 * Lines a karyotype may take under the symbol: a slot holds about twelve
 * characters, and a translocation ("46,XY,t(11;22)(q23;q11.2)") takes three.
 */
export const KARYOTYPE_LINES = 3;

/**
 * A karyotype as lines under the symbol. ISCN has no spaces, so it breaks
 * after a comma ("46,XY," / "t(11;22)" / "(q23;q11.2)"): a part between
 * commas too wide for a line starts a line of its own and breaks after a
 * ";" or ")", then by characters. What does not fit in `KARYOTYPE_LINES`
 * is cut with an ellipsis.
 */
export function karyotypeLines(karyotype: string | undefined, maxWidth: number): string[] {
  const clean = (karyotype ?? "").trim().replace(/\s+/g, " ");
  if (!clean) return [];
  const maxChars = Math.max(1, Math.floor(maxWidth / LABEL_CHAR_WIDTH + 1e-6));
  const lines: string[] = [];
  let current = "";
  /** Put `piece` on the current line, or start a new one with it; split by characters if it is wider than a line. */
  const add = (piece: string) => {
    if ((current + piece).length <= maxChars) { current += piece; return; }
    if (current) lines.push(current);
    let rest = piece;
    while (rest.length > maxChars) { lines.push(rest.slice(0, maxChars)); rest = rest.slice(maxChars); }
    current = rest;
  };
  for (const part of clean.split(/(?<=,)/)) {
    if ((current + part).length <= maxChars || part.length <= maxChars) { add(part); continue; }
    if (current) { lines.push(current); current = ""; }
    for (const piece of part.split(/(?<=[;)])/)) add(piece);
  }
  if (current) lines.push(current);
  if (lines.length <= KARYOTYPE_LINES) return lines;
  return truncate(lines.slice(0, KARYOTYPE_LINES), maxChars, "");
}

/** Lines one evaluation may take under the symbol. */
export const EVALUATION_LINES = 2;

// ── Chart title ───────────────────────────────────────────────────────

/** The name a new pedigree gets. Never drawn as a chart title. */
export const DEFAULT_PEDIGREE_NAME = "Untitled pedigree";
export const TITLE_FONT_SIZE = 14;
/** Rough advance (px) per character of the bold title at TITLE_FONT_SIZE. */
export const TITLE_CHAR_WIDTH = 8.4;
/** Gap (px) from the title's baseline down to the top of the highest symbol. */
export const TITLE_GAP = 20;

/**
 * The title drawn above the chart, or "" for none. `Pedigree.chartTitle`
 * wins when set (an empty string hides the title); otherwise the pedigree's
 * name, unless that is still the default name.
 */
export function chartTitle(pedigree: Pick<Pedigree, "chartTitle">, pedigreeName?: string | null): string {
  if (pedigree.chartTitle !== undefined && pedigree.chartTitle !== null) return pedigree.chartTitle.trim();
  const name = (pedigreeName ?? "").trim();
  return name === DEFAULT_PEDIGREE_NAME ? "" : name;
}

/** Estimated rendered width (px) of a chart title. */
export function titleWidth(title: string): number {
  return title.length * TITLE_CHAR_WIDTH;
}

/** Height (px) of the canvas title's line box. */
export const TITLE_LINE_HEIGHT = TITLE_FONT_SIZE + 4;
/** The title's baseline sits about a third of the font size below the centre of its line box. */
export const TITLE_BASELINE_DROP = TITLE_FONT_SIZE / 3;
/** Width (px) added to the estimated title width for its line box, both sides together. */
const TITLE_BOX_PAD = 8;

/**
 * Where the canvas draws the chart title: the centre of its line box,
 * centred over the symbols with its baseline TITLE_GAP (plus room for a
 * deceased slash) above the highest one, as in the SVG export, and raised
 * further to clear `aboveTop`, the highest point of anything drawn over the
 * symbols (`highestAboveSymbols`). Null with no title or no
 * symbols. `half` is half a symbol. Shared by `chartTitleNode` and the
 * canvas lint.
 */
export function chartTitlePlace(
  title: string,
  symbols: { position: { x: number; y: number } }[],
  half: number,
  aboveTop = Infinity,
): { x: number; y: number; width: number; height: number } | null {
  if (!title || symbols.length === 0) return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity;
  for (const { position: { x, y } } of symbols) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y);
  }
  const baseline = Math.min(minY - half, aboveTop) - TITLE_GAP - DECEASED_OVERHANG;
  return { x: (minX + maxX) / 2, y: baseline - TITLE_BASELINE_DROP, width: Math.ceil(titleWidth(title)) + TITLE_BOX_PAD, height: TITLE_LINE_HEIGHT };
}
