/**
 * The dashed arc between two copies of someone: its path, and keeping it
 * off other people: what an arc passes through (shared with the render
 * lint), and the choice of a route round it when the usual curve passes
 * through a symbol or the text under one.
 */
import type { TextBlock } from "./geometryTypes";
import { CURVE_STEPS, pathPoints } from "./couplePath";

/**
 * One dashed arc: the centres of the two copies it joins, half the symbol
 * size, and how it runs (`DuplicateArcData`: `bulge`, and `legDx` for a
 * routed arc).
 */
export interface DuplicateArcShape {
  a: { x: number; y: number };
  b: { x: number; y: number };
  half: number;
  bulge: number;
  legDx?: number;
}

/** Corner radius (px) of a dashed arc routed between two rows. */
const ARC_CORNER = 10;
/** How far (px) before the lower copy a routed arc starts to turn down into its top. */
const ARC_LANDING = 36;
/** Straight pieces to each curve when a route is costed. */
const ROUTE_ARC_STEPS = 24;
/** The same where a drawn arc is checked against text and symbols (the lints, the scene's drawing). */
export const FINE_ARC_STEPS = 48;

/**
 * SVG path for the dashed line joining two copies of one person, given the
 * symbol centres and half the symbol size.
 *
 * On one row it is an arc over the symbol tops whose highest point is `bulge`
 * px above them, as in R's plot.pedigree (arcconnect). Across rows R uses the
 * same arc, which rises into the upper row's sibship bar and falls through
 * labels; here it leaves the upper copy's side facing the lower copy and bends
 * down into the lower copy's top instead.
 *
 * That curve runs along the upper row, so with anyone between the copies it
 * passes through their symbols. `legDx` routes it round them: out of the
 * upper copy's side to `legDx` px from its centre (the gap beside it), down
 * between the two rows, along `bulge` px above the lower row's symbol tops,
 * where an arc on that row runs, and down into the lower copy's top.
 * `chooseArcRoute` decides when.
 */
export function duplicateArcD(arc: DuplicateArcShape): string {
  const { a: { x: x1, y: y1 }, b: { x: x2, y: y2 }, bulge, half, legDx } = arc;
  // Within a symbol's height counts as one row (a pin nudged off its row).
  if (Math.abs(y1 - y2) < 2 * half) {
    const ay = y1 - half, by = y2 - half;
    // A quadratic Bezier peaks halfway to its control point.
    const cy = 2 * (Math.min(ay, by) - bulge) - (ay + by) / 2;
    return `M ${x1} ${ay} Q ${(x1 + x2) / 2} ${cy} ${x2} ${by}`;
  }
  const [ux, uy, lx, ly] = y1 < y2 ? [x1, y1, x2, y2] : [x2, y2, x1, y1];
  if (legDx) {
    const side = Math.sign(legDx);
    const sx = ux + side * half, legX = ux + legDx, runY = ly - half - bulge, endY = ly - half;
    // Out of the side and round the first corner, down the leg.
    const r1 = Math.max(0, Math.min(ARC_CORNER, Math.abs(legX - sx), (runY - uy) / 2));
    const start = `M ${sx} ${uy} L ${legX - side * r1} ${uy} Q ${legX} ${uy} ${legX} ${uy + r1}`;
    const along = Math.sign(lx - legX), reach = Math.abs(lx - legX);
    const r2 = Math.min(ARC_CORNER, (runY - uy) / 2, reach / 2);
    // The lower copy is under the leg: straight down into its top.
    if (reach < 1) return `${start} L ${legX} ${endY}`;
    // Along the run, then slanting down into the top as an arc on one row does.
    const landing = Math.min(ARC_LANDING, reach - r2);
    const landingStart = lx - along * landing, landingControl = lx - along * landing / 4;
    return `${start} L ${legX} ${runY - r2} Q ${legX} ${runY} ${legX + along * r2} ${runY}`
      + ` L ${landingStart} ${runY} Q ${landingControl} ${runY} ${lx} ${endY}`;
  }
  const dir = lx >= ux ? 1 : -1;
  const sx = ux + dir * half;
  const cx = dir > 0 ? Math.max(lx, sx + half) : Math.min(lx, sx - half);
  return `M ${sx} ${uy} Q ${cx} ${uy} ${lx} ${ly - half}`;
}

