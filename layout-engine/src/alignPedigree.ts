import type { Pedigree, Partnership, LayoutInput, Hints, LayoutResult, AlignState } from "./types.js";
import { SEX_MALE, SEX_FEMALE, SEX_UNKNOWN, SPOUSE_HINT_COLS, SPOUSELIST_COLS, SL_HUSBAND, SL_WIFE } from "./types.js";
import { kindepth } from "./kindepth.js";
import { autohint } from "./autohint.js";
import { alignped1 } from "./alignped1.js";
import { alignped3 } from "./alignped3.js";
import { alignped4 } from "./alignped4.js";
import { rowsOf } from "./rows.js";
import { placementParentOf, carrierAbove } from "./assisted.js";
import { applyPartnerSides } from "./partnerSides.js";
import { buildPartnerSet, isPartnerPair, resolveCouple } from "./couples.js";

/** kinship2's default `width`: the slots alignped4 may spread the drawing over, when no row is wider. */
const DEFAULT_WIDTH = 10;

export interface AlignOptions {
  packed?: boolean;   // default true
  width?: number;     // default DEFAULT_WIDTH
  align?: boolean;    // default true — use QP optimisation
  hints?: Hints;      // if omitted, autohint() is called
  /**
   * Layout improvements beyond kinship2 (see layout-engine/AGENTS.md):
   * spouse-hint balancing and family swaps in `autohint`. Default false, so
   * a plain call matches R; `alignPedigreeByFamily` turns it on.
   */
  improve?: boolean;
  /**
   * Slots the drawing may be wider than its widest row (#82). Default 0, as
   * in R, where the widest row is packed solid and the others must fit
   * inside it. `alignPedigreeByFamily` sets it from the pedigree's
   * `canvasSettings.layoutWidth`.
   */
  widthSlack?: number;
  /**
   * Called by `alignPedigreeByFamily` in place of `alignPedigree` for each
   * family it lays out, so a caller can keep the results of families
   * that have not changed. It must return what `alignPedigree(family,
   * options)` returns. The engine itself keeps nothing between calls.
   */
  alignFamily?: (family: Pedigree, options: AlignOptions) => LayoutResult;
  /** Called when a family's `Partnership.drawnBeside` choices had to be ignored (see `drawnBesideConflict`). */
  onChoicesIgnored?: () => void;
}

/**
 * Port of R align.pedigree().
 *
 * Takes a Pedigree (public model) and returns x/y layout positions for every individual.
 * Internally converts to 1-based LayoutInput, runs the algorithm, and returns 1-based output.
 *
 * NOTE: Unlike the plan's original design, the output uses 1-based individual indices
 * (matching the R output) so tests can directly compare against R ground truth.
 * n[lev] counts individuals at level lev (1-based levels in internal arrays, returned
 * as 0-based in LayoutResult.n following the plan spec).
 */
export function alignPedigree(
  pedigree: Pedigree,
  options: AlignOptions = {},
): LayoutResult {
  return alignPrepared(prepareLayout(pedigree), options);
}

/**
 * What a layout of one pedigree needs before its hints: the same for every
 * run of the duplicate fixup, which lays one pedigree out many times with
 * different hints (`autohint.ts`), so it is worked out once for all of them.
 */
export interface PreparedLayout {
  asGiven: Pedigree;
  /** The pedigree with `parentOf` as drawn (`placementParentOf`). */
  pedigree: Pedigree;
  input: LayoutInput;
  /** 1-based generation of each person, 1 at the top. */
  level: Int32Array;
  /** Each person's ancestors, filled in as they are asked for. */
  ancestors: Map<number, Set<number>>;
}

export function prepareLayout(asGiven: Pedigree): PreparedLayout {
  // 1. Convert to LayoutInput (1-based). A child of assisted reproduction may
  // hang from the couple carrying it rather than its genetic parents.
  const pedigree = { ...asGiven, parentOf: placementParentOf(asGiven) };
  const input = pedigreeToLayoutInput(pedigree);
  // 2. Assign generations
  const level = generationLevels(input);
  return { asGiven, pedigree, input, level, ancestors: new Map() };
}

