import type { Partnership, Pedigree } from "@pedigree-editor/layout-engine";
import type { TextBlock } from "./geometryTypes";
import { CONSANGUINEOUS_GAP, DECEASED_OVERHANG, NODE_SIZE, ROW_HEIGHT } from "./constants";
import { DESCENDER_DROP, LABEL_FONT_SIZE, textWidth, wrapLabel } from "./labels";
import { FAMILY_HISTORY_DESCENT_SHIFT } from "./familyHistory";
import { kinshipLabel, kinshipOf } from "./relatedness";
import { nameCoupleRelationship } from "./relationship";
import { wholePedigree } from "./collapse";

/**
 * The degree of relationship written above a consanguineous couple's double
 * line (NSGC 2008 Fig. 2.2b: "if the degree of relationship is not
 * obvious from the pedigree, it should be stated above the relationship
 * line"). Framework-free: the canvas edges, `svgExporter`, the export lint
 * and the chart title placement share it.
 *
 * What is written: the partnership's own `consanguinityLabel` when set (the
 * only way to say anything for a couple marked consanguineous by hand, whose
 * common ancestors are not drawn); otherwise, when the pedigree's
 * `canvasSettings.relationshipLabels` is on, the relationship's name from
 * `nameCoupleRelationship` ("first cousins"), if it can be named for certain.
 * When the pedigree draws coefficients (`canvasSettings.showCoefficients`,
 * #86) the kinship of a related couple follows, "first cousins (φ = 1/16)",
 * or stands alone when there is no other text.
 * Nothing is written on a single line.
 */

export const CONSANGUINITY_LABEL_FONT_SIZE = 9;
export const CONSANGUINITY_LABEL_LINE_HEIGHT = 11;
/** Cap height (px) of the label font, for the top of the text. */
export const CONSANGUINITY_LABEL_CAP = 7;
const CAP = CONSANGUINITY_LABEL_CAP;
const SCALE = CONSANGUINITY_LABEL_FONT_SIZE / LABEL_FONT_SIZE;
/** Gap (px) from the label's bottom baseline down to the symbol tops (and a deceased slash). */
const GAP_ABOVE_SYMBOLS = 3;
/** Gap (px) from the label's bottom baseline down to the upper of the two lines. */
const GAP_ABOVE_LINE = 5;
/** How far (px) the label keeps from a line of descent coming down into the middle of a symbol top. */
const DESCENT_CLEARANCE = 4;
/** How far (px) the label keeps from the centre of a "?" for family history not known. */
const QUESTION_MARK_CLEARANCE = 8;
/** Margin (px) round the label's text in the box that must be clear, and in its white backing. */
const BOX_PAD = 1;

/** Estimated width (px) of one line of the label. */
export function consanguinityLabelWidth(text: string): number {
  return textWidth(text) * SCALE;
}

/**
 * The words above this couple's double line: their own text, or the named
 * relationship when the pedigree names them. Undefined for none. This is the
 * part a de-identified export can leave out.
 */
export function consanguinityWording(pedigree: Pedigree, partnership: Partnership): string | undefined {
  const own = partnership.consanguinityLabel?.trim();
  if (own) return own;
  return (pedigree.canvasSettings?.relationshipLabels && namedCoupleRelationship(pedigree, partnership)) || undefined;
}

/** The text to write above this couple's double line, or undefined for none: the words, then the kinship when coefficients are drawn. */
export function consanguinityLabelText(pedigree: Pedigree, partnership: Partnership): string | undefined {
  const words = consanguinityWording(pedigree, partnership);
  const phi = kinshipLabel(pedigree, partnership.individual1, partnership.individual2);
  if (!phi) return words;
  if (!words) return phi;
  // A named relationship that ends with the kinship ("siblings (3/8)") gives the number once.
  const named = !partnership.consanguinityLabel?.trim();
  return `${named ? words.replace(/ \([^()\s]+\)$/, "") : words} (${phi})`;
}

/**
 * The relationship's name, for the panel's suggestion and the setting. It is
 * named on the whole family, as the double line and the kinship are, so a
 * figure that leaves out the common ancestors still names it.
 */
