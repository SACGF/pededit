import type { Individual, Pedigree, Tag } from "./types.js";

/** A condition: a quadrant tag that is not a trait. */
export function isConditionTag(tag: Pick<Tag, "style" | "kind">): boolean {
  return tag.style === "quadrant" && tag.kind !== "trait";
}


/**
 * Affected overall: the plain `affected` flag, or affected with any
 * condition (a quadrant tag in `Individual.tags`; not a trait). The flag on its own
 * means affected with something not recorded; recording a condition does not
 * set it. Everything that asks "is this person affected?" (sibling order,
 * PED and CSV export, filters, warnings) reads this, not the flag.
 */
export function isAffected(
  ind: Pick<Individual, "affected" | "tags">,
  pedigree: Pick<Pedigree, "tags">,
): boolean {
  if (ind.affected) return true;
  if (!ind.tags?.length) return false;
  const mine = new Set(ind.tags);
  return (pedigree.tags ?? []).some(t => isConditionTag(t) && mine.has(t.id));
}

/**
 * Affected status not known: the `affectedUnknown` flag on someone not
 * affected. Everything that asks "is this person affected?" reads
 * `isAffected`, which says no for them; this is for what must tell
 * "not known" from "unaffected": the drawing, PED, Phenopackets and CSV.
 */
export function isAffectionUnknown(
  ind: Pick<Individual, "affected" | "affectedUnknown" | "tags">,
  pedigree: Pick<Pedigree, "tags">,
): boolean {
  return !!ind.affectedUnknown && !isAffected(ind, pedigree);
}
