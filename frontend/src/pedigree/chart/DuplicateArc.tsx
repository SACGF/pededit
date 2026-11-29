import { NODE_SIZE } from "../constants";
import { duplicateArcD } from "../duplicateArc";
import type { DuplicateArcData } from "../scene";
import type { LinePosition } from "../lineGeometry";

/** Stroke width (px) of the arc: lighter than the lines of the pedigree (`LINE_WIDTH`). */
const DUPLICATE_ARC_WIDTH = 1.5;
/** Dash pattern of the arc, on the chart and in the key. */
export const DUPLICATE_ARC_DASH = "6 4";

/** The dashed arc between two copies of the same person (kinship2's `arcconnect`), from `a` to `b`. */
export function DuplicateArc({ a, b, data }: { a: LinePosition; b: LinePosition; data: DuplicateArcData }) {
  return (
    <path
      d={duplicateArcD({ a, b, half: NODE_SIZE / 2, ...data })}
      stroke="black" strokeWidth={DUPLICATE_ARC_WIDTH} strokeDasharray={DUPLICATE_ARC_DASH} fill="none"
    />
  );
}
