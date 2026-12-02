import type { AlignState } from "./types.js";
import { qpMatrix, solveQP } from "./quadprog.js";
import { solveRowQP, sparseSym } from "./rowqp.js";

/** kinship2's default `align`: [penalty exponent, spouse weight]. */
const DEFAULT_ALIGN_PARAMS: [number, number] = [1.5, 2];
/** The least the width exceeds the widest row by. kinship2's value. */
const WIDTH_MARGIN = 0.01;

/**
 * Port of R alignped4().
 *
 * The final optimisation pass: sets up a quadratic program to align children
 * under parents and keep spouses close.
 *
 * Solved by `solveRowQP`, falling back on quadprog if it gives up, and on
 * centring children under their parents if that fails too.
 *
 * widthSlack (#82): slots the drawing may be wider than its widest row. R has
 * no such thing (0): past `width` slots the widest row is packed solid, so
 * sibships under a narrower row of parents cannot centre.
 *
 * align parameter:
 *   true  → use DEFAULT_ALIGN_PARAMS
 *   [a,b] → penalty exponent and spouse weight
 */
export function alignped4(
  rval: AlignState,
  spouse: number[][], // 1-based Boolean matrix: spouse[lev][col] > 0 iff left of couple
  _level: Int32Array,
  width: number,
  align: boolean | [number, number],
  widthSlack = 0,
): Float64Array[] {
  const alignParams: [number, number] = align === true || align === false ? DEFAULT_ALIGN_PARAMS : align;

  const maxlev = rval.n.length - 1;
  const nTotal = Array.from(rval.n).slice(1).reduce((s, v) => s + v, 0);

  // Ensure width is at least max row width + WIDTH_MARGIN (plus any slack asked for)
  let maxN = 0;
  for (let i = 1; i <= maxlev; i++) maxN = Math.max(maxN, rval.n[i] ?? 0);
  width = Math.max(width, maxN + WIDTH_MARGIN + widthSlack);

  // Build myid: for each plotting position, its 1-based index in the flat parameter vector.
  // Each level gets its own Int32Array sized to that level's nid row — using a fixed size
  // based on level 1 would silently truncate writes for any level wider than level 1.
  const myid: Int32Array[] = Array.from({ length: maxlev + 1 }, (_, i) =>
    new Int32Array(i === 0 ? 1 : (rval.nid[i]?.length ?? 1))
  );
  let paramIdx = 0;
  for (let i = 1; i <= maxlev; i++) {
    const ni = rval.n[i] ?? 0;
    const row = rval.nid[i]!;
    for (let c = 1; c <= (row.length - 1); c++) {
      if (row[c]! > 0) {
        // Only fill for the first ni slots (which should all be > 0)
        if (c <= ni) {
          paramIdx++;
          myid[i]![c] = paramIdx;
        }
      }
    }
  }
  // nTotal == paramIdx

  // Penalty rows, sparse: each a list of [parameter, coefficient]. Row 0 is
  // a small leftward pull on the widest row's first slot, which makes the
  // problem positive definite.
  const penalties: [number, number][][] = [[]];

  // Spouse penalties: keep spouses close
  const sqrtB = Math.sqrt(alignParams[1]);
  for (let lev = 1; lev <= maxlev; lev++) {
    const ni = rval.n[lev] ?? 0;
    const spRow = spouse[lev]!;
    for (let c = 1; c <= ni; c++) {
      if ((spRow[c] ?? 0) > 0) penalties.push([[myid[lev]![c]!, sqrtB], [myid[lev]![c + 1]!, -sqrtB]]);
    }
  }

  // Child-parent penalties: keep children close to mid-parent
  for (let lev = 2; lev <= maxlev; lev++) {
    const famRow = rval.fam[lev]!;
    const ni = rval.n[lev] ?? 0;

    // Group children by family
    const families = new Set<number>();
    for (let c = 1; c <= ni; c++) {
      const f = famRow[c] ?? 0;
      if (f > 0) families.add(f);
    }

    for (const fam of families) {
      const who: number[] = [];
      for (let c = 1; c <= ni; c++) {
        if (famRow[c] === fam) who.push(c);
      }
      const k = who.length;
      const penalty = Math.sqrt(Math.pow(k, -alignParams[0]));
      for (const c of who) {
        // Left parent at fam col, right parent at fam col + 1
        penalties.push([[myid[lev]![c]!, -penalty], [myid[lev - 1]![fam]!, penalty / 2], [myid[lev - 1]![fam + 1]!, penalty / 2]]);
      }
    }
  }

  let maxRowLev = 1;
  for (let i = 2; i <= maxlev; i++) {
    if ((rval.n[i] ?? 0) >= (rval.n[maxRowLev] ?? 0)) maxRowLev = i;
  }
  penalties[0]!.push([myid[maxRowLev]![1]!, 1e-5]);

  // D = P^T P + epsilon * I, positive definite. 0-based for solveRowQP.
  const eps = 1e-8;
  const Drows: Map<number, number>[] = Array.from({ length: nTotal }, (_, i) => new Map([[i, 0]]));
  for (const row of penalties) {
    for (const [i, a] of row) {
      if (i === 0) continue; // no parameter (never expected: every slot up to n has one)
      const Di = Drows[i - 1]!;
      for (const [j, b] of row) if (j !== 0) Di.set(j - 1, (Di.get(j - 1) ?? 0) + a * b);
    }
  }
  for (let i = 0; i < nTotal; i++) Drows[i]!.set(i, Drows[i]!.get(i)! + eps);

  // The rows' parameters are consecutive (myid counts row by row): row lev
  // is 0-based positions rowStart[lev - 1] to rowStart[lev] - 1.
  const rowStart = new Int32Array(maxlev + 1);
  for (let lev = 1; lev <= maxlev; lev++) rowStart[lev] = rowStart[lev - 1]! + (rval.n[lev] ?? 0);

  const solution = solveRowQP(rowStart, width, sparseSym(Drows)) ?? solveWithQuadprog(nTotal, Drows, rowStart, width);
  if (!solution) return centerChildrenFallback(rval);

  const newpos = rval.pos.map(row => new Float64Array(row));
  for (let i = 1; i <= maxlev; i++) {
    const ni = rval.n[i] ?? 0;
    for (let c = 1; c <= ni; c++) {
      const pid = myid[i]![c]!;
      if (pid > 0) newpos[i]![c] = solution[pid - 1]!;
    }
  }
  return newpos;
}

