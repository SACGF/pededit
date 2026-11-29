import type { CarrierFill, Pedigree, Tag, TagFill, TagFillMode } from "@pedigree-editor/layout-engine";

/**
 * Pattern fills for tag sectors, and the monochrome setting.
 *
 * A pattern is plain geometry (one stroked path of lines, or one filled path
 * of small dots) in the tag's colour over a white base, clipped to the region
 * it fills. No SVG <pattern> element is used: React, the string exporters,
 * the PNG rasteriser and svg2pdf (PDF export) all draw paths and clip paths
 * the same way, and a pattern tile would be one more thing each of them has
 * to support.
 *
 * The textures are fine (4px apart on a 40px symbol) so they read as a fill,
 * not as a mark: a single vertical line through a symbol is the
 * presymptomatic carrier, a centre dot the carrier (NSGC 2008), and a
 * "\" slash deceased, which is why the diagonal hatch runs the other way.
 *
 * `fillLayers` is the reusable entry point: fill a region (any SVG path,
 * normally a sector from `sectorPath`) with pattern P in colour C.
 * `RegionFill` in chart/symbols.tsx draws it for the canvas, the legend and
 * both exports; per-condition carrier fills use it too.
 */

export interface TagFillOption {
  value: TagFill;
  label: string;
}

/** Fills offered in the tags dialog, in menu order. */
export const TAG_FILL_OPTIONS: readonly TagFillOption[] = [
  { value: "solid", label: "Solid" },
  { value: "diagonal", label: "Hatched" },
  { value: "horizontal", label: "Horizontal lines" },
  { value: "vertical", label: "Vertical lines" },
  { value: "crosshatch", label: "Cross-hatched" },
  { value: "dots", label: "Dotted" },
  { value: "shade", label: "Light shade" },
];

const FILL_VALUES = new Set<string>(TAG_FILL_OPTIONS.map(o => o.value));

/** True for a fill name this version draws (a newer file may carry others). */
export function isTagFill(value: unknown): value is TagFill {
  return typeof value === "string" && FILL_VALUES.has(value);
}

/**
 * Carrier fills offered in the tags dialog: every fill but solid. A solid
 * section says affected to anyone who reads pedigrees, so a carrier is
 * never drawn solid, whatever the condition's own fill.
 */
export const CARRIER_FILL_OPTIONS = TAG_FILL_OPTIONS.filter(
  (o): o is TagFillOption & { value: CarrierFill } => o.value !== "solid",
);

/** True for a carrier fill this version draws. A solid one, which only a file made elsewhere can carry, is not. */
export function isCarrierFill(value: unknown): value is CarrierFill {
  return isTagFill(value) && value !== "solid";
}

/**
 * Patterns handed out in monochrome mode to quadrant tags whose own fill is
 * solid, in quadrant order, skipping any a tag already has. Vertical lines go
 * last because they are the closest to the presymptomatic line.
 */
export const MONOCHROME_PATTERN_ORDER: readonly TagFill[] = [
  "diagonal", "horizontal", "dots", "crosshatch", "shade", "vertical",
];

/** Colour of every tag in monochrome mode. */
export const MONOCHROME_COLOR = "#000000";

export const TAG_FILL_MODE_OPTIONS: { value: TagFillMode; label: string }[] = [
  { value: "color", label: "Colour" },
  { value: "monochrome", label: "Black and white patterns" },
];

export function tagFillMode(pedigree: Pick<Pedigree, "canvasSettings"> | undefined): TagFillMode {
  return pedigree?.canvasSettings?.tagFills === "monochrome" ? "monochrome" : "color";
}

/** How a tag is drawn: its colour and, for a quadrant tag, its fill. */
export interface TagPaint {
  color: string;
  fill: TagFill;
}

const paintCache = new WeakMap<Pedigree, Map<string, TagPaint>>();

