import { isAffected, type GroupSize, type Individual, type Pedigree } from "@pedigree-editor/layout-engine";
import { isCarrier } from "./conditions";
import { groupAssignedAtBirth, groupSymbolSex } from "./gender";
import { CENTRED_BASELINE_DROP } from "./constants";
import { ancestorsOf, childrenOf, couplesOf, descendantsOf, partnerIn } from "./graph";
import { removeIndividuals, removeWithDescendantsSet, withMarriedInPartners } from "./removal";
import { filterHidden, withoutFilters } from "./viewFilters";

/**
 * Hidden descendants. `Individual.descendantsHidden` leaves everyone
 * below that person out of the drawing without deleting them. Everything that
 * draws (layout, canvas, legend, render lint, SVG / PNG / PDF and U-shape
 * export) works from `drawnPedigree(pedigree)`, the pedigree with those people
 * stripped out, so they agree by construction and the layout is run on the
 * drawn people only. Data exports (JSON, PED, CSV) keep everyone.
 *
 * Who is hidden, for each collapsed person who is drawn:
 *  - every descendant, by any line. A child of a hidden person and a visible
 *    relative (a consanguineous loop, or a hidden person married to a cousin
 *    on a visible line) is hidden too: "everything below this person" is the
 *    rule a reader can predict, and the child cannot be drawn without one of
 *    their parents anyway. The visible relative stays, without that
 *    partnership.
 *  - partners of hidden people who married in (no parents in the pedigree)
 *    and have no partnership with anyone drawn, the same rule as remove with
 *    descendants. The collapsed person's own partner stays, since they
 *    partner someone drawn, so the couple line stays and only the children
 *    go.
 * Ancestors of a drawn person are never hidden (a hidden parent would make
 * the person a hidden descendant), so kinship and the double couple line come
 * out the same on the drawn pedigree as on the full one.
 *
 * A collapsed person who is themselves hidden folds into the branch of the
 * drawn collapsed person above them. A flag on someone with no descendants
 * hides nothing and is dropped from the drawn copy.
 *
 * A collapsed couple's children are drawn as NSGC 2008 Fig. 1 has it:
 * a number inside a symbol means that many siblings, and affected people are
 * not grouped. Each child who is affected, or carries a condition tag (a
 * quadrant fill), stays drawn as themselves (`shown`), with their own
 * partners and descendants hidden. The other children are drawn as one
 * stand-in child (`branchPlaceholderId`) with their number inside: a square
 * or circle when they all share a sex, a diamond otherwise. Being an ordinary
 * child of the couple, it is laid out, joined by the sibship line and drawn
 * by every renderer like anyone else; `CollapseInfo.placeholders` carries
 * what it stands for. It is never in the stored pedigree.
 *
 * View filters (`viewFilters.ts`) hide people the same way. The people a
 * filter leaves out are hidden along with any collapsed branch, and every
 * drawn couple whose children are not all drawn gets the same group symbol
 * for the ones that are not (their own partners and descendants not drawn).
 * A collapsed person the filter leaves out hides nothing of their own.
 *
 * Hidden people (`Individual.hidden`, #302) are left out for confidentiality,
 * so nothing drawn may count them: `withoutHiddenPeople` takes them out
 * before branches and filters are worked out, and no group symbol stands for
 * them. Each goes with everyone below them, so nobody drawn is without a
 * parent they have. The copy is marked `relativesLeftOut`, which puts "Not
 * all relatives are shown" in the key.
 */

export interface CollapseInfo {
  /** The pedigree to lay out and draw. The input object itself when nothing is hidden. */
  drawn: Pedigree;
  /** Ids of everyone left out of the drawing. */
  hidden: Set<string>;
  /**
   * For each drawn collapsed person, the hidden people under them: their
   * hidden descendants and the hidden partners of those. Someone below two
   * collapsed people (descendants who intermarry) is listed under both.
   */
  branches: Map<string, Set<string>>;
  /** The group symbols standing for hidden siblings, by placeholder id. Their individuals are in `drawn`. */
  placeholders: Map<string, CollapsedBranch>;
  /** How many people the view filters leave out, collapsed branches aside. 0 when no filter is on. */
  filtered: number;
}

