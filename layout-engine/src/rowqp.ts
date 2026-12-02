// The layout's quadratic program, solved with its shape in mind.
//
// alignped4 minimises 1/2 x^T D x, D sparse and positive definite, over the
// positions x of every slot, rows laid end to end, subject to
//   x[i+1] - x[i] >= 1 for neighbours in a row,
//   x[first] >= 0 and x[last] <= width - 1 in each row.
//
// This is a primal active set method. The constraints held as equalities
// (the working set) join each row's slots into blocks that move as one, a
// block touching an active bound being fixed, so each step is an
// unconstrained problem with one unknown per free block, solved by a sparse
// LDL^T factorisation in minimum degree order. Pedigrees are close to trees,
// so the factor has little fill and a step costs about as much as the
// number of blocks. The dense Goldfarb-Idnani method of R's quadprog
// (quadprog.ts) updates an n by n factor at every step instead.
//
// Both methods find the one minimum of a strictly convex problem, but round
// differently, and D's regularisation (1e-8 on the diagonal) makes some
// directions nearly flat, so positions can differ from quadprog's in about
// the fifth decimal place. Where they differ this method's objective is
// the lower.

/** D as compressed sparse rows, 0-based, both triangles stored. */
export interface SparseSym {
  n: number;
  ptr: Int32Array;
  idx: Int32Array;
  val: Float64Array;
}

/**
 * Builds `SparseSym` from D's entries: `rows[i]` maps column to value for
 * row i, and must already be symmetric.
 */
export function sparseSym(rows: Map<number, number>[]): SparseSym {
  const n = rows.length;
  const ptr = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) ptr[i + 1] = ptr[i]! + rows[i]!.size;
  const idx = new Int32Array(ptr[n]!), val = new Float64Array(ptr[n]!);
  for (let i = 0; i < n; i++) {
    let k = ptr[i]!;
    for (const j of [...rows[i]!.keys()].sort((a, b) => a - b)) { idx[k] = j; val[k] = rows[i]!.get(j)!; k++; }
  }
  return { n, ptr, idx, val };
}

/** A multiplier is taken as negative below this fraction of the largest gradient entry. */
const MULTIPLIER_TOLERANCE = 1e-12;

/**
 * Minimises 1/2 x^T D x subject to the row constraints above. Row r is
 * positions rowStart[r] to rowStart[r + 1] - 1. Returns null if it gives up
 * (D not positive definite, a row longer than the width, or too many steps),
 * for the caller to fall back on quadprog.
 */
export function solveRowQP(rowStart: Int32Array, width: number, D: SparseSym): Float64Array | null {
  const n = D.n, nrow = rowStart.length - 1, right = width - 1;
  // The working set: gap[i] for x[i+1] - x[i] >= 1, low[r] and up[r] for the bounds.
  const gap = new Uint8Array(n), low = new Uint8Array(nrow), up = new Uint8Array(nrow);
  // Start feasible, every row packed to the left: every gap and left bound active.
  const x = new Float64Array(n);
  for (let r = 0; r < nrow; r++) {
    const a = rowStart[r]!, b = rowStart[r + 1]!;
    if (b - 1 - a > right) return null;
    for (let i = a; i < b; i++) { x[i] = i - a; if (i < b - 1) gap[i] = 1; }
    low[r] = 1;
  }

  const block = new Int32Array(n);   // free block of each position, -1 if fixed
  const offset = new Float64Array(n); // x[i] = y[block[i]] + offset[i], or offset[i] if fixed
  const target = new Float64Array(n), step = new Float64Array(n), grad = new Float64Array(n);
  const maxSteps = 20 * n + 100;
  let steps = 0;
  let dropOne = false, lastObjective = Infinity;

  const multiply = (v: Float64Array, out: Float64Array) => {
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = D.ptr[i]!; k < D.ptr[i + 1]!; k++) s += D.val[k]! * v[D.idx[k]!]!;
      out[i] = s;
    }
  };

  for (;;) {
    // Move to the minimum on the working set, adding each constraint met on the way.
    for (;;) {
      if (++steps > maxSteps) return null;
      let m = 0;
      for (let r = 0; r < nrow; r++) {
        const a = rowStart[r]!, b = rowStart[r + 1]!;
        for (let s = a; s < b;) {
          let e = s;
          while (e < b - 1 && gap[e]) e++;
          const fixedLeft = s === a && low[r], fixedRight = e === b - 1 && up[r];
          if (fixedLeft || fixedRight) {
            const x0 = fixedLeft ? 0 : right - (e - s);
            for (let i = s; i <= e; i++) { block[i] = -1; offset[i] = x0 + (i - s); }
          } else {
            for (let i = s; i <= e; i++) { block[i] = m; offset[i] = i - s; }
            m++;
          }
          s = e + 1;
        }
      }
      const y = solveBlocks(D, block, offset, m);
      if (!y) return null;
      for (let i = 0; i < n; i++) {
        const bi = block[i]!;
        target[i] = bi < 0 ? offset[i]! : y[bi]! + offset[i]!;
        step[i] = target[i]! - x[i]!;
      }
      // The first constraint outside the working set that the step meets.
      let t = 1, kind = 0, which = -1;
      for (let r = 0; r < nrow; r++) {
        const a = rowStart[r]!, b = rowStart[r + 1]!;
        if (a === b) continue;
        if (!low[r] && step[a]! < 0) {
          const ti = Math.max(0, x[a]!) / -step[a]!;
          if (ti < t) { t = ti; kind = 1; which = r; }
        }
        if (!up[r] && step[b - 1]! > 0) {
          const ti = Math.max(0, right - x[b - 1]!) / step[b - 1]!;
          if (ti < t) { t = ti; kind = 2; which = r; }
        }
        for (let i = a; i < b - 1; i++) {
          if (gap[i]) continue;
          const closing = step[i]! - step[i + 1]!;
          if (closing > 0) {
            const ti = Math.max(0, x[i + 1]! - x[i]! - 1) / closing;
            if (ti < t) { t = ti; kind = 3; which = i; }
          }
        }
      }
      if (t >= 1) { x.set(target); break; }
      for (let i = 0; i < n; i++) x[i] = x[i]! + t * step[i]!;
      if (kind === 1) low[which] = 1;
      else if (kind === 2) up[which] = 1;
      else gap[which] = 1;
    }

    // The multipliers of the working set, from the gradient D x. Within a
    // block they are running sums of the gradient, taken from an end with
    // no active bound.
    multiply(x, grad);
    let objective = 0, largest = 0;
    for (let i = 0; i < n; i++) { objective += x[i]! * grad[i]!; largest = Math.max(largest, Math.abs(grad[i]!)); }
    // Dropping several constraints at once can fail to make progress; from
    // then on drop one at a time, which always does.
    if (!(objective < lastObjective)) dropOne = true;
    lastObjective = objective;
    const tol = MULTIPLIER_TOLERANCE * largest;
    const drops: number[] = []; // kind * (n + 1) + which
    let worst = -tol, worstDrop = -1;
    const consider = (lambda: number, kind: number, which: number) => {
      if (lambda >= -tol) return;
      const d = kind * (n + 1) + which;
      drops.push(d);
      if (lambda < worst) { worst = lambda; worstDrop = d; }
    };
    for (let r = 0; r < nrow; r++) {
      const a = rowStart[r]!, b = rowStart[r + 1]!;
      for (let s = a; s < b;) {
        let e = s;
        while (e < b - 1 && gap[e]) e++;
        const fixedLeft = s === a && !!low[r], fixedRight = e === b - 1 && !!up[r];
        if (fixedLeft && fixedRight) {
          // The row spans the whole width, which alignped4's width prevents.
          // The multipliers are not unique; this choice keeps the gaps and the
          // left bound non-negative.
          let sum = 0, most = 0;
          for (let i = s; i < e; i++) { sum += grad[i]!; most = Math.max(most, sum); }
          consider(most - (sum + grad[e]!), 2, r);
        } else if (fixedLeft) {
          let sum = 0;
          for (let i = e; i > s; i--) { sum += grad[i]!; consider(sum, 3, i - 1); }
          consider(sum + grad[s]!, 1, r);
        } else {
          let sum = 0;
          for (let i = s; i < e; i++) { sum -= grad[i]!; consider(sum, 3, i); }
          if (fixedRight) consider(sum - grad[e]!, 2, r);
        }
        s = e + 1;
      }
    }
    if (worstDrop < 0) return x;
    for (const d of dropOne ? [worstDrop] : drops) {
      const kind = Math.floor(d / (n + 1)), which = d % (n + 1);
      if (kind === 1) low[which] = 0;
      else if (kind === 2) up[which] = 0;
      else gap[which] = 0;
    }
  }
}