export function alignPrepared(prepared: PreparedLayout, options: AlignOptions = {}): LayoutResult {
  const { packed = true, width = DEFAULT_WIDTH, align = true, improve = false, widthSlack = 0 } = options;
  const { asGiven, pedigree, input, level } = prepared;

  // 3. Get ordering hints
  // The sides the user chose for couples override kinship2's own,
  // also inside autohint's trial runs, so its fixup works around them.
  const ownHints = options.hints ?? autohint(input, pedigree, { balancePartners: improve, swapFamilies: improve, prepared });
  const hints = applyPartnerSides(ownHints, pedigree, anchorablePartners(input, level, ownHints));

  // 4. Build spouselist
  const { spouselist, spouselistRows } = buildSpouseList(input, hints, pedigree);

  // 5. Find founder ordering and run alignped1 for each founder, merging with alignped3
  const { founders } = findFounders(input, spouselist, spouselistRows, hints);

  let tree = alignped1(
    founders[0]!,
    input.findex,
    input.mindex,
    level,
    hints.order,
    packed,
    spouselist,
    spouselistRows,
  );

  if (founders.length > 1) {
    let sl = tree.spouselist;
    let slRows = tree.spouselistRows;
    for (let i = 1; i < founders.length; i++) {
      const tree2 = alignped1(founders[i]!, input.findex, input.mindex, level, hints.order, packed, sl, slRows);
      sl = tree2.spouselist;
      slRows = tree2.spouselistRows;
      const merged = alignped3(tree, tree2, packed);
      tree = { ...merged, spouselist: sl, spouselistRows: slRows };
    }
  }
  const rval = rowsOf(tree);

  // 6. Separate nid (integer) from spouse marker (fractional .5 → 1)
  const maxlev = rval.n.length - 1;
  const nidInt: Int32Array[] = rval.nid.map(row => {
    const a = new Int32Array(row.length);
    for (let c = 0; c < row.length; c++) a[c] = Math.floor(row[c]!);
    return a;
  });
  const spouseMatrix: number[][] = rval.nid.map((row, i) => {
    const a = new Array(row.length).fill(0);
    for (let c = 0; c < row.length; c++) {
      a[c] = row[c]! !== nidInt[i]![c]! ? 1 : 0;
    }
    return a;
  });

  // 6.5. Choices of where couples are drawn (`drawnBeside`) are hints kinship2
  // was not written to take in any combination: several on one run of
  // partners can leave a couple line that reads as another couple's. Such
  // a set is dropped whole, and the family laid out as the layout chooses.
  if (options.hints === undefined && pedigree.partnerships.some(p => p.drawnBeside)
      && !drawsEveryCouple(input, toLayoutResult(rval, nidInt, rval.pos, spouseMatrix, maxlev))) {
    options.onChoicesIgnored?.();
    return alignPedigree({ ...asGiven, partnerships: asGiven.partnerships.map(({ drawnBeside: _dropped, ...p }) => p) }, options);
  }

  // 7. Mark consanguineous couples with spouse=2
  function getAncestors(me: number): Set<number> {
    const known = prepared.ancestors.get(me);
    if (known) return known;
    const alist = new Set<number>([me]);
    while (true) {
      const before = alist.size;
      for (const x of [...alist]) {
        const m = input.mindex[x] ?? 0;
        const d = input.findex[x] ?? 0;
        if (m > 0) alist.add(m);
        if (d > 0) alist.add(d);
      }
      if (alist.size === before) break;
    }
    alist.delete(me);
    prepared.ancestors.set(me, alist);
    return alist;
  }

  for (let lev = 1; lev <= maxlev; lev++) {
    const ni = rval.n[lev] ?? 0;
    for (let c = 1; c <= ni; c++) {
      if (spouseMatrix[lev]![c]! > 0) {
        const id1 = nidInt[lev]![c]!;
        const id2 = nidInt[lev]![c + 1]!;
        if (id1 > 0 && id2 > 0) {
          const a1 = getAncestors(id1);
          const a2 = getAncestors(id2);
          let consang = false;
          for (const x of a1) {
            if (a2.has(x)) { consang = true; break; }
          }
          if (consang) spouseMatrix[lev]![c] = 2;
        }
      }
    }
  }

  // 8. QP optimisation (with NaN guard — ill-conditioned problems fall back to raw positions)
  let pos: Float64Array[];
  if (align && maxlev > 1) {
    const qpPos = alignped4(rval, spouseMatrix, level, width, align, widthSlack);
    let hasNaN = false;
    outerQP: for (let lev = 1; lev <= maxlev; lev++) {
      const ni = rval.n[lev] ?? 0;
      for (let c = 1; c <= ni; c++) {
        if (!Number.isFinite(qpPos[lev]![c]!)) { hasNaN = true; break outerQP; }
      }
    }
    pos = hasNaN ? rval.pos.map(row => new Float64Array(row)) : qpPos;
  } else {
    pos = rval.pos.map(row => new Float64Array(row));
  }

  // 8.5. Post-QP centering: shift each sibship toward its parent midpoint where spacing allows
  pos = postQPCenter(rval, pos);

  // 8.7. Append isolated individuals (no partner, no children, never reached by
  // the traversal) to the right end of their generation. This runs after the
  // QP on purpose: the QP bounds every row by the widest row, so counting the
  // isolated people in the top row would leave the connected families no room
  // to centre parents over children.
  appendIsolated(input, level, rval, nidInt, spouseMatrix, pos, assistedLevels(pedigree, level));

  // 8.8. A pregnancy by assisted reproduction goes under the woman carrying it.
  shiftUnderCarrier(pedigree, pedigree.parentOf, rval, nidInt, pos);

  // 9. Convert to LayoutResult (0-based level arrays, but keeping 1-based individual indices)
  return toLayoutResult(rval, nidInt, pos, spouseMatrix, maxlev);
}

