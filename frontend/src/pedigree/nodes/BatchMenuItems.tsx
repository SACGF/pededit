import { usePedigreeStore, usePedigreeFields } from "../../store/usePedigreeStore";
import { DELETE_TITLE, REMOVE_WITH_ANCESTORS_TITLE, REMOVE_WITH_DESCENDANTS_TITLE } from "../removal";
import { BATCH_LOCK_TITLE, BATCH_UNLOCK_TITLE, batchLockState, batchCollapseState } from "../selection";
import { batchStatus, batchSexProblem } from "../batch";
import { conditionMode, conditionTags, soleCondition } from "../conditions";
import { capitalised } from "../../utils/text";
import { hasParents } from "../graph";
import { hidingProblem } from "../collapse";
import type { ActionId } from "../actionInventory";
import { MenuItem, MenuSection, MenuSwatch, menuTags, menuTagsLabel, type MenuAction } from "./menuParts";

/**
 * Select with descendants, and with several selected (this person among
 * them) the batch unlock and lock.
 */
export function SelectionMenuSection({ individualId, action }: { individualId: string; action: MenuAction }) {
  const { pedigree, selectedIds } = usePedigreeFields("pedigree", "selectedIds");
  const { selectDescendants, selectAncestors, unlockIndividuals, lockIndividuals, unpinIndividuals, startPickingRelatedness, setDescendantsHidden, hidePeople } = usePedigreeStore.getState();
  const batch = selectedIds.length > 1 && selectedIds.includes(individualId);
  const { toUnlock, toLock } = batchLockState(pedigree, batch ? selectedIds : []);
  // Collapse a selection: hide (or show) the descendants of every
  // selected person who has any.
  const { toHide, toShow } = batchCollapseState(pedigree, batch ? selectedIds : []);
  const pinned = batch ? selectedIds.filter(id => pedigree.pinnedPositions?.[id]) : [];
  const hideProblem = batch ? hidingProblem(pedigree, selectedIds) : null;
  return (
    <MenuSection label={batch ? `${selectedIds.length} selected` : "Select"}>
      <MenuItem action="person.selectDescendants"
        onClick={() => action(() => selectDescendants(individualId))}
        title="Select this person, everyone below them and the partners who married in, to move the branch together"
      >
        Select with descendants
      </MenuItem>
      {hasParents(pedigree, individualId) && (
        <MenuItem action="person.selectAncestors"
          onClick={() => action(() => selectAncestors(individualId))}
          title="Select this person and everyone above them, with the partners who married in: what Remove with ancestors would take"
        >
          Select with ancestors
        </MenuItem>
      )}
      {pedigree.individuals.length > 1 && (
        <MenuItem action="person.relatedness"
          onClick={() => action(() => startPickingRelatedness(individualId))}
          title="Click another person to select the two and see their kinship and relationship"
        >
          Relatedness to...
        </MenuItem>
      )}
      {toUnlock.length > 0 && (
        <MenuItem action="people.lock" onClick={() => action(() => unlockIndividuals(toUnlock))} title={BATCH_UNLOCK_TITLE}>
          Unlock {toUnlock.length}
        </MenuItem>
      )}
      {toLock.length > 0 && (
        <MenuItem action="people.lock" onClick={() => action(() => lockIndividuals(toLock))} title={BATCH_LOCK_TITLE}>
          Lock {toLock.length} (return to auto layout)
        </MenuItem>
      )}
      {pinned.length > 0 && (
        <MenuItem action="people.unpin"
          onClick={() => action(() => unpinIndividuals(pinned))}
          title="Put the selected people who were moved by hand back where the layout puts them, without locking anyone"
        >
          Unpin {pinned.length}
        </MenuItem>
      )}
      {batch && (
        <MenuItem action="people.hide"
          onClick={() => action(() => hidePeople(selectedIds))}
          disabled={hideProblem !== null}
          title={hideProblem ?? "Leave the selected people and everyone below them out of the chart, figures and read-only link, for confidentiality. The key says that not all relatives are shown."}
        >
          Hide {selectedIds.length}
        </MenuItem>
      )}
      {toHide.length > 0 && (
        <MenuItem action="people.hideDescendants"
          onClick={() => action(() => setDescendantsHidden(toHide, true))}
          title="Leave everyone below the selected people out of the drawing and exports, without deleting them"
        >
          Hide descendants of {toHide.length}
        </MenuItem>
      )}
      {toShow.length > 0 && (
        <MenuItem action="people.hideDescendants" onClick={() => action(() => setDescendantsHidden(toShow, false))} title="Draw everyone below the selected people again">
          Show descendants of {toShow.length}
        </MenuItem>
      )}
    </MenuSection>
  );
}

