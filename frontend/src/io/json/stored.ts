import type { Pedigree } from "@pedigree-editor/layout-engine";
import { repairShape } from "./schemaCheck";

/**
 * Read a stored pedigree leniently, in place. A stored pedigree never passes
 * the JSON importer, which would refuse what this repairs: a value of the
 * wrong type is read the way the server read it (`repairShape`), a couple's
 * leftPartner or drawnBeside naming someone else is dropped, and old saves
 * get the sibling order fields they lack. The editor opens a pedigree this
 * way, and so does the server's renderer (`io/render/`), so both draw it alike.
 */
export function readStoredPedigree(pedigree: Pedigree): Pedigree {
  repairShape(pedigree, "Pedigree");
  for (const p of pedigree.partnerships ?? []) {
    for (const key of ["leftPartner", "drawnBeside"] as const) {
      if (p[key] != null && p[key] !== p.individual1 && p[key] !== p.individual2) delete p[key];
    }
  }
  if (!pedigree.siblingOrder) {
    pedigree.siblingOrder = { mode: "insertion", affectedFirst: false };
  }
  pedigree.individuals.forEach((ind, i) => {
    if (ind.sibOrder === undefined) ind.sibOrder = i;
  });
  return pedigree;
}
