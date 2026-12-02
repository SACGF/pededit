// The layout saved with a large pedigree, so that opening it does not lay
// it out again (#257). The quadratic program of the layout takes most of a
// second at 500 people, and most opens are of a pedigree whose structure has
// not changed since it was saved.
//
// It is saved beside the pedigree (`Pedigree.layout` on the server), never in
// it, so no export carries it. What is saved is the layout `buildScene` uses,
// that of the drawn pedigree, with a hash of the key the layout cache keeps it
// under and the engine's `LAYOUT_VERSION`. On opening, a saved layout whose
// version and key match the pedigree, and which fits it, is put in the cache
// and the engine is not run. Anything else is ignored: the layout is then
// computed as it would have been.
import { LAYOUT_VERSION } from "@pedigree-editor/layout-engine";
import type { LayoutResult, Pedigree } from "@pedigree-editor/layout-engine";
import { drawnPedigree } from "./collapse";
import { keepLayout, keptLayout, layoutKey } from "./layoutCache";

/** A pedigree with fewer people than this lays out in a few ms, so nothing is saved for it. */
export const SAVED_LAYOUT_MIN_PEOPLE = 50;

/** What is stored as `Pedigree.layout`. */
export interface SavedLayout {
  version: number;
  /** `keyHash` of the layout cache's key for the drawn pedigree. */
  key: string;
  result: LayoutResult;
}

/**
 * A 106-bit hash of `text` as hex (two 53-bit cyrb53 hashes with different
 * seeds). Not for secrecy: it only has to tell two structures apart, and a
 * saved layout is checked against the pedigree as well.
 */
export function keyHash(text: string): string {
  const cyrb53 = (seed: number): string => {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
  };
  return cyrb53(1) + cyrb53(2);
}

/**
 * The layout to save with `pedigree`: null when it is too small to be worth
 * it (which also clears one saved earlier), undefined when the layout is not
 * at hand (a view filter draws another pedigree), so the save leaves what is
 * stored. Only a layout the canvas already has is saved, so this never
 * lays a pedigree out.
 */
export function layoutToSave(pedigree: Pedigree): SavedLayout | null | undefined {
  const drawn = drawnPedigree(pedigree);
  if (drawn.individuals.length < SAVED_LAYOUT_MIN_PEOPLE) return null;
  const key = layoutKey(drawn);
  const result = keptLayout(key);
  return result && { version: LAYOUT_VERSION, key: keyHash(key), result };
}

/**
 * Put a layout saved with `pedigree` in the layout cache, when it was made by
 * this engine version for this structure and fits it. Returns whether it was
 * used.
 */
export function restoreSavedLayout(pedigree: Pedigree, saved: unknown): boolean {
  if (!isSavedLayout(saved) || saved.version !== LAYOUT_VERSION) return false;
  const drawn = drawnPedigree(pedigree);
  const key = layoutKey(drawn);
  if (keyHash(key) !== saved.key || !fits(saved.result, drawn.individuals.length)) return false;
  keepLayout(key, saved.result);
  return true;
}

function isSavedLayout(value: unknown): value is SavedLayout {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.version === "number" && typeof v.key === "string" && typeof v.result === "object" && v.result !== null;
}

/**
 * Whether `result` has the shape of a layout of `people` people: one row per
 * generation in each array, every number finite, every slot a person of
 * the pedigree and every person in a slot. It was read from the server, so
 * it is checked before it is drawn.
 */
export function fits(result: LayoutResult, people: number): boolean {
  const { n, nid, pos, fam, spouse } = result as Partial<LayoutResult>;
  if (![n, nid, pos, fam, spouse].every(Array.isArray)) return false;
  const rows = n!.length;
  if (rows === 0 || nid!.length !== rows || pos!.length !== rows || fam!.length !== rows || spouse!.length !== rows) return false;
  const placed = new Set<number>();
  for (let lev = 0; lev < rows; lev++) {
    const count = n![lev];
    if (!Number.isInteger(count) || count! < 0) return false;
    for (const row of [nid![lev], pos![lev], fam![lev], spouse![lev]]) {
      if (!Array.isArray(row) || row.length < count!) return false;
      for (let c = 0; c < count!; c++) if (typeof row[c] !== "number" || !Number.isFinite(row[c])) return false;
    }
    for (let c = 0; c < count!; c++) {
      const id = nid![lev]![c]!;
      if (!Number.isInteger(id) || id < 1 || id > people) return false;
      placed.add(id);
    }
  }
  return placed.size === people;
}