/**
 * Rows for people joined to a child only by a line of assisted reproduction:
 * a surrogate (`carriedBy`) or a social parent with no partner or
 * parents of their own would otherwise land in the founder row, however far
 * down the child is. They go in the row above the child instead (1-based
 * levels, by 1-based index).
 */
function assistedLevels(pedigree: Pedigree, level: Int32Array): Map<number, number> {
  const idx = new Map(pedigree.individuals.map((ind, i) => [ind.id, i + 1]));
  const out = new Map<number, number>();
  for (const child of pedigree.individuals) {
    const c = idx.get(child.id)!;
    for (const id of [child.carriedBy, ...(child.socialParents ?? [])]) {
      const p = id === undefined ? undefined : idx.get(id);
      if (p === undefined || p === c) continue;
      const lev = Math.max(1, level[c]! - 1);
      out.set(p, Math.min(out.get(p) ?? lev, lev));
    }
  }
  return out;
}

/**
 * NSGC 2008 Fig. 3 places the pregnancy "below the woman who is carrying
 * the pregnancy". kinship2 centres a child under its two parents; this moves
 * an only child with no partner of its own under the person `carrierAbove`
 * names (in the row above), as far as its neighbours allow. Ordinary
 * children and PED input are untouched.
 */
function shiftUnderCarrier(
  pedigree: Pedigree,
  parentOf: Pedigree["parentOf"],
  rval: AlignState,
  nidInt: Int32Array[],
  pos: Float64Array[],
): void {
  if (!pedigree.individuals.some(i => i.carriedBy) && !pedigree.partnerships.some(p => p.donorConception)) return;
  const idx = new Map(pedigree.individuals.map((ind, i) => [ind.id, i + 1]));
  const partnered = new Set(pedigree.partnerships.flatMap(p => [p.individual1, p.individual2]));
  const maxlev = rval.n.length - 1;
  for (let lev = 2; lev <= maxlev; lev++) {
    const ni = rval.n[lev] ?? 0;
    const count = new Map<number, number>();
    for (let c = 1; c <= ni; c++) {
      const f = rval.fam[lev]![c]!;
      if (f > 0) count.set(f, (count.get(f) ?? 0) + 1);
    }
    for (let c = 1; c <= ni; c++) {
      const f = rval.fam[lev]![c]!;
      if (f === 0 || count.get(f) !== 1) continue;
      const child = pedigree.individuals[nidInt[lev]![c]! - 1];
      if (!child || partnered.has(child.id)) continue;
      const carrier = carrierAbove(pedigree, parentOf, child.id);
      const k = carrier === undefined ? undefined : idx.get(carrier);
      if (k === undefined) continue;
      let best: number | undefined;
      for (let j = 1; j <= (rval.n[lev - 1] ?? 0); j++) {
        if (nidInt[lev - 1]![j] !== k) continue;
        if (best === undefined || Math.abs(pos[lev - 1]![j]! - pos[lev]![c]!) < Math.abs(pos[lev - 1]![best]! - pos[lev]![c]!)) best = j;
      }
      if (best === undefined) continue;
      let shift = pos[lev - 1]![best]! - pos[lev]![c]!;
      if (shift < 0 && c > 1) shift = Math.max(shift, -(pos[lev]![c]! - pos[lev]![c - 1]! - 1));
      if (shift > 0 && c < ni) shift = Math.min(shift, pos[lev]![c + 1]! - pos[lev]![c]! - 1);
      if (Math.abs(shift) > 1e-6) pos[lev]![c] = pos[lev]![c]! + shift;
    }
  }
}

/**
 * Add every individual not yet placed to the end of their generation row,
 * one slot to the right of the current rightmost position. Extends all
 * per-row arrays in place. `levelOverride` moves someone to another row
 * (see `assistedLevels`).
 */