export function namedCoupleRelationship(pedigree: Pedigree, partnership: Partnership): string | null {
  const { individual1: a, individual2: b } = partnership;
  const whole = wholePedigree(pedigree);
  return nameCoupleRelationship(whole, a, b, kinshipOf(whole).kinship(a, b));
}

/** What sits on a partner's symbol top: a line of descent from their parents, a "?". */
export interface SymbolTop { hasParents: boolean; familyHistoryUnknown: boolean }

/**
 * The span (px) the label, over partners at x `lx` and `rx`, must stay
 * inside. It keeps clear of what lands on each symbol top: the line of
 * descent in the middle of the top, and the "?" for family history not known
 * centred or, with a line of descent, left of it. A bare top can be
 * written over.
 */
export function consanguinityLabelLimits(lx: number, rx: number, left: SymbolTop, right: SymbolTop): [number, number] {
  // With a line of descent the "?" is left of it: clear of the label on the
  // left partner, the nearer of the two to the label on the right partner.
  const leftLimit = left.hasParents ? lx + DESCENT_CLEARANCE : left.familyHistoryUnknown ? lx + QUESTION_MARK_CLEARANCE : lx - NODE_SIZE / 2;
  const rightLimit = right.hasParents
    ? rx - (right.familyHistoryUnknown ? FAMILY_HISTORY_DESCENT_SHIFT + QUESTION_MARK_CLEARANCE : DESCENT_CLEARANCE)
    : right.familyHistoryUnknown ? rx - QUESTION_MARK_CLEARANCE : rx + NODE_SIZE / 2;
  return [leftLimit, rightLimit];
}

/**
 * How wide (px) the label, centred between partners at x `lx` and `rx`, may
 * be: the widest that fits inside `consanguinityLabelLimits` while centred.
 */
export function consanguinityLabelRoom(lx: number, rx: number, left: SymbolTop, right: SymbolTop): number {
  const mid = (lx + rx) / 2;
  const [leftLimit, rightLimit] = consanguinityLabelLimits(lx, rx, left, right);
  return Math.max(2 * Math.min(mid - leftLimit, rightLimit - mid), NODE_SIZE);
}

/**
 * The label's lines for `maxWidth` px of room (`consanguinityLabelRoom`).
 * One line when rows are compact: the sibship bar above is then too close
 * for two. A closing "(...)", the kinship of a couple more closely related
 * than their name says ("first cousins once removed (25/256)") or the
 * kinship the pedigree is set to draw ("(φ = 1/16)"), is what the
 * label exists to add, so when everything does not fit on two lines it keeps
 * the last line to itself and the name is cut instead.
 */
export function wrapConsanguinityLabel(text: string, maxWidth: number, rowHeight: number): string[] {
  const maxLines = rowHeight >= ROW_HEIGHT ? 2 : 1;
  const width = maxWidth / SCALE;
  const lines = wrapLabel(text, width, maxLines);
  const suffix = /^(.+) (\((?:φ = )?[^()\s]+\))$/.exec(text.trim());
  if (maxLines < 2 || !suffix || lines.join(" ") === text.trim().replace(/\s+/g, " ")) return lines;
  const [, name, kinship] = suffix;
  const last = wrapLabel(kinship, width, 1);
  return last[0] === kinship ? [...wrapLabel(name, width, maxLines - 1), kinship] : lines;
}

/**
 * Baseline of the label's bottom line over a couple line at height `cy`
 * that rises `hop` px: above the symbol tops (and a deceased slash), or just
 * above the line where it hops higher than that.
 */
export function consanguinityLabelBaseline(cy: number, hop: number): number {
  const aboveSymbols = cy - NODE_SIZE / 2 - DECEASED_OVERHANG - GAP_ABOVE_SYMBOLS;
  const aboveLine = cy - hop - CONSANGUINEOUS_GAP / 2 - GAP_ABOVE_LINE;
  return Math.min(aboveSymbols, aboveLine);
}

