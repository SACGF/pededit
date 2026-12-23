import { useState, type ReactNode } from "react";
import type { Sex } from "@pedigree-editor/layout-engine";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { usePedigreeStore, usePedigreeFields } from "../../store/usePedigreeStore";
import { useSmallScreen } from "../../hooks/useSmallScreen";
import { LIFE_STATUS_LOCKED_TITLE, LIFE_STATUS_OPTIONS, NO_CHILDREN_TITLE, NO_PARTNER_TITLE, lifeStatusLocked } from "../lifeStatus";
import { probandTitle } from "../proband";
import { DELETE_TITLE, REMOVE_WITH_ANCESTORS_TITLE, REMOVE_WITH_DESCENDANTS_TITLE } from "../removal";
import { ADOPTION_OPTIONS } from "../adoption";
import { addDonorProblem, addSurrogateProblem, donorOf, removeSurrogateProblem } from "../assistedEdits";
import { moveSiblingProblem } from "../actionInventory";
import { ADD_PARENTS_HAS_PARENTS, ADD_SIBLING_NEEDS_PARENTS } from "../personActions";
import { PROVEN_TITLE, ZYGOSITY_OPTIONS, adjacentSibling, twinSetOf, twinSetProblem } from "../twins";
import { hasDescendants, hidingProblem } from "../collapse";
import { PRESYMPTOMATIC_TITLE, batchSexProblem, carrierStatusOf } from "../batch";
import { CONDITION_NOT_RECORDED, affectedControlOn, affectedStatusOf, conditionMode, conditionStateOf, conditionTags, soleCondition } from "../conditions";
import { coupleOfPair, personCouples } from "../partners";
import { hasParents, parentCoupleOf } from "../graph";
import { capitalised } from "../../utils/text";
import { ConditionItemLabel, MenuGroup, MenuItem, MenuSection, MenuSwatch, menuAction, menuTags, menuTagsLabel } from "./menuParts";
import { CoupleMenuItems } from "./CoupleMenuItems";
import { AddChildrenPanel } from "./AddChildrenPanel";
import { BatchMenuItems, SelectionMenuSection } from "./BatchMenuItems";
import { GroupMenuItems } from "./GroupMenuItems";

interface MoreMenuProps {
  individualId: string;
  /**
   * Called whenever the menu closes. The menu is portalled, so after an item
   * removes it from under the cursor the hover pill gets no mouseleave; the
   * pill uses this to hide itself.
   */
  onClose?: () => void;
  /** The trigger's classes and content, in place of the pill's "···". */
  triggerClassName?: string;
  children?: ReactNode;
}

/**
 * A menu scrolls down, never sideways: it is `w-44`, or as wide as its widest
 * row that cannot wrap (`min-w-min`: the "Brother  Sister  Unknown" row).
 * The stable gutter counts a scrollbar that takes room (Linux, Windows) in
 * that width, so the bar does not cover the rows' right ends.
 */
const MENU_BASE_CLASS = "w-44 min-w-min p-1 overflow-y-auto [scrollbar-gutter:stable]";
/** Gap (px) Radix keeps between a menu and the window's edges. */
const MENU_EDGE_GAP = 8;
/** As tall as the window less the gap at top and bottom. Written out (16px is twice `MENU_EDGE_GAP`): Tailwind reads whole class names. */
const MENU_FULL_HEIGHT_CLASS = "max-h-[calc(100dvh-16px)]";

/**
 * Where a popover holding `MoreMenuItems` or `CoupleMenuItems` opens, and
 * how tall it may be. The list is long (a person in a couple has about 50
 * items, most of them folded away), so on a window it opens beside what
 * was clicked and may take the whole height: Radix slides it up when it
 * would run off the bottom, which it cannot do for a popover that opens
 * below. On a small screen there is no room beside, so it opens below (or
 * above) and scrolls in the room Radix finds there.
 */
export function useMenuPlacement(beside: "left" | "right" = "right") {
  const small = useSmallScreen();
  return small
    ? { side: "bottom" as const, collisionPadding: MENU_EDGE_GAP, className: `${MENU_BASE_CLASS} max-h-(--radix-popover-content-available-height)` }
    : { side: beside, align: "start" as const, collisionPadding: MENU_EDGE_GAP, className: `${MENU_BASE_CLASS} ${MENU_FULL_HEIGHT_CLASS}` };
}

