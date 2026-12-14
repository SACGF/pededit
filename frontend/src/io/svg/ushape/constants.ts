/**
 * U-shape export: the sizes and gaps every part of it shares, and small
 * helpers its parts share.
 */
import { ARROW_TAIL, PROBAND_LETTER_SIZE } from "../../../pedigree/proband";
import { ENDED_STROKE_DY } from "../../../pedigree/ended";
import { CONSANGUINEOUS_GAP, NODE_SIZE } from "../../../pedigree/constants";
import { LABEL_LINE_HEIGHT } from "../../../pedigree/labels";

export const HALF = NODE_SIZE / 2;
export const PROBAND_TAIL = ARROW_TAIL + PROBAND_LETTER_SIZE; // arrow plus its "P" (proband.ts)

export const MIN_SLOT = 58;            // min centre-to-centre spacing between siblings
export const MAX_SLOT = 130;           // long names stop widening the layout here
export const FAMILY_GAP = 16;          // extra spacing between cousins (different parents)
export const COUPLE_GAP = 80;          // couple centre-to-centre spacing
export const DESCENT_CLEARANCE = 4;    // a partner's text stops this far short of the line of descent halfway between them
export const BAR_CLEARANCE = 12;       // gap between a sibship bar and the child symbols
export const DUP_LINK_INSET = 6;       // "same person" link runs this far inside the symbols
export const DUP_LINK_CLEARANCE = 1.5; // a lifted consanguinity label stays this far from that link
export const TARGET_ASPECT = 1.35;     // height / width the figure aims for (portrait page)
export const MIN_ASPECT = 0.5;         // a fan flatter than this is no better than the ordinary export
export const MAX_PLACE_ATTEMPTS = 4;
export const FAN_MAX_WIDTH = 1200;     // a fan wider than this is no longer a page-sized figure
export const MAX_FLAT = 260;           // longest half flat bottom that generation 1 may claim
// Consanguinity label: written along the double line between the
// two symbols, on the inward side ("above" the line, as the symbols see it).
export const CLABEL_PAD = 7;           // between the label and either symbol (clears a deceased slash and adoption brackets)
export const CLABEL_BASELINE = CONSANGUINEOUS_GAP / 2 + 4;            // bottom line's baseline, inward of the track
export const CLABEL_ENDED_BASELINE = ENDED_STROKE_DY + 4;      // above the strokes of an ended relationship
export const CLABEL_CAP = 9;           // from the baseline to above the cap height, with a pixel to spare
export const CLABEL_REACH = 3;         // past the text's ends that the label keeps clear of the line
export const CLABEL_CLEAR_SIDE = 2;    // past the text's ends that the label keeps clear of other lines
export const CLABEL_CLEAR_BELOW = 4;   // below the bottom baseline that it keeps clear of them
export const CLABEL_SLIDE_STEP = 4;    // a label in the way of a line is tried this much further along, either side
export const SLOT_LABEL_GAP = 12;      // added to the widest label for the spacing between siblings
export const LABEL_SPACE_ABOVE = 8;    // ring gap: between a symbol and the lines of its label
export const LABEL_SPACE_BELOW = 6;    // ring gap: added past the label lines and the bar's clearance
export const MIN_RADIUS_RING_GAPS = 1.4; // the founder track's radius is at least this many ring gaps

/** Distance between generation tracks when the longest label has `labelLines` lines: a symbol, its label, and the sibship bar beyond with its clearance. */
export function ringGapFor(labelLines: number): number {
  return NODE_SIZE + LABEL_SPACE_ABOVE + labelLines * LABEL_LINE_HEIGHT + BAR_CLEARANCE + LABEL_SPACE_BELOW;
}

// Smallest founder-track radius build() ever uses: the ring gaps of at least one label line.
export const MIN_LABEL_RADIUS = MIN_RADIUS_RING_GAPS * ringGapFor(1);

export function r(n: number): number { return Math.round(n * 10) / 10; }

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Group items by a key, dropping items whose key is undefined. */
export function groupBy<T>(items: T[], keyOf: (t: T) => string | undefined): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const it of items) {
    const k = keyOf(it);
    if (k === undefined) continue;
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push(it);
  }
  return out;
}