/** Baselines of each line, top line first, moved down by `dy` (`ConsanguinityLabelOffset`). */
export function consanguinityLabelBaselines(cy: number, hop: number, lines: number, dy = 0): number[] {
  const bottom = consanguinityLabelBaseline(cy, hop) + dy;
  return Array.from({ length: lines }, (_, i) => bottom - (lines - 1 - i) * CONSANGUINITY_LABEL_LINE_HEIGHT);
}

/** Top (px) of the label's highest line. */
export function consanguinityLabelTop(cy: number, hop: number, lines: number, dy = 0): number {
  return consanguinityLabelBaseline(cy, hop) + dy - (lines - 1) * CONSANGUINITY_LABEL_LINE_HEIGHT - CAP;
}

/**
 * Where the label goes relative to its usual place (centred, over the symbol
 * tops): `dx` along the line, `dy` down. `backed`: on a white backing that
 * a dashed arc between two copies of someone passes behind. Absent means
 * the usual place.
 */
export interface ConsanguinityLabelOffset { dx: number; dy: number; backed?: boolean }

/** How far (px) a label may be raised, a step at a time, to clear what is under its usual place. */
const MAX_RAISE = 12, RAISE_STEP = 3;
/** Gap (px) kept beside a block of text; above and below, touching boxes already leave one. */
const SIDE_GAP = 2;
/** A slide stops this far (px) past the text in the way and its SIDE_GAP: the box pad and half a px more. */
const SLIDE_CLEAR = BOX_PAD + 0.5;
/** Slack (px) in testing a slide against the limits. */
const LIMIT_EPS = 0.01;
/** Room (px) the low place needs between the two symbols beyond the label's width. */
const LOW_PLACE_MARGIN = 12;

/**
 * Where a couple's label can go without touching anything drawn near it.
 * In compact rows the name and details of a person in the row
 * above can hang down to the symbol tops of the row below, right where the
 * label goes; a copy number or a dashed arc between two copies can sit
 * there in any layout. In order, the first place that is clear:
 *
 *   1. the usual place, centred over the line above the symbol tops;
 *   2. the same height, slid along the line as little as gets it clear,
 *      inside `limits` (`consanguinityLabelLimits`: lines of descent and
 *      "?" marks on the tops);
 *   3. both again, raised `RAISE_STEP` at a time up to `MAX_RAISE` (the sibship bar above is
 *      among the `blocks`, so it is never crossed);
 *   4. low, just above the double line between the two symbols, when the
 *      gap between them is wide enough, the line is straight (no hop) and
 *      not ended (the two strokes of an ended one cross it there);
 *   5. all of that again with the dashed arcs between copies of someone
 *      left out of the way: the label goes on a white backing and the arc
 *      passes behind it (`backed`), as in the U-shape export;
 *   6. nowhere: null, and the label is not drawn. This is the fallback when
 *      the text above fills the only room there is, typically siblings
 *      side by side in compact rows under a parent with two or more lines
 *      of text. The text is still in the data, the edit panel and the
 *      normal layout.
 */
export function placeConsanguinityLabel(o: {
  lx: number; rx: number; cy: number; hop: number; lines: string[];
  limits: [number, number]; blocks: TextBlock[]; ended?: boolean;
}): ConsanguinityLabelOffset | null {
  const clear = searchLabelPlace(o, o.blocks);
  if (clear) return clear;
  const behind = searchLabelPlace(o, o.blocks.filter(b => !b.arc));
  return behind && { ...behind, backed: true };
}