function appendIsolated(
  input: LayoutInput,
  level: Int32Array,
  rval: AlignState,
  nidInt: Int32Array[],
  spouseMatrix: number[][],
  pos: Float64Array[],
  levelOverride: Map<number, number> = new Map(),
): void {
  const maxlev = rval.n.length - 1;
  const placed = new Set<number>();
  for (let lev = 1; lev <= maxlev; lev++) {
    const ni = rval.n[lev] ?? 0;
    for (let c = 1; c <= ni; c++) placed.add(nidInt[lev]![c]!);
  }
  const grow = <T extends Int32Array | Float64Array>(arr: T, len: number): T => {
    if (arr.length >= len) return arr;
    const out = new (arr.constructor as new (n: number) => T)(len);
    out.set(arr);
    return out;
  };
  for (let i = 1; i <= input.n; i++) {
    if (placed.has(i)) continue;
    const lev = levelOverride.get(i) ?? level[i]!;
    if (!lev || lev > maxlev) continue;
    const ni = rval.n[lev] ?? 0;
    const col = ni + 1;
    rval.nid[lev] = grow(rval.nid[lev]!, col + 1);
    rval.fam[lev] = grow(rval.fam[lev]!, col + 1);
    rval.pos[lev] = grow(rval.pos[lev]!, col + 1);
    nidInt[lev]   = grow(nidInt[lev]!, col + 1);
    pos[lev]      = grow(pos[lev]!, col + 1);
    while (spouseMatrix[lev]!.length < col + 1) spouseMatrix[lev]!.push(0);
    rval.nid[lev]![col] = i;
    nidInt[lev]![col] = i;
    rval.fam[lev]![col] = 0;
    spouseMatrix[lev]![col] = 0;
    const x = ni > 0 ? pos[lev]![ni]! + 1 : 0;
    pos[lev]![col] = x;
    rval.pos[lev]![col] = x;
    rval.n[lev] = col;
    placed.add(i);
  }
}

/**
 * Post-QP centering pass.
 *
 * After the QP optimisation, each sibship's children are shifted toward
 * their parent couple midpoint as far as spacing constraints allow.
 *
 * The QP minimises a combined objective (spouse adjacency + centering) and
 * for cross-family couples the spouse-adjacency penalty dominates, leaving
 * children off-centre even though a simple shift would fix it.  This pass
 * corrects that by greedily shifting each sibship leftward or rightward,
 * clamped so no child is moved closer than 1 unit to any non-sibling neighbour.
 *
 * Levels are processed top→bottom so that a corrected parent position is
 * visible when we compute grandchild shifts.  Within each level, families
 * are processed left→right to ensure left-family shifts don't remove the
 * gap headroom that right families rely on.
 *
 * All arrays use 1-based indexing to match the internal AlignState convention.
 */
function postQPCenter(rval: AlignState, pos: Float64Array[]): Float64Array[] {
  const maxlev = rval.n.length - 1;

  for (let lev = 2; lev <= maxlev; lev++) {
    const ni = rval.n[lev] ?? 0;
    const famRow = rval.fam[lev]!;

    // Group child slots (1-based) by family index
    const families = new Map<number, number[]>();
    for (let c = 1; c <= ni; c++) {
      const f = famRow[c] ?? 0;
      if (f > 0) {
        if (!families.has(f)) families.set(f, []);
        families.get(f)!.push(c);
      }
    }

    // Sort families left→right by parent position
    const niParent = rval.n[lev - 1] ?? 0;
    const sorted = [...families.entries()].sort(
      ([fa], [fb]) => (pos[lev - 1]![fa] ?? 0) - (pos[lev - 1]![fb] ?? 0),
    );

    for (const [f, slots] of sorted) {
      // f is the 1-based slot index of the LEFT parent; f+1 is the right parent
      if (f < 1 || f + 1 > niParent) continue;

      const leftParentPos  = pos[lev - 1]![f]!;
      const rightParentPos = pos[lev - 1]![f + 1]!;
      const parentMid = (leftParentPos + rightParentPos) / 2;

      const childMid = slots.reduce((s, c) => s + pos[lev]![c]!, 0) / slots.length;
      let shift = parentMid - childMid;
      if (Math.abs(shift) < 1e-6) continue;

      // Clamp against every non-sibling slot beside a sibling, not just the two
      // ends: a married-in spouse can sit inside the sibship's span.
      const member = new Set(slots);
      for (const c of slots) {
        if (shift < 0 && c - 1 >= 1 && !member.has(c - 1)) {
          shift = Math.max(shift, -(pos[lev]![c]! - pos[lev]![c - 1]! - 1));
        } else if (shift > 0 && c + 1 <= ni && !member.has(c + 1)) {
          shift = Math.min(shift, pos[lev]![c + 1]! - pos[lev]![c]! - 1);
        }
      }

      if (Math.abs(shift) < 1e-6) continue;

      for (const c of slots) {
        pos[lev]![c] = pos[lev]![c]! + shift;
      }
    }
  }

  return pos;
}

/**
 * Convert from 1-based internal AlignState to the public LayoutResult.
 * Level arrays are converted from 1-based to 0-based (level 1 → index 0, etc.).
 */
