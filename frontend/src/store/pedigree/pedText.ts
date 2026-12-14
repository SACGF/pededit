import { produce } from "immer";
import { type Partnership, type Pedigree, type Sex } from "@pedigree-editor/layout-engine";
import { PLINK_COLUMNS, parsePed } from "../../io/ped/parser";
import { validatePedRows } from "../../io/ped/validator";
import { recogniseSex } from "../../io/ped/converter";
import { exportIds, pedAffection } from "../../io/ped/exporter";
import { ValidationIssueCode, type PedRow } from "../../io/ped/types";
import { childrenOf, couplesOf, parentCoupleOf, parentRoles, partnerIn } from "../../pedigree/graph";
import { dropLeftoverPlaceholders, isUntouchedPlaceholder, partnersIn } from "../../pedigree/placeholders";
import { removeIndividuals } from "../../pedigree/removal";
import { setParentsProblem } from "../../pedigree/parents";
import { batchSexProblem } from "../../pedigree/batch";
import { twinSetOf } from "../../pedigree/twins";
import { applyAffectedStatus, type AffectedStatus } from "../../pedigree/conditions";
import {
  addCouple, addPlaceholderFor, clearChildless, fatherFirst, leaveParents, newId, nextRootSibOrder,
  nextSibOrderInFamily, restoreDonorChildren, tidyCoupleLeft,
} from "./draft";

/**
 * The pedigree as PED text that can be edited (#218), for the side panel's
 * Text tab. The text is a view of what PED can say about each person: who
 * they are, their parents, sex and affected. Reading it back changes only
 * what a row says differently from the pedigree, matched by the row's ID, so
 * everything PED cannot say (dates, conditions, notes, twins, pins) stays.
 *
 * A session starts from one pedigree (`startPedText`) and every reading of
 * the text is applied to that same pedigree (`applyPedText`), never to the
 * result of the last reading. What is on the chart is therefore a function
 * of the text alone: a row deleted and typed again, or an ID half retyped,
 * loses nothing. The store's `editAsText` puts a reading in the store.
 *
 * It is here and not under `io/` because it edits a pedigree in place with
 * the store's own edits (`draft.ts`), which `io/` may not import.
 */

/** A worked example, shown while the box is empty, for people who have never seen a PED file. */
export const PED_TEXT_PLACEHOLDER = [
  "fam1  dad  0    0    1  1",
  "fam1  mum  0    0    2  1",
  "fam1  kid  dad  mum  2  2",
].join("\n");

/** What PED says about one person. Parents are individual ids. */
interface PedView {
  id: string;
  pedId: string;
  parents: string[];
  father: string | null;
  mother: string | null;
  sex: Sex;
  /** PED affection code (`pedAffection`): 2, 1 or 0. */
  affection: string;
}

export interface PedTextSession {
  /** The pedigree every reading is applied to. */
  base: Pedigree;
  familyId: string;
  /** The base's rows, in the order of its text. */
  rows: PedView[];
  /** PED ID of each base row, to the individual. */
  people: Map<string, string>;
  /** The individual id given to each PED ID typed since, so a new person is the same person at every reading. */
  created: Map<string, string>;
}

export interface PedTextMark {
  /** 1-based line of the text, or null when the mark is about the text as a whole. */
  line: number | null;
  severity: "error" | "warning";
  message: string;
}

export interface PedTextResult {
  /** The base with the text applied, or null while the text has errors. The base itself when the text changes nothing. */
  pedigree: Pedigree | null;
  marks: PedTextMark[];
  note: string | null;
  familyId: string;
}

/**
 * A partner the text leaves out: a placeholder nothing is recorded about,
 * made for a child with one known parent. Their column is `0`, as the user
 * would type it.
 */
function unlisted(pedigree: Pedigree, id: string): boolean {
  const ind = pedigree.individuals.find(i => i.id === id);
  return !!ind && isUntouchedPlaceholder(ind) && !parentCoupleOf(pedigree, id);
}