function searchLabelPlace(o: Parameters<typeof placeConsanguinityLabel>[0], blocks: TextBlock[]): ConsanguinityLabelOffset | null {
  const { lx, rx, cy, hop, lines, limits } = o;
  const mid = (lx + rx) / 2;
  const half = Math.max(...lines.map(consanguinityLabelWidth)) / 2;
  const box = (dx: number, dy: number) => ({
    left: mid + dx - half - BOX_PAD, right: mid + dx + half + BOX_PAD,
    top: consanguinityLabelTop(cy, hop, lines.length, dy) - BOX_PAD,
    bottom: consanguinityLabelBaseline(cy, hop) + dy + DESCENDER_DROP,
  });
  // Text boxes run from cap height to below the descenders, so touching
  // boxes still leave a visible gap above and below.
  const gap = SIDE_GAP;
  const hits = (b: ReturnType<typeof box>) => blocks.filter(t =>
    t.x - t.halfWidth - gap < b.right && b.left < t.x + t.halfWidth + gap && t.top < b.bottom && b.top < t.bottom);
  const minX = limits[0] + half, maxX = limits[1] - half;

  for (let dy = 0; dy >= -MAX_RAISE; dy -= RAISE_STEP) {
    // Centred, then slid as little as clears what is in the way.
    const inTheWay = hits(box(0, dy));
    if (inTheWay.length === 0) return { dx: 0, dy };
    const slides = inTheWay.flatMap(t => [t.x - t.halfWidth - gap - half - SLIDE_CLEAR - mid, t.x + t.halfWidth + gap + half + SLIDE_CLEAR - mid])
      .filter(dx => mid + dx >= minX - LIMIT_EPS && mid + dx <= maxX + LIMIT_EPS)
      .sort((a, b) => Math.abs(a) - Math.abs(b));
    for (const dx of slides) if (hits(box(dx, dy)).length === 0) return { dx, dy };
  }

  // Low, between the symbols, on a straight line.
  if (hop === 0 && !o.ended && rx - lx - NODE_SIZE - LOW_PLACE_MARGIN >= 2 * half) {
    const dy = cy - CONSANGUINEOUS_GAP / 2 - GAP_ABOVE_LINE - consanguinityLabelBaseline(cy, hop);
    if (hits(box(0, dy)).length === 0) return { dx: 0, dy };
  }
  return null;
}

/** Where each couple label of a scene sits, for drawing, bounds and the title. */
export function consanguinityLabelPlacements(scene: {
  people: { id: string; position: { x: number; y: number } }[];
  couples: { source: string; target: string; data: { hopHeight: number; consanguinityLabel?: string[]; consanguinityLabelOffset?: ConsanguinityLabelOffset } }[];
}): { x: number; cy: number; hop: number; dy: number; lines: string[]; backed: boolean }[] {
  const pos = new Map(scene.people.map(n => [n.id, n.position]));
  const out: { x: number; cy: number; hop: number; dy: number; lines: string[]; backed: boolean }[] = [];
  for (const e of scene.couples) {
    const lines = e.data.consanguinityLabel;
    const s = pos.get(e.source), t = pos.get(e.target);
    if (!lines?.length || !s || !t) continue;
    const off = e.data.consanguinityLabelOffset ?? { dx: 0, dy: 0 };
    const hop = e.data.hopHeight;
    // Over a hop the label sits on its raised part, level above the higher partner.
    out.push({ x: (s.x + t.x) / 2 + off.dx, cy: hop > 0 ? Math.min(s.y, t.y) : (s.y + t.y) / 2, hop, dy: off.dy, lines, backed: !!off.backed });
  }
  return out;
}

/** The highest point any couple label reaches, or Infinity when there is none. */
export function highestConsanguinityLabel(scene: Parameters<typeof consanguinityLabelPlacements>[0]): number {
  return Math.min(Infinity, ...consanguinityLabelPlacements(scene).map(p => consanguinityLabelTop(p.cy, p.hop, p.lines.length, p.dy)));
}

/**
 * The white backing behind a label on a dashed arc (`ConsanguinityLabelOffset.backed`):
 * from cap height to below the descenders of every line, as wide as the
 * widest. Shared by the canvas, the export and its lint.
 */
export function consanguinityLabelBacking(x: number, baselines: number[], lines: string[]): { x: number; y: number; width: number; height: number } {
  const width = Math.max(...lines.map(consanguinityLabelWidth)) + 2 * BOX_PAD;
  const top = Math.min(...baselines) - CAP - BOX_PAD;
  return { x: x - width / 2, y: top, width, height: Math.max(...baselines) + DESCENDER_DROP - top };
}
