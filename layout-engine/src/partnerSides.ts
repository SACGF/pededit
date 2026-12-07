import type { Hints, LayoutInput, LayoutResult, Pedigree } from "./types.js";
import { SPOUSE_HINT_COLS } from "./types.js";

/**
 * Which side a partner is drawn on, and which partner a couple is drawn
 * beside.
 *
 * kinship2 decides the left to right order of a couple: the father-role
 * member on the left unless a spouse hint says otherwise, and `autohint`
 * writes such hints to merge the copies of someone with children by several
 * partners. NSGC 2022 leaves partner order free, so the user can choose:
 * `Partnership.leftPartner` names the partner drawn on the left, and
 * `applyPartnerSides` turns it into a spouse hint row `[left, right, anchor]`,
 * the same input kinship2 itself uses. Nobody is pinned.
 *
 * The anchor says whose place the couple is drawn at: alignped1 draws a
 * couple when it places the anchored partner and not when it places the
 * other, who is drawn again beside them if already placed elsewhere. So in
 * a family with a loop the anchor decides who is drawn twice, and
 * `Partnership.drawnBeside` sets it. A row needs a side to carry an anchor:
 * with no `leftPartner` the couple keeps the side of the row autohint wrote
 * for it, or has `individual1` on the left.
 *
 * With no `drawnBeside`, a row autohint already wrote for the couple keeps
 * its anchor, flipped with the row so it stays on the same person;
 * otherwise the row is unanchored, as a plain parent pair is. kinship2
 * honours the side whenever the couple is drawn side by side; where the
 * hint conflicts with merging someone's copies the layout stays a valid
 * kinship2 layout but may keep a duplicate (dashed arc) instead.
 *
 * `canAnchor(person, partner)` says whether the couple can be anchored on
 * `person` (1-based indices). An anchor on someone alignped1 never places
 * in their own right is a couple nobody draws, so `drawnBeside` is ignored
 * where it answers no. See `anchorablePartners` in `alignPedigree.ts`.
 */
export function applyPartnerSides(
  hints: Hints,
  pedigree: Pedigree,
  canAnchor: (person: number, partner: number) => boolean = () => false,
): Hints {
  const chosen = pedigree.partnerships.filter(p => p.leftPartner || p.drawnBeside);
  if (chosen.length === 0) return hints;
  const idToIdx = new Map(pedigree.individuals.map((ind, i) => [ind.id, i + 1]));

  const rows: [number, number, number][] = [];
  const hsp = hints.spouse;
  if (hsp) for (let k = 0; k + 2 < hsp.length; k += SPOUSE_HINT_COLS) rows.push([hsp[k]!, hsp[k + 1]!, hsp[k + 2]!]);

  const userRows: [number, number, number][] = [];
  const done = new Set<number>();
  const n = pedigree.individuals.length;
  for (const p of chosen) {
    const a = idToIdx.get(p.individual1) ?? 0;
    const b = idToIdx.get(p.individual2) ?? 0;
    if (a === 0 || b === 0 || a === b) continue;
    const partner = (id: string | undefined) => id === p.individual1 ? a : id === p.individual2 ? b : 0;
    const chosenLeft = partner(p.leftPartner);
    let beside = partner(p.drawnBeside);
    if (beside !== 0 && !canAnchor(beside, beside === a ? b : a)) beside = 0;
    if (chosenLeft === 0 && beside === 0) continue;
    const key = Math.min(a, b) * (n + 1) + Math.max(a, b);
    if (done.has(key)) continue;
    done.add(key);
    // The couple's own rows give way to the user's. The first of them is
    // the one buildSpouseList would have used.
    let hinted: [number, number, number] | null = null;
    for (let r = rows.length - 1; r >= 0; r--) {
      const [l, rt] = rows[r]!;
      if ((l === a && rt === b) || (l === b && rt === a)) { hinted = rows[r]!; rows.splice(r, 1); }
    }
    const left = chosenLeft || (hinted ? hinted[0] : a);
    const right = left === a ? b : a;
    let anchor = 0;
    if (beside !== 0) anchor = beside === left ? 1 : 2;
    else if (hinted && hinted[2] !== 0) anchor = hinted[0] === left ? hinted[2] : 3 - hinted[2];
    userRows.push([left, right, anchor]);
  }
  if (userRows.length === 0) return hints;

  // The user's rows go first: buildSpouseList keeps the first row per couple.
  const all = [...userRows, ...rows];
  const spouse = new Int32Array(all.length * SPOUSE_HINT_COLS);
  all.forEach((r, i) => spouse.set(r, i * SPOUSE_HINT_COLS));
  return { order: hints.order, spouse };
}

