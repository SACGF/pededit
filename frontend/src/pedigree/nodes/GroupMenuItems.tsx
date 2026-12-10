import { usePedigreeStore } from "../../store/usePedigreeStore";
import { selectionTargets } from "../actionInventory";
import { linkPartnerProblem } from "../partners";
import { PROVEN_TITLE, ZYGOSITY_OPTIONS, twinSetOf, twinSetProblem } from "../twins";
import { MenuItem, MenuSection, type MenuAction } from "./menuParts";

/**
 * What a multiple selection offers as a group (#243), from the targets it
 * is (`selectionTargets`): two people who are not partners can be made
 * partners, two or more children of one couple can be made twins, and
 * exactly a twin set has its own fields (zygosity proven), as both partners
 * of a couple have the couple's.
 */
export function GroupMenuItems({ ids, action }: { ids: string[]; action: MenuAction }) {
  const pedigree = usePedigreeStore(s => s.pedigree);
  const { linkPartner, setTwins, setTwinsProven, removeTwins, setNotice } = usePedigreeStore.getState();
  const targets = selectionTargets(pedigree, ids);
  const pair = targets.find(t => t.kind === "pair");
  const siblings = targets.find(t => t.kind === "siblings");
  const twinSet = targets.find(t => t.kind === "twinSet");
  if (!pair && !siblings) return null;
  const refused = (why: string | null) => { if (why) setNotice({ kind: "error", text: why }); };
  const pairProblem = pair && linkPartnerProblem(pedigree, pair.a, pair.b);
  // The twin set the selection is exactly, if it is one.
  const sets = siblings ? siblings.ids.map(id => twinSetOf(pedigree, id)?.set) : [];
  const shared = twinSet ? sets[0] : undefined;
  return (
    <>
      {pair && (
        <MenuSection label="The two">
          <MenuItem
            action="pair.makePartners"
            onClick={() => action(() => refused(linkPartner(pair.a, pair.b)))}
            disabled={!!pairProblem}
            title={pairProblem ?? "Join the two with a couple line, whatever their sexes (a relative too)"}
          >
            Make partners
          </MenuItem>
        </MenuSection>
      )}
      {siblings && (
        <MenuSection label={`Twins: the ${siblings.ids.length}`}>
          {ZYGOSITY_OPTIONS.map(o => {
            const why = twinSetProblem(pedigree, siblings.partnershipId, siblings.ids, o.value);
            return (
              <MenuItem
                action="siblings.twins"
                key={o.value}
                onClick={() => action(() => refused(setTwins(siblings.partnershipId, siblings.ids, o.value)))}
                active={shared?.zygosity === o.value}
                disabled={!!why}
                title={why ?? undefined}
              >
                {o.label}
              </MenuItem>
            );
          })}
          {sets.some(Boolean) && (
            <MenuItem action="siblings.notTwins" onClick={() => action(() => removeTwins(siblings.ids))} title="Take the selected siblings out of their twin sets">
              Not twins
            </MenuItem>
          )}
          {shared && shared.zygosity !== "unknown" && (
            <MenuItem
              action="twinSet.proven"
              onClick={() => action(() => setTwinsProven(siblings.ids[0]!, !shared.proven))}
              checked={!!shared.proven}
              title={PROVEN_TITLE}
            >
              Zygosity proven
            </MenuItem>
          )}
        </MenuSection>
      )}
    </>
  );
}
