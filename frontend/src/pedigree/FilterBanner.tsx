import { Panel } from "@xyflow/react";
import { usePedigreeStore } from "../store/usePedigreeStore";
import { collapseInfo, hiddenPeople } from "./collapse";
import { filterBannerText } from "./viewFilters";

/**
 * A chip over the canvas while a view filter is on, so a filtered
 * pedigree is never mistaken for the whole family. Clicking it turns the
 * filters off. A second chip says how many people are hidden for
 * confidentiality (never who, as the screen may be shared) and shows them
 * again. Hidden while picking, which uses the same spot.
 */
export function FilterBanner() {
  const pedigree = usePedigreeStore(s => s.pedigree);
  const picking = usePedigreeStore(s => s.picking);
  const clearViewFilters = usePedigreeStore(s => s.clearViewFilters);
  const text = filterBannerText(pedigree, collapseInfo(pedigree).filtered);
  const showHiddenPeople = usePedigreeStore(s => s.showHiddenPeople);
  const hidden = hiddenPeople(pedigree).size;
  if ((!text && hidden === 0) || picking) return null;

  return (
    <Panel position="top-center" className="flex flex-col items-center gap-1">
      {text && <button
        data-testid="filter-banner"
        role="status"
        title="Turn the filters off and draw everyone"
        onClick={clearViewFilters}
        className="bg-white border border-gray-400 px-3 py-1 text-xs hover:bg-gray-100"
      >
        {text}. <span className="underline">Turn off</span>
      </button>}
      {hidden > 0 && <button
        data-testid="hidden-people-banner"
        role="status"
        title="Draw them again. They are left out of SVG, PNG and PDF figures, image links and the read-only link. This pedigree's own link and data files (JSON, PED, CSV, Phenopackets, GA4GH) still have them."
        onClick={showHiddenPeople}
        className="bg-white border border-gray-400 px-3 py-1 text-xs hover:bg-gray-100"
      >
        {hidden} {hidden === 1 ? "person" : "people"} hidden; still in data files and this page's link. <span className="underline">Show</span>
      </button>}
    </Panel>
  );
}