/** Points along `duplicateArcD`'s line, for keeping text off it. */
export function duplicateArcPoints(arc: DuplicateArcShape, steps = CURVE_STEPS): [number, number][] {
  return pathPoints(duplicateArcD(arc), steps);
}

/**
 * The highest point any dashed arc between two copies reaches, or Infinity
 * when there is none. An arc on one row rises `bulge` above the symbols, so
 * in the top row it is the highest thing drawn.
 */
export function highestDuplicateArc(scene: {
  people: { id: string; position: { x: number; y: number } }[];
  duplicates: { source: string; target: string; data: { bulge: number; legDx?: number } }[];
}, half: number): number {
  const pos = new Map(scene.people.map(n => [n.id, n.position]));
  let top = Infinity;
  for (const e of scene.duplicates) {
    const a = pos.get(e.source), b = pos.get(e.target);
    if (!a || !b) continue;
    for (const [, y] of duplicateArcPoints({ a, b, half, ...e.data })) top = Math.min(top, y);
  }
  return top;
}

/** Someone the arc does not belong to: their symbol's centre and the text under it. */
export interface ArcObstacle { id: string; x: number; y: number; text: TextBlock | null }

/** A drawn line, as [x1, y1, x2, y2]. */
export type ArcLine = [number, number, number, number];

/** Does the segment from (x1, y1) to (x2, y2) pass inside the box? (Liang-Barsky clip.) */
function segmentInBox(x1: number, y1: number, x2: number, y2: number, left: number, top: number, right: number, bottom: number): boolean {
  const dx = x2 - x1, dy = y2 - y1;
  let t0 = 0, t1 = 1;
  const clip = (p: number, q: number) => {
    if (p === 0) return q > 0;
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
    return true;
  };
  return clip(-dx, x1 - left) && clip(dx, right - x1) && clip(-dy, y1 - top) && clip(dy, bottom - y1) && t1 - t0 > 1e-6;
}

/** Lowest a routed arc runs above the lower row's symbol tops (px), and the step between two heights. */
const ARC_RUN_MIN = 8, ARC_RUN_STEP = 7;
/** An arc passes through a symbol from this far (px) inside its box, so it may run along the outline. */
const SYMBOL_BOX_INSET = 1;

/**
 * Whose symbol and whose text a dashed arc (as points along it) passes
 * through. A symbol counts from `SYMBOL_BOX_INSET` inside its box, text from its box as the
 * export writes it (`textBlockUnder`), so an arc may run along either.
 * Text that hangs to within ARC_RUN_MIN of the symbol tops the arc ends at
 * is not counted: no arc could pass under it (compact rows with four lines
 * of text).
 */
export function arcCollisions(pts: [number, number][], others: ArcObstacle[], half: number): { symbols: string[]; labels: string[] } {
  const through = (l: number, t: number, r: number, b: number) =>
    pts.slice(1).some(([x, y], i) => segmentInBox(pts[i]![0], pts[i]![1], x, y, l, t, r, b));
  // Both kinds of arc end at a symbol top; across rows the lower end is the lower copy's.
  const tops = pts.length ? Math.max(pts[0]![1], pts[pts.length - 1]![1]) : Infinity;
  const symbols = new Set<string>(), labels = new Set<string>();
  const [left, top, right, bottom] = boxOf(pts, BOX_SLACK);
  const outside = (l: number, t: number, r: number, b: number) => r < left || l > right || b < top || t > bottom;
  for (const o of others) {
    // The symbol's box and its text's together: an arc away from both passes through neither.
    const tx = o.text;
    if (outside(Math.min(o.x - half, tx ? tx.x - tx.halfWidth : Infinity), Math.min(o.y - half, tx?.top ?? Infinity),
      Math.max(o.x + half, tx ? tx.x + tx.halfWidth : -Infinity), Math.max(o.y + half, tx?.bottom ?? -Infinity))) continue;
    if (through(o.x - half + SYMBOL_BOX_INSET, o.y - half + SYMBOL_BOX_INSET, o.x + half - SYMBOL_BOX_INSET, o.y + half - SYMBOL_BOX_INSET)) symbols.add(o.id);
    if (o.text && o.text.top < tops && o.text.bottom > tops - ARC_RUN_MIN) continue;
    if (o.text && through(o.text.x - o.text.halfWidth, o.text.top, o.text.x + o.text.halfWidth, o.text.bottom)) labels.add(o.id);
  }
  return { symbols: [...symbols], labels: [...labels] };
}

