import { NODE_SIZE } from "./constants";
import { DESCENDER_DROP, LABEL_FONT_SIZE, LABEL_LINE_HEIGHT, linesWidth, nameCharWidth, textWidth } from "./labels";
import { ANNOTATION_ROW_HEIGHT } from "./tags";
import { CAPTION_ROW_HEIGHT, captionBaselineY } from "./lifeStatus";
import type { TextBlock } from "./geometryTypes";
import type { PersonGlyph } from "./personGlyph";
import { arrowOutline, lowestInStrip } from "./proband";
import { deceasedSlashOutline } from "./deceased";

/**
 * Where the text under a symbol goes: one geometry for the canvas
 * (`TextUnderSymbol` in `chart/symbols.tsx`), the standard SVG export
 * (`svgExporter.tsx`), the lints and the placement of couple labels and
 * sibship bars. All of it is measured from the symbol's centre.
 */

/** Baseline of the first line under the symbol ("SB" / "ECT" caption or name), below its centre. */
export const TEXT_OFFSET_Y = captionBaselineY(NODE_SIZE) - NODE_SIZE / 2;
/** Extra drop for the name when a row of dot tags sits between it and the symbol. */
export const ANNOTATION_SHIFT = ANNOTATION_ROW_HEIGHT + 8;
/** Extra drop for everything under a symbol with an "SB" / "ECT" caption, the annotation row included. */
export const CAPTION_SHIFT = CAPTION_ROW_HEIGHT + 3;
/** Cap height (px) taken for the text under a symbol and a copy number, for the top of their boxes. */
export const LABEL_CAP = 8;
/** Clear space (px) kept between the text under a symbol and an arrow or slash end reaching below it. */
const MARK_TEXT_GAP = 2;
/** Width (px) a white backing, and the hit box of a cut name, adds to its text, both sides together. */
export const BACKING_PAD = 4;

/** A box from the symbol's centre: a white backing behind lines of text. */
export interface TextBacking { x: number; y: number; width: number; height: number }

/** Where each line of text under one symbol is written, from the symbol's centre. */
export interface TextUnder {
  /** Baseline of the "SB" / "ECT" caption, when there is one. */
  captionY?: number;
  /** How far the annotation row moves down for the caption (the `offsetY` of its renderers). */
  annotationShift: number;
  /** Baseline of each name line. */
  nameY: number[];
  /** Baseline of each detail line, under the name. */
  detailY: number[];
  /** White box behind the name, when a line runs down through it (`labelsBacked`). */
  nameBacking?: TextBacking;
  /** White box behind the detail lines (`detailsBacked` or `labelsBacked`). */
  detailBacking?: TextBacking;
}

/**
 * Where the text under a symbol goes. `nameLines` are the name as drawn:
 * the glyph's `nameLines` on the canvas, `figureNameLines` in a file.
 */
export function textUnder(
  glyph: Pick<PersonGlyph, "arrow" | "deceased" | "caption" | "annotations" | "nameWeight" | "detailLines" | "detailsBacked" | "labelsBacked">,
  nameLines: string[],
): TextUnder {
  const details = glyph.detailLines;
  const usual = TEXT_OFFSET_Y + (glyph.caption ? CAPTION_SHIFT : 0) + (glyph.annotations.length > 0 ? ANNOTATION_SHIFT : 0);
  const first = usual + marksDrop(glyph, nameLines, usual);
  const backing = (lines: string[], baseline: number, charWidth?: number): TextBacking => {
    const width = linesWidth(lines, charWidth) + BACKING_PAD;
    return { x: -width / 2, y: baseline - LABEL_FONT_SIZE, width, height: lines.length * LABEL_LINE_HEIGHT };
  };
  const detailTop = first + nameLines.length * LABEL_LINE_HEIGHT;
  return {
    ...(glyph.caption ? { captionY: TEXT_OFFSET_Y } : {}),
    annotationShift: glyph.caption ? CAPTION_SHIFT : 0,
    nameY: nameLines.map((_, k) => first + k * LABEL_LINE_HEIGHT),
    detailY: details.map((_, k) => detailTop + k * LABEL_LINE_HEIGHT),
    ...(glyph.labelsBacked && nameLines.length > 0 ? { nameBacking: backing(nameLines, first, nameCharWidth(glyph.nameWeight)) } : {}),
    ...(details.length > 0 && (glyph.labelsBacked || glyph.detailsBacked) ? { detailBacking: backing(details, detailTop) } : {}),
  };
}

/**
 * How far the text under a symbol drops from its usual place (first
 * baseline `usual` below the symbol's centre) so that no line of it comes
 * within MARK_TEXT_GAP of what reaches below the symbol: a proband or
 * consultand arrow (its head, its shaft, the "P" at its tail:
 * `arrowOutline`) and the lower end of the deceased slash. Nothing for text
 * no wider than the symbol; more the further a line reaches under them.
 */
