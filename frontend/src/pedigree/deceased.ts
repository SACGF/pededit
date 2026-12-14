/**
 * The deceased slash: from above the symbol's top left corner to below its
 * bottom right, DECEASED_OVERHANG past each (NSGC: longer than the symbol).
 * Framework-free: `DeceasedSlash` draws it, and the text under the symbol
 * is placed clear of its lower end (`marksDrop` in `labelBlock.ts`).
 */
import { DECEASED_OVERHANG, LINE_WIDTH } from "./constants";

export function deceasedSlashEnds(size: number) {
  const o = DECEASED_OVERHANG;
  return { x1: -o, y1: -o, x2: size + o, y2: size + o };
}

/** What the slash covers with its stroke (butt ends), as one convex polygon in the symbol box's coordinates. */
export function deceasedSlashOutline(size: number): { x: number; y: number }[] {
  const { x1, y1, x2, y2 } = deceasedSlashEnds(size);
  const len = Math.hypot(x2 - x1, y2 - y1);
  const nx = -(y2 - y1) / len * LINE_WIDTH / 2, ny = (x2 - x1) / len * LINE_WIDTH / 2;
  return [{ x: x1 + nx, y: y1 + ny }, { x: x2 + nx, y: y2 + ny }, { x: x2 - nx, y: y2 - ny }, { x: x1 - nx, y: y1 - ny }];
}