/** The "···" button in the hover pill and the menu it opens. */
export function MoreMenu({ individualId, onClose, triggerClassName, children }: MoreMenuProps) {
  const [open, setOpen] = useState(false);
  const placement = useMenuPlacement();

  function close() {
    setOpen(false);
    onClose?.();
  }

  return (
    <Popover open={open} onOpenChange={(o) => { if (o) setOpen(true); else close(); }}>
      <PopoverTrigger asChild>
        <button
          title="More options"
          data-chrome=""
          onClick={(e) => e.stopPropagation()}
          aria-label="More options"
          className={triggerClassName ?? "px-1.5 py-0.5 rounded-full text-[10px] leading-none hover:bg-gray-100 transition-colors pointer-coarse:px-2.5 pointer-coarse:py-2 pointer-coarse:text-xs"}
        >
          {children ?? "···"}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        {...placement}
        onClick={(e) => e.stopPropagation()}
      >
        <MoreMenuItems individualId={individualId} onDone={close} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * A couple's menu behind a "More" button: the Person tab's couple blocks
 * (#243), so the couple's items are reached there as from the couple line.
 */
export function CoupleMoreMenu({ partnershipId, fromId }: { partnershipId: string; fromId?: string }) {
  const [open, setOpen] = useState(false);
  const placement = useMenuPlacement("left");
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="More for this couple"
          aria-label="More for this couple"
          data-couple-more={partnershipId}
          data-chrome=""
          className="shrink-0 px-1.5 border rounded text-[10px] leading-4 text-gray-600 hover:bg-gray-100"
        >
          More
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" {...placement}>
        <CoupleMenuItems partnershipId={partnershipId} fromId={fromId} onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * Everything the more menu offers for one person. The hover pill's "···"
 * and the right-click menu both show this list, so an item added here
 * appears in both. `onDone` closes whichever popover holds it.
 */
export function MoreMenuItems({ individualId, onDone }: { individualId: string; onDone: () => void }) {
  const [showAddChildren, setShowAddChildren] = useState(false);
  const { pedigree, selectedIds } = usePedigreeFields("pedigree", "selectedIds");
  // Actions never change, so they are read once rather than subscribed to.
  const {
    addPartner, addChildren, addParent, addSibling, removeDonor, removeSurrogate, startPickingChildOf, setAffected, setAffectedUnknown, setDeceased, setCarrier, setPresymptomatic, setProband, setConsultand,
    setFamilyHistoryUnknown, setSex, setLifeStatus, moveSibLeft, moveSibRight, deleteIndividual, unpinIndividual,
    setIndividualTag, setConditionStatus, setAdopted, addDonor, addSurrogate, setTwins, setTwinsProven, removeTwin,
    removeWithDescendants, removeWithAncestors, setDescendantsHidden, hidePeople, startPickingParents, startPickingPartner,
    startPickingDonor, startPickingSurrogate, detachFromParents,
  } = usePedigreeStore.getState();

  const individual = pedigree.individuals.find(i => i.id === individualId);
  if (!individual) return null;

  // Several selected, this person among them: the menu acts on all of
  // them, and only offers what applies to a group.
  const action = menuAction(onDone);

  if (selectedIds.length > 1 && selectedIds.includes(individualId)) {
    // The two partners of a couple: selecting both is another way to reach
    // what the couple line's menu offers.
    const couple = coupleOfPair(pedigree, selectedIds);
    return (
      <>
        <SelectionMenuSection individualId={individualId} action={action} />
        {couple && <CoupleMenuItems partnershipId={couple.id} onDone={onDone} />}
        <GroupMenuItems ids={selectedIds} action={action} />
        <BatchMenuItems ids={selectedIds} action={action} />
      </>
    );
  }

  const isPinned = !!pedigree.pinnedPositions?.[individualId];
  const hasParentsAlready = hasParents(pedigree, individualId);
  // A gamete donation pair is not a relationship and has no couple line, so none of the couple items apply.
  const couples = personCouples(pedigree, individualId).filter(c => !c.donorPair);
  // Twins: the current set, or the sibling drawn next to this person to pair with.
  const twin = twinSetOf(pedigree, individualId);
  const twinPartnership = parentCoupleOf(pedigree, individualId);
  const twinMembers = twin?.set.members ?? [individualId, adjacentSibling(pedigree, individualId) ?? ""].filter(Boolean);
  const isLifeStatusLocked = lifeStatusLocked(pedigree, individual);

  // Partners may share a sex; a child's two genetic parents may not.
  const sexProblem = (sex: Sex) => individual.sex === sex ? null : batchSexProblem(pedigree, [individualId], sex);

  const hideProblem = hidingProblem(pedigree, [individualId]);
  return (
      <>
        <SelectionMenuSection individualId={individualId} action={action} />
        <MenuSection label="Add">
          <MenuItem action="person.addPartner"
            onClick={() => action(() => addPartner(individualId))}
            disabled={!!individual.lifeStatus}
            title={individual.lifeStatus ? NO_PARTNER_TITLE : undefined}
          >
            Add partner
          </MenuItem>
          {pedigree.individuals.length > 1 && (
            <MenuItem action="person.addExistingPartner"
              onClick={() => action(() => startPickingPartner(individualId))}
              disabled={!!individual.lifeStatus}
              title={individual.lifeStatus
                ? NO_PARTNER_TITLE
                : "Click someone already on the tree to make them this person's partner, for example a relative"}
            >
              Add existing partner...
            </MenuItem>
          )}
          <MenuItem action="person.addParents"
            onClick={() => action(() => addParent(individualId, "male"))}
            disabled={hasParentsAlready}
            title={hasParentsAlready ? ADD_PARENTS_HAS_PARENTS : "Add a father and a mother above this person"}
          >
            Add parents
          </MenuItem>
          <MenuItem action="person.addChildren"
            onClick={() => setShowAddChildren(v => !v)}
            active={showAddChildren}
            disabled={!!individual.lifeStatus}
            title={individual.lifeStatus ? NO_CHILDREN_TITLE : undefined}
          >
            Add children...
          </MenuItem>
          {showAddChildren && !individual.lifeStatus && (
            <AddChildrenPanel
              action="person.addChildren"
              individualId={individualId}
              onAdd={(sex, count, partnershipId) => action(() => addChildren(individualId, count, sex, partnershipId))}
            />
          )}
          {pedigree.individuals.length > 1 && (
            <MenuItem action="person.addExistingChild"
              onClick={() => action(() => startPickingChildOf(individualId))}
              disabled={!!individual.lifeStatus}
              title={individual.lifeStatus
                ? NO_CHILDREN_TITLE
                : "Click someone already on the tree to make them this person's child. With no partner, an unknown partner is added, as Set parents does"}
            >
              Add existing child...
            </MenuItem>
          )}
          <div className="px-2 pt-1 text-[10px] text-gray-400">Add sibling</div>
          <div className="flex" data-add-sibling>
            {([["male", "Brother"], ["female", "Sister"], ["unknown", "Unknown"]] as const).map(([sex, text]) => (
              <MenuItem action="person.addSibling"
                key={sex}
                onClick={() => action(() => addSibling(individualId, sex))}
                disabled={!hasParentsAlready}
                title={hasParentsAlready ? `Add a ${sex === "unknown" ? "sibling of unknown sex" : text.toLowerCase()}` : ADD_SIBLING_NEEDS_PARENTS}
              >
                {text}
              </MenuItem>
            ))}
          </div>
          <MenuItem action="person.setParents"
            onClick={() => action(() => startPickingParents(individualId))}
            title={hasParentsAlready ? "Click existing people on the canvas to replace the current parents" : "Click one or two existing people on the canvas to be the parents"}
          >
            {hasParentsAlready ? "Replace parents..." : "Set parents..."}
          </MenuItem>
          {hasParentsAlready && (
            <MenuItem action="person.detachFromParents"
              onClick={() => action(() => detachFromParents(individualId))}
              title="Take this person out of their parents' sibship: they become a founder, and the parents stay"
            >
              Detach from parents
            </MenuItem>
          )}
        </MenuSection>

        <MenuSection label="Sibling order">
          <div className="flex">
            <MenuItem action="person.moveSibling"
              onClick={() => action(() => moveSibLeft(individualId))}
              disabled={!!moveSiblingProblem(pedigree, individualId, -1)}
              title={moveSiblingProblem(pedigree, individualId, -1) ?? undefined}
            >
              Move left
            </MenuItem>
            <MenuItem action="person.moveSibling"
              onClick={() => action(() => moveSibRight(individualId))}
              disabled={!!moveSiblingProblem(pedigree, individualId, 1)}
              title={moveSiblingProblem(pedigree, individualId, 1) ?? undefined}
            >
              Move right
            </MenuItem>
          </div>
        </MenuSection>

        <MenuSection label="Status">
          <MenuItem action="person.affected" onClick={() => action(() => setAffected(individualId, !affectedControlOn(individual, pedigree)))}>
            {affectedControlOn(individual, pedigree) ? "Mark unaffected" : "Mark affected"}
          </MenuItem>
          <MenuItem action="person.affectedUnknown"
            onClick={() => action(() => setAffectedUnknown(individualId, affectedStatusOf(individual, pedigree) !== "unknown"))}
            title="Draws a ? inside the symbol, and is written as unknown (0) in PED"
            checked={affectedStatusOf(individual, pedigree) === "unknown"}
          >
            Affected status not known
          </MenuItem>
          <MenuItem action="person.deceased" onClick={() => action(() => setDeceased(individualId, !individual.deceased))}>
            {individual.deceased ? "Mark living" : "Mark deceased"}
          </MenuItem>
          {/* With one condition, carrier is a carrier of it; with several, a plain flag the Conditions section replaces. */}
          {(() => {
            const isCarrierNow = carrierStatusOf(individual, pedigree) === "carrier";
            const sole = soleCondition(pedigree);
            const what = sole ? `carrier of ${sole.label}` : conditionMode(pedigree) === "per-condition" ? `carrier ${CONDITION_NOT_RECORDED}` : "carrier";
            if (conditionMode(pedigree) === "per-condition" && !individual.carrier) return null;
            return (
              <MenuItem action="person.carrier" onClick={() => action(() => setCarrier(individualId, !isCarrierNow))}>
                {isCarrierNow ? `Unmark ${what}` : `Mark ${what}`}
              </MenuItem>
            );
          })()}
          <MenuItem action="person.presymptomatic"
            onClick={() => action(() => setPresymptomatic(individualId, !individual.presymptomatic))}
            title={PRESYMPTOMATIC_TITLE}
            checked={!!individual.presymptomatic}
          >
            Presymptomatic carrier
          </MenuItem>
          <MenuItem action="person.proband" onClick={() => action(() => setProband(individualId))} title={probandTitle(pedigree, individual)}>
            {individual.proband ? "Unmark proband" : "Mark as proband"}
          </MenuItem>
          <MenuItem action="person.consultand"
            onClick={() => action(() => setConsultand(individualId, !individual.consultand))}
            title="The person seeking counselling: an arrow without the P. A proband who is also the consultand keeps the P."
          >
            {individual.consultand ? "Unmark consultand" : "Mark as consultand"}
          </MenuItem>
          <MenuItem action="person.familyHistoryUnknown"
            onClick={() => action(() => setFamilyHistoryUnknown(individualId, !individual.familyHistoryUnknown))}
            title="Draws a ? above the symbol (NSGC)"
            checked={!!individual.familyHistoryUnknown}
          >
            Family history not known
          </MenuItem>
        </MenuSection>

        {conditionMode(pedigree) === "per-condition" && (
          <MenuSection label="Conditions">
            {conditionTags(pedigree).flatMap(tag => {
              const state = conditionStateOf(individual, tag.id);
              return [
                <MenuItem action="person.condition"
                  key={`${tag.id}-a`} checked={state === "affected"}
                  onClick={() => action(() => setConditionStatus(individualId, tag.id, state === "affected" ? "none" : "affected"))}
                >
                  <ConditionItemLabel tag={tag} pedigree={pedigree} text={`Affected with ${tag.label}`} />
                </MenuItem>,
                <MenuItem action="person.condition"
                  key={`${tag.id}-c`} checked={state === "carrier"}
                  onClick={() => action(() => setConditionStatus(individualId, tag.id, state === "carrier" ? "none" : "carrier"))}
                >
                  <ConditionItemLabel tag={tag} pedigree={pedigree} carrier text={`Carrier of ${tag.label}`} />
                </MenuItem>,
              ];
            })}
          </MenuSection>
        )}

        {menuTags(pedigree).length > 0 && (
          <MenuSection label={menuTagsLabel(pedigree)}>
            {menuTags(pedigree).map(tag => {
              const on = individual.tags?.includes(tag.id) ?? false;
              return (
                <MenuItem action="person.tag"
                  key={tag.id}
                  onClick={() => action(() => setIndividualTag(individualId, tag.id, !on))}
                  active={on}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <MenuSwatch tag={tag} pedigree={pedigree} />
                    {tag.label}
                    {on && <span className="text-gray-400">✓</span>}
                  </span>
                </MenuItem>
              );
            })}
          </MenuSection>
        )}

        <MenuSection label="Sex">
          <div className="flex">
          {(["male", "female", "unknown"] as const).map(sex => (
            <MenuItem action="person.sex"
              key={sex}
              onClick={() => action(() => setSex(individualId, sex))}
              active={individual.sex === sex}
              disabled={!!sexProblem(sex)}
              title={sexProblem(sex) ?? undefined}
            >
              {capitalised(sex)}
            </MenuItem>
          ))}
          </div>
        </MenuSection>

        {twinPartnership && twinMembers.length >= 2 && (
          <MenuGroup label="Twins" defaultOpen={!!twin}>
            <MenuItem action="person.notTwin" onClick={() => action(() => removeTwin(individualId))} active={!twin}>
              Not a twin
            </MenuItem>
            {ZYGOSITY_OPTIONS.map(o => {
              const why = twinSetProblem(pedigree, twinPartnership.id, twinMembers, o.value);
              return (
                <MenuItem action="person.twins"
                  key={o.value}
                  onClick={() => action(() => setTwins(twinPartnership.id, twinMembers, o.value))}
                  active={twin?.set.zygosity === o.value}
                  disabled={!!why}
                  title={why ?? (twin ? undefined : "Pairs with the sibling drawn next to this person; pick others on the Person tab")}
                >
                  {o.label}
                </MenuItem>
              );
            })}
            {twin && twin.set.zygosity !== "unknown" && (
              <MenuItem
                action="person.twinsProven"
                onClick={() => action(() => setTwinsProven(individualId, !twin.set.proven))}
                checked={!!twin.set.proven}
                title={PROVEN_TITLE}
              >
                Zygosity proven
              </MenuItem>
            )}
          </MenuGroup>
        )}

        <MenuSection label="Adoption">
          <div className="flex">
            <MenuItem action="person.adoption" onClick={() => action(() => setAdopted(individualId, undefined))} active={!individual.adopted}>
              None
            </MenuItem>
            {ADOPTION_OPTIONS.map(o => (
              <MenuItem action="person.adoption"
                key={o.value}
                onClick={() => action(() => setAdopted(individualId, o.value))}
                active={individual.adopted === o.value}
              >
                {o.value === "in" ? "In" : "Out"}
              </MenuItem>
            ))}
          </div>
        </MenuSection>

        <MenuGroup label="Assisted reproduction" defaultOpen={!!donorOf(pedigree, individualId) || !removeSurrogateProblem(pedigree, individualId)}>
          {([["sperm", "Add sperm donor"], ["egg", "Add egg donor"]] as const).map(([gamete, text]) => {
            const why = addDonorProblem(pedigree, individualId, gamete);
            return (
              <div key={gamete}>
                <MenuItem action="person.addDonor"
                  onClick={() => action(() => addDonor(individualId, gamete))}
                  disabled={!!why}
                  title={why ?? `This person was conceived with donor ${gamete}: the donor (D) becomes the genetic parent, and the parent they replace keeps a line to this person`}
                >
                  {text}
                </MenuItem>
                {pedigree.individuals.length > 1 && (
                  <MenuItem action="person.addExistingDonor"
                    onClick={() => action(() => startPickingDonor(individualId, gamete))}
                    disabled={!!why}
                    title={why ?? `Click someone already on the tree who gave the ${gamete}, for example a relative`}
                  >
                    Existing {gamete} donor...
                  </MenuItem>
                )}
              </div>
            );
          })}
          {donorOf(pedigree, individualId) && (
            <MenuItem action="person.removeDonor"
              onClick={() => action(() => { const why = removeDonor(individualId); if (why) usePedigreeStore.getState().setNotice({ kind: "error", text: why }); })}
              title="The parent the donor replaced is the genetic parent again; a donor added here with nothing recorded goes"
            >
              Remove donor
            </MenuItem>
          )}
          {(() => {
            const why = addSurrogateProblem(pedigree, individualId);
            return (
              <>
                <MenuItem action="person.addSurrogate"
                  onClick={() => action(() => addSurrogate(individualId))}
                  disabled={!!why}
                  title={why ?? "A surrogate (S) carried this pregnancy: drawn with a solid line to this person, not a parent for kinship"}
                >
                  Add surrogate
                </MenuItem>
                {pedigree.individuals.length > 1 && (
                  <MenuItem action="person.addExistingSurrogate"
                    onClick={() => action(() => startPickingSurrogate(individualId))}
                    disabled={!!why}
                    title={why ?? "Click a woman already on the tree who carried this pregnancy, for example a relative"}
                  >
                    Existing surrogate...
                  </MenuItem>
                )}
                {!removeSurrogateProblem(pedigree, individualId) && (
                  <MenuItem action="person.removeSurrogate"
                    onClick={() => action(() => removeSurrogate(individualId))}
                    title="Nobody is recorded as the surrogate; a mother who carried the child before carries it again"
                  >
                    Remove surrogate
                  </MenuItem>
                )}
              </>
            );
          })()}
        </MenuGroup>

        <MenuGroup label="Pregnancy / loss" defaultOpen={!!individual.lifeStatus}>
          <MenuItem action="person.lifeStatus"
            onClick={() => action(() => setLifeStatus(individualId, undefined))}
            active={!individual.lifeStatus}
          >
            None
          </MenuItem>
          {LIFE_STATUS_OPTIONS.map(o => (
            <MenuItem action="person.lifeStatus"
              key={o.value}
              onClick={() => action(() => setLifeStatus(individualId, o.value))}
              active={individual.lifeStatus === o.value}
              disabled={isLifeStatusLocked}
              title={isLifeStatusLocked ? LIFE_STATUS_LOCKED_TITLE : undefined}
            >
              {o.label}
            </MenuItem>
          ))}
        </MenuGroup>

        {couples.map(c => (
          <CoupleMenuItems key={c.partnershipId} partnershipId={c.partnershipId} fromId={individualId} folded onDone={onDone} />
        ))}

        {(individual.descendantsHidden || hasDescendants(pedigree, individualId)) && (
          <div className="border-t mt-1 pt-1">
            <MenuItem action="person.hideDescendants"
              onClick={() => action(() => setDescendantsHidden([individualId], !individual.descendantsHidden))}
              title={individual.descendantsHidden
                ? "Draw everyone below this person again"
                : "Leave everyone below this person out of the drawing and exports, without deleting them"}
            >
              {individual.descendantsHidden ? "Show descendants" : "Hide descendants"}
            </MenuItem>
          </div>
        )}

        <div className="border-t mt-1 pt-1">
          <MenuItem action="person.hide"
            onClick={() => action(() => hidePeople([individualId]))}
            disabled={hideProblem !== null}
            title={hideProblem ?? "Leave this person and everyone below them out of the chart, figures and read-only link, for confidentiality. The key says that not all relatives are shown."}
          >
            Hide person
          </MenuItem>
        </div>

        <div className="border-t mt-1 pt-1">
          <MenuItem action="person.delete"
            onClick={() => action(() => deleteIndividual(individualId))}
            destructive
            title={DELETE_TITLE}
          >
            Delete
          </MenuItem>
          <MenuItem action="person.removeWithDescendants"
            onClick={() => action(() => removeWithDescendants([individualId]))}
            destructive
            title={REMOVE_WITH_DESCENDANTS_TITLE}
          >
            Remove with descendants
          </MenuItem>
          <MenuItem action="person.removeWithAncestors"
            onClick={() => action(() => removeWithAncestors([individualId]))}
            destructive
            title={REMOVE_WITH_ANCESTORS_TITLE}
          >
            Remove with ancestors
          </MenuItem>
        </div>

        {isPinned && (
          <div className="border-t mt-1 pt-1">
            <MenuItem action="person.unpin" onClick={() => action(() => unpinIndividual(individualId))}>
              Unpin position
            </MenuItem>
          </div>
        )}
      </>
  );
}