/**
 * The free blocks' positions y minimising 1/2 x^T D x with x = E y + offset,
 * E putting each position in its block: H y = -E^T D offset, H = E^T D E.
 * H is factorised as L D L^T, eliminating a block of fewest neighbours each
 * time. Returns null if H is not positive definite.
 */
function solveBlocks(D: SparseSym, block: Int32Array, offset: Float64Array, m: number): Float64Array | null {
  const H: Map<number, number>[] = [];
  for (let b = 0; b < m; b++) H.push(new Map());
  const y = new Float64Array(m);
  for (let i = 0; i < D.n; i++) {
    const bi = block[i]!;
    if (bi < 0) continue;
    const row = H[bi]!;
    let s = 0;
    for (let k = D.ptr[i]!; k < D.ptr[i + 1]!; k++) {
      const j = D.idx[k]!, bj = block[j]!, v = D.val[k]!;
      s += v * offset[j]!;
      if (bj >= 0) row.set(bj, (row.get(bj) ?? 0) + v);
    }
    y[bi] = y[bi]! - s;
  }
  const order = new Int32Array(m), eliminated = new Uint8Array(m), pivot = new Float64Array(m);
  // Column v of L, below the diagonal: below[v] maps u to L[u][v] * pivot[v].
  const below: Map<number, number>[] = new Array(m);
  for (let t = 0; t < m; t++) {
    let v = -1, fewest = Infinity;
    for (let b = 0; b < m; b++) if (!eliminated[b] && H[b]!.size < fewest) { fewest = H[b]!.size; v = b; }
    order[t] = v;
    eliminated[v] = 1;
    const row = H[v]!;
    const d = row.get(v)!;
    if (!(d > 0)) return null;
    pivot[v] = d;
    row.delete(v);
    const entries = [...row.entries()];
    for (const [u, huv] of entries) {
      const ru = H[u]!;
      ru.delete(v);
      const f = huv / d;
      for (const [w, hvw] of entries) ru.set(w, (ru.get(w) ?? 0) - f * hvw);
    }
    below[v] = row;
  }
  for (let t = 0; t < m; t++) {
    const v = order[t]!, yv = y[v]!;
    if (yv !== 0) for (const [u, l] of below[v]!) y[u] = y[u]! - l / pivot[v]! * yv;
  }
  for (let v = 0; v < m; v++) y[v] = y[v]! / pivot[v]!;
  for (let t = m - 1; t >= 0; t--) {
    const v = order[t]!;
    let s = y[v]!;
    for (const [u, l] of below[v]!) s -= l / pivot[v]! * y[u]!;
    y[v] = s;
  }
  return y;
}