export function marksDrop(
  glyph: Pick<PersonGlyph, "arrow" | "deceased" | "nameWeight" | "detailLines">, nameLines: string[], usual: number,
): number {
  const outline = [
    ...(glyph.arrow ? arrowOutline(glyph.arrow, NODE_SIZE) : []),
    ...(glyph.deceased ? [deceasedSlashOutline(NODE_SIZE)] : []),
  ];
  if (outline.length === 0) return 0;
  const lines = [
    ...nameLines.map(l => textWidth(l, nameCharWidth(glyph.nameWeight))),
    ...glyph.detailLines.map(l => textWidth(l)),
  ];
  let drop = 0;
  lines.forEach((width, k) => {
    // In the symbol box's coordinates, where the outline is.
    const centre = NODE_SIZE / 2;
    const lowest = lowestInStrip(outline, centre - width / 2 - MARK_TEXT_GAP, centre + width / 2 + MARK_TEXT_GAP);
    if (lowest === null) return;
    const top = centre + usual + k * LABEL_LINE_HEIGHT - LABEL_CAP;
    drop = Math.max(drop, Math.ceil(lowest + MARK_TEXT_GAP - top));
  });
  return drop;
}

/**
 * The box the text under a symbol centred at (x, y) takes in a figure:
 * caption, dot tag row, name and detail lines. Null when there is no
 * name or detail line. The canvas's text takes the same box or less (its
 * names may be cut to one line).
 */
export function textBlockUnder(glyph: PersonGlyph, x: number, y: number): TextBlock | null {
  if (glyph.figureNameLines.length + glyph.detailLines.length === 0) return null;
  const at = textUnder(glyph, glyph.figureNameLines);
  const last = Math.max(...at.nameY, ...at.detailY);
  return {
    x,
    top: y + NODE_SIZE / 2,
    bottom: y + last + DESCENDER_DROP,
    halfWidth: Math.max(linesWidth(glyph.figureNameLines, nameCharWidth(glyph.nameWeight)), linesWidth(glyph.detailLines)) / 2,
  };
}

/**
 * Each line of the name and detail text under a symbol, as a box [left, top,
 * right, bottom] from the symbol's centre: cap height above its baseline to
 * the descenders below. For a line drawn across the text (`labelsOverLines`
 * and the U-shape's `crossLinks`), which only the text itself should stop.
 * With `unbackedOnly`, only the lines drawn with no white backing.
 */
export function textLineBoxes(glyph: PersonGlyph, unbackedOnly = false): [number, number, number, number][] {
  const at = textUnder(glyph, glyph.figureNameLines);
  const box = (y: number, w: number): [number, number, number, number] => [-w / 2, y - LABEL_CAP, w / 2, y + DESCENDER_DROP];
  const names = unbackedOnly && glyph.labelsBacked ? [] : glyph.figureNameLines;
  const details = unbackedOnly && (glyph.labelsBacked || glyph.detailsBacked) ? [] : glyph.detailLines;
  return [
    ...names.map((l, k) => box(at.nameY[k]!, textWidth(l, nameCharWidth(glyph.nameWeight)))),
    ...details.map((l, k) => box(at.detailY[k]!, textWidth(l))),
  ];
}

/** Font size (px) of the copy number beside someone drawn more than once. */
export const COPY_NUMBER_FONT_SIZE = 10;
/** The copy number starts this far (px) right of the symbol's top right corner, its baseline as far below the top. */
const COPY_NUMBER_OFFSET = 2;
/** The box a copy number takes: this far (px) above the symbol top and below it. */
const COPY_NUMBER_RISE = 8, COPY_NUMBER_DROP = 5;

/**
 * Where the copy number of someone drawn more than once starts, from the
 * symbol's centre: the left end of its baseline, just right of the symbol's
 * top right corner. The canvas and the exports both write it here.
 */
export function copyNumberAt(size = NODE_SIZE): { x: number; y: number } {
  return { x: size / 2 + COPY_NUMBER_OFFSET, y: -size / 2 + COPY_NUMBER_OFFSET };
}

/**
 * The box the copy number beside the top right corner of a symbol drawn
 * twice takes (`copyNumberAt`), with a few px to spare above and below.
 */
export function copyNumberBlock(x: number, y: number, index: number): TextBlock {
  const left = x + NODE_SIZE / 2, right = x + NODE_SIZE / 2 + COPY_NUMBER_OFFSET + textWidth(String(index));
  return { x: (left + right) / 2, top: y - NODE_SIZE / 2 - COPY_NUMBER_RISE, bottom: y - NODE_SIZE / 2 + COPY_NUMBER_DROP, halfWidth: (right - left) / 2 };
}
