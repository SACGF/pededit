import type { PedRow, ValidationIssue } from "./types.js";
import { ValidationIssueCode } from "./types.js";
import { capitalised } from "../../utils/text";

export interface ParseOutput {
  rows: PedRow[];
  issues: ValidationIssue[];
  /** The text had a header line naming its columns. */
  headed: boolean;
  /** Cells a row must have: the header's count, or without one the widest row's. */
  width: number;
}

/**
 * Two layouts are accepted:
 *
 *   PLINK:   FID IID PAT MAT SEX PHENO [genotypes...]   (6+ columns, no header)
 *   R-style: [famid] id fid mid sex [aff]               (4 or 5 columns, usually
 *            with a header line; pedtools, kinship2 data frames, hand-written files)
 *
 * Delimiter: if the first non-comment line contains a tab, cells are split on
 * tabs only (so IDs may contain spaces); otherwise on whitespace runs.
 *
 * Header: the first non-comment line is a header when it names an id column and
 * a sex column, or matches "FID IID PAT MAT SEX PHENO". Columns are then mapped
 * by name. Without a header the column count decides: 6+ is PLINK, 4 is
 * "id fid mid sex", 5 is "id fid mid sex aff" unless the first column holds the
 * same value in every row (and there are at least two rows), in which case it
 * is "famid id fid mid sex".
 *
 * Every row must have the same number of cells as the header (or, without a
 * header, as the widest row). A row that splits into a different number of
 * cells is an error, not a warning: it means an ID contained a space in a
 * space-separated file, or the file mixes tab and space delimiters, and reading
 * it anyway would import nonsense. The one exception is a tab-separated row
 * that is short only by trailing optional columns (aff, genotypes): text
 * editors strip trailing whitespace, which removes the tab before an empty
 * last cell, so such a row is padded with empty cells (#71).
 *
 * A parent ID of "NA" (written by pedtools and kinship2) or an empty cell in a
 * tab-separated file means "no parent" and is read as "0".
 */

/** Family ID used when the file has no family column. Matches the exporter's default. */
export const DEFAULT_FAMILY_ID = "1";

/** Affection value used when the file has no affection column (PED "missing"). */
const MISSING_AFFECTION = "0";

/**
 * Parent IDs that mean "no parent". "0" is the PED convention; R writes "NA".
 * Deliberately short: other tokens ("-", ".", "?") could be real IDs.
 */
const MISSING_PARENT_TOKENS = new Set(["0", "NA", ""]);

/** Fewest columns any layout can have (id fid mid sex). */
const MIN_COLUMNS = 4;
/** Columns of the PLINK layout (FID IID PAT MAT SEX PHENO); any beyond are genotypes. */
export const PLINK_COLUMNS = 6;
/** A headerless file this wide is either FID IID PAT MAT SEX or id fid mid sex aff. */
const FIVE_COLUMNS = 5;

/** Matches the literal PLINK header "FID IID PAT MAT SEX PHENO" (optionally after "#"). */
const PLINK_HEADER_PATTERN = /^#?\s*FID\s+IID\s+PAT\s+MAT\s+SEX\s+PHENO/i;

const ID_NAMES = new Set(["id", "iid", "ind", "individual"]);
const FAMILY_NAMES = new Set(["famid", "fam", "family"]);
const FATHER_NAMES = new Set(["pat", "father", "dad", "dadid", "fatherid", "patid"]);
const MOTHER_NAMES = new Set(["mid", "mat", "mother", "mum", "mom", "momid", "mumid", "motherid", "matid"]);
/** kinship2's own column names; its "affected" column is coded 0 = unaffected, 1 = affected. */
const KINSHIP2_PARENT_NAMES = new Set(["dadid", "momid"]);
const SEX_NAMES = new Set(["sex"]);
const AFFECTION_NAMES = new Set(["aff", "affected", "affection", "pheno", "phenotype"]);

