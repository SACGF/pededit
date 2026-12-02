// The Goldfarb-Idnani dual active set method for a strictly convex quadratic
// program, as R's quadprog package solves it (`solve.QP`, Fortran by Berwin
// A. Turlach and Andreas Weingessel), which kinship2's align.pedigree calls.
//
// Ported from the JavaScript translation of that Fortran in the `quadprog`
// npm package (version 1.6.1, MIT licence, copyright (c) 2011 Alberto
// Santini, https://github.com/albertosantini/quadprog), keeping every
// arithmetic operation in the same order, so the solution is the same number
// for number. What differs is storage: matrices are one Float64Array each,
// column-major as in Fortran, where the package used arrays of row arrays.
// The inner loops all run down a column, so here they read memory in order.
//
// Indices stay 1-based as in the Fortran: element (i, j) of a matrix with
// leading dimension `ld` is at `j * ld + i`, and row 0 and column 0 are unused.

/** Smallest positive number for which 1 + 0.1 * x and 1 + 0.2 * x both differ from 1. */
const VSMALL = (() => {
  let epsilon = 1.0e-60;
  let a: number, b: number;
  do {
    epsilon += epsilon;
    a = 1 + 0.1 * epsilon;
    b = 1 + 0.2 * epsilon;
  } while (a <= 1 || b <= 1);
  return epsilon;
})();

/**
 * A zeroed matrix for `solveQP`: n rows, `cols` columns, column-major,
 * 1-based, leading dimension n + 1: element (i, j) is at `j * (n + 1) + i`.
 */
export function qpMatrix(n: number, cols: number): Float64Array {
  return new Float64Array((cols + 1) * (n + 1));
}

export interface QPResult {
  /** 1-based: solution[i] for variable i, solution[0] unused. */
  solution: Float64Array;
  /** "" when solved; otherwise why not (the solution is then not the optimum). */
  message: string;
}

/**
 * Minimise -d^T b + 1/2 b^T D b subject to A^T b >= b0, the first `meq`
 * constraints as equalities. D is n x n, symmetric and positive definite; A
 * is n x q; both from `qpMatrix`. dvec has length n + 1 and bvec q + 1, both
 * 1-based. D, dvec, A and bvec are overwritten, as the Fortran does.
 */
export function solveQP(n: number, q: number, dmat: Float64Array, dvec: Float64Array, amat: Float64Array, bvec: Float64Array, meq = 0): QPResult {
  const ld = n + 1;
  if (dmat.length !== ld * ld) throw new Error("solveQP: D is not n x n");
  if (amat.length !== (q + 1) * ld) throw new Error("solveQP: A is not n x q");
  if (dvec.length !== n + 1 || bvec.length !== q + 1) throw new Error("solveQP: dvec or bvec has the wrong length");
  if (meq > q || meq < 0) throw new Error("solveQP: meq is invalid");

  const r = Math.min(n, q);
  const sol = new Float64Array(n + 1);
  const lagr = new Float64Array(q + 1);
  const iact = new Int32Array(q + 1);
  const work = new Float64Array(2 * n + (r * (r + 5)) / 2 + 2 * q + 2);
  const ierr = qpgen2(dmat, dvec, ld, n, sol, lagr, amat, bvec, q, meq, iact, work);
  const message = ierr === 1 ? "constraints are inconsistent, no solution!"
    : ierr === 2 ? "matrix D in quadratic function is not positive definite!" : "";
  return { solution: sol, message };
}

/**
 * Cholesky factor of D in place (LINPACK dpofa); returns 0, or the order of
 * the leading minor that is not positive. R keeps D's skyline: column j of R
 * is zero above the first non-zero of column j of D. So each column starts
 * there and each dot product at the later of its two columns' starts, which
 * skips only terms that are exactly zero and gives the same numbers as the
 * dense loops, in a fraction of the time for the layout's sparse D.
 */