/** What one collapsed-branch group symbol stands for. */
export interface CollapsedBranch {
  /**
   * The collapsed partner (or both partners) whose flag hides these people;
   * expanding clears it. Empty for a group made by a view filter alone,
   * which turning the filter off shows.
   */
  roots: string[];
  /** The drawn partnership the symbol hangs from. */
  partnershipId: string;
  /** The couple's children the symbol groups. */
  children: string[];
  /**
   * The number drawn inside: the grouped children, a group symbol among
   * them counted as its `groupSize`, or "n" when one of those is "n".
   */
  count: GroupSize;
  /**
   * Everyone hidden under this partnership: the grouped children, the
   * descendants of all its children (drawn affected ones included) and the
   * hidden partners of those.
   */
  hidden: Set<string>;
  /** Affected people among `hidden` (grandchildren and below; the grouped children are unaffected). */
  affected: number;
  /**
   * The grouped children's sex assigned at birth, written under the symbol
   * ("AMAB/AFAB", `groupAssignedAtBirth`), when they are drawn by gender.
   */
  assignedAtBirth?: string;
  /** Sex breakdown of the grouped children, a group symbol counted as its size. */
  male: number;
  female: number;
  unknownSex: number;
}

const PLACEHOLDER_PREFIX = "collapsed-branch:";

/** Id of the group symbol under partnership `partnershipId` in the drawn pedigree. */
export function branchPlaceholderId(partnershipId: string): string {
  return PLACEHOLDER_PREFIX + partnershipId;
}

/** True for the stand-in individual of a collapsed branch, who is drawn but is nobody in the pedigree. */
export function isBranchPlaceholderId(id: string): boolean {
  return typeof id === "string" && id.startsWith(PLACEHOLDER_PREFIX);
}

/** The branch a drawn individual stands for, or undefined for a real person. */
export function branchOf(drawn: Pedigree, id: string): CollapsedBranch | undefined {
  return isBranchPlaceholderId(id) ? collapseInfo(drawn).placeholders.get(id) : undefined;
}

/**
 * True when a child of a collapsed couple is drawn as themselves rather than
 * counted in the group symbol: affected (plainly or with a condition), or a
 * carrier (plain, of a condition, or presymptomatic). NSGC: affected
 * people are not grouped; a known carrier is informative too, and grouping
 * them would also change which conditions are "in use" on the chart, and so
 * everyone else's sections. The same people seed "Affected only".
 */
export function drawnIndividually(individual: Individual, pedigree: Pedigree): boolean {
  return isAffected(individual, pedigree) || isCarrier(individual, pedigree) || !!individual.presymptomatic;
}

const cache = new WeakMap<Pedigree, CollapseInfo>();
const wholeOf = new WeakMap<Pedigree, Pedigree>();

/**
 * The pedigree with everyone in it that a drawn pedigree (`drawnPedigree`,
 * or a copy passed through `asDrawn`) was made from; the pedigree itself
 * when it is nobody's drawn copy. A view filter can leave out a couple's
 * common ancestors, so anything stated as a number about the family
 * (`relatedness.ts`) is worked out on this, not on the people drawn.
 */
export function wholePedigree(pedigree: Pedigree): Pedigree {
  return wholeOf.get(pedigree) ?? pedigree;
}


/** The people hidden for confidentiality: those marked `hidden`, everyone below them and partners who only married in there. */
export function hiddenPeople(pedigree: Pedigree): Set<string> {
  const marked = pedigree.individuals.filter(i => i.hidden).map(i => i.id);
  return marked.length > 0 ? removeWithDescendantsSet(pedigree, marked) : new Set();
}

const strippedOf = new WeakMap<Pedigree, Pedigree>();

/**
 * The pedigree without its hidden people, marked `relativesLeftOut`; the
 * pedigree itself when nobody is hidden. What a link or an upload that
 * carries the pedigree must be made from.
 */
