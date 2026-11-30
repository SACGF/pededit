import type { Adoption } from "@pedigree-editor/layout-engine";
import { usePedigreeFields } from "@/store/usePedigreeStore";
import { ConditionsAndTags } from "@/components/ConditionsAndTags";
import { ADOPTION_OPTIONS } from "@/pedigree/adoption";
import { PRESYMPTOMATIC_TITLE, batchStatus, batchTagRows, shared, sharedValue } from "@/pedigree/batch";
import { conditionMode } from "@/pedigree/conditions";
import { CheckboxRow, Field, MIXED, MixedOption, SELECT } from "./fields";
import { CarrierSelect, SexControl } from "./StatusControls";

/**
 * The Person tab's form for several selected people: what one person's form
 * (`PersonForm`) records that can be the same for all of them, in the same
 * order and with the same controls. A control they differ on is mixed (a
 * dash in a checkbox, "Mixed" in a select, no sex pressed), and a choice
 * applies to everyone as one undo step.
 *
 * Which flags are here is `FLAG_TABLE` (`pedigree/actionInventory.ts`), the
 * list the more menu's batch items come from. Left out is what is one
 * person's own: name, dates, age, age of onset, notes, evaluations, the
 * proband, pregnancy / loss, gender identity (no batch edit exists), donor,
 * surrogate and social parents. Twins, parents and removal are actions of
 * the more menu, as they are for one person.
 *
 * With any condition defined, conditions are recorded in "Conditions and
 * tags", as on one person's form, so the plain Affected box and Carrier
 * select show only for a pedigree with none. The more menu keeps "Mark N
 * affected" for the plain flag.
 */
export function BatchForm({ ids, onManageTags }: { ids: string[]; onManageTags?: () => void }) {
  const {
    pedigree, setSexMany, setAffectedMany, setCarrierStatusMany, setPresymptomaticMany, setDeceasedMany,
    setFamilyHistoryUnknownMany, setConsultandMany, setConditionStatusMany, setIndividualTagMany, setAdoptedMany,
  } = usePedigreeFields(
    "pedigree", "setSexMany", "setAffectedMany", "setCarrierStatusMany", "setPresymptomaticMany", "setDeceasedMany",
    "setFamilyHistoryUnknownMany", "setConsultandMany", "setConditionStatusMany", "setIndividualTagMany", "setAdoptedMany",
  );
  const st = batchStatus(pedigree, ids);
  const n = st.ids.length;
  /** A checkbox for all `n`: ticked when all have it, mixed when some do. */
  const box = (name: string, label: string, count: number, set: (on: boolean) => void, title?: string) => (
    <CheckboxRow
      name={name}
      label={label}
      title={title}
      checked={shared(count, n) === "all"}
      mixed={shared(count, n) === "mixed"}
      onChange={set}
    />
  );
  const adopted = sharedValue(st.adopted, n);

  return (
    <div className="space-y-4" data-testid="batch-form">
      <div className="space-y-2">
        <SexControl ids={st.ids} sex={sharedValue(st.sex, n)} onSex={sex => setSexMany(st.ids, sex)} />

        <div className="text-xs text-gray-600 space-y-1" data-testid="batch-status">
          {conditionMode(pedigree) === "plain" ? (
            <>
              {box("affected", "Affected", st.affected, on => setAffectedMany(st.ids, on))}
              <CarrierSelect status={sharedValue(st.carrier, n)} onChange={status => setCarrierStatusMany(st.ids, status)} />
            </>
          ) : (
            box("presymptomatic", "Presymptomatic (vertical line)", st.carrier.presymptomatic, on => setPresymptomaticMany(st.ids, on), PRESYMPTOMATIC_TITLE)
          )}
          {box("deceased", "Deceased", st.deceased, on => setDeceasedMany(st.ids, on), "Unticking also clears their dates of death")}
          {box("familyHistoryUnknown", "Family history not known", st.familyHistoryUnknown, on => setFamilyHistoryUnknownMany(st.ids, on), "Draws a ? above each symbol (NSGC)")}
          {box("consultand", "Consultand", st.consultand, on => setConsultandMany(st.ids, on), "The people seeking counselling: an arrow without the P. Several may come together")}
        </div>
      </div>

      <ConditionsAndTags
        pedigree={pedigree}
        {...batchTagRows(st)}
        onConditionState={(tagId, state) => setConditionStatusMany(st.ids, tagId, state)}
        onToggleTag={(tagId, on) => setIndividualTagMany(st.ids, tagId, on)}
        onManageTags={onManageTags}
      />

      <div className="border-t pt-3">
        <Field inline label="Adoption">
          <select
            value={adopted ?? MIXED}
            aria-label="Adoption"
            onChange={e => setAdoptedMany(st.ids, e.target.value === "none" ? undefined : e.target.value as Adoption)}
            className={SELECT}
          >
            {adopted === null && <MixedOption />}
            <option value="none">None</option>
            {ADOPTION_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      </div>
    </div>
  );
}
