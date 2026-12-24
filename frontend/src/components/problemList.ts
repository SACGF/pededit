/**
 * What the editor needs on top of the rules in `pedigree/validation.ts`:
 * the problems of the pedigree being edited,
 * cached and indexed by person, who a problem is about, which person to
 * select for it, and which one F8 goes to next. Used by the Person tab, the
 * toolbar's problems list, the canvas marker and the dev hooks.
 */
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { aboutPedigree, findProblems, type Problem, type ProblemField } from "../pedigree/validation";
import { pedigreeNumbers } from "../pedigree/scene";
import { currentDateOrder, type DateOrder } from "../utils/dateOrder";
import { personSubject } from "../pedigree/personLabel";
import type { PedigreeState } from "../store/pedigree/state";

export interface ProblemIndex {
  all: Problem[];
  /** By person; a couple's problems are listed under both partners. */
  byIndividual: Map<string, Problem[]>;
  errors: number;
  warnings: number;
}

const cache = new WeakMap<Pedigree, { dates: DateOrder; index: ProblemIndex }>();

/**
 * The problems in a pedigree, memoised per pedigree object. Every edit makes
 * a new object (immer), so this runs once per edit however many canvas nodes
 * ask.
 */
export function problemsOf(pedigree: Pedigree): ProblemIndex {
  const hit = cache.get(pedigree);
  // The messages write dates in the browser's order, so a change of it words them again.
  const dates = currentDateOrder();
  if (hit?.dates === dates) return hit.index;
  const index = indexed(pedigree, findProblems(pedigree));
  cache.set(pedigree, { dates, index });
  return index;
}

function indexed(pedigree: Pedigree, all: Problem[]): ProblemIndex {
  const byIndividual = new Map<string, Problem[]>();
  const add = (id: string, p: Problem) => {
    const list = byIndividual.get(id);
    if (list) list.push(p); else byIndividual.set(id, [p]);
  };
  for (const p of all) {
    if (p.individualId) add(p.individualId, p);
    else if (p.partnershipId) {
      const couple = pedigree.partnerships.find(x => x.id === p.partnershipId);
      if (couple) { add(couple.individual1, p); add(couple.individual2, p); }
    }
  }
  const errors = all.filter(p => p.severity === "error").length;
  return { all, byIndividual, errors, warnings: all.length - errors };
}

type HoldState = Pick<PedigreeState, "pedigree" | "selectedIds" | "heldProblems">;

/** The last answer of `visibleProblems` while typing, for the canvas nodes that all ask. */
let lastVisible: { index: ProblemIndex; held: PedigreeState["heldProblems"]; visible: ProblemIndex } | null = null;

/**
 * The problems to show now, in the panel, the toolbar and on the chart.
 * Every keystroke is saved and checked, and "19" on the way to "1960" is not
 * a date, so while someone types a new problem waits until they leave the
 * field or press Enter. One already shown stays until it is fixed.
 */
export function visibleProblems({ pedigree, selectedIds, heldProblems: held }: HoldState): ProblemIndex {
  const index = problemsOf(pedigree);
  if (held?.selection !== selectedIds) return index;
  if (lastVisible?.index === index && lastVisible.held === held) return lastVisible.visible;
  const shown = index.all.filter(p => held.shown.includes(p.id));
  const visible = shown.length === index.all.length ? index : indexed(pedigree, shown);
  lastVisible = { index, held, visible };
  return visible;
}

/**
 * What to hold at a keystroke, asked before it changes the pedigree: the
 * problems shown now. So one that the last key fixed waits again if this
 * one brings it back. The same object when nothing changed.
 */
export function heldAtKeystroke(s: HoldState): NonNullable<PedigreeState["heldProblems"]> {
  const shown = visibleProblems(s).all.map(p => p.id);
  const held = s.heldProblems;
  if (held?.selection === s.selectedIds && held.shown.length === shown.length) return held;
  return { shown, selection: s.selectedIds };
}

/** One person's problems on one field, for the edit panel. */
export function fieldProblems(problems: ProblemIndex, individualId: string, field: ProblemField): Problem[] {
  return (problems.byIndividual.get(individualId) ?? []).filter(p => p.field === field);
}

/** The problems about the whole pedigree on one field, for the Pedigree tab. */
export function pedigreeProblems(problems: ProblemIndex, field: ProblemField): Problem[] {
  return problems.all.filter(p => aboutPedigree(p) && p.field === field);
}

/** `data-problem-for` of a field about the whole pedigree. */
export const PEDIGREE_SUBJECT = "pedigree";

/**
 * Who a problem is about, for the problems list: the pedigree number
 * then the name, "II-2, Mary", or "II-2, unnamed female" with no name. The
 * number is left out for someone not drawn (a hidden branch). One about the
 * whole pedigree names the section it is in. The
 * numbers come from the layout, so they are only worked out when asked.
 */
export function problemSubject(pedigree: Pedigree, problem: Problem, numbers: Map<string, string> = pedigreeNumbers(pedigree)): string {
  if (aboutPedigree(problem)) return "Clinical details";
  const label = (id: string) => personSubject(pedigree, id, numbers);
  if (problem.individualId) return label(problem.individualId);
  const couple = pedigree.partnerships.find(p => p.id === problem.partnershipId);
  return couple ? `${label(couple.individual1)} and ${label(couple.individual2)}` : "Couple";
}

/** The person to select for a problem: the person, or a couple's first partner (the panel shows their couples). Undefined for one about the whole pedigree. */
export function problemTarget(pedigree: Pedigree, problem: Problem): string | undefined {
  if (problem.individualId) return problem.individualId;
  return pedigree.partnerships.find(p => p.id === problem.partnershipId)?.individual1;
}

/**
 * The problem to go to from the keyboard, `dir` 1 for next and -1
 * for previous, wrapping. `from` is the one gone to last: when it is still
 * listed the step is from it; when it has been fixed, the problem now in its
 * place is next. With none yet, the selected person's first problem, else
 * the first (or last) in the list.
 */
export function adjacentProblem(
  pedigree: Pedigree, all: Problem[], from: { id: string; index: number } | null, dir: 1 | -1, selectedId?: string | null,
): Problem | undefined {
  const n = all.length;
  if (n === 0) return undefined;
  if (from) {
    const i = all.findIndex(p => p.id === from.id);
    if (i >= 0) return all[(i + dir + n) % n];
    return all[((dir === 1 ? from.index : from.index - 1) % n + n) % n];
  }
  const mine = selectedId ? all.find(p => problemTarget(pedigree, p) === selectedId) : undefined;
  return mine ?? (dir === 1 ? all[0] : all[n - 1]);
}