export function withoutHiddenPeople(pedigree: Pedigree): Pedigree {
  const known = strippedOf.get(pedigree);
  if (known) return known;
  const gone = hiddenPeople(pedigree);
  const out = gone.size > 0 ? { ...withoutPeople(pedigree, gone), relativesLeftOut: true } : pedigree;
  strippedOf.set(pedigree, out);
  return out;
}

/** Hover text of "Hide person", in the more menu and on the Person tab. */
export const HIDE_PERSON_TITLE = "Leave this person and everyone below them out of the chart, figures and read-only link, for confidentiality. The key says that not all relatives are shown.";

/** Why `ids` cannot be hidden, or null when they can: the chart is about the proband and the consultand, and must have someone on it. */
export function hidingProblem(pedigree: Pedigree, ids: string[]): string | null {
  const gone = removeWithDescendantsSet(pedigree, [...ids, ...hiddenPeople(pedigree)]);
  if (pedigree.individuals.some(i => gone.has(i.id) && (i.proband || i.consultand))) {
    return "Everyone below is hidden too, and the proband or consultand cannot be";
  }
  return pedigree.individuals.every(i => gone.has(i.id)) ? "Everyone below is hidden too, which would leave nobody on the chart" : null;
}

/** Who is drawn and who is hidden (see the module comment). Cached per pedigree object. */
export function collapseInfo(pedigree: Pedigree): CollapseInfo {
  const cached = cache.get(pedigree);
  if (cached) return cached;
  const rest = withoutHiddenPeople(pedigree);
  if (rest !== pedigree) {
    const inner = collapseInfo(rest);
    const info: CollapseInfo = { ...inner, hidden: new Set([...inner.hidden, ...hiddenPeople(pedigree)]) };
    cache.set(pedigree, info);
    wholeOf.set(info.drawn, wholePedigree(pedigree));
    return info;
  }
  const filtered = filterHidden(pedigree);
  const roots = pedigree.individuals.filter(i => i.descendantsHidden && !filtered.has(i.id)).map(i => i.id);
  if (roots.length === 0 && filtered.size === 0) {
    return { drawn: pedigree, hidden: new Set(), branches: new Map(), placeholders: new Map(), filtered: 0 };
  }

  // One root at a time: descendantsOf leaves out the ids it starts from, and
  // a collapsed person below another one is hidden too.
  const below = new Set(roots.flatMap(r => [...descendantsOf(pedigree, [r])]));
  const drawnRoots = new Set(roots.filter(r => !below.has(r)));
  // The couples whose children are collapsed: a drawn collapsed person and a
  // partner who is drawn too (not below another collapsed person).
  const couples = pedigree.partnerships.filter(p =>
    (drawnRoots.has(p.individual1) || drawnRoots.has(p.individual2))
    && !below.has(p.individual1) && !below.has(p.individual2)
    && (pedigree.parentOf[p.id]?.length ?? 0) > 0);
  const byId = new Map(pedigree.individuals.map(i => [i.id, i]));
  const shown = new Set<string>();
  for (const p of couples) for (const c of pedigree.parentOf[p.id]!) {
    const child = byId.get(c);
    if (child && drawnIndividually(child, pedigree)) shown.add(c);
  }

  const hidden = withMarriedInPartners(pedigree, below);
  for (const id of shown) hidden.delete(id);
  for (const id of filtered) hidden.add(id);
  const branches = new Map<string, Set<string>>();
  for (const root of drawnRoots) {
    const branch = hiddenUnder(pedigree, descendantsOf(pedigree, [root]), hidden);
    if (branch.size > 0) branches.set(root, branch);
  }

  const drawn = withoutPeople(withoutFilters(pedigree), hidden);
  // A child drawn as themselves keeps none of their own partnerships: their
  // partners and children are part of the hidden branch. A partner drawn
  // elsewhere (a cousin) stays, without the couple line.
  const cut = new Set(drawn.partnerships.filter(p => shown.has(p.individual1) || shown.has(p.individual2)).map(p => p.id));
  if (cut.size > 0) {
    drawn.partnerships = drawn.partnerships.filter(p => !cut.has(p.id));
    for (const id of cut) delete drawn.parentOf[id];
  }
  drawn.individuals = drawn.individuals.map(i => {
    if (!i.descendantsHidden || branches.has(i.id)) return i;
    const { descendantsHidden: _, ...rest } = i;
    return rest as Individual;
  });

  // Under a view filter every drawn couple may have children not drawn.
  const grouping = filtered.size > 0 ? pedigree.partnerships : couples;
  const placeholders = addPlaceholders(pedigree, drawn, hidden, grouping.filter(p => !cut.has(p.id)), drawnRoots);

  const info: CollapseInfo = { drawn, hidden, branches, placeholders, filtered: filtered.size };
  cache.set(pedigree, info);
  // The drawn copy is already drawn: asking again hands back the same answer,
  // with the branch counts, so callers can pass either object.
  cache.set(drawn, { drawn, hidden: new Set(), branches, placeholders, filtered: filtered.size });
  wholeOf.set(drawn, wholePedigree(pedigree));
  return info;
}

