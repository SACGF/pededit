import type { AlignState } from "./types.js";

/**
 * Storage for alignped1, alignped2 and alignped3, which build a fresh state
 * (a row per level of nid, pos and fam) for every person and every merge. A
 * layout makes thousands of them, and the duplicate fixup lays a family out
 * many times. So each array of a state is one block of all its rows, row i
 * at [i * stride, i * stride + cols): a view per row cost more than the work
 * done with it. A typed array of more than a few dozen bytes gets its own
 * buffer outside the heap, which costs more still, so blocks are views into
 * a large zeroed arena, handed out in turn and never reused: a new arena is
 * made when one runs out, and the garbage collector frees an old one once
 * nothing of it is still held.
 */
export interface FlatState {
  /** People at each level (1-based levels, index 0 unused). */
  n: Int32Array;
  nid: Float64Array;
  pos: Float64Array;
  fam: Int32Array;
  /** Distance between rows in nid, pos and fam. */
  stride: number;
  /** Length of each row: columns 0 to cols - 1 (column 0 unused). At most stride. */
  cols: number;
}

const BLOCK = 1 << 16;

let f64 = new Float64Array(BLOCK);
let f64Used = 0;
let i32 = new Int32Array(BLOCK);
let i32Used = 0;

/** `size` zeroed numbers from the arena. */
export function float64Block(size: number): Float64Array {
  if (size > BLOCK / 4) return new Float64Array(size);
  if (f64Used + size > BLOCK) { f64 = new Float64Array(BLOCK); f64Used = 0; }
  f64Used += size;
  return f64.subarray(f64Used - size, f64Used);
}

/** `size` zeroed integers from the arena. */
export function int32Block(size: number): Int32Array {
  if (size > BLOCK / 4) return new Int32Array(size);
  if (i32Used + size > BLOCK) { i32 = new Int32Array(BLOCK); i32Used = 0; }
  i32Used += size;
  return i32.subarray(i32Used - size, i32Used);
}

/** A zeroed state of `levels` rows of `cols` columns. */
export function flatState(levels: number, cols: number): FlatState {
  const size = levels * cols;
  return { n: int32Block(levels), nid: float64Block(size), pos: float64Block(size), fam: int32Block(size), stride: cols, cols };
}

/** The state as one array per row, as alignped4 and the rest of the layout read it. */
export function rowsOf(state: FlatState): AlignState {
  const { stride, cols } = state;
  const levels = state.n.length;
  const nid = new Array<Float64Array>(levels), pos = new Array<Float64Array>(levels), fam = new Array<Int32Array>(levels);
  for (let i = 0; i < levels; i++) {
    nid[i] = state.nid.subarray(i * stride, i * stride + cols);
    pos[i] = state.pos.subarray(i * stride, i * stride + cols);
    fam[i] = state.fam.subarray(i * stride, i * stride + cols);
  }
  return { n: state.n, nid, pos, fam };
}

const maxLevels = new WeakMap<Int32Array, number>();

/**
 * The deepest level in a 1-based `level` array. alignped1 needs it for every
 * person it places, and the array does not change during a layout.
 */
export function maxLevel(level: Int32Array): number {
  let m = maxLevels.get(level);
  if (m === undefined) {
    m = -Infinity;
    for (let i = 1; i < level.length; i++) if (level[i]! > m) m = level[i]!;
    maxLevels.set(level, m);
  }
  return m;
}