function toLayoutResult(
  rval: AlignState,
  nidInt: Int32Array[],
  pos: Float64Array[],
  spouseMatrix: number[][],
  maxlev: number,
): LayoutResult {
  const n: number[] = [];
  const nidOut: number[][] = [];
  const posOut: number[][] = [];
  const famOut: number[][] = [];
  const spouseOut: number[][] = [];

  for (let lev = 1; lev <= maxlev; lev++) {
    const ni = rval.n[lev] ?? 0;
    n.push(ni);

    const nidRow: number[] = [];
    const posRow: number[] = [];
    const famRow: number[] = [];
    const spRow: number[] = [];

    for (let c = 1; c <= ni; c++) {
      nidRow.push(nidInt[lev]![c]!);
      posRow.push(pos[lev]![c]!);
      famRow.push(rval.fam[lev]![c]!);
      spRow.push(spouseMatrix[lev]![c]!);
    }
    nidOut.push(nidRow);
    posOut.push(posRow);
    famOut.push(famRow);
    spouseOut.push(spRow);
  }

  return { n, nid: nidOut, pos: posOut, fam: famOut, spouse: spouseOut };
}

/**
 * Convert the public Pedigree model to a 1-based LayoutInput.
 * Individuals get 1-based sequential indices in the order they appear in pedigree.individuals.
 */
export function pedigreeToLayoutInput(pedigree: Pedigree): LayoutInput {
  const { individuals, partnerships, parentOf } = pedigree;
  const n = individuals.length;

  const idToIdx = new Map<string, number>();
  for (let i = 0; i < n; i++) idToIdx.set(individuals[i]!.id, i + 1);

  const findex = new Int32Array(n + 1); // father index
  const mindex = new Int32Array(n + 1); // mother index
  const sex = new Uint8Array(n + 1);

  for (let i = 0; i < n; i++) {
    const ind = individuals[i]!;
    const idx = i + 1;
    sex[idx] = ind.sex === "male" ? SEX_MALE : ind.sex === "female" ? SEX_FEMALE : SEX_UNKNOWN;
  }

  // Fill in parent indices from partnerships.
  //
  // The algorithm works in terms of a "father" and a "mother" role per couple
  // (findex/mindex) and treats someone as the father-role member whenever they
  // appear in findex. A male partner always takes the father role. When neither
  // partner is male (both female, or sex unknown) the roles are arbitrary, but
  // they must be consistent: a person who is the father-role member of one
  // couple must not be the mother-role member of another, or alignped1 will
  // only see half their marriages. Couples with a male are assigned first so
  // the ambiguous ones can follow whatever role their members already hold.
  const role = new Map<number, 1 | 2>(); // 1 = father role, 2 = mother role
  const resolved: Array<{ p: Partnership; dad: number; mom: number }> = [];
  const ambiguous: Partnership[] = [];
  for (const p of partnerships) {
    const p1idx = idToIdx.get(p.individual1) ?? 0;
    const p2idx = idToIdx.get(p.individual2) ?? 0;
    if (p1idx === 0 || p2idx === 0) continue;
    const s1 = sex[p1idx]!, s2 = sex[p2idx]!;
    if (s1 === SEX_MALE && s2 !== SEX_MALE)      resolved.push({ p, dad: p1idx, mom: p2idx });
    else if (s2 === SEX_MALE && s1 !== SEX_MALE) resolved.push({ p, dad: p2idx, mom: p1idx });
    else ambiguous.push(p);
  }
  for (const r of resolved) { role.set(r.dad, 1); role.set(r.mom, 2); }
  for (const p of ambiguous) {
    const p1idx = idToIdx.get(p.individual1)!;
    const p2idx = idToIdx.get(p.individual2)!;
    const swap = role.get(p1idx) === 2 || role.get(p2idx) === 1;
    const dad = swap ? p2idx : p1idx;
    const mom = swap ? p1idx : p2idx;
    if (!role.has(dad)) role.set(dad, 1);
    if (!role.has(mom)) role.set(mom, 2);
    resolved.push({ p, dad, mom });
  }
  resolveRoleConflicts(resolved, sex);

  const childless: number[] = [];
  const seenCouple = new Set<number>();
  for (const { p, dad, mom } of resolved) {
    let anyChild = false;
    for (const childId of parentOf[p.id] ?? []) {
      const childIdx = idToIdx.get(childId) ?? 0;
      if (childIdx > 0) {
        findex[childIdx] = dad;
        mindex[childIdx] = mom;
        anyChild = true;
      }
    }
    if (!anyChild && dad !== mom) {
      const key = Math.min(dad, mom) * (n + 1) + Math.max(dad, mom);
      if (!seenCouple.has(key)) { seenCouple.add(key); childless.push(dad, mom); }
    }
  }
  // A childless partnership is only a couple to kinship2 if no child links the
  // same two people (a second partnership record between them, say).
  const withKids = new Set<number>();
  for (let i = 1; i <= n; i++) {
    const d = findex[i]!, m = mindex[i]!;
    if (d > 0 && m > 0) withKids.add(Math.min(d, m) * (n + 1) + Math.max(d, m));
  }
  const childlessCouples: number[] = [];
  for (let k = 0; k < childless.length; k += 2) {
    const d = childless[k]!, m = childless[k + 1]!;
    if (!withKids.has(Math.min(d, m) * (n + 1) + Math.max(d, m))) childlessCouples.push(d, m);
  }

  return { n, findex, mindex, sex, childlessCouples: Int32Array.from(childlessCouples) };
}

