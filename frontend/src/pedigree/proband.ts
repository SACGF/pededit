/**
 * Proband and consultand arrows (NSGC 2008 Fig. 1). The proband (the
 * affected person through whom the family came to attention) gets an arrow
 * at the lower left with a "P" at its tail; a consultand (the person seeking
 * counselling, who may be unaffected) gets the same arrow without the "P".
 * Someone who is both is drawn as the proband. Framework-free, shared by the
 * canvas (`ProbandArrow` in `chart/symbols.tsx`), both SVG exporters and the
 * legends, so they agree.
 */

import type { Individual, Pedigree } from "@pedigree-editor/layout-engine";
import { LINE_WIDTH } from "./constants";

export type ArrowKind = "proband" | "consultand";

/** Length (px, along each axis) of the arrow from its tail to the symbol corner. */
export const ARROW_TAIL = 18;
/** Length and width (px, in marker units) of the arrowhead of the proband and consultand arrows. */
export const ARROWHEAD_SIZE = 6;
export const PROBAND_LETTER = "P";
export const PROBAND_LETTER_SIZE = 10;
/** Rough width (px) of the bold "P" at PROBAND_LETTER_SIZE. */
const LETTER_WIDTH = 7;
/** How far (px) left of the arrow's tail the "P" ends. */
const LETTER_TAIL_GAP = 4;

/** Which arrow, if any, points at this person. */
export function arrowKind(ind: Pick<Individual, "proband" | "consultand">): ArrowKind | undefined {
  if (ind.proband) return "proband";
  if (ind.consultand) return "consultand";
  return undefined;
}

/**
 * Arrow geometry for a symbol box of `size` with top-left (x, y): the tip at
 * the box's lower-left corner, the tail ARROW_TAIL below-left of it, and the
 * baseline point of the "P", just below-left of the tail (Fig. 1.7).
 */
export function arrowGeometry(size: number, x = 0, y = 0) {
  const tip = { x, y: y + size };
  const tail = { x: x - ARROW_TAIL, y: y + size + ARROW_TAIL };
  // The "P" ends LETTER_TAIL_GAP left of the tail: with a partner on the proband's left
  // their couple's line of descent drops half a slot gap left of the symbol
  // (x - 20), and the letter then sits just clear of it. A white box behind
  // the letter covers any line that does cross it (a pinned node), which
  // then shows a gap rather than running through the P, as the label
  // backing does.
  const letter = { x: tail.x - LETTER_TAIL_GAP, y: tail.y + PROBAND_LETTER_SIZE - 1 };
  const letterBox = { x: letter.x - LETTER_WIDTH - 1, y: letter.y - PROBAND_LETTER_SIZE + 1, w: LETTER_WIDTH + 1.5, h: PROBAND_LETTER_SIZE };
  return { tip, tail, letter, letterBox };
}

type Pt = { x: number; y: number };

/**
 * What the arrow covers, as convex polygons in the symbol box's coordinates
 * (top-left 0, 0), in this order: the shaft with its stroke, the head (the marker is drawn
 * in stroke widths, so it is ARROWHEAD_SIZE * LINE_WIDTH long and wide, its
 * point on the tip) and, for the proband, the "P" with its white box. Text
 * placement (`labelBlock.ts`) and the render lint read it, so they agree with
 * what `ProbandArrow` draws.
 */
export function arrowOutline(kind: ArrowKind, size: number): Pt[][] {
  const { tip, tail, letterBox } = arrowGeometry(size);
  const len = Math.hypot(tip.x - tail.x, tip.y - tail.y);
  const u = { x: (tip.x - tail.x) / len, y: (tip.y - tail.y) / len };
  const n = { x: -u.y, y: u.x };
  const at = (p: Pt, along: number, across: number): Pt => ({ x: p.x + u.x * along + n.x * across, y: p.y + u.y * along + n.y * across });
  const half = LINE_WIDTH / 2;
  const headLength = ARROWHEAD_SIZE * LINE_WIDTH, headHalf = headLength / 2;
  const shaft = [at(tail, 0, -half), at(tail, 0, half), at(tip, -headLength, half), at(tip, -headLength, -half)];
  const head = [tip, at(tip, -headLength, headHalf), at(tip, -headLength, -headHalf)];
  if (kind !== "proband") return [shaft, head];
  const { x, y, w, h } = letterBox;
  return [shaft, head, [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]];
}

/**
 * The lowest point (largest y) the polygons reach between x = `left` and
 * x = `right`, or null when none of them reaches into that strip.
 */
export function lowestInStrip(polygons: Pt[][], left: number, right: number): number | null {
  let lowest: number | null = null;
  const take = (y: number) => { lowest = lowest === null ? y : Math.max(lowest, y); };
  for (const poly of polygons) {
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length]!;
      if (a.x >= left && a.x <= right) take(a.y);
      // Where the edge crosses the strip's sides.
      for (const x of [left, right]) {
        if ((a.x - x) * (b.x - x) < 0) take(a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x));
      }
    });
  }
  return lowest;
}

/** Legend wording, shared by the in-app legend and the export key. */
export const ARROW_LEGEND_LABEL: Record<ArrowKind, string> = {
  proband: "Proband (index case)",
  consultand: "Consultand (seeking counselling)",
};


/**
 * The tooltip of the proband controls (Person tab, more menu): there is one
 * proband per pedigree, so marking another moves the arrow, and this says
 * from whom.
 */
export function probandTitle(pedigree: Pedigree, individual: Individual): string {
  const other = pedigree.individuals.find(i => i.proband && i.id !== individual.id);
  if (!other) return "The affected person through whom the family came to attention: an arrow with a P. One per pedigree.";
  return `One per pedigree: marking this person moves the proband arrow from ${other.name?.trim() || "another person"}.`;
}