/** A route runs along a drawn line where it is within this (px) of it and within this sine of its direction. */
const ALONG_LINE_DISTANCE = 4, ALONG_LINE_MAX_SINE = 0.3;
/** The route is sampled about this often (px) for that. */
const ALONG_LINE_SAMPLE = 2;

/** Room (px) left round a bounding box for rounding, so that skipping what lies outside it never changes an answer. */
const BOX_SLACK = 1;

/** The bounding box of `pts`, grown by `by`, as [left, top, right, bottom]. */
function boxOf(pts: [number, number][], by: number): [number, number, number, number] {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const [x, y] of pts) { l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x); b = Math.max(b, y); }
  return [l - by, t - by, r + by, b + by];
}

const lineMeetsBox = ([x1, y1, x2, y2]: ArcLine, [l, t, r, b]: [number, number, number, number]) =>
  Math.max(x1, x2) >= l && Math.min(x1, x2) <= r && Math.max(y1, y2) >= t && Math.min(y1, y2) <= b;

/**
 * How many px of the line through `pts` run along a drawn line (`ALONG_LINE_DISTANCE`). Crossing one counts nothing.
 * Each piece of the line is tested only against the drawn lines that come
 * within that distance of its bounding box and run in about its direction,
 * which is all a sample on it could be along.
 */
function lengthAlongLines(pts: [number, number][], lines: ArcLine[]): number {
  const reach = ALONG_LINE_DISTANCE + BOX_SLACK;
  const routeBox = boxOf(pts, reach);
  const near = lines.filter(line => lineMeetsBox(line, routeBox));
  let on = 0;
  const parallel: ArcLine[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!;
    const len = Math.hypot(bx - ax, by - ay);
    if (len === 0) continue;
    const pieceBox = boxOf([[ax, ay], [bx, by]], reach);
    parallel.length = 0;
    for (const line of near) {
      const [x1, y1, x2, y2] = line;
      const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
      if (len2 === 0 || Math.abs((bx - ax) * dy - (by - ay) * dx) > ALONG_LINE_MAX_SINE * len * Math.sqrt(len2)) continue;
      if (lineMeetsBox(line, pieceBox)) parallel.push(line);
    }
    if (parallel.length === 0) continue;
    const n = Math.max(1, Math.ceil(len / ALONG_LINE_SAMPLE));
    for (let k = 0; k < n; k++) {
      const x = ax + ((bx - ax) * (k + 0.5)) / n, y = ay + ((by - ay) * (k + 0.5)) / n;
      const along = parallel.some(([x1, y1, x2, y2]) => {
        const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
        return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)) <= ALONG_LINE_DISTANCE;
      });
      if (along) on += len / n;
    }
  }
  return on;
}

/** A crossing is counted only this far (px) from both ends of the drawn line, so a line meeting the arc's end (a drop into the copy) is not one. */
const CROSSING_END_GAP = 1;

/**
 * How many times the line through `pts` crosses a drawn line. Each crossing
 * is counted once: on the piece of the route where it starts, not where it ends.
 */