/** The hidden people among `people`, plus the hidden partners of any of `people`. */
function hiddenUnder(pedigree: Pedigree, people: Iterable<string>, hidden: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const id of people) {
    if (hidden.has(id)) out.add(id);
    for (const p of couplesOf(pedigree, id, { donorPairs: true })) if (hidden.has(partnerIn(p, id))) out.add(partnerIn(p, id));
  }
  return out;
}

/**
 * Add a group symbol child under each collapsed couple that has
 * children to group (those not drawn as themselves). The symbol takes the
 * birth order (sibOrder and date of birth) of the first grouped child, so it
 * sits among the drawn affected siblings where that child would. A couple
 * whose children are all drawn as themselves gets no symbol. A collapsed
 * person whose every partnership with children is gone from the drawing
 * (their partner is hidden under another collapsed person) gets none either:
 * those people are counted under that other person.
 */
function addPlaceholders(
  full: Pedigree, drawn: Pedigree, hidden: Set<string>, couples: Pedigree["partnerships"], drawnRoots: Set<string>,
): Map<string, CollapsedBranch> {
  const out = new Map<string, CollapsedBranch>();
  const byId = new Map(full.individuals.map(i => [i.id, i]));
  const added: Individual[] = [];
  const { mode } = full.siblingOrder ?? { mode: "insertion" };
  const orderKey = (i: Individual) => mode === "birthDate" && i.dob ? new Date(i.dob).getTime() : i.sibOrder;
  for (const p of couples) {
    if (!drawn.partnerships.some(q => q.id === p.id)) continue;
    const children = childrenOf(full, p.id);
    const kept = new Set(childrenOf(drawn, p.id));
    const grouped = children.filter(c => !kept.has(c)).map(c => byId.get(c)!).filter(Boolean);
    if (grouped.length === 0) continue;
    const roots = [p.individual1, p.individual2].filter(r => drawnRoots.has(r));
    // A collapsed couple hides everything below it; a filter's group stands
    // for the grouped children and what is below them only.
    const under = roots.length > 0 ? children : grouped.map(i => i.id);
    const set = hiddenUnder(full, [...under, ...descendantsOf(full, under)], hidden);
    const people = [...set].map(id => byId.get(id)!).filter(Boolean);
    const assignedAtBirth = groupAssignedAtBirth(grouped, full);
    const first = [...grouped].sort((a, b) => orderKey(a) - orderKey(b))[0]!;
    const id = branchPlaceholderId(p.id);
    out.set(id, {
      roots,
      partnershipId: p.id,
      children: grouped.map(i => i.id),
      count: groupedCount(grouped),
      hidden: set,
      affected: people.filter(i => isAffected(i, full)).length,
      ...(assignedAtBirth ? { assignedAtBirth } : {}),
      male: peopleIn(grouped.filter(i => i.sex === "male")),
      female: peopleIn(grouped.filter(i => i.sex === "female")),
      unknownSex: peopleIn(grouped.filter(i => i.sex === "unknown")),
    });
    added.push({ id, ...groupSymbolSex(grouped), affected: false, sibOrder: first.sibOrder, ...(first.dob ? { dob: first.dob } : {}) });
    // In the first grouped child's place among the drawn siblings.
    const at = children.indexOf(first.id);
    const before = children.slice(0, at).filter(c => kept.has(c));
    const after = children.slice(at).filter(c => kept.has(c));
    drawn.parentOf[p.id] = [...before, id, ...after];
  }
  drawn.individuals = [...drawn.individuals, ...added];
  return out;
}