/**
 * The items for a multiple selection: each applies to every selected
 * person as one undo step, and is left out when it would change nobody.
 * What applies to several is in `FIELD_TABLE` (`actionInventory.ts`), and the
 * Person tab shows the same flags as a form (`panel/BatchForm.tsx`); items
 * that only make sense for one person (proband, add, sibling order,
 * pregnancy, assisted reproduction) are not offered, each with its reason
 * there. Twins and "Make partners" are in `GroupMenuItems`, for the
 * selections they fit.
 */
export function BatchMenuItems({ ids, action }: { ids: string[]; action: MenuAction }) {
  const pedigree = usePedigreeStore(s => s.pedigree);
  const {
    setAffectedMany, setAffectedUnknownMany, setDeceasedMany, setCarrierStatusMany, setSexMany, setIndividualTagMany, setConditionStatusMany,
    setConsultandMany, setFamilyHistoryUnknownMany, setAdoptedMany, startPickingParentsOf, detachFromParentsMany,
    deleteIndividuals, removeWithDescendants, removeWithAncestors,
  } = usePedigreeStore.getState();
  const st = batchStatus(pedigree, ids);
  const n = st.ids.length;
  const item = (show: boolean, id: ActionId, text: string, fn: () => void, title?: string) =>
    show ? <MenuItem key={text} action={id} onClick={() => action(fn)} title={title}>{text}</MenuItem> : null;
  const consultands = st.consultand;
  const historyUnknown = st.familyHistoryUnknown;
  const withParents = st.ids.filter(id => hasParents(pedigree, id));
  return (
    <>
      <MenuSection label="Status">
        {item(st.affected < n, "people.affected", `Mark ${n} affected`, () => setAffectedMany(st.ids, true), "Shortcut: A")}
        {item(st.affected > 0, "people.affected", `Mark ${n} unaffected`, () => setAffectedMany(st.ids, false), "Shortcut: A")}
        <MenuItem action="people.affectedUnknown"
          onClick={() => action(() => setAffectedUnknownMany(st.ids, st.affectedUnknown < n))}
          checked={st.affectedUnknown === n}
          title={`Draws a ? inside each symbol, and is written as unknown (0) in PED. ${st.affectedUnknown}/${n} marked now`}
        >
          Affected status not known for {n}
        </MenuItem>
        {item(st.deceased < n, "people.deceased", `Mark ${n} deceased`, () => setDeceasedMany(st.ids, true), "Shortcut: D")}
        {item(st.deceased > 0, "people.deceased", `Mark ${n} living`, () => setDeceasedMany(st.ids, false), "Shortcut: D. Also clears their dates of death")}
        {/* With several conditions, carriers are marked per condition below. */}
        {conditionMode(pedigree) !== "per-condition"
          && item(st.carrier.carrier < n, "people.carrier", soleCondition(pedigree) ? `Mark ${n} ${n === 1 ? "carrier" : "carriers"} of ${soleCondition(pedigree)!.label}` : `Mark ${n} carrier`,
            () => setCarrierStatusMany(st.ids, "carrier"))}
        {item(st.carrier.presymptomatic < n, "people.carrier", `Mark ${n} presymptomatic`, () => setCarrierStatusMany(st.ids, "presymptomatic"),
          "Presymptomatic carrier: a vertical line through the symbol (NSGC). Replaces a carrier dot")}
        {item(st.carrier.none < n, "people.carrier", `Clear carrier status of ${n}`, () => setCarrierStatusMany(st.ids, "none"))}
        {item(consultands < n, "people.consultand", `Mark ${n} as consultands`, () => setConsultandMany(st.ids, true),
          "The people seeking counselling: an arrow without the P. Several may come together")}
        {item(consultands > 0, "people.consultand", `Unmark ${n} as consultands`, () => setConsultandMany(st.ids, false))}
        <MenuItem action="people.familyHistoryUnknown"
          onClick={() => action(() => setFamilyHistoryUnknownMany(st.ids, historyUnknown < n))}
          checked={historyUnknown === n}
          title={`Draws a ? above each symbol (NSGC). ${historyUnknown}/${n} marked now`}
        >
          Family history not known for {n}
        </MenuItem>
      </MenuSection>

      <MenuSection label={`Adoption of ${n}`}>
        <div className="flex">
          {([[undefined, "None"], ["in", "In"], ["out", "Out"]] as const).map(([value, text]) => (
            <MenuItem action="people.adoption"
              key={text}
              onClick={() => action(() => setAdoptedMany(st.ids, value))}
              active={st.adopted[value ?? "none"] === n}
              title={value ? `Adopted ${value}: brackets round each symbol, siblings adopted together` : "Not adopted"}
            >
              {text}
            </MenuItem>
          ))}
        </div>
      </MenuSection>

      <MenuSection label={`Parents of ${n}`}>
        <MenuItem action="people.setParents"
          onClick={() => action(() => startPickingParentsOf(st.ids))}
          title="Click one or two existing people on the canvas to be the parents of all the selected people"
        >
          Set parents of {n}...
        </MenuItem>
        {item(withParents.length > 0, "people.detachFromParents", `Detach ${withParents.length} from parents`, () => detachFromParentsMany(withParents),
          "Take the selected people out of their parents' sibships: they become founders, and the parents stay")}
      </MenuSection>

      {conditionMode(pedigree) === "per-condition" && (
        <MenuSection label={`Conditions of ${n}`}>
          {conditionTags(pedigree).flatMap(tag => {
            const c = st.conditions[tag.id]!;
            return [
              item(c.affected < n, "people.condition", `Mark ${n} affected with ${tag.label}`, () => setConditionStatusMany(st.ids, tag.id, "affected")),
              item(c.carrier < n, "people.condition", `Mark ${n} ${n === 1 ? "carrier" : "carriers"} of ${tag.label}`, () => setConditionStatusMany(st.ids, tag.id, "carrier")),
              item(c.none < n, "people.condition", `Clear ${tag.label} from ${n}`, () => setConditionStatusMany(st.ids, tag.id, "none")),
            ];
          })}
        </MenuSection>
      )}

      {menuTags(pedigree).length > 0 && (
        <MenuSection label={`${menuTagsLabel(pedigree)} of ${n}`}>
          {menuTags(pedigree).map(tag => {
            const count = st.tags[tag.id] ?? 0;
            const all = count === n;
            return (
              <MenuItem action="people.tag"
                key={tag.id}
                onClick={() => action(() => setIndividualTagMany(st.ids, tag.id, !all))}
                active={all}
                title={all ? `Remove ${tag.label} from all ${n}` : `Add ${tag.label} to all ${n}`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <MenuSwatch tag={tag} pedigree={pedigree} />
                  {tag.label}
                  {all ? <span className="text-gray-400">✓</span> : count > 0 ? <span className="text-gray-400">{count}/{n}</span> : null}
                </span>
              </MenuItem>
            );
          })}
        </MenuSection>
      )}

      <MenuSection label={`Sex of ${n}`}>
        <div className="flex">
          {(["male", "female", "unknown"] as const).map(sex => {
            const why = batchSexProblem(pedigree, st.ids, sex);
            return (
              <MenuItem action="people.sex"
                key={sex}
                onClick={() => action(() => setSexMany(st.ids, sex))}
                active={st.sex[sex] === n}
                disabled={!!why || st.sex[sex] === n}
                title={why ?? (st.sex[sex] === n ? `All ${n} are already ${sex === "unknown" ? "of unknown sex" : sex}` : undefined)}
              >
                {capitalised(sex)}
              </MenuItem>
            );
          })}
        </div>
      </MenuSection>

      <div className="border-t mt-1 pt-1">
        <MenuItem action="people.delete" onClick={() => action(() => deleteIndividuals(st.ids))} destructive title={DELETE_TITLE}>
          Delete {n}
        </MenuItem>
        <MenuItem action="people.removeWithDescendants"
          onClick={() => action(() => removeWithDescendants(st.ids))}
          destructive
          title={REMOVE_WITH_DESCENDANTS_TITLE}
        >
          Remove {n} with descendants
        </MenuItem>
        <MenuItem action="people.removeWithAncestors"
          onClick={() => action(() => removeWithAncestors(st.ids))}
          destructive
          title={REMOVE_WITH_ANCESTORS_TITLE}
        >
          Remove {n} with ancestors
        </MenuItem>
      </div>
    </>
  );
}