function crossings(pts: [number, number][], lines: ArcLine[]): number {
  const near = lines.filter(line => lineMeetsBox(line, boxOf(pts, BOX_SLACK)));
  let n = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!;
    const rx = bx - ax, ry = by - ay;
    for (const [x1, y1, x2, y2] of near) {
      const sx = x2 - x1, sy = y2 - y1, len = Math.hypot(sx, sy);
      const denom = rx * sy - ry * sx;
      if (len === 0 || Math.abs(denom) < 1e-9) continue;
      const t = ((x1 - ax) * sy - (y1 - ay) * sx) / denom;
      const u = ((x1 - ax) * ry - (y1 - ay) * rx) / denom;
      const gap = CROSSING_END_GAP / len;
      if (t >= 0 && t < 1 && u > gap && u < 1 - gap) n++;
    }
  }
  return n;
}

/** What going round the far side of the upper copy costs, in px of running along a line. */
const FAR_SIDE_COST = 8;
/** What passing through a symbol, and through text, costs on the same scale: symbols count most, then text. */
const SYMBOL_HIT_COST = 1000, LABEL_HIT_COST = 100;
/**
 * What crossing a line costs on that scale. Crossings are weighed only
 * between routes that pass through the same people, so an arc never goes
 * through a symbol or text to save crossings, nor crosses lines to keep off
 * text.
 */
const CROSSING_COST = 30;
/** A route must beat the best so far by more than this to replace it. */
const COST_EPS = 1e-6;

/**
 * The route for the arc between copies at `a` and `b` when its usual line
 * passes through someone's symbol or text, or crosses a drawn line, and
 * another does better; undefined to keep the usual one. Symbols count most,
 * then text, then crossings and running along a line (a sibship bar is about
 * where a route runs).
 *
 * On one row the only choice is a flatter arc (a smaller `bulge`), which can
 * pass under text hanging from the row above. Across rows it is the `legDx`
 * and `bulge` of `duplicateArcD`: down the gap on one side of the upper copy
 * and along above the lower row. `taken` are the heights other routed arcs
 * ending on this row run at, so that two never run along each other.
 */
export function chooseArcRoute(
  { a, b, bulge, half }: Omit<DuplicateArcShape, "legDx">,
  { slotWidth, others, lines, taken = [] }: { slotWidth: number; others: ArcObstacle[]; lines: ArcLine[]; taken?: number[] },
): { legDx?: number; bulge: number } | undefined {
  const cost = (rise: number, legDx?: number) => {
    const pts = duplicateArcPoints({ a, b, half, bulge: rise, legDx }, ROUTE_ARC_STEPS);
    const hit = arcCollisions(pts, others, half);
    const crossed = crossings(pts, lines);
    const hits = SYMBOL_HIT_COST * hit.symbols.length + LABEL_HIT_COST * hit.labels.length;
    return { hits, crossed, along: lengthAlongLines(pts, lines) };
  };
  type Cost = ReturnType<typeof cost>;
  const beats = (c: Cost, than: Cost) => c.hits === than.hits
    ? c.along + CROSSING_COST * c.crossed < than.along + CROSSING_COST * than.crossed - COST_EPS
    : c.hits + c.along < than.hits + than.along - COST_EPS;
  const usual = cost(bulge);
  if (usual.hits === 0 && usual.crossed === 0) return undefined;
  const heights: number[] = [];
  for (let h = bulge; h >= Math.min(bulge, ARC_RUN_MIN); h -= ARC_RUN_STEP) heights.push(h);
  let best: { legDx?: number; bulge: number } | undefined, bestCost = usual;
  const consider = (h: number, legDx: number | undefined, extra = 0) => {
    const c = cost(h, legDx);
    c.along += extra;
    if (beats(c, bestCost)) { best = legDx === undefined ? { bulge: h } : { legDx, bulge: h }; bestCost = c; }
  };
  if (Math.abs(a.y - b.y) < 2 * half) {
    for (const h of heights.slice(1)) consider(h, undefined);
    return best;
  }
  const [upper, lower] = a.y < b.y ? [a, b] : [b, a];
  const facing = lower.x >= upper.x ? 1 : -1;
  const free = heights.filter(h => !taken.some(t => Math.abs(t - h) < 1));
  for (const legDx of [facing * slotWidth / 2, -facing * slotWidth / 2]) {
    for (const h of free.length ? free : heights) consider(h, legDx, Math.sign(legDx) === facing ? 0 : FAR_SIDE_COST);
  }
  return best;
}