/**
 * Same-sex couples can leave someone in the father role of one couple
 * and the mother role of another: two women who each have a child by a man,
 * or a woman whose partner is a woman and whose child is by a sperm donor
 * (the chain donor - woman - woman - donor). alignped1 then sees only half
 * of that person's marriages, and a couple is drawn apart. Where that
 * happens, the roles of the people connected by partnerships are recoloured
 * so every couple has one of each (a two-colouring of the partnership
 * graph), choosing of the two colourings the one that keeps the most
 * partners in the role of their sex. Nothing changes when there is no
 * conflict, so pedigrees of opposite-sex couples lay out as kinship2 does.
 * A component with an odd cycle of partnerships has no such colouring and
 * is left as it was.
 */
function resolveRoleConflicts(resolved: Array<{ dad: number; mom: number }>, sex: Uint8Array): void {
  const roles = new Map<number, number>(); // bit 1 = father role, bit 2 = mother role
  for (const r of resolved) {
    if (r.dad === r.mom) continue;
    roles.set(r.dad, (roles.get(r.dad) ?? 0) | 1);
    roles.set(r.mom, (roles.get(r.mom) ?? 0) | 2);
  }
  const conflicted = [...roles].filter(([, v]) => v === 3).map(([k]) => k);
  if (conflicted.length === 0) return;

  const adj = new Map<number, number[]>();
  const link = (a: number, b: number) => { adj.set(a, [...(adj.get(a) ?? []), b]); };
  for (const r of resolved) if (r.dad !== r.mom) { link(r.dad, r.mom); link(r.mom, r.dad); }

  const done = new Set<number>();
  for (const start of conflicted) {
    if (done.has(start)) continue;
    // Two-colour the component, starting from the father role.
    const colour = new Map<number, 1 | 2>([[start, 1]]);
    const queue = [start];
    let bipartite = true;
    while (queue.length) {
      const x = queue.shift()!;
      for (const y of adj.get(x) ?? []) {
        const want = colour.get(x) === 1 ? 2 : 1;
        if (!colour.has(y)) { colour.set(y, want); queue.push(y); }
        else if (colour.get(y) !== want) bipartite = false;
      }
    }
    for (const x of colour.keys()) done.add(x);
    if (!bipartite) continue;
    // Of the colouring and its flip, keep the one with more people in the role of their sex.
    let agree = 0, disagree = 0;
    for (const [x, c] of colour) {
      const s = sex[x];
      if (s !== 1 && s !== 2) continue;
      if (s === c) agree++; else disagree++;
    }
    const flip = disagree > agree;
    for (const r of resolved) {
      if (!colour.has(r.dad) || r.dad === r.mom) continue;
      const dadIsFather = (colour.get(r.dad) === 1) !== flip;
      if (!dadIsFather) [r.dad, r.mom] = [r.mom, r.dad];
    }
  }
}

/**
 * Build the spouselist (1-based) from hints and parent pairs.
 * Returns a flat Int32Array with SPOUSELIST_COLS columns per row and the row count.
 *
 * Column layout: [SL_HUSBAND, SL_WIFE, SL_ANCHOR_SEX (1|2|0), SL_HINT]
 */