function listedParents(pedigree: Pedigree, childId: string): { father: string | null; mother: string | null } {
  const couple = parentCoupleOf(pedigree, childId);
  if (!couple) return { father: null, mother: null };
  const { father, mother } = parentRoles(pedigree, couple);
  return { father: unlisted(pedigree, father) ? null : father, mother: unlisted(pedigree, mother) ? null : mother };
}

function pedView(pedigree: Pedigree): PedView[] {
  const listed = pedigree.individuals.filter(i => !unlisted(pedigree, i.id));
  const pedIds = exportIds({ ...pedigree, individuals: listed });
  return listed.map(ind => {
    const { father, mother } = listedParents(pedigree, ind.id);
    return {
      id: ind.id, pedId: pedIds.get(ind.id)!, father, mother,
      parents: [father, mother].filter((p): p is string => p !== null),
      sex: ind.sex, affection: pedAffection(ind, pedigree),
    };
  });
}

const SEX_CODE: Record<Sex, string> = { male: "1", female: "2", unknown: "0" };

function formatRows(rows: PedView[], familyId: string): string {
  if (rows.length === 0) return "";
  const pedIdOf = new Map(rows.map(r => [r.id, r.pedId]));
  const parent = (id: string | null) => (id && pedIdOf.get(id)) || "0";
  const cells = rows.map(r => [familyId, r.pedId, parent(r.father), parent(r.mother), SEX_CODE[r.sex], r.affection]);
  const widths = cells[0]!.map((_, c) => Math.max(...cells.map(row => row[c]!.length)));
  return cells.map(row => row.map((cell, c) => c === row.length - 1 ? cell : cell.padEnd(widths[c]!)).join("  ")).join("\n") + "\n";
}

/** The text of `pedigree`, and the session that reads edits of it back. */
export function startPedText(pedigree: Pedigree, familyId = "1"): { session: PedTextSession; text: string } {
  const rows = pedView(pedigree);
  return {
    session: { base: pedigree, familyId, rows, people: new Map(rows.map(r => [r.pedId, r.id])), created: new Map() },
    text: formatRows(rows, familyId),
  };
}

/**
 * IDs in the text that are an old ID retyped: where the text's rows differ
 * from the base's, a stretch that lost as many people as it gained pairs them
 * off in order, when `alike` says the rest of the row is unchanged. New ID to
 * old.
 */
function pairRenames(
  before: string[], after: string[], gone: (id: string) => boolean, isNew: (id: string) => boolean,
  alike: (was: string, now: string) => boolean,
): Map<string, string> {
  const n = before.length, m = after.length;
  // Longest common subsequence, to line the two lists of rows up.
  const lcs = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] = before[i] === after[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const pairs = new Map<string, string>();
  let out: string[] = [], inn: string[] = [];
  const close = () => {
    const lost = out.filter(gone), gained = inn.filter(isNew);
    if (lost.length > 0 && lost.length === gained.length) {
      lost.forEach((was, k) => { if (alike(was, gained[k]!)) pairs.set(gained[k]!, was); });
    }
    out = []; inn = [];
  };
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && before[i] === after[j]) { close(); i++; j++; }
    else if (j < m && (i === n || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) inn.push(after[j++]!);
    else out.push(before[i++]!);
  }
  close();
  return pairs;
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x));
const sexOf = (row: PedRow): Sex => recogniseSex(row.sex) ?? "unknown";
/** The affection a row asks for, as `pedAffection` writes it: any code but 1 and 2 is 0, not known. */
const affectionOf = (row: PedRow) => row.affection === "1" || row.affection === "2" ? row.affection : "0";
const STATUS_OF: Record<string, AffectedStatus> = { "2": "affected", "1": "unaffected", "0": "unknown" };


