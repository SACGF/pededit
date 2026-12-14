import type { KeyPosition } from "../io/svg/types";
import { KEY_POSITIONS } from "../io/svg/keyPlacement";

/**
 * "Key position in exports" (#241, #284): where the export key goes, or
 * "auto" for the position that grows the figure least. A preference of the
 * person exporting, not a fact about the family, so it is kept per browser
 * (localStorage `exportKeyPosition`), like the minimap and compact layout,
 * and never saved with a pedigree. The export dialog starts from it.
 */
export type KeyPositionSetting = "auto" | KeyPosition;

const KEY = "exportKeyPosition";
const VALUES: readonly KeyPositionSetting[] = ["auto", ...KEY_POSITIONS];

/** Each position's name in Settings and on the export dialog's thumbnail. */
export const KEY_POSITION_LABELS: Record<KeyPosition, string> = {
  "top-left": "Top left", "top": "Top centre", "top-right": "Top right",
  "left": "Left side", "right": "Right side",
  "bottom-left": "Bottom left", "bottom": "Bottom centre", "bottom-right": "Bottom right",
};

/** The positions in reading order, for lists and grids. */
export const KEY_POSITIONS_READING_ORDER: readonly KeyPosition[] = ["top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"];

export function readKeyPositionSetting(): KeyPositionSetting {
  try {
    const v = localStorage.getItem(KEY);
    return VALUES.includes(v as KeyPositionSetting) ? (v as KeyPositionSetting) : "auto";
  } catch {
    return "auto";
  }
}

export function writeKeyPositionSetting(v: KeyPositionSetting): void {
  try { localStorage.setItem(KEY, v); } catch { /* storage unavailable */ }
}
