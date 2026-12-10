import type { Sex } from "@pedigree-editor/layout-engine";
import { usePedigreeStore } from "@/store/usePedigreeStore";
import { batchSexProblem, type CarrierStatus } from "@/pedigree/batch";
import { notationOf } from "@/pedigree/notation";
import { capitalised } from "@/utils/text";
import { MIXED, MixedOption } from "./fields";
import { actionAttrs, type ControlAction } from "@/pedigree/actionInventory";

// The Person tab's controls that one person's form (`PersonForm`) and the
// form for several selected people (`BatchForm`) both draw.

const SEXES = ["male", "female", "unknown"] as const;

/**
 * Sex, with the more menu's rules: a choice `batchSexProblem` refuses
 * is greyed out, and the reason is its tooltip, so it shows only when someone
 * reaches for that choice. `aria-disabled` rather than `disabled`, because a
 * disabled button gets no hover in some browsers and so no tooltip. `sex` is
 * null for several people who differ: no button is pressed.
 */
export function SexControl({ ids, sex, atBirth, onSex, action }: { ids: string[]; sex: Sex | null; atBirth?: boolean; onSex: (sex: Sex) => void; action: "person.sex" | "people.sex" }) {
  const pedigree = usePedigreeStore(s => s.pedigree);
  const problemOf = (s: Sex) => sex === s ? null : batchSexProblem(pedigree, ids, s);
  // Full width, with no label column: three buttons do not fit beside one.
  return (
    <div className="space-y-1 text-xs text-gray-600" {...actionAttrs(action)}>
      {atBirth && <div>Sex assigned at birth</div>}
      <div className="flex">
        <div className="flex flex-1 border rounded overflow-hidden" role="group" aria-label={atBirth ? "Sex assigned at birth" : "Sex"}>
          {SEXES.map(s => (
            <button
              key={s}
              type="button"
              data-sex={s}
              aria-pressed={sex === s}
              aria-disabled={!!problemOf(s) || undefined}
              title={problemOf(s) ?? undefined}
              onClick={() => { if (sex !== s && !problemOf(s)) onSex(s); }}
              className={`flex-1 px-1 h-6 text-xs border-l first:border-l-0 ${sex === s ? "bg-black text-white" : "bg-white hover:bg-gray-100"} aria-disabled:text-gray-300 aria-disabled:hover:bg-white aria-disabled:cursor-not-allowed`}
            >
              {capitalised(s)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * One carrier status: the plain carrier, the presymptomatic vertical line,
 * or neither. `status` is null for several people who differ.
 */
export function CarrierSelect({ status, onChange, action }: { status: CarrierStatus | null; onChange: (status: CarrierStatus) => void; action: ControlAction }) {
  const pedigree = usePedigreeStore(s => s.pedigree);
  return (
    <div className="flex items-center gap-2">
      <span className="shrink-0">Carrier</span>
      <select
        {...actionAttrs(action)}
        value={status ?? MIXED}
        aria-label="Carrier status"
        onChange={e => onChange(e.target.value as CarrierStatus)}
        className="w-full min-w-0 h-6 border rounded px-1 text-xs bg-white focus:outline-hidden focus:ring-1 focus:ring-black"
      >
        {status === null && <MixedOption />}
        <option value="none">No</option>
        <option value="carrier">{notationOf(pedigree) === "nsgc2008" ? "Carrier (dot)" : "Carrier (half patterned)"}</option>
        <option value="presymptomatic">Presymptomatic (vertical line)</option>
      </select>
    </div>
  );
}