/** Read `text` and apply it to the session's pedigree. */
export function applyPedText(session: PedTextSession, text: string): PedTextResult {
  const failed = (marks: PedTextMark[], familyId = session.familyId): PedTextResult => ({ pedigree: null, marks, note: null, familyId });
  if (text.trim() === "") {
    if (session.rows.length === 0) return { pedigree: session.base, marks: [], note: null, familyId: session.familyId };
    return failed([{ line: null, severity: "error", message: "No rows to read." }]);
  }

  const parsed = parsePed(text);
  // Without a header, four or five columns are a layout too (id, father,
  // mother, sex), so the first row of a new pedigree would be read as one
  // while it is typed. Here a row has all six columns or a header says otherwise.
  if (!parsed.headed && parsed.width < PLINK_COLUMNS) {
    const lines = new Set([...parsed.rows.map(r => r.lineNumber), ...parsed.issues.flatMap(i => i.lineNumbers ?? [])]);
    return failed([...lines].sort((a, b) => a - b).map(line => ({
      line, severity: "error" as const, message: `Fewer than ${PLINK_COLUMNS} columns: family, person, father, mother, sex, affected.`,
    })));
  }

  const families = [...new Set(parsed.rows.map(r => r.familyId))];
  const familyId = families[0] ?? session.familyId;
  const rows = parsed.rows.filter(r => r.familyId === familyId);
  const note = families.length > 1
    ? `The text has ${families.length} families. Only the first, ${familyId}, is read: a pedigree is one family. Import the text as a .ped file to get them all.`
    : null;
  const parseFailed = parsed.issues.some(i => i.severity === "error");
  const issues = [...parsed.issues, ...(parseFailed ? [] : validatePedRows(rows))];

  const lineOf = new Map(rows.map(r => [`${r.familyId}:${r.individualId}`, r.lineNumber]));
  const marks: PedTextMark[] = [];
  for (const issue of issues) {
    // A single parent is ordinary here: the other column is 0.
    if (issue.severity === "info" || issue.code === ValidationIssueCode.SINGLE_PARENT) continue;
    const lines = issue.lineNumbers ?? (issue.affectedIds ?? []).map(id => lineOf.get(id)).filter((l): l is number => l !== undefined);
    const message = issue.message.replace(/^Line \d+: /, "");
    if (lines.length === 0) marks.push({ line: null, severity: issue.severity, message });
    for (const line of new Set(lines)) marks.push({ line, severity: issue.severity, message });
  }
  if (marks.some(m => m.severity === "error")) return failed(marks, familyId);

  const rowOf = new Map(rows.map(r => [r.individualId, r]));
  // Parents named with no row of their own are people too, as in a PED file.
  const rowless = new Map<string, Sex>();
  for (const r of rows) {
    if (r.fatherId !== "0" && !rowOf.has(r.fatherId)) rowless.set(r.fatherId, "male");
    if (r.motherId !== "0" && !rowOf.has(r.motherId)) rowless.set(r.motherId, "female");
  }
  const present = (pedId: string) => rowOf.has(pedId) || rowless.has(pedId);
  const baseRow = new Map(session.rows.map(r => [r.pedId, r]));
  const renamed = pairRenames(
    session.rows.map(r => r.pedId), rows.map(r => r.individualId),
    pedId => !present(pedId), pedId => !session.people.has(pedId),
    (was, now) => baseRow.get(was)!.sex === sexOf(rowOf.get(now)!) && baseRow.get(was)!.affection === affectionOf(rowOf.get(now)!),
  );
  const renamedFrom = new Set(renamed.values());
  const gone = new Set(session.rows.filter(r => !present(r.pedId) && !renamedFrom.has(r.pedId)).map(r => r.id));
  const isNew = (pedId: string) => !session.people.has(pedId) && !renamed.has(pedId);
  const idOf = (pedId: string): string => {
    const known = session.people.get(pedId) ?? session.people.get(renamed.get(pedId) ?? "");
    if (known) return known;
    let made = session.created.get(pedId);
    if (!made) session.created.set(pedId, made = newId());
    return made;
  };
  const wanted = (r: PedRow) => [...new Set([r.fatherId, r.motherId].filter(p => p !== "0").map(idOf))];

  const problems: PedTextMark[] = [];
  const refuse = (row: PedRow, message: string) => problems.push({ line: row.lineNumber, severity: "error", message });

  const next = produce(session.base, draft => {
    const find = (id: string) => draft.individuals.find(i => i.id === id)!;

    for (const [now, was] of renamed) find(session.people.get(was)!).name = now;

    const add = (pedId: string, sex: Sex) => {
      draft.individuals.push({ id: idOf(pedId), sex, affected: false, sibOrder: nextRootSibOrder(draft), name: pedId, notes: "" });
    };
    for (const r of rows) if (isNew(r.individualId)) add(r.individualId, sexOf(r));
    for (const [pedId, sex] of rowless) if (isNew(pedId)) add(pedId, sex);

    if (gone.size > 0) {
      const couples = draft.partnerships.filter(p =>
        gone.has(p.individual1) || gone.has(p.individual2) || childrenOf(draft, p.id).some(c => gone.has(c)));
      const partners = partnersIn(draft, couples.map(p => p.id)).filter(id => !gone.has(id));
      restoreDonorChildren(draft, gone);
      removeIndividuals(draft, gone);
      dropLeftoverPlaceholders(draft, partners);
    }

    for (const r of rows) {
      const ind = find(idOf(r.individualId));
      const sex = sexOf(r);
      if (ind.sex !== sex) {
        const problem = batchSexProblem(draft, [ind.id], sex);
        if (problem) { refuse(r, problem); continue; }
        // As the Person tab's sex control: a sex that was chosen is a fact, and identical twins share one.
        const twins = twinSetOf(draft, ind.id);
        const sharing = twins?.set.zygosity === "monozygotic" ? twins.set.members.map(find) : [ind];
        for (const person of sharing) person.sex = sex;
        delete ind.placeholder;
      }
      if (pedAffection(ind, draft) !== affectionOf(r)) applyAffectedStatus(ind, STATUS_OF[affectionOf(r)]!, draft);
    }

    // Everyone whose parents changed leaves the old ones before anyone joins
    // new ones, so a rearrangement never passes through a loop.
    const moving = rows.map(r => ({ row: r, child: idOf(r.individualId), parents: wanted(r) }))
      .filter(m => !sameSet(m.parents, Object.values(listedParents(draft, m.child)).filter((p): p is string => p !== null)));
    const left: Partnership[] = [];
    for (const m of moving) {
      const before = parentCoupleOf(draft, m.child);
      if (!before) continue;
      leaveParents(draft, before, m.child);
      left.push(before);
    }
    for (const m of moving) {
      const child = find(m.child);
      if (m.parents.length === 0) { child.sibOrder = nextRootSibOrder(draft); continue; }
      const problem = setParentsProblem(draft, m.child, m.parents);
      if (problem) { refuse(m.row, problem); continue; }
      const [a, b] = m.parents as [string, string | undefined];
      // One known parent: the couple they already have with an unlisted partner, so two such rows are full siblings.
      const couple = couplesOf(draft, a, { donorPairs: false }).find(p => b ? partnerIn(p, a) === b : unlisted(draft, partnerIn(p, a)))
        ?? addCouple(draft, ...fatherFirst(draft, a, b ?? addPlaceholderFor(draft, a).id));
      child.sibOrder = nextSibOrderInFamily(draft, couple.id);
      draft.parentOf[couple.id] = [...childrenOf(draft, couple.id), m.child];
      clearChildless(draft, couple.id);
    }
    for (const before of left) if (draft.partnerships.includes(before)) tidyCoupleLeft(draft, before);
  });
  if (problems.length > 0) return failed([...marks, ...problems], familyId);

  // What the pedigree now says must be what the text says, or the next
  // reading would find a difference the user never typed.
  if (next !== session.base) {
    const after = new Map(pedView(next).map(v => [v.id, v]));
    for (const r of rows) {
      const v = after.get(idOf(r.individualId));
      const wrong = !v ? "this person"
        : v.sex !== sexOf(r) ? "the sex"
        : v.affection !== affectionOf(r) ? "affected"
        : !sameSet(v.parents, wanted(r)) ? "the parents" : null;
      if (wrong) refuse(r, `This row cannot be made from text (${wrong}). Change it on the chart.`);
    }
    if (problems.length > 0) return failed([...marks, ...problems], familyId);
  }

  return { pedigree: next, marks, note, familyId };
}