/**
 * The same problem by R's quadprog (quadprog.ts), for when `solveRowQP`
 * gives up. 0-based solution, or null when it cannot be solved.
 */
function solveWithQuadprog(nTotal: number, Drows: Map<number, number>[], rowStart: Int32Array, width: number): Float64Array | null {
  // For each row: a spacing constraint per neighbouring pair, then the left
  // and right bounds. quadprog's constraints are A^T x >= b, 1-based.
  const maxlev = rowStart.length - 1;
  const coff = nTotal + maxlev;
  const ld = nTotal + 1;
  const D = qpMatrix(nTotal, nTotal);
  Drows.forEach((row, i) => { for (const [j, v] of row) D[(j + 1) * ld + i + 1] = v; });
  const Amat = qpMatrix(nTotal, coff);
  const bvec = new Float64Array(coff + 1);
  let k = 0;
  for (let lev = 1; lev <= maxlev; lev++) {
    const first = rowStart[lev - 1]! + 1, last = rowStart[lev]!;
    for (let c = first; c < last; c++) {
      k++;
      Amat[k * ld + c] = -1;
      Amat[k * ld + c + 1] = 1;
      bvec[k] = 1;
    }
    k++;
    Amat[k * ld + first] = 1;
    k++;
    Amat[k * ld + last] = -1;
    bvec[k] = 1 - width;
  }
  try {
    const fit = solveQP(nTotal, coff, D, new Float64Array(nTotal + 1), Amat, bvec);
    return fit.solution.subarray(1);
  } catch {
    return null;
  }
}

/**
 * Simple centering fallback, used when the quadratic program cannot be solved.
 *
 * For each generation, shifts each family's children so their midpoint aligns
 * with the midpoint of their parent couple. Processes families left-to-right
 * to avoid cascading shifts within a level.
 */
function centerChildrenFallback(rval: AlignState): Float64Array[] {
  const maxlev = rval.n.length - 1;
  const pos = rval.pos.map(row => new Float64Array(row));

  for (let lev = 2; lev <= maxlev; lev++) {
    const ni = rval.n[lev] ?? 0;
    const famRow = rval.fam[lev]!;

    // Collect family groups (fam value → 1-based child slots)
    const families = new Map<number, number[]>();
    for (let c = 1; c <= ni; c++) {
      const f = famRow[c] ?? 0;
      if (f > 0) {
        if (!families.has(f)) families.set(f, []);
        families.get(f)!.push(c);
      }
    }

    // Sort by left-parent position so we process left-to-right
    const sortedFamilies = [...families.entries()].sort(
      ([fa], [fb]) => (pos[lev - 1]![fa] ?? 0) - (pos[lev - 1]![fb] ?? 0),
    );

    for (const [f, slots] of sortedFamilies) {
      const niParent = rval.n[lev - 1] ?? 0;
      if (f < 1 || f + 1 > niParent) continue;

      const leftParentPos  = pos[lev - 1]![f]!;
      const rightParentPos = pos[lev - 1]![f + 1]!;
      const parentMid = (leftParentPos + rightParentPos) / 2;

      const childMid = slots.reduce((s, c) => s + pos[lev]![c]!, 0) / slots.length;
      const shift = parentMid - childMid;

      if (Math.abs(shift) > 1e-6) {
        for (const c of slots) {
          pos[lev]![c] = pos[lev]![c]! + shift;
        }
      }
    }
  }

  return pos;
}