/**
 * The partner drawn on the left in `layout`, a layout of `pedigree`, or null
 * when the two are not drawn on one row. With several copies of either, the
 * closest pair on a row decides.
 */
export function drawnLeftPartner(pedigree: Pedigree, layout: LayoutResult, partnershipId: string): string | null {
  const p = pedigree.partnerships.find(q => q.id === partnershipId);
  if (!p) return null;
  const idx = new Map(pedigree.individuals.map((ind, i) => [ind.id, i + 1]));
  const a = idx.get(p.individual1), b = idx.get(p.individual2);
  if (!a || !b) return null;
  let best: { gap: number; aLeft: boolean } | null = null;
  for (let lev = 0; lev < layout.n.length; lev++) {
    const xa: number[] = [], xb: number[] = [];
    for (let c = 0; c < layout.n[lev]!; c++) {
      const id = layout.nid[lev]![c]!;
      if (id === a) xa.push(layout.pos[lev]![c]!);
      else if (id === b) xb.push(layout.pos[lev]![c]!);
    }
    for (const x1 of xa) for (const x2 of xb) {
      const gap = Math.abs(x1 - x2);
      if (!best || gap < best.gap) best = { gap, aLeft: x1 < x2 };
    }
  }
  if (!best) return null;
  return best.aLeft ? p.individual1 : p.individual2;
}

/**
 * The sides that mirror the run of partners `partnershipId` is drawn in:
 * every couple whose partners are both in the run of slots joined by couple
 * lines around this couple, each given the side opposite to the one drawn
 * in `layout`. In a chain such as `Jaime = Cersei = Robert = Gendry's
 * mother`, swapping one couple alone would leave a partner with both
 * partners on one side; reversing the chain swaps them all. Partnership id
 * to the partner to draw on the left; empty when the couple is not drawn
 * side by side.
 */
export function mirroredRunSides(pedigree: Pedigree, layout: LayoutResult, partnershipId: string): Record<string, string> {
  const p = pedigree.partnerships.find(q => q.id === partnershipId);
  if (!p) return {};
  const idx = new Map(pedigree.individuals.map((ind, i) => [ind.id, i + 1]));
  const a = idx.get(p.individual1), b = idx.get(p.individual2);
  if (!a || !b) return {};
  // The closest copies of the two on one row, as drawnLeftPartner finds them.
  let best: { lev: number; lo: number; hi: number; gap: number } | null = null;
  for (let lev = 0; lev < layout.n.length; lev++) {
    for (let s = 0; s < layout.n[lev]!; s++) {
      if (layout.nid[lev]![s] !== a) continue;
      for (let t = 0; t < layout.n[lev]!; t++) {
        if (layout.nid[lev]![t] !== b) continue;
        const gap = Math.abs(layout.pos[lev]![s]! - layout.pos[lev]![t]!);
        if (!best || gap < best.gap) best = { lev, lo: Math.min(s, t), hi: Math.max(s, t), gap };
      }
    }
  }
  if (!best) return {};
  const { lev } = best;
  let { lo, hi } = best;
  const sp = layout.spouse[lev]!;
  while (lo > 0 && sp[lo - 1]! > 0) lo--;
  while (hi < layout.n[lev]! - 1 && sp[hi]! > 0) hi++;
  const run = new Set<string>();
  for (let s = lo; s <= hi; s++) run.add(pedigree.individuals[layout.nid[lev]![s]! - 1]!.id);
  const sides: Record<string, string> = {};
  for (const q of pedigree.partnerships) {
    if (q.donorConception || !run.has(q.individual1) || !run.has(q.individual2)) continue;
    const left = drawnLeftPartner(pedigree, layout, q.id);
    if (left) sides[q.id] = left === q.individual1 ? q.individual2 : q.individual1;
  }
  return sides;
}