function paintsOf(pedigree: Pedigree): Map<string, TagPaint> {
  const cached = paintCache.get(pedigree);
  if (cached) return cached;
  const tags = pedigree.tags ?? [];
  const map = new Map<string, TagPaint>();
  if (tagFillMode(pedigree) === "color") {
    for (const t of tags) map.set(t.id, { color: t.color, fill: t.style === "quadrant" ? (t.fill ?? "solid") : "solid" });
  } else {
    const quads = tags.filter(t => t.style === "quadrant");
    const own = (t: Tag): TagFill | undefined => (t.fill && t.fill !== "solid" ? t.fill : undefined);
    const taken = new Set<TagFill>();
    for (const q of quads) { const f = own(q); if (f) taken.add(f); }
    let next = 0;
    for (const t of tags) {
      let fill: TagFill = "solid";
      if (t.style === "quadrant") {
        const mine = own(t);
        if (mine) fill = mine;
        else {
          // First pattern nobody has; once all are used, cycle through them.
          const free = MONOCHROME_PATTERN_ORDER.find(p => !taken.has(p));
          fill = free ?? MONOCHROME_PATTERN_ORDER[next++ % MONOCHROME_PATTERN_ORDER.length]!;
          taken.add(fill);
        }
      }
      map.set(t.id, { color: MONOCHROME_COLOR, fill });
    }
  }
  paintCache.set(pedigree, map);
  return map;
}

/**
 * The colour and fill a tag is drawn with in this pedigree. Every renderer
 * (symbol sectors, dots, text, legend swatches) reads tags through this, so
 * the monochrome setting reaches them all. Cached per pedigree object.
 */
export function tagPaint(tag: Tag, pedigree: Pedigree): TagPaint {
  return paintsOf(pedigree).get(tag.id)
    ?? { color: tagFillMode(pedigree) === "monochrome" ? MONOCHROME_COLOR : tag.color, fill: tag.style === "quadrant" ? (tag.fill ?? "solid") : "solid" };
}

/**
 * How a condition's carriers are drawn: the condition's sector, in a
 * fill that differs from the affected one. A condition drawn solid (the usual
 * colour case) or shaded has hatched carriers in its colour. One already
 * drawn with a pattern (its own, or every condition in black and white) keeps
 * that pattern for its carriers, in a lighter tint of its colour (mid grey
 * for black), so in black and white each condition is still told by its
 * pattern and the carrier by the lighter lines. Both are defined in the key.
 * A condition's own `carrierFill` replaces this choice (`conditionCarrierPaint`).
 */
export const CARRIER_TINT = 0.45;

/** The carrier paint for a condition whose affected section is drawn with `affected`. */
export function carrierPaintFrom(affected: TagPaint): TagPaint {
  if (affected.fill === "solid" || affected.fill === "shade") return { color: affected.color, fill: "diagonal" };
  return { color: tint(affected.color, CARRIER_TINT), fill: affected.fill };
}

/**
 * The fill of a carrier with no condition recorded in NSGC 2022: half
 * the symbol dotted in black, the dots a reminder of the 2008 carrier dot.
 */
export const PLAIN_CARRIER_PAINT: TagPaint = { color: MONOCHROME_COLOR, fill: "dots" };

// ── Geometry ──────────────────────────────────────────────────────────────────

/** Square area a pattern covers: the symbol's bounding box. Patterns line up across its sectors. */
export interface FillBox {
  x: number;
  y: number;
  size: number;
}

/** Pattern lines or rows of dots across a symbol's width. */
const PATTERN_REPEATS = 10;
/** Least distance (px) between them: a 16px legend swatch gets this, so its quarter still shows three repeats. */
const MIN_PATTERN_SPACING = 2.5;
/** A symbol is this many pattern line widths across (a 1px line at 40px), and the least a line is (px). */
const PATTERN_LINE_WIDTHS_ACROSS = 40, MIN_PATTERN_LINE_WIDTH = 0.6;
/** The two sets of crosshatch diagonals are this many times the usual spacing apart. */
const CROSSHATCH_SPACING = 1.5;
/** How much of a colour `tint` keeps unless told. */
const DEFAULT_TINT = 0.25;
/** What `tint` gives for a colour it cannot read. */
const UNREADABLE_TINT = "#cccccc";