function buildSpouseList(
  input: LayoutInput,
  hints: Hints,
  _pedigree?: Pedigree,
): { spouselist: Int32Array; spouselistRows: number } {
  const n = input.n;
  const rows: [number, number, number, number][] = [];

  // Father-role/mother-role orientation of every parent couple, so hint rows
  // can be written [father, mother] regardless of sex and still deduplicate
  // against the parent-pair rows below.
  const fatherMother = new Set<number>();
  for (let i = 1; i <= n; i++) {
    const d = input.findex[i]!, m = input.mindex[i]!;
    if (d > 0 && m > 0) fatherMother.add(d * (n + 1) + m);
  }
  const cc = input.childlessCouples;
  if (cc) for (let k = 0; k + 1 < cc.length; k += 2) fatherMother.add(cc[k]! * (n + 1) + cc[k + 1]!);

  // Start with spouse hints: [left, right, anchor] → [father, mother, leftIsFather ? 1 : 2, anchor]
  // (R: tsex = sex of the left member; col3 = 1 if male, else 2.)
  if (hints.spouse !== null) {
    const hsp = hints.spouse;
    const hRows = hsp.length / SPOUSE_HINT_COLS;
    for (let r = 0; r < hRows; r++) {
      const left = hsp[r * SPOUSE_HINT_COLS]!;
      const right = hsp[r * SPOUSE_HINT_COLS + 1]!;
      const anchor = hsp[r * SPOUSE_HINT_COLS + 2]!;
      let leftIsFather: boolean;
      if (fatherMother.has(left * (n + 1) + right))      leftIsFather = true;
      else if (fatherMother.has(right * (n + 1) + left)) leftIsFather = false;
      else leftIsFather = (input.sex[left] ?? SEX_UNKNOWN) === SEX_MALE;
      if (leftIsFather) rows.push([left, right, 1, anchor]);
      else              rows.push([right, left, 2, anchor]);
    }
  }

  // Add parent pairs
  for (let i = 1; i <= n; i++) {
    const d = input.findex[i]!;
    const m = input.mindex[i]!;
    if (d > 0 && m > 0) {
      rows.push([d, m, 0, 0]);
    }
  }

  // Childless partnerships (not part of R kinship2, which has no way to say
  // two people are partners without a child). alignped1 places the partners
  // of whoever it is processing from this list, children or not.
  if (cc) for (let k = 0; k + 1 < cc.length; k += 2) rows.push([cc[k]!, cc[k + 1]!, 0, 0]);

  // Deduplicate by hash(husband * n + wife)
  const seen = new Set<number>();
  const unique: [number, number, number, number][] = [];
  for (const row of rows) {
    const hash = row[0] * n + row[1];
    if (!seen.has(hash)) {
      seen.add(hash);
      unique.push(row);
    }
  }

  const spouselist = new Int32Array(unique.length * SPOUSELIST_COLS);
  unique.forEach((row, i) => spouselist.set(row, i * SPOUSELIST_COLS));

  return { spouselist, spouselistRows: unique.length };
}

/**
 * Whether a layout draws every couple and hangs every child from its own
 * parents, as a renderer reads it: a spouse marker stands for the couple
 * `resolveCouple` gives, and a child's `fam` names the marker of its parents.
 */
function drawsEveryCouple(input: LayoutInput, layout: LayoutResult): boolean {
  const partners = buildPartnerSet(input);
  const key = (a: number, b: number) => Math.min(a, b) * (input.n + 1) + Math.max(a, b);
  const drawn = new Set<number>();
  const at = new Map<string, number>(); // "level-slot" of a marker → the couple it stands for
  for (let lev = 0; lev < layout.n.length; lev++) {
    for (let s = 0; s < layout.n[lev]! - 1; s++) {
      if (layout.spouse[lev]![s]! === 0) continue;
      const rc = resolveCouple(layout, partners, lev, s);
      const a = layout.nid[lev]![rc.leftSlot]!, b = layout.nid[lev]![rc.rightSlot]!;
      if (!isPartnerPair(partners, a, b)) return false;
      drawn.add(key(a, b));
      at.set(`${lev}-${s}`, key(a, b));
    }
  }
  const hung = new Set<number>();
  for (let lev = 1; lev < layout.n.length; lev++) {
    for (let s = 0; s < layout.n[lev]!; s++) {
      const f = layout.fam[lev]![s]!;
      if (f === 0) continue;
      const child = layout.nid[lev]![s]!;
      if (at.get(`${lev - 1}-${f - 1}`) !== key(input.findex[child]!, input.mindex[child]!)) return false;
      hung.add(child);
    }
  }
  for (let i = 1; i <= input.n; i++) {
    const d = input.findex[i]!, m = input.mindex[i]!;
    if (d > 0 && m > 0 && (!hung.has(i) || !drawn.has(key(d, m)))) return false;
  }
  const cc = input.childlessCouples;
  if (cc) for (let k = 0; k + 1 < cc.length; k += 2) if (!drawn.has(key(cc[k]!, cc[k + 1]!))) return false;
  return true;
}

/** The 1-based generation of each individual (index 0 unused). */
function generationLevels(input: LayoutInput): Int32Array {
  let depth: Int32Array;
  try {
    depth = kindepth(input, true);
  } catch {
    // Inbred pedigree that fails the couple-alignment pass.
    // Fall back to depth-only: parents may end up at different depths,
    // but the layout will not crash. Rare in practice.
    depth = kindepth(input, false);
  }
  const level = new Int32Array(input.n + 1);
  for (let i = 1; i <= input.n; i++) level[i] = depth[i]! + 1;
  return level;
}

/**
 * The partners a couple can be drawn beside: the values
 * `Partnership.drawnBeside` can take with any effect. With fewer than two
 * there is no choice to make, since the couple is drawn at the only place
 * it can be.
 */