/**
 * Sides for couples above a chosen side that the chosen side needs.
 *
 * A chosen side between two partners who both have parents swaps their
 * families (`preferPartnerLineages`), but kinship2 places the partners of
 * one person by its spouse list, not by rank. Where the two lines part at a
 * person P with a partner Q1 on the left partner's line and another Q2 on
 * the right partner's (two half brothers' shared father), the ranks alone
 * cannot move Q1's family before Q2's: the couples P with Q1 and P with Q2
 * must swap too. This gives those couples the sides `Q1 P Q2`, where they
 * are not drawn so in `layout` and no side has been chosen for them,
 * following each added side up in turn. `sides` (partnership id to left
 * partner) are taken as chosen on top of the pedigree's own.
 */
export function lineageSides(pedigree: Pedigree, layout: LayoutResult, sides: Record<string, string>): Record<string, string> {
  const parentsOf = new Map<string, string>(); // child id -> partnership id
  for (const [pid, kids] of Object.entries(pedigree.parentOf)) for (const k of kids) if (!parentsOf.has(k)) parentsOf.set(k, pid);
  const byId = new Map(pedigree.partnerships.map(q => [q.id, q]));
  const lineOf = (x: string): Set<string> => {
    const out = new Set<string>([x]);
    const stack = [x];
    while (stack.length) {
      const q = byId.get(parentsOf.get(stack.pop()!) ?? "");
      if (!q) continue;
      for (const y of [q.individual1, q.individual2]) if (!out.has(y)) { out.add(y); stack.push(y); }
    }
    return out;
  };
  const chosen = (id: string) => sides[id] ?? byId.get(id)?.leftPartner;
  const added: Record<string, string> = {};
  const done = new Set<string>();
  for (let round = 0; round < pedigree.partnerships.length; round++) {
    // [left, right] pairs whose lines go in that order: each couple with a
    // side, and two partners of one person drawn either side of them.
    const pairs: [string, string][] = [];
    const sidesOf = new Map<string, { left: string[]; right: string[] }>();
    const of = (x: string) => sidesOf.get(x) ?? sidesOf.set(x, { left: [], right: [] }).get(x)!;
    for (const q of pedigree.partnerships) {
      const left = chosen(q.id) ?? added[q.id];
      if (!left) continue;
      const right = left === q.individual1 ? q.individual2 : q.individual1;
      pairs.push([left, right]);
      of(left).right.push(right);
      of(right).left.push(left);
    }
    for (const { left, right } of sidesOf.values()) for (const l of left) for (const r of right) pairs.push([l, r]);
    let grew = false;
    for (const [left, right] of pairs) {
      const key = `${left}\t${right}`;
      if (done.has(key)) continue;
      done.add(key);
      if (!parentsOf.has(left) || !parentsOf.has(right)) continue;
      const lline = lineOf(left), rline = lineOf(right);
      const lfams = new Set<string>(), rfams = new Set<string>();
      for (const x of lline) if (!rline.has(x) && parentsOf.has(x)) lfams.add(parentsOf.get(x)!);
      for (const x of rline) if (!lline.has(x) && parentsOf.has(x)) rfams.add(parentsOf.get(x)!);
      for (const pa of lfams) for (const pb of rfams) {
        if (pa === pb) continue;
        const qa = byId.get(pa)!, qb = byId.get(pb)!;
        const shared = [qa.individual1, qa.individual2].find(x => x === qb.individual1 || x === qb.individual2);
        if (!shared) continue;
        const q1 = qa.individual1 === shared ? qa.individual2 : qa.individual1;
        const q2 = qb.individual1 === shared ? qb.individual2 : qb.individual1;
        if (q1 === q2 || rline.has(q1) || lline.has(q2)) continue;
        if (chosen(pa) || chosen(pb) || added[pa] || added[pb]) continue;
        if (drawnLeftPartner(pedigree, layout, pa) === q1 && drawnLeftPartner(pedigree, layout, pb) === shared) continue;
        added[pa] = q1;
        added[pb] = shared;
        grew = true;
      }
    }
    if (!grew) break;
  }
  return added;
}