/** Distance between pattern lines or dots for a symbol of this size (4 at 40px, 2.5 at a 16px swatch). */
export function patternSpacing(size: number): number {
  return Math.max(MIN_PATTERN_SPACING, size / PATTERN_REPEATS);
}

export function patternLineWidth(size: number): number {
  return Math.max(MIN_PATTERN_LINE_WIDTH, size / PATTERN_LINE_WIDTHS_ACROSS);
}

/** Mix a #rgb / #rrggbb colour with white; `amount` is how much of the colour is kept. */
export function tint(color: string, amount = DEFAULT_TINT): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return UNREADABLE_TINT;
  let hex = m[1]!;
  if (hex.length === 3) hex = hex.split("").map(c => c + c).join("");
  const mix = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(c * amount + 255 * (1 - amount)).toString(16).padStart(2, "0");
  };
  return `#${mix(0)}${mix(2)}${mix(4)}`;
}

function n(v: number): string {
  return String(Math.round(v * 1000) / 1000);
}

/**
 * Path data for a line pattern covering the box (extending past it, so the
 * clip shapes it). "diagonal" runs "/", lower left to upper right.
 */
function patternLinesD(fill: TagFill, box: FillBox): string {
  const { x, y, size } = box;
  const s = patternSpacing(size);
  const segs: string[] = [];
  const horizontal = () => {
    for (let v = s / 2; v < size; v += s) segs.push(`M${n(x)} ${n(y + v)}H${n(x + size)}`);
  };
  const vertical = () => {
    for (let v = s / 2; v < size; v += s) segs.push(`M${n(x + v)} ${n(y)}V${n(y + size)}`);
  };
  // Diagonals at 45 degrees, `gap` apart measured square to the lines.
  const diagonals = (dir: 1 | -1, gap: number) => {
    const step = gap * Math.SQRT2;
    for (let d = -size + step / 2; d < size; d += step) {
      if (dir === 1) segs.push(`M${n(x + d)} ${n(y + size)}L${n(x + d + size)} ${n(y)}`);
      else segs.push(`M${n(x + d)} ${n(y)}L${n(x + d + size)} ${n(y + size)}`);
    }
  };
  if (fill === "horizontal") horizontal();
  else if (fill === "vertical") vertical();
  else if (fill === "diagonal") diagonals(1, s);
  else if (fill === "crosshatch") { diagonals(1, s * CROSSHATCH_SPACING); diagonals(-1, s * CROSSHATCH_SPACING); }
  return segs.join("");
}

/** Path data for the dot pattern: a staggered grid of small filled circles. */
function patternDotsD(box: FillBox): string {
  const { x, y, size } = box;
  const s = patternSpacing(size);
  const r = s / 4;
  const parts: string[] = [];
  let row = 0;
  for (let cy = s / 2; cy < size; cy += s, row++) {
    for (let cx = row % 2 ? s : s / 2; cx < size; cx += s) {
      const px = x + cx, py = y + cy;
      parts.push(`M${n(px - r)} ${n(py)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0`);
    }
  }
  return parts.join("");
}

/**
 * One drawn element of a fill. `clip` says whether it is clipped to the
 * region itself (pattern marks are; the region-shaped base is not, it has the
 * region's shape already).
 */
export interface FillLayer {
  d: string;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
  clip: boolean;
}

/**
 * The layers that fill `regionD` with `fill` in `color`, bottom first. Solid
 * and shade are one region-shaped path; patterns are a white region and then
 * the marks, which the caller clips to the region.
 */
export function fillLayers(fill: TagFill, color: string, regionD: string, box: FillBox): FillLayer[] {
  // Anything unknown (a newer file, a hand-built sector) draws solid.
  if (fill === "solid" || !FILL_VALUES.has(fill)) return [{ d: regionD, fill: color, clip: false }];
  if (fill === "shade") return [{ d: regionD, fill: tint(color), clip: false }];
  const base: FillLayer = { d: regionD, fill: "white", clip: false };
  if (fill === "dots") return [base, { d: patternDotsD(box), fill: color, clip: true }];
  return [base, { d: patternLinesD(fill, box), fill: "none", stroke: color, strokeWidth: patternLineWidth(box.size), clip: true }];
}

