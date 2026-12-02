import { describe, it, expect } from "vitest";
import { solveRowQP, sparseSym } from "../src/rowqp.js";
import { qpMatrix, solveQP } from "../src/quadprog.js";

type Penalty = [number, number][];

/** D = P'P + 1e-8 I from penalty rows of [position, coefficient], as alignped4 builds it. */
function dOf(n: number, penalties: Penalty[]): Map<number, number>[] {
  const rows = Array.from({ length: n }, (_, i) => new Map([[i, 0]]));
  for (const p of penalties) for (const [i, a] of p) for (const [j, b] of p) rows[i]!.set(j, (rows[i]!.get(j) ?? 0) + a * b);
  for (let i = 0; i < n; i++) rows[i]!.set(i, rows[i]!.get(i)! + 1e-8);
  return rows;
}

/** The same problem through quadprog, 0-based. */
function byQuadprog(rowStart: Int32Array, width: number, D: Map<number, number>[]): Float64Array {
  const n = D.length, nrow = rowStart.length - 1, ld = n + 1, q = n + nrow;
  const Dm = qpMatrix(n, n);
  D.forEach((row, i) => { for (const [j, v] of row) Dm[(j + 1) * ld + i + 1] = v; });
  const A = qpMatrix(n, q), b = new Float64Array(q + 1);
  let k = 0;
  for (let r = 0; r < nrow; r++) {
    const first = rowStart[r]! + 1, last = rowStart[r + 1]!;
    for (let i = first; i < last; i++) { k++; A[k * ld + i] = -1; A[k * ld + i + 1] = 1; b[k] = 1; }
    k++; A[k * ld + first] = 1;
    k++; A[k * ld + last] = -1; b[k] = 1 - width;
  }
  return solveQP(n, q, Dm, new Float64Array(n + 1), A, b).solution.subarray(1);
}

function objective(D: Map<number, number>[], x: ArrayLike<number>): number {
  let f = 0;
  D.forEach((row, i) => { for (const [j, v] of row) f += x[i]! * v * x[j]!; });
  return f / 2;
}

/** The largest amount by which x breaks a constraint (0 if it keeps them all). */
function violation(rowStart: Int32Array, width: number, x: ArrayLike<number>): number {
  let v = 0;
  for (let r = 0; r + 1 < rowStart.length; r++) {
    const first = rowStart[r]!, last = rowStart[r + 1]! - 1;
    v = Math.max(v, -x[first]!, x[last]! - (width - 1));
    for (let i = first; i < last; i++) v = Math.max(v, 1 - (x[i + 1]! - x[i]!));
  }
  return v;
}

describe("solveRowQP", () => {
  it("centres an only child under its parents", () => {
    // Row 0: father, mother (a couple). Row 1: their child. The pull on the
    // widest row's first slot holds the drawing at the left edge.
    const rowStart = Int32Array.from([0, 2, 3]);
    const w = Math.SQRT1_2;
    const D = dOf(3, [[[0, 1e-5]], [[0, Math.SQRT2], [1, -Math.SQRT2]], [[2, -w], [0, w / 2], [1, w / 2]]]);
    const x = solveRowQP(rowStart, 10, sparseSym(D))!;
    expect(x[0]).toBeCloseTo(0, 6);
    expect(x[1]).toBeCloseTo(1, 6);
    expect(x[2]).toBeCloseTo(0.5, 6); // the 1e-8 on D's diagonal pulls it left by about 1e-8
  });

  it("gives up when a row cannot fit in the width", () => {
    const rowStart = Int32Array.from([0, 4]);
    expect(solveRowQP(rowStart, 3, sparseSym(dOf(4, [[[0, 1e-5]]])))).toBeNull();
  });

  it("is never worse than quadprog on random problems shaped like a layout's", () => {
    let seed = 7;
    const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const int = (k: number) => Math.floor(random() * k);
    let compared = 0;
    for (let c = 0; c < 400; c++) {
      const lengths = Array.from({ length: 1 + int(5) }, () => 1 + int(12));
      const rowStart = new Int32Array(lengths.length + 1);
      lengths.forEach((l, r) => { rowStart[r + 1] = rowStart[r]! + l; });
      const n = rowStart[lengths.length]!;
      const widest = Math.max(...lengths);
      const width = Math.max(10, widest + 0.01 + (random() < 0.5 ? 0 : int(3)));
      const penalties: Penalty[] = [[[rowStart[lengths.indexOf(widest)]!, 1e-5]]];
      for (let r = 0; r < lengths.length; r++) {
        for (let i = rowStart[r]!; i < rowStart[r + 1]! - 1; i++) if (random() < 0.3) penalties.push([[i, Math.SQRT2], [i + 1, -Math.SQRT2]]);
      }
      for (let r = 1; r < lengths.length; r++) {
        if (lengths[r - 1]! < 2) continue;
        for (let i = rowStart[r]!; i < rowStart[r + 1]!; i++) {
          if (random() < 0.2) continue;
          const left = rowStart[r - 1]! + int(lengths[r - 1]! - 1), w = Math.pow(1 + int(4), -0.75);
          penalties.push([[i, -w], [left, w / 2], [left + 1, w / 2]]);
        }
      }
      const D = dOf(n, penalties);
      const x = solveRowQP(rowStart, width, sparseSym(D));
      expect(x).not.toBeNull();
      expect(violation(rowStart, width, x!)).toBeLessThan(1e-9);
      // quadprog's answer can itself break a spacing constraint by up to
      // about 1e-4 on these, with no message; compare only where it does not.
      const ref = byQuadprog(rowStart, width, D);
      if (violation(rowStart, width, ref) > 1e-9) continue;
      compared++;
      const fRef = objective(D, ref);
      expect(objective(D, x!)).toBeLessThanOrEqual(fRef + 1e-9 * Math.max(1, fRef));
      for (let i = 0; i < n; i++) expect(Math.abs(x![i]! - ref[i]!)).toBeLessThan(1e-3);
    }
    expect(compared).toBeGreaterThan(250);
  });
});