/** How many people `people` are, a group symbol counted as its number ("n" counted as one). */
function peopleIn(people: readonly Individual[]): number {
  return people.reduce((n, i) => n + (typeof i.groupSize === "number" ? i.groupSize : 1), 0);
}

/** The number inside a group symbol for `grouped`: how many people, or "n" when a group among them has no number. */
function groupedCount(grouped: readonly Individual[]): GroupSize {
  return grouped.some(i => i.groupSize === "n") ? "n" : peopleIn(grouped);
}

/**
 * Record that `derived` (a copy of an already drawn pedigree with, say, names
 * replaced, as de-identified export does) is itself drawn, keeping the branch
 * counts and diamonds. Without this, the diamonds would be taken for real
 * people and the collapsed people for childless ones. Returns `derived`.
 */
export function asDrawn(derived: Pedigree, source: Pedigree): Pedigree {
  const { branches, placeholders, filtered } = collapseInfo(source);
  cache.set(derived, { drawn: derived, hidden: new Set(), branches, placeholders, filtered });
  wholeOf.set(derived, wholePedigree(source));
  return derived;
}

/**
 * The drawn pedigree with only the people in `keep` (ids of drawn people,
 * group symbols included): what a figure of part of the chart draws
 * (`selectionSubset.ts`). It is a drawn pedigree in its own right, so the
 * exporters take it as it is, the group symbols kept stay group symbols, and
 * kinship is still worked out on the whole family. A kept couple whose
 * children are all left out gets no group symbol for them.
 */
export function drawnSubset(pedigree: Pedigree, keep: Set<string>): Pedigree {
  const source = collapseInfo(pedigree);
  const gone = new Set(source.drawn.individuals.filter(i => !keep.has(i.id)).map(i => i.id));
  if (gone.size === 0) return source.drawn;
  const subset = withoutPeople(source.drawn, gone);
  const placeholders = new Map([...source.placeholders].filter(([id]) => keep.has(id)));
  cache.set(subset, { drawn: subset, hidden: new Set(), branches: source.branches, placeholders, filtered: source.filtered });
  wholeOf.set(subset, wholePedigree(pedigree));
  return subset;
}

/**
 * `source` without the people in `gone`, as `removeIndividuals` leaves it,
 * on a copy of what that writes into in place (`parentOf`, the pins, the
 * partnership objects and anyone whose carrier or social parent is gone; it
 * reassigns the arrays). Everyone else stays the same object, so the canvas
 * does not redraw them. A couple whose children are all gone loses its
 * childless mark: its children are not drawn, not absent.
 */
function withoutPeople(source: Pedigree, gone: Set<string>): Pedigree {
  const linkGone = (i: Individual) => (!!i.carriedBy && gone.has(i.carriedBy)) || !!i.socialParents?.some(id => gone.has(id));
  const copy: Pedigree = {
    ...source,
    individuals: source.individuals.map(i => (linkGone(i) ? { ...i } : i)),
    partnerships: source.partnerships.map(p => ({ ...p })),
    parentOf: { ...source.parentOf },
    ...(source.pinnedPositions ? { pinnedPositions: { ...source.pinnedPositions } } : {}),
  };
  removeIndividuals(copy, gone);
  for (const p of copy.partnerships) {
    if ((source.parentOf[p.id]?.length ?? 0) > 0 && (copy.parentOf[p.id]?.length ?? 0) === 0) {
      delete p.childless;
      delete p.childlessReason;
    }
  }
  return copy;
}

/** The pedigree with hidden people left out: what the canvas and exports draw. */
export function drawnPedigree(pedigree: Pedigree): Pedigree {
  return collapseInfo(pedigree).drawn;
}

/** True when the person has anyone below them, so hiding their descendants would change something. */
export function hasDescendants(pedigree: Pedigree, id: string): boolean {
  return descendantsOf(pedigree, [id]).size > 0;
}

