import { flatState, int32Block } from "./rows.js";
import type { FlatState } from "./rows.js";

/**
 * Port of R alignped3().
 *
 * Merges two side-by-side sub-trees into one.
 * The key special case: when the rightmost individual in x1 at some level is the
 * same individual as the leftmost in x2 at that level (consanguinity / shared
 * person appears under two parent pairs), the two slots are collapsed into one.
 *
 * All arrays are 1-based (index 0 unused), each stored flat (`FlatState`).
 */
export function alignped3(x1: FlatState, x2: FlatState, packed: boolean, space = 1): FlatState {
  const maxlev = x1.n.length - 1; // 1-based levels 1..maxlev
  const S1 = x1.stride, S2 = x2.stride;

  // Maximum columns we could possibly need (before collapse)
  let maxcol = 0;
  for (let i = 1; i <= maxlev; i++) maxcol = Math.max(maxcol, (x1.n[i] ?? 0) + (x2.n[i] ?? 0));

  // Allocate output arrays (1-based), rows of S columns
  const out = flatState(maxlev + 1, maxcol + 1);
  const { n, nid, pos, fam } = out;
  const S = out.stride;

  // Copy x1 into left side
  for (let i = 1; i <= maxlev; i++) {
    n[i] = (x1.n[i] ?? 0) + (x2.n[i] ?? 0);
    const x1n = x1.n[i] ?? 0;
    for (let c = 1; c <= x1n; c++) {
      nid[i * S + c] = x1.nid[i * S1 + c]!;
      pos[i * S + c] = x1.pos[i * S1 + c]!;
      fam[i * S + c] = x1.fam[i * S1 + c]!;
    }
  }

  // Make a mutable copy of x2.fam so we can adjust pointers
  const F = Math.max(1, x2.cols);
  const fam2 = int32Block((maxlev + 1) * F);
  for (let i = 0; i <= maxlev; i++) {
    for (let c = 0; c < x2.cols; c++) fam2[i * F + c] = x2.fam[i * S2 + c]!;
  }

  // ---- Slide (unpacked case) ----
  let slide = 0;
  if (!packed) {
    for (let i = 1; i <= maxlev; i++) {
      const n1 = x1.n[i] ?? 0;
      const n2 = x2.n[i] ?? 0;
      if (n1 > 0 && n2 > 0) {
        const x1_rightmost_nid = x1.nid[i * S1 + n1]!;
        const x2_leftmost_nid = x2.nid[i * S2 + 1]!;
        let temp: number;
        if (x1_rightmost_nid === Math.floor(x2_leftmost_nid)) {
          temp = pos[i * S + n1]! - x2.pos[i * S2 + 1]!;
        } else {
          temp = space + pos[i * S + n1]! - x2.pos[i * S2 + 1]!;
        }
        if (temp > slide) slide = temp;
      }
    }
  }

  // ---- Merge ----
  for (let i = 1; i <= maxlev; i++) {
    const n1 = x1.n[i] ?? 0;
    const n2 = x2.n[i] ?? 0;
    if (n2 === 0) continue;
    const r = i * S;

    let overlap = 0;
    if (n1 > 0 && Math.floor(x2.nid[i * S2 + 1]!) === nid[r + n1]) {
      // Two subjects overlap: rightmost of x1 equals leftmost of x2
      overlap = 1;
      fam[r + n1] = Math.max(fam[r + n1]!, fam2[i * F + 1]!);
      // Preserve the .5 encoding if either copy has it
      nid[r + n1] = Math.max(nid[r + n1]!, x2.nid[i * S2 + 1]!);

      if (!packed) {
        if (fam2[i * F + 1]! > 0) {
          if (fam[r + n1]! > 0) {
            pos[r + n1] = (x2.pos[i * S2 + 1]! + pos[r + n1]! + slide) / 2;
          } else {
            pos[r + n1] = x2.pos[i * S2 + 1]! + slide;
          }
        }
      }
      n[i] = n[i]! - 1;
    }

    // Packed slide: position of right tree starts right after x1's rightmost
    if (packed) {
      slide = n1 === 0 ? 0 : pos[r + n1]! + space - overlap;
    }

    // Copy remaining x2 entries (skipping the overlapping first entry if any)
    // zz in R: seq(from = overlap + 1, length = n2 - overlap)
    for (let k = overlap + 1; k <= n2; k++) {
      const destCol = n1 + (k - overlap);
      nid[r + destCol] = x2.nid[i * S2 + k]!;
      fam[r + destCol] = fam2[i * F + k]!;
      pos[r + destCol] = x2.pos[i * S2 + k]! + slide;
    }

    // Look ahead: adjust fam pointers for children of x2 in the next level
    if (i < maxlev) {
      const at = (i + 1) * F;
      for (let c = 1; c < x2.cols; c++) {
        const f = fam2[at + c]!;
        if (f !== 0) fam2[at + c] = f + n1 - overlap;
      }
    }
  }

  // Trim unused columns
  let finalMaxcol = 0;
  for (let i = 1; i <= maxlev; i++) finalMaxcol = Math.max(finalMaxcol, n[i] ?? 0);
  if (finalMaxcol < maxcol) out.cols = finalMaxcol + 1;

  return out;
}
