import { useState } from "react";
import type { Individual, Pedigree, Zygosity } from "@pedigree-editor/layout-engine";
import { usePedigreeFields } from "@/store/usePedigreeStore";
import { PROVEN_TITLE, ZYGOSITY_OPTIONS, adjacentSibling, twinSetOf, twinSetProblem } from "@/pedigree/twins";
import { childrenOf, parentCoupleOf } from "@/pedigree/graph";
import { selectionTargets } from "@/pedigree/actionInventory";
import { CheckboxRow, Field, Hint, MIXED, MixedOption, OptionSelect, SELECT } from "./fields";

/** Name or a short description of a sibling, for the twins checkboxes. */
function siblingLabel(pedigree: Pedigree, id: string): string {
  const ind = pedigree.individuals.find(i => i.id === id);
  const name = ind?.name?.trim();
  if (name) return name;
  const sex = ind?.sex === "male" ? "Brother" : ind?.sex === "female" ? "Sister" : "Sibling";
  const couple = parentCoupleOf(pedigree, id);
  const sibs = couple ? childrenOf(pedigree, couple.id) : [];
  return `${sex} ${sibs.indexOf(id) + 1}`;
}

/**
 * Twins: zygosity for the selected person's twin set, which
 * siblings are in it and whether the zygosity is proven. Choosing a zygosity when the person is not a twin yet
 * pairs them with the sibling drawn next to them.
 */
export function TwinsForm({ individual }: { individual: Individual }) {
  const { pedigree, setTwins, setTwinsProven, removeTwin } = usePedigreeFields("pedigree", "setTwins", "setTwinsProven", "removeTwin");
  const [problem, setProblem] = useState<string | null>(null);
  const partnership = parentCoupleOf(pedigree, individual.id);
  const siblings = partnership ? childrenOf(pedigree, partnership.id).filter(id => id !== individual.id) : [];
  if (!partnership || siblings.length === 0) return null;

  const twin = twinSetOf(pedigree, individual.id);
  const members = twin?.set.members ?? [];

  const apply = (zygosity: Zygosity | "", nextMembers: string[]) => {
    if (zygosity === "") { removeTwin(individual.id); setProblem(null); return; }
    const chosen = [individual.id, ...nextMembers.filter(m => m !== individual.id)];
    setProblem(setTwins(partnership.id, chosen, zygosity));
  };

  return (
    <div className="space-y-1" data-testid="twins-form">
      <Field inline label="Twin">
        <OptionSelect<Zygosity> action={["person.twins", "person.notTwin"]}
          label="Zygosity"
          none="Not a twin"
          value={twin?.set.zygosity}
          options={ZYGOSITY_OPTIONS.map(o => {
            const next = members.length >= 2 ? members : [individual.id, adjacentSibling(pedigree, individual.id)!];
            const why = twinSetProblem(pedigree, partnership.id, next, o.value);
            return { ...o, disabled: !!why, title: why ?? undefined };
          })}
          onChange={z => {
            const next = members.length >= 2 ? members : [adjacentSibling(pedigree, individual.id)!];
            apply(z ?? "", next);
          }}
        />
      </Field>
      {twin && (
        <div className="space-y-1 pl-20">
          <div className="text-xs text-gray-600">Twin of</div>
          {siblings.map(id => (
            <CheckboxRow action="person.twins"
              key={id}
              label={siblingLabel(pedigree, id)}
              ariaLabel={`Twin of ${siblingLabel(pedigree, id)}`}
              checked={members.includes(id)}
              onChange={on => apply(twin.set.zygosity, on ? [...members, id] : members.filter(m => m !== id))}
              className="flex items-center gap-2 text-xs cursor-pointer"
            />
          ))}
          {twin.set.zygosity !== "unknown" && (
            <CheckboxRow action="person.twinsProven"
              label="Zygosity proven (DNA test)"
              ariaLabel="Zygosity proven"
              title={PROVEN_TITLE}
              checked={!!twin.set.proven}
              onChange={on => setTwinsProven(individual.id, on)}
              className="flex items-center gap-2 text-xs cursor-pointer"
            />
          )}
          {twin.set.zygosity === "monozygotic" && (
            <Hint>Changing the sex of one monozygotic twin changes all of them.</Hint>
          )}
        </div>
      )}
      {problem && <p className="text-[10px] text-red-600" role="alert">{problem}</p>}
    </div>
  );
}

/**
 * Twins on the Person tab for several selected siblings, as the more menu's
 * "Twins: the N" (`GroupMenuItems`): one zygosity for all of them ("Not
 * twins" takes them out of their sets), and when the selection is exactly
 * one twin set, that set's own field, zygosity proven. "Mixed" while they
 * are not one set and some are twins. Nothing for people who are not all
 * children of one couple.
 */
export function SelectionTwinsForm({ ids }: { ids: string[] }) {
  const { pedigree, setTwins, setTwinsProven, removeTwins } = usePedigreeFields("pedigree", "setTwins", "setTwinsProven", "removeTwins");
  const [problem, setProblem] = useState<string | null>(null);
  const targets = selectionTargets(pedigree, ids);
  const siblings = targets.find(t => t.kind === "siblings");
  if (!siblings) return null;
  const set = targets.some(t => t.kind === "twinSet") ? twinSetOf(pedigree, ids[0]!)?.set : undefined;
  const anyTwin = ids.some(id => twinSetOf(pedigree, id));
  const value = set ? set.zygosity : anyTwin ? MIXED : "";
  return (
    <div className="space-y-1" data-testid="selection-twins-form">
      <Field inline label="Twins" action={["siblings.twins", "siblings.notTwins"]}>
        <select
          value={value}
          aria-label="Zygosity"
          onChange={e => {
            const z = e.target.value as Zygosity | "";
            if (z === "") { removeTwins(ids); setProblem(null); return; }
            setProblem(setTwins(siblings.partnershipId, ids, z));
          }}
          className={SELECT}
        >
          {value === MIXED && <MixedOption />}
          <option value="">Not twins</option>
          {ZYGOSITY_OPTIONS.map(o => {
            const why = twinSetProblem(pedigree, siblings.partnershipId, ids, o.value);
            return <option key={o.value} value={o.value} disabled={!!why} title={why ?? undefined}>{o.label}</option>;
          })}
        </select>
      </Field>
      {set && set.zygosity !== "unknown" && (
        <div className="pl-20">
          <CheckboxRow
            action="twinSet.proven"
            label="Zygosity proven (DNA test)"
            ariaLabel="Zygosity proven"
            title={PROVEN_TITLE}
            checked={!!set.proven}
            onChange={on => setTwinsProven(ids[0]!, on)}
            className="flex items-center gap-2 text-xs cursor-pointer"
          />
        </div>
      )}
      {problem && <p className="text-[10px] text-red-600" role="alert">{problem}</p>}
    </div>
  );
}
