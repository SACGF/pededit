import { describe, it, expect } from "vitest";
import { qpMatrix, solveQP } from "../src/quadprog.js";

/** A 1-based column-major matrix from rows written out as in R. */
function matrix(rows: number[][]): Float64Array {
  const n = rows.length, cols = rows[0]!.length, m = qpMatrix(n, cols);
  for (let i = 1; i <= n; i++) for (let j = 1; j <= cols; j++) m[j * (n + 1) + i] = rows[i - 1]![j - 1]!;
  return m;
}
const vector = (xs: number[]) => Float64Array.from([0, ...xs]);

describe("solveQP", () => {
  it("solves the example in R quadprog's solve.QP documentation", () => {
    // Dmat = I, dvec = (0, 5, 0), Amat = matrix(c(-4,-3,0, 2,1,0, 0,-2,1), 3, 3), bvec = (-8, 2, 0).
    const fit = solveQP(3, 3,
      matrix([[1, 0, 0], [0, 1, 0], [0, 0, 1]]),
      vector([0, 5, 0]),
      matrix([[-4, 2, 0], [-3, 1, -2], [0, 0, 1]]),
      vector([-8, 2, 0]));
    expect(fit.message).toBe("");
    // R: 0.4761905 1.0476190 2.0952381
    expect(fit.solution[1]).toBeCloseTo(0.4761905, 6);
    expect(fit.solution[2]).toBeCloseTo(1.0476190, 6);
    expect(fit.solution[3]).toBeCloseTo(2.0952381, 6);
  });

  it("holds an equality constraint and leaves an inactive one alone", () => {
    // Minimise (x1 - 1)^2 + (x2 - 2)^2 with x1 + x2 = 1 (equality) and x1 >= -10.
    const fit = solveQP(2, 2, matrix([[2, 0], [0, 2]]), vector([2, 4]), matrix([[1, 1], [1, 0]]), vector([1, -10]), 1);
    expect(fit.message).toBe("");
    expect(fit.solution[1]).toBeCloseTo(0, 12);
    expect(fit.solution[2]).toBeCloseTo(1, 12);
  });

  it("says so when D is not positive definite", () => {
    const fit = solveQP(2, 1, matrix([[1, 0], [0, -1]]), vector([0, 0]), matrix([[1], [0]]), vector([0]));
    expect(fit.message).toMatch(/not positive definite/);
  });

  it("says so when the constraints cannot all hold", () => {
    // x >= 1 and -x >= 0 (x <= 0).
    const fit = solveQP(1, 2, matrix([[1]]), vector([0]), matrix([[1, -1]]), vector([1, 0]));
    expect(fit.message).toMatch(/inconsistent/);
  });

  it("refuses arrays of the wrong size", () => {
    expect(() => solveQP(2, 1, qpMatrix(3, 3), vector([0, 0]), qpMatrix(2, 1), vector([0]))).toThrow(/n x n/);
  });
});