/**
 * When both partners of a couple with a chosen side have parents drawn, a
 * spouse hint alone cannot swap them: each is drawn beside their own
 * sibship, so the one moved across would be drawn twice. Swapping them means
 * swapping their families, so the ancestors of the left partner (and the
 * partner) take the earlier ranks among the slots their two lines hold at
 * each generation, people on neither line keeping theirs. kinship2 places
 * founders and sibships in rank order, and autohint then pulls the two
 * towards each other as usual. Shared ancestors (a cousin couple) stay put;
 * it is the lines below them that swap. The same goes for two partners of
 * one person drawn either side of them: the left one's line comes first.
 * `horder` is changed in place.
 */
export function preferPartnerLineages(horder: Float64Array, input: LayoutInput, pedigree: Pedigree, depth: Int32Array): void {
  const idToIdx = new Map(pedigree.individuals.map((ind, i) => [ind.id, i + 1]));
  // [left, right] pairs whose lines should be drawn in that order.
  const pairs: [number, number][] = [];
  const sidesOf = new Map<number, { left: number[]; right: number[] }>(); // person -> partners left / right of them
  for (const p of pedigree.partnerships) {
    if (!p.leftPartner) continue;
    const a = idToIdx.get(p.individual1) ?? 0, b = idToIdx.get(p.individual2) ?? 0;
    if (a === 0 || b === 0 || a === b) continue;
    const left = p.leftPartner === p.individual1 ? a : p.leftPartner === p.individual2 ? b : 0;
    if (left === 0) continue;
    const right = left === a ? b : a;
    pairs.push([left, right]);
    if (!sidesOf.has(left)) sidesOf.set(left, { left: [], right: [] });
    if (!sidesOf.has(right)) sidesOf.set(right, { left: [], right: [] });
    sidesOf.get(left)!.right.push(right);
    sidesOf.get(right)!.left.push(left);
  }
  for (const { left, right } of sidesOf.values()) {
    for (const l of left) for (const r of right) pairs.push([l, r]);
  }

  orderLineages(horder, input, depth, pairs);
}

/**
 * For each `[left, right]` pair of people who both have parents, give the
 * left one's line (the person and their ancestors) the earlier ranks among
 * the slots the two lines hold at each generation. People on both lines or
 * on neither keep their ranks. `horder` is changed in place.
 */
export function orderLineages(horder: Float64Array, input: LayoutInput, depth: Int32Array, pairs: [number, number][]): void {
  const hasParents = (x: number) => (input.findex[x] ?? 0) > 0;
  const lineOf = (x: number): Set<number> => {
    const out = new Set<number>([x]);
    const stack = [x];
    while (stack.length) {
      const y = stack.pop()!;
      for (const p of [input.findex[y] ?? 0, input.mindex[y] ?? 0]) {
        if (p > 0 && !out.has(p)) { out.add(p); stack.push(p); }
      }
    }
    return out;
  };

  for (const [left, right] of pairs) {
    if (!hasParents(left) || !hasParents(right)) continue;
    const lline = lineOf(left), rline = lineOf(right);
    const byDepth = new Map<number, { l: number[]; r: number[] }>();
    const add = (x: number, side: "l" | "r") => {
      const d = depth[x]!;
      if (!byDepth.has(d)) byDepth.set(d, { l: [], r: [] });
      byDepth.get(d)![side].push(x);
    };
    for (const x of lline) if (!rline.has(x)) add(x, "l");
    for (const x of rline) if (!lline.has(x)) add(x, "r");
    for (const { l, r } of byDepth.values()) {
      if (l.length === 0 || r.length === 0) continue;
      const byRank = (u: number, v: number) => horder[u]! - horder[v]!;
      l.sort(byRank); r.sort(byRank);
      const slots = [...l, ...r].map(x => horder[x]!).sort((u, v) => u - v);
      [...l, ...r].forEach((x, k) => { horder[x] = slots[k]!; });
    }
  }
}