/**
 * After an edit, the collapsed people whose flag must be cleared so that
 * nobody the edit added or moved disappears into a hidden branch: a child
 * added under a collapsed person (or their partner), or someone made a child
 * of a hidden couple. Hiding descendants is the only edit meant to hide
 * people, and the store does not run this for it.
 */
export function rootsHidingNew(before: Pedigree, after: Pedigree): string[] {
  // Hidden people stay hidden: showing one because of an edit would give them away.
  before = withoutHiddenPeople(before);
  after = withoutHiddenPeople(after);
  // Collapsed branches only: whom a view filter hides is `filterHidingNew`'s.
  const now = collapseInfo(withoutFilters(after)).hidden;
  if (now.size === 0) return [];
  const was = collapseInfo(withoutFilters(before)).hidden;
  const fresh = [...now].filter(id => !was.has(id));
  if (fresh.length === 0) return [];
  const near = new Set(fresh);
  for (const p of after.partnerships) {
    if (near.has(p.individual1)) near.add(p.individual2);
    else if (near.has(p.individual2)) near.add(p.individual1);
  }
  const line = new Set([...near, ...ancestorsOf(after, [...near])]);
  return after.individuals.filter(i => i.descendantsHidden && line.has(i.id)).map(i => i.id);
}

/**
 * True when an edit (not switching a filter on) leaves someone out of the
 * drawing who was drawn before or is new, because of a view filter:
 * a child added to an affected person, or someone made unaffected. The store
 * then turns the filters off rather than let them vanish.
 */
export function filterHidingNew(before: Pedigree, after: Pedigree): boolean {
  before = withoutHiddenPeople(before);
  after = withoutHiddenPeople(after);
  const now = collapseInfo(after).hidden;
  if (now.size === 0 || !after.filters) return false;
  const was = collapseInfo(before).hidden;
  return [...now].some(id => !was.has(id));
}

// ── Group symbol ──────────────────────────────────────────────────────────────

/** Legend wording for the collapsed-branch group symbol. */
export const COLLAPSED_BRANCH_LABEL = "Unaffected siblings (number); descendants not shown";

/** Font size of the count, as a share of the symbol's size: up to two digits, and three or more. */
const BRANCH_COUNT_SCALE = 0.34, BRANCH_COUNT_SCALE_LONG = 0.26;
/** A count of this many digits or more is written at the smaller size. */
const BRANCH_COUNT_LONG_DIGITS = 3;

/** Font size of the count inside a group symbol of `symbolSize`: smaller for three digits and more. */
export function branchCountFontSize(count: GroupSize, symbolSize: number): number {
  const digits = String(count).length;
  return Math.round(symbolSize * (digits >= BRANCH_COUNT_LONG_DIGITS ? BRANCH_COUNT_SCALE_LONG : BRANCH_COUNT_SCALE));
}

/** Hover text for a group symbol on the canvas: the grouped children, then everyone hidden under the couple. */
export function branchTooltip(branch: CollapsedBranch): string {
  const k = branch.count;
  const n = branch.hidden.size;
  const parts = [
    branch.male && `${branch.male} male`,
    branch.female && `${branch.female} female`,
    branch.unknownSex && `${branch.unknownSex} unknown sex`,
  ].filter(Boolean).join(", ");
  const head = k === "n" ? "Unaffected children, number not known" : `${k} unaffected ${k === 1 ? "child" : "children"} (${parts})`;
  const all = n > branch.children.length
    ? `. ${n} people not shown in all${branch.affected > 0 ? `, ${branch.affected} of them affected` : ""}`
    : "";
  const how = branch.roots.length > 0 ? "Click to show." : "Turn the filter off to show them.";
  return `${head}${all}. ${how}`;
}

/**
 * Baseline of the number inside a group symbol, below the symbol's centre,
 * so the digits sit in the middle. A baseline offset rather than
 * dominant-baseline, which some rasterisers ignore.
 */
export function branchCountBaseline(count: GroupSize, symbolSize: number): number {
  const drop = branchCountFontSize(count, symbolSize) * CENTRED_BASELINE_DROP;
  return Math.round(drop * 10) / 10; // to a tenth of a px
}