function dpofa(a: Float64Array, ld: number, n: number): number {
  const first = new Int32Array(n + 1);
  for (let j = 1; j <= n; j++) {
    const cj = j * ld;
    let f = 1;
    while (f < j && a[cj + f] === 0) f++;
    first[j] = f;
  }
  for (let j = 1; j <= n; j++) {
    let s = 0;
    const cj = j * ld;
    const fj = first[j]!;
    for (let k = fj; k < j; k++) {
      const ck = k * ld;
      let t = a[cj + k]!;
      for (let i = Math.max(fj, first[k]!); i < k; i++) t -= a[cj + i]! * a[ck + i]!;
      t /= a[ck + k]!;
      a[cj + k] = t;
      s += t * t;
    }
    s = a[cj + j]! - s;
    if (s <= 0) return j;
    a[cj + j] = Math.sqrt(s);
  }
  return 0;
}

/** Solve R^T R x = b in place, R from dpofa (LINPACK dposl). */
function dposl(a: Float64Array, ld: number, n: number, b: Float64Array): void {
  for (let k = 1; k <= n; k++) {
    const ck = k * ld;
    let t = 0;
    for (let i = 1; i < k; i++) t += a[ck + i]! * b[i]!;
    b[k] = (b[k]! - t) / a[ck + k]!;
  }
  for (let kb = 1; kb <= n; kb++) {
    const k = n + 1 - kb;
    const ck = k * ld;
    b[k] = b[k]! / a[ck + k]!;
    const t = -b[k]!;
    for (let i = 1; i < k; i++) b[i] = b[i]! + t * a[ck + i]!;
  }
}

/**
 * Replace R with its inverse in place (the inverse part of LINPACK dpori).
 * A step whose multiplier is zero adds nothing and is skipped, and column k
 * is added only from its first non-zero row: the same numbers as the dense
 * loops.
 */
function dpori(a: Float64Array, ld: number, n: number): void {
  for (let k = 1; k <= n; k++) {
    const ck = k * ld;
    a[ck + k] = 1 / a[ck + k]!;
    let t = -a[ck + k]!;
    let fk = k;
    for (let i = 1; i < k; i++) {
      a[ck + i] = a[ck + i]! * t;
      if (fk === k && a[ck + i] !== 0) fk = i;
    }
    if (n < k + 1) break;
    for (let j = k + 1; j <= n; j++) {
      const cj = j * ld;
      t = a[cj + k]!;
      if (t === 0) continue;
      a[cj + k] = 0;
      for (let i = fk; i <= k; i++) a[cj + i] = a[cj + i]! + t * a[ck + i]!;
    }
  }
}