/** Column index of each field, or -1 when the file has no such column. */
interface ColumnMap {
  family: number;
  id: number;
  father: number;
  mother: number;
  sex: number;
  affection: number;
  /** Number of columns a row must have to fill every mapped field. */
  required: number;
  /**
   * Number of columns a row must have to fill the fields that cannot be
   * missing (family, id, father, mother, sex). A tab-separated row with at
   * least this many cells but fewer than expected is padded.
   */
  core: number;
  /** Number of columns the layout describes; cells beyond this are extra. */
  width: number;
  /** Column indices below `width` that carry no known field. */
  extra: number[];
  /**
   * Number of cells every row must have, or null when rows may carry any
   * number of trailing genotype columns (PLINK) as long as they agree.
   */
  exact: number | null;
  /** Affection is kinship2-coded (0 = unaffected, 1 = affected) if its values allow it. */
  kinship2Affection: boolean;
}

interface Line {
  lineNumber: number;
  text: string;
  cells: string[];
}

export function parsePed(text: string): ParseOutput {
  const rows: PedRow[] = [];
  const issues: ValidationIssue[] = [];

  // Strip UTF-8 BOM if present
  const cleaned = text.startsWith("\uFEFF") ? text.slice(1) : text;

  // Normalise line endings
  const rawLines = cleaned.split(/\r?\n/);

  // Collect candidate lines: non-empty, and not a comment unless it is the
  // first line and reads as a header (e.g. "#FID IID PAT MAT SEX PHENO").
  let headerText: string | null = null;
  let headerLineNumber = 0;
  const dataLines: Array<{ lineNumber: number; text: string }> = [];
  for (let i = 0; i < rawLines.length; i++) {
    const trimmed = rawLines[i]!.trim();
    if (trimmed === "") continue;
    const isComment = trimmed.startsWith("#");
    if (headerText === null && dataLines.length === 0 && isHeaderLine(trimmed)) {
      const candidate = trimmed.replace(/^#\s*/, "");
      // A "#" line that names id and sex but cannot be mapped is just a comment.
      if (!isComment || mapHeaderColumns(chooseSplitter(candidate)(candidate)) !== null) {
        headerText = candidate;
        headerLineNumber = i + 1;
        continue;
      }
    }
    if (isComment) continue;
    dataLines.push({ lineNumber: i + 1, text: trimmed });
  }

  const firstText = headerText ?? dataLines[0]?.text ?? "";
  const splitCells = chooseSplitter(firstText);
  const header = headerText === null ? null : splitCells(headerText);
  const lines: Line[] = dataLines.map(l => ({ lineNumber: l.lineNumber, text: l.text, cells: splitCells(l.text) }));

  const columns = header ? mapHeaderColumns(header) : mapPositionalColumns(lines);
  const tabSplit = splitCells === splitOnTabs;

  if (columns === null) {
    // Header present but it does not name the columns we need.
    issues.push({
      severity: "error",
      code: ValidationIssueCode.TOO_FEW_COLUMNS,
      message: `Line ${headerLineNumber}: header does not name father and mother columns (expected fid/pat/father and mid/mat/mother)`,
      lineNumbers: [headerLineNumber],
    });
    return { rows, issues, headed: true, width: header!.length };
  }

  let dataLineCount = 0;
  // Without an exact count (PLINK with genotypes), rows must agree with the widest row.
  const expected = columns.exact ?? lines.reduce((w, l) => Math.max(w, l.cells.length), 0);
  const against = header ? "the header" : "the widest row";

  for (const line of lines) {
    const { lineNumber, text } = line;
    let { cells } = line;
    const hint = delimiterHint(text, tabSplit, header !== null);

    // A trimmed trailing tab: only optional columns are missing, so pad them.
    if (tabSplit && cells.length >= columns.core && cells.length < expected) {
      cells = [...cells, ...new Array<string>(expected - cells.length).fill("")];
    }

    if (cells.length < columns.required) {
      issues.push({
        severity: "error",
        code: ValidationIssueCode.TOO_FEW_COLUMNS,
        message: `Line ${lineNumber}: expected ${expected} columns, got ${cells.length}${hint}`,
        lineNumbers: [lineNumber],
      });
      continue;  // skip row but keep parsing
    }

    if (cells.length !== expected) {
      issues.push({
        severity: "error",
        code: ValidationIssueCode.COLUMN_COUNT_MISMATCH,
        message: `Line ${lineNumber}: splits into ${cells.length} columns but ${against} has ${expected}${hint || spaceHint(tabSplit)}`,
        lineNumbers: [lineNumber],
      });
      continue;
    }

    dataLineCount++;

    const extraColumns = [
      ...columns.extra.filter(i => i < cells.length).map(i => cells[i]!),
      ...cells.slice(columns.width),
    ];

    // Emit info if extra genotype columns present (once only)
    if (extraColumns.length > 0 && dataLineCount === 1) {
      issues.push({
        severity: "info",
        code: ValidationIssueCode.EXTRA_COLUMNS_IGNORED,
        message: `File has ${extraColumns.length} columns beyond those recognised; extra data will be ignored`,
      });
    }

    rows.push({
      familyId: columns.family >= 0 ? cells[columns.family]! : DEFAULT_FAMILY_ID,
      individualId: cells[columns.id]!,
      fatherId: normaliseParent(cells[columns.father]!),
      motherId: normaliseParent(cells[columns.mother]!),
      sex: cells[columns.sex]!,
      affection: columns.affection >= 0 && cells[columns.affection] !== "" ? cells[columns.affection]! : MISSING_AFFECTION,
      lineNumber,
      extraColumns,
    });
  }

  if (columns.kinship2Affection) recodeKinship2Affection(rows, issues);

  if (rows.length === 0 && issues.filter(i => i.severity === "error").length === 0) {
    issues.push({
      severity: "error",
      code: ValidationIssueCode.EMPTY_FILE,
      message: "File contains no data rows",
    });
  }

  return { rows, issues, headed: header !== null, width: expected };
}

function normaliseParent(cell: string): string {
  return MISSING_PARENT_TOKENS.has(cell) ? "0" : cell;
}

/**
 * kinship2 codes "affected" as 0 = unaffected, 1 = affected, NA = missing. When
 * the header uses kinship2's names (dadid, momid) and every value fits that
 * coding, translate to PED (1, 2, 0). A file with any 2 is already PED-coded.
 */
function recodeKinship2Affection(rows: PedRow[], issues: ValidationIssue[]): void {
  const kinship2 = new Map([["0", "1"], ["1", "2"], ["NA", "0"]]);
  if (rows.length === 0 || !rows.every(r => kinship2.has(r.affection))) return;
  for (const row of rows) row.affection = kinship2.get(row.affection)!;
  issues.push({
    severity: "info",
    code: ValidationIssueCode.AFFECTION_RECODED,
    message: "kinship2 column names (dadid, momid): \"affected\" read as 0 = unaffected, 1 = affected",
  });
}

// ── Delimiter ──────────────────────────────────────────────────────────────────

/**
 * Tab-delimited when the first line contains a tab and tab-splitting yields a
 * usable number of cells; otherwise whitespace runs. The fallback keeps files
 * that mix tabs and spaces between columns working.
 */
function chooseSplitter(firstLine: string): (line: string) => string[] {
  if (firstLine.includes("\t")) {
    const cells = splitOnTabs(firstLine);
    if (cells.length >= MIN_COLUMNS) return splitOnTabs;
  }
  return splitOnWhitespace;
}

/** Explains a bad row whose delimiters disagree with the first line, or "". */
function delimiterHint(text: string, tabSplit: boolean, hasHeader: boolean): string {
  const first = hasHeader ? "the header" : "the first line";
  if (tabSplit && !text.includes("\t")) {
    return `. ${capitalised(first)} is tab-separated but this row has no tabs; use the same delimiter on every line`;
  }
  if (!tabSplit && text.includes("\t")) {
    return `. This row contains tabs but ${first} is separated by spaces, so IDs containing spaces are split apart; use tabs on every line, including the header`;
  }
  return "";
}

function spaceHint(tabSplit: boolean): string {
  return tabSplit
    ? ". Check for a missing or extra tab"
    : ". In a space-separated file IDs cannot contain spaces; separate columns with tabs to allow them";
}

function splitOnTabs(line: string): string[] {
  return line.split("\t").map(c => c.trim());
}

function splitOnWhitespace(line: string): string[] {
  return line.split(/\s+/);
}

// ── Header detection and column mapping ────────────────────────────────────────

function normaliseName(cell: string): string {
  return cell.trim().toLowerCase();
}

/** True when the line names columns: an id column plus a sex column, or the PLINK header. */
function isHeaderLine(line: string): boolean {
  if (PLINK_HEADER_PATTERN.test(line)) return true;
  const names = line.replace(/^#\s*/, "").split(/\s+/).map(normaliseName);
  return names.some(n => ID_NAMES.has(n)) && names.some(n => SEX_NAMES.has(n));
}

/**
 * Map columns by header name. "fid" is ambiguous: family ID in PLINK, father ID
 * in the R dialect. It is the family column when a separate father column
 * exists or when it comes before the id column; otherwise it is the father.
 * Returns null when no father or mother column can be found.
 */
function mapHeaderColumns(header: string[]): ColumnMap | null {
  const names = header.map(normaliseName);
  const find = (set: Set<string>): number => names.findIndex(n => set.has(n));

  const id = find(ID_NAMES);
  const sex = find(SEX_NAMES);
  let family = find(FAMILY_NAMES);
  let father = find(FATHER_NAMES);
  const mother = find(MOTHER_NAMES);
  const affection = find(AFFECTION_NAMES);

  const fid = names.indexOf("fid");
  if (fid >= 0) {
    if (father >= 0 || fid < id) {
      if (family < 0) family = fid;
    } else {
      father = fid;
    }
  }

  if (id < 0 || sex < 0 || father < 0 || mother < 0) return null;

  const used = new Set([family, id, father, mother, sex, affection].filter(i => i >= 0));
  const extra = names.map((_, i) => i).filter(i => !used.has(i));
  const required = Math.max(...[...used]) + 1;
  const core = Math.max(family, id, father, mother, sex) + 1;

  const plink = PLINK_HEADER_PATTERN.test(header.join(" "));
  const kinship2Affection = affection >= 0 && names[affection] === "affected"
    && names.some(n => KINSHIP2_PARENT_NAMES.has(n));
  return {
    family, id, father, mother, sex, affection, required, core, width: names.length, extra,
    exact: plink ? null : names.length, kinship2Affection,
  };
}

const POSITIONAL = { extra: [] as number[], exact: null as number | null, kinship2Affection: false };

/** Map columns by count when there is no header. */
function mapPositionalColumns(lines: Line[]): ColumnMap {
  const width = lines.reduce((w, l) => Math.max(w, l.cells.length), 0);

  if (width >= PLINK_COLUMNS) {
    // PLINK: FID IID PAT MAT SEX PHENO [genotypes...]
    return { ...POSITIONAL, family: 0, id: 1, father: 2, mother: 3, sex: 4, affection: 5, required: PLINK_COLUMNS, core: 5, width: PLINK_COLUMNS };
  }

  if (width === FIVE_COLUMNS) {
    // A single row says nothing about whether the first column repeats.
    const firstCells = lines.filter(l => l.cells.length >= FIVE_COLUMNS).map(l => l.cells[0]!);
    const sameFamily = firstCells.length >= 2 && firstCells.every(c => c === firstCells[0]);
    return sameFamily
      ? { ...POSITIONAL, family: 0, id: 1, father: 2, mother: 3, sex: 4, affection: -1, required: FIVE_COLUMNS, core: 5, width: FIVE_COLUMNS, exact: FIVE_COLUMNS }
      : { ...POSITIONAL, family: -1, id: 0, father: 1, mother: 2, sex: 3, affection: 4, required: FIVE_COLUMNS, core: 4, width: FIVE_COLUMNS, exact: FIVE_COLUMNS };
  }

  // id fid mid sex (lines narrower than this are reported as TOO_FEW_COLUMNS)
  return { ...POSITIONAL, family: -1, id: 0, father: 1, mother: 2, sex: 3, affection: -1, required: MIN_COLUMNS, core: MIN_COLUMNS, width: MIN_COLUMNS, exact: MIN_COLUMNS };
}
