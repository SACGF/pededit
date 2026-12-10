import { selectedPair, usePedigreeFields } from "../store/usePedigreeStore";
import { BATCH_LOCK_TITLE, BATCH_UNLOCK_TITLE, batchLockState } from "../pedigree/selection";
import { kinshipOf, kinshipXOf, formatCoefficient, degreeOfRelationship } from "../pedigree/relatedness";
import { ALSO_RELATED_OTHERWISE, nameRelationship, pairLabels } from "../pedigree/relationship";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { capitalised } from "../utils/text";
import { coupleOfPair, personCouples } from "../pedigree/partners";
import { MoreMenu } from "../pedigree/nodes/MoreMenu";
import { CoupleBlock } from "./panel/CoupleSections";
import { BatchForm } from "./panel/BatchForm";
import { actionAttrs, type ControlAction } from "../pedigree/actionInventory";

/**
 * The Person tab with several people selected (the tab itself says how
 * many, as "People (3)"): the form of what can be recorded for all of them
 * (`panel/BatchForm.tsx`), for two their relatedness and, when they are
 * partners, that couple's fields, then the actions: the batch lock / unlock
 * and a "More" button opening the same menu as right-clicking one of them
 * (so the U-shape view, which has no menus on the chart, reaches every
 * batch edit).
 */
export function SelectionPanel({ onManageTags }: { onManageTags?: () => void }) {
  const { pedigree, selectedId, selectedIds, setSelectedId, unlockIndividuals, lockIndividuals } = usePedigreeFields("pedigree", "selectedId", "selectedIds", "setSelectedId", "unlockIndividuals", "lockIndividuals");
  const { toUnlock, toLock } = batchLockState(pedigree, selectedIds);
  const moveable = pedigree.canvasSettings?.nodesMoveable ?? false;
  const pair = selectedPair({ selectedId, selectedIds });
  // Both partners of a couple: the couple's own fields too (#243).
  const pairCouple = coupleOfPair(pedigree, selectedIds);
  const couple = pairCouple && personCouples(pedigree, selectedIds[0]!).find(c => c.partnershipId === pairCouple.id);

  return (
    <div className="space-y-3" data-selection-panel>
      <BatchForm ids={selectedIds} onManageTags={onManageTags} />
      {pair && <PairRelatedness pedigree={pedigree} a={pair[0]} b={pair[1]} />}
      {couple && (
        <CoupleBlock partnershipId={couple.partnershipId} label={couple.label} partner={couple.phrase} fromId={selectedIds[0]} consanguineous />
      )}
      <div className="border-t pt-3 flex flex-col items-start gap-1">
        {toUnlock.length > 0 && (
          <PanelButton action="people.lock" onClick={() => unlockIndividuals(toUnlock)} title={BATCH_UNLOCK_TITLE}>
            Unlock {toUnlock.length}
          </PanelButton>
        )}
        {toLock.length > 0 && (
          <PanelButton action="people.lock" onClick={() => lockIndividuals(toLock)} title={BATCH_LOCK_TITLE}>
            Lock {toLock.length} (return to auto layout)
          </PanelButton>
        )}
        {moveable && toLock.length === 0 && (
          <p className="text-xs text-gray-400">Every node is moveable (Settings).</p>
        )}
        {selectedId && (
          <MoreMenu
            individualId={selectedId}
            triggerClassName="text-xs border rounded px-2 py-1 hover:bg-gray-100"
          >
            More
          </MoreMenu>
        )}
        <PanelButton action="chrome" onClick={() => setSelectedId(null)} title="Escape">
          Clear selection
        </PanelButton>
      </div>
      <p className="text-[10px] text-gray-500">
        Drag any unlocked one to move them together. Shift+click or Ctrl+click adds or removes
        someone; Shift+drag on the canvas selects an area.
      </p>
    </div>
  );
}

function PanelButton({ onClick, title, action, children }: { onClick: () => void; title?: string; action: ControlAction; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      {...actionAttrs(action)}
      title={title}
      className="px-2 py-1 text-xs border border-gray-300 rounded hover:bg-gray-50"
    >
      {children}
    </button>
  );
}

/**
 * Exactly two selected: how they are related, for any two people, not
 * only partners. The relationship is named when the drawn tree gives one
 * name (`nameRelationship`), with "and related in other ways too" when they
 * are closer than it says; otherwise the coefficient and its degree say how
 * close they are.
 */
function PairRelatedness({ pedigree, a, b }: { pedigree: Pedigree; a: string; b: string }) {
  const kinship = kinshipOf(pedigree).kinship(a, b);
  const kinshipX = kinshipXOf(pedigree).kinship(a, b);
  const named = nameRelationship(pedigree, a, b, kinship);
  const related = kinship > 0;
  const label = pairLabels(pedigree, a, b);

  return (
    <div className="border-t pt-3 space-y-1.5 text-xs text-gray-600" data-testid="pair-relatedness">
      <div className="text-xs font-medium text-gray-500 uppercase tracking-wide">Relatedness</div>
      <p data-testid="pair-relationship" className="text-sm text-gray-800">
        {named
          ? `${capitalised(label[named.subjectId])} is ${label[named.objectId]}'s ${named.term}${named.extra ? ALSO_RELATED_OTHERWISE : ""}.`
          : related
            ? `${capitalised(label[a])} and ${label[b]} are related in more than one way.`
            : `${capitalised(label[a])} and ${label[b]} are not related through anyone drawn.`}
      </p>
      {related && (
        <>
          <div data-testid="pair-kinship" title="The chance that a gene picked at random from each of them is the same copy inherited from a common ancestor. It would be the inbreeding coefficient of a child of theirs.">
            Kinship <span className="font-medium">{formatCoefficient(kinship)}</span>
          </div>
          <div data-testid="pair-kinship-x" title="The same for the X chromosome, which matters for X-linked conditions.">
            X-linked kinship <span className="font-medium">{Number.isNaN(kinshipX) ? "unknown (a sex is not recorded)" : formatCoefficient(kinshipX)}</span>
          </div>
          <div className="text-[10px] text-gray-500">{capitalised(degreeOfRelationship(kinship) ?? "")}.</div>
        </>
      )}
    </div>
  );
}
