/**
 * Row arrays for alignped1 and alignped3, which build a fresh set of
 * per-level rows for every person and every merge. A layout makes thousands
 * of them, and the duplicate fixup lays a family out many times. A typed
 * array of more than a few dozen bytes gets its own buffer outside the heap,
 * which costs far more than the work done with it, so rows are views into a
 * large zeroed block, handed out in turn and never reused: a new block is
 * made when one runs out, and the garbage collector frees an old one once
 * no row of it is still held.
 */
const BLOCK = 1 << 16;

let f64 = new Float64Array(BLOCK);
let f64Used = 0;
let i32 = new Int32Array(BLOCK);
let i32Used = 0;

export function float64Rows(count: number, cols: number): Float64Array[] {
  const size = count * cols;
  let buf: Float64Array, at: number;
  if (size > BLOCK / 4) { buf = new Float64Array(size); at = 0; }
  else {
    if (f64Used + size > BLOCK) { f64 = new Float64Array(BLOCK); f64Used = 0; }
    buf = f64; at = f64Used; f64Used += size;
  }
  const out = new Array<Float64Array>(count);
  for (let i = 0; i < count; i++) out[i] = buf.subarray(at + i * cols, at + (i + 1) * cols);
  return out;
}

export function int32Rows(count: number, cols: number): Int32Array[] {
  const size = count * cols;
  let buf: Int32Array, at: number;
  if (size > BLOCK / 4) { buf = new Int32Array(size); at = 0; }
  else {
    if (i32Used + size > BLOCK) { i32 = new Int32Array(BLOCK); i32Used = 0; }
    buf = i32; at = i32Used; i32Used += size;
  }
  const out = new Array<Int32Array>(count);
  for (let i = 0; i < count; i++) out[i] = buf.subarray(at + i * cols, at + (i + 1) * cols);
  return out;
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