/** The solver proper (quadprog's qpgen2), D not yet factorised. Returns ierr: 0, 1 (inconsistent) or 2 (D not positive definite). */
function qpgen2(dmat: Float64Array, dvec: Float64Array, ld: number, n: number, sol: Float64Array, lagr: Float64Array,
  amat: Float64Array, bvec: Float64Array, q: number, meq: number, iact: Int32Array, work: Float64Array): number {
  let l1 = 0, it1 = 0, nvl = 0, nact = 0, temp = 0, sum = 0, t1 = 0, tt = 0, gc = 0, gs = 0, nu = 0;
  let t1inf = true, t2min = true;
  const r = Math.min(n, q);
  let l = 2 * n + (r * (r + 5)) / 2 + 2 * q + 1;

  for (let i = 1; i <= n; i++) work[i] = dvec[i]!;
  for (let i = n + 1; i <= l; i++) work[i] = 0;
  for (let i = 1; i <= q; i++) { iact[i] = 0; lagr[i] = 0; }

  if (dpofa(dmat, ld, n) !== 0) return 2;
  dposl(dmat, ld, n, dvec);
  dpori(dmat, ld, n);

  // crval, the objective's value, is not returned, but is kept for the same arithmetic as the package.
  let crval = 0;
  for (let j = 1; j <= n; j++) {
    sol[j] = dvec[j]!;
    crval += work[j]! * sol[j]!;
    work[j] = 0;
    const cj = j * ld;
    for (let i = j + 1; i <= n; i++) dmat[cj + i] = 0;
  }
  crval = -crval / 2;

  const iwzv = n;
  const iwrv = iwzv + n;
  const iwuv = iwrv + r;
  const iwrm = iwuv + r + 1;
  const iwsv = iwrm + (r * (r + 1)) / 2;
  const iwnbv = iwsv + q;

  // The rows where each constraint's column of A is not zero: column i
  // holds rows anzRow[anzStart[i]] to anzRow[anzStart[i + 1] - 1], in
  // order. A layout's constraints each have one or two. Products with a
  // column are summed over these rows only, in the same order, so they give
  // the same numbers: adding a zero product leaves a sum as it was. Only
  // the signs of columns change later, never which rows are zero.
  const anzStart = new Int32Array(q + 2);
  let nnz = 0;
  for (let i = 1; i <= q; i++) {
    const ci = i * ld;
    for (let j = 1; j <= n; j++) if (amat[ci + j] !== 0) nnz++;
  }
  const anzRow = new Int32Array(nnz);
  nnz = 0;
  for (let i = 1; i <= q; i++) {
    anzStart[i] = nnz;
    const ci = i * ld;
    for (let j = 1; j <= n; j++) if (amat[ci + j] !== 0) anzRow[nnz++] = j;
  }
  anzStart[q + 1] = nnz;

  for (let i = 1; i <= q; i++) {
    const ci = i * ld;
    sum = 0;
    for (let k = anzStart[i]!; k < anzStart[i + 1]!; k++) { const j = anzRow[k]!; sum += amat[ci + j]! * amat[ci + j]!; }
    work[iwnbv + i] = Math.sqrt(sum);
  }

  // Fortran label 50: the constraint most violated, or done.
  const goto50 = (): boolean => {
    l = iwsv;
    for (let i = 1; i <= q; i++) {
      l += 1;
      const ci = i * ld, Am = amat, S = sol, Rw = anzRow, end = anzStart[i + 1]!;
      let acc = -bvec[i]!;
      for (let k = anzStart[i]!; k < end; k++) { const j = Rw[k]!; acc += Am[ci + j]! * S[j]!; }
      if (Math.abs(acc) < VSMALL) acc = 0;
      sum = acc;
      if (i > meq) {
        work[l] = sum;
      } else {
        work[l] = -Math.abs(sum);
        if (sum > 0) {
          for (let j = 1; j <= n; j++) amat[ci + j] = -amat[ci + j]!;
          bvec[i] = -bvec[i]!;
        }
      }
    }
    for (let i = 1; i <= nact; i++) work[iwsv + iact[i]!] = 0;
    nvl = 0;
    temp = 0;
    for (let i = 1; i <= q; i++) {
      if (work[iwsv + i]! < temp * work[iwnbv + i]!) {
        nvl = i;
        temp = work[iwsv + i]! / work[iwnbv + i]!;
      }
    }
    if (nvl === 0) {
      for (let i = 1; i <= nact; i++) lagr[iact[i]!] = work[iwuv + i]!;
      return true;
    }
    return false;
  };

  // Label 55: step towards constraint nvl. 0 to look for the next violated
  // constraint, 700 to drop constraint it1, 999 to stop.
  const goto55 = (): 0 | 700 | 999 => {
    const cn = nvl * ld;
    {
      // The two products below are most of the solver's time: locals, not the closure's variables.
      const N = n, LD = ld, Dm = dmat, Am = amat, W = work, Z = iwzv, Rw = anzRow;
      const k0 = anzStart[nvl]!, k1 = anzStart[nvl + 1]!;
      for (let i = 1; i <= N; i++) {
        const ci = i * LD;
        let acc = 0;
        for (let k = k0; k < k1; k++) { const j = Rw[k]!; acc += Dm[ci + j]! * Am[cn + j]!; }
        W[i] = acc;
      }
      for (let i = 1; i <= N; i++) W[Z + i] = 0;
      for (let j = nact + 1; j <= N; j++) {
        const cj = j * LD;
        const wj = W[j]!;
        // A zero adds nothing to any sum (they start at +0, so never hold -0).
        if (wj === 0) continue;
        for (let i = 1; i <= N; i++) W[Z + i] = W[Z + i]! + Dm[cj + i]! * wj;
      }
    }
    l1 = iwzv;

    t1inf = true;
    for (let i = nact; i >= 1; i--) {
      // Locals again: this solve with R is the next largest cost.
      const W = work, RV = iwrv, NACT = nact;
      let acc = W[i]!;
      let at = iwrm + (i * (i + 3)) / 2;
      l1 = at - i;
      for (let j = i + 1; j <= NACT; j++) {
        acc -= W[at]! * W[RV + j]!;
        at += j;
      }
      l = at;
      sum = acc;
      sum /= work[l1]!;
      work[iwrv + i] = sum;
      if (iact[i]! <= meq) continue;
      if (sum <= 0) continue;
      t1inf = false;
      it1 = i;
    }

    if (!t1inf) {
      t1 = work[iwuv + it1]! / work[iwrv + it1]!;
      for (let i = 1; i <= nact; i++) {
        if (iact[i]! <= meq) continue;
        if (work[iwrv + i]! <= 0) continue;
        temp = work[iwuv + i]! / work[iwrv + i]!;
        if (temp < t1) {
          t1 = temp;
          it1 = i;
        }
      }
    }

    {
      let acc = 0;
      for (let i = iwzv + 1; i <= iwzv + n; i++) acc += work[i]! * work[i]!;
      sum = acc;
    }
    if (Math.abs(sum) <= VSMALL) {
      if (t1inf) return 999; // inconsistent: ierr = 1, set by the caller
      for (let i = 1; i <= nact; i++) work[iwuv + i] = work[iwuv + i]! - t1 * work[iwrv + i]!;
      work[iwuv + nact + 1] = work[iwuv + nact + 1]! + t1;
      return 700;
    }
    {
      let acc = 0;
      for (let k = anzStart[nvl]!; k < anzStart[nvl + 1]!; k++) { const i = anzRow[k]!; acc += work[iwzv + i]! * amat[cn + i]!; }
      sum = acc;
    }
    tt = -work[iwsv + nvl]! / sum;
    t2min = true;
    if (!t1inf && t1 < tt) {
      tt = t1;
      t2min = false;
    }

    for (let i = 1; i <= n; i++) {
      sol[i] = sol[i]! + tt * work[iwzv + i]!;
      if (Math.abs(sol[i]!) < VSMALL) sol[i] = 0;
    }

    crval += tt * sum * (tt / 2 + work[iwuv + nact + 1]!);
    for (let i = 1; i <= nact; i++) work[iwuv + i] = work[iwuv + i]! - tt * work[iwrv + i]!;
    work[iwuv + nact + 1] = work[iwuv + nact + 1]! + tt;

    if (t2min) {
      nact += 1;
      iact[nact] = nvl;
      l = iwrm + ((nact - 1) * nact) / 2 + 1;
      for (let i = 1; i <= nact - 1; i++) {
        work[l] = work[i]!;
        l += 1;
      }
      if (nact === n) {
        work[l] = work[n]!;
      } else {
        for (let i = n; i >= nact + 1; i--) {
          if (work[i] === 0) continue;
          gc = Math.max(Math.abs(work[i - 1]!), Math.abs(work[i]!));
          gs = Math.min(Math.abs(work[i - 1]!), Math.abs(work[i]!));
          if (work[i - 1]! >= 0) temp = Math.abs(gc * Math.sqrt(1 + gs * gs / (gc * gc)));
          else temp = -Math.abs(gc * Math.sqrt(1 + gs * gs / (gc * gc)));
          gc = work[i - 1]! / temp;
          gs = work[i]! / temp;
          if (gc === 1) continue;
          const ca = (i - 1) * ld, cb = i * ld;
          if (gc === 0) {
            work[i - 1] = gs * temp;
            for (let j = 1; j <= n; j++) {
              temp = dmat[ca + j]!;
              dmat[ca + j] = dmat[cb + j]!;
              dmat[cb + j] = temp;
            }
          } else {
            work[i - 1] = temp;
            nu = gs / (1 + gc);
            const c = gc, g = gs, v = nu, N = n, Dm = dmat;
            for (let j = 1; j <= N; j++) {
              const t = c * Dm[ca + j]! + g * Dm[cb + j]!;
              Dm[cb + j] = v * (Dm[ca + j]! + t) - Dm[cb + j]!;
              Dm[ca + j] = t;
            }
          }
        }
        work[l] = work[nact]!;
      }
    } else {
      sum = -bvec[nvl]!;
      for (let k = anzStart[nvl]!; k < anzStart[nvl + 1]!; k++) { const j = anzRow[k]!; sum += sol[j]! * amat[cn + j]!; }
      if (nvl > meq) {
        work[iwsv + nvl] = sum;
      } else {
        work[iwsv + nvl] = -Math.abs(sum);
        if (sum > 0) {
          for (let j = 1; j <= n; j++) amat[cn + j] = -amat[cn + j]!;
          bvec[nvl] = -bvec[nvl]!;
        }
      }
      return 700;
    }
    return 0;
  };

  // Labels 797 and 798: drop constraint it1 from the active set, restoring the factorisation.
  const goto797 = (): 0 | 798 => {
    l = iwrm + (it1 * (it1 + 1)) / 2 + 1;
    l1 = l + it1;
    if (work[l1] === 0) return 798;
    gc = Math.max(Math.abs(work[l1 - 1]!), Math.abs(work[l1]!));
    gs = Math.min(Math.abs(work[l1 - 1]!), Math.abs(work[l1]!));
    if (work[l1 - 1]! >= 0) temp = Math.abs(gc * Math.sqrt(1 + gs * gs / (gc * gc)));
    else temp = -Math.abs(gc * Math.sqrt(1 + gs * gs / (gc * gc)));
    gc = work[l1 - 1]! / temp;
    gs = work[l1]! / temp;
    if (gc === 1) return 798;
    const ca = it1 * ld, cb = (it1 + 1) * ld;
    if (gc === 0) {
      for (let i = it1 + 1; i <= nact; i++) {
        temp = work[l1 - 1]!;
        work[l1 - 1] = work[l1]!;
        work[l1] = temp;
        l1 += i;
      }
      for (let i = 1; i <= n; i++) {
        temp = dmat[ca + i]!;
        dmat[ca + i] = dmat[cb + i]!;
        dmat[cb + i] = temp;
      }
    } else {
      nu = gs / (1 + gc);
      for (let i = it1 + 1; i <= nact; i++) {
        temp = gc * work[l1 - 1]! + gs * work[l1]!;
        work[l1] = nu * (work[l1 - 1]! + temp) - work[l1]!;
        work[l1 - 1] = temp;
        l1 += i;
      }
      const c = gc, g = gs, v = nu, N = n, Dm = dmat;
      for (let i = 1; i <= N; i++) {
        const t = c * Dm[ca + i]! + g * Dm[cb + i]!;
        Dm[cb + i] = v * (Dm[ca + i]! + t) - Dm[cb + i]!;
        Dm[ca + i] = t;
      }
    }
    return 0;
  };

  /** True to go round 797 again. */
  const goto798 = (): boolean => {
    l1 = l - it1;
    for (let i = 1; i <= it1; i++) {
      work[l1] = work[l]!;
      l += 1;
      l1 += 1;
    }
    work[iwuv + it1] = work[iwuv + it1 + 1]!;
    iact[it1] = iact[it1 + 1]!;
    it1 += 1;
    return it1 < nact;
  };

  const goto799 = (): void => {
    work[iwuv + nact] = work[iwuv + nact + 1]!;
    work[iwuv + nact + 1] = 0;
    iact[nact] = 0;
    nact -= 1;
  };

  for (;;) {
    if (goto50()) return 0;
    for (;;) {
      const go = goto55();
      if (go === 0) break;
      if (go === 999) return 1;
      if (it1 === nact) {
        goto799();
      } else {
        do { goto797(); } while (goto798());
        goto799();
      }
    }
  }
}