export function drawnBesideChoices(pedigree: Pedigree, partnershipId: string): string[] {
  const p = pedigree.partnerships.find(q => q.id === partnershipId);
  if (!p || p.individual1 === p.individual2) return [];
  const laidOut = { ...pedigree, parentOf: placementParentOf(pedigree) };
  const input = pedigreeToLayoutInput(laidOut);
  const idx = new Map(pedigree.individuals.map((ind, i) => [ind.id, i + 1]));
  const a = idx.get(p.individual1), b = idx.get(p.individual2);
  if (!a || !b) return [];
  const canAnchor = anchorablePartners(input, generationLevels(input), { order: new Float64Array(input.n + 1), spouse: null });
  return [...(canAnchor(a, b) ? [p.individual1] : []), ...(canAnchor(b, a) ? [p.individual2] : [])];
}

/**
 * Whether a couple can be drawn at `person`'s place (`Partnership.drawnBeside`).
 *
 * alignped1 draws a couple anchored on someone only when it places that
 * person in their own right: as a child in their parents' sibship, or as
 * one of the founders the traversal starts from. Anyone else is only ever
 * drawn as somebody's partner, so a couple anchored on them is never drawn.
 * A couple across two generations is drawn by the partner in the lower
 * one, whatever the anchor says. Which founders the traversal starts from
 * does not depend on the spouse hints, only their order does.
 */
function anchorablePartners(
  input: LayoutInput,
  level: Int32Array,
  hints: Hints,
): (person: number, partner: number) => boolean {
  let starts: Set<number> | null = null;
  return (person, partner) => {
    if (level[person]! < level[partner]!) return false;
    if (input.findex[person]! > 0 || input.mindex[person]! > 0) return true;
    if (!starts) {
      const { spouselist, spouselistRows } = buildSpouseList(input, { order: hints.order, spouse: null });
      starts = new Set(findFounders(input, spouselist, spouselistRows, hints).founders);
    }
    return starts.has(person);
  };
}

/**
 * Determine which individuals are "founders" for the alignment traversal.
 *
 * Matches R align.pedigree's "Founders -align" block:
 * - noparents = couples where BOTH members have no parents
 * - dupmom = founding mothers with multiple marriages
 * - dupdad = founding fathers with multiple marriages
 * - foundmom = founding mothers in non-duplicated marriages
 * - founders = union of the above, ordered by horder
 */
function findFounders(
  input: LayoutInput,
  spouselist: Int32Array,
  spouselistRows: number,
  hints: Hints,
): { founders: number[] } {
  const { findex: dad, mindex: mom } = input;

  // noparents[r] = true iff both husband and wife in row r have no parents
  const noparentsRows: number[] = [];
  for (let r = 0; r < spouselistRows; r++) {
    const h = spouselist[r * SPOUSELIST_COLS + SL_HUSBAND]!;
    const w = spouselist[r * SPOUSELIST_COLS + SL_WIFE]!;
    if (dad[h] === 0 && dad[w] === 0) noparentsRows.push(r);
  }

  // Collect husbands and wives from noparents rows
  const npHusbands = noparentsRows.map(r => spouselist[r * SPOUSELIST_COLS + SL_HUSBAND]!);
  const npWives = noparentsRows.map(r => spouselist[r * SPOUSELIST_COLS + SL_WIFE]!);

  // dupmom: founding mothers appearing more than once
  const momCount = new Map<number, number>();
  for (const m of npWives) momCount.set(m, (momCount.get(m) ?? 0) + 1);
  const dupmom = [...new Set(npWives.filter(m => (momCount.get(m) ?? 0) > 1))];

  // dupdad: founding fathers appearing more than once
  const dadCount = new Map<number, number>();
  for (const d of npHusbands) dadCount.set(d, (dadCount.get(d) ?? 0) + 1);
  const dupdad = [...new Set(npHusbands.filter(d => (dadCount.get(d) ?? 0) > 1))];

  const dupSet = new Set([...dupmom, ...dupdad]);

  // foundmom: founding mothers in marriages not involving any dup
  const foundmom: number[] = [];
  for (let i = 0; i < noparentsRows.length; i++) {
    const h = npHusbands[i]!;
    const w = npWives[i]!;
    if (!dupSet.has(h) && !dupSet.has(w)) {
      foundmom.push(w);
    }
  }

  const foundersSet = [...new Set([...dupmom, ...dupdad, ...foundmom])];
  // Sort by horder
  foundersSet.sort((a, b) => (hints.order[a] ?? 0) - (hints.order[b] ?? 0));

  // Fallback: if no founders found via the spouselist (e.g. a single individual with no
  // partnerships at all), use every root individual (no parents) as a starting point.
  if (foundersSet.length === 0) {
    for (let i = 1; i <= input.n; i++) {
      if (dad[i] === 0 && mom[i] === 0) foundersSet.push(i);
    }
    foundersSet.sort((a, b) => (hints.order[a] ?? 0) - (hints.order[b] ?? 0));
  }

  return { founders: foundersSet };
}
