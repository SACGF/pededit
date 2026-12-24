import { partialDateOf, storedDate } from "../../pedigree/dateRanges";
import { isAgeAtDeath } from "../../pedigree/labels";
import { twinSetOf } from "../../pedigree/twins";
import { reproductiveRoleProblem } from "../../pedigree/assistedEdits";
import { batchSexProblem, batchSexTargets, carrierStatusOf } from "../../pedigree/batch";
import { applyAffected, applyAffectedStatus, applyCarrier, applyConditionState, isConditionTag, type ConditionState } from "../../pedigree/conditions";
import { hasPartnerOrChild, dryRun, setOptional, removeTagOnset, setPlainTag } from "./draft";
import type { EditTools, PersonSlice } from "./state";

/**
 * Edits to what is recorded about a person, one at a time or for several
 * selected people as one undo step.
 */

export function personSlice(tools: EditTools): PersonSlice {
  const { get, mutate, editIndividual, mutateEach } = tools;

  return {
    updateIndividual: (id, updates) => editIndividual(id, ind => { Object.assign(ind, updates); }),

    /** Monozygotic twins share a sex, so changing one changes the whole set. */
    setSex: (id, sex) => {
      const problem = batchSexProblem(get().pedigree, [id], sex);
      if (problem) { get().setNotice({ kind: "error", text: problem }); return; }
      editIndividual(id, (ind, draft) => {
        ind.sex = sex;
        delete ind.placeholder; // a sex the user chose is a recorded fact
        const twin = twinSetOf(draft, id);
        if (twin?.set.zygosity === "monozygotic") {
          for (const m of twin.set.members) {
            const mate = draft.individuals.find(i => i.id === m);
            if (mate) mate.sex = sex;
          }
        }
      });
    },

    setAffected: (id, affected) => {
      const current = get().pedigree.individuals.find(i => i.id === id);
      if (!current || !dryRun(current, ind => applyAffected(ind, affected, get().pedigree))) return;
      // Onset belongs to the affected status; conditions follow it.
      editIndividual(id, (ind, draft) => { applyAffected(ind, affected, draft); });
    },

    setAffectedUnknown: (id, unknown) => {
      const current = get().pedigree.individuals.find(i => i.id === id);
      const status = unknown ? "unknown" : "unaffected";
      if (!current || !dryRun(current, ind => applyAffectedStatus(ind, status, get().pedigree))) return;
      editIndividual(id, (ind, draft) => { applyAffectedStatus(ind, status, draft); });
    },

    setConditionStatus: (id, tagId, state) => {
      const { pedigree } = get();
      const current = pedigree.individuals.find(i => i.id === id);
      if (!current || !pedigree.tags?.some(t => t.id === tagId && isConditionTag(t))) return;
      if (!dryRun(current, ind => applyConditionState(ind, tagId, state, pedigree))) return;
      editIndividual(id, (ind, draft) => { applyConditionState(ind, tagId, state, draft); });
    },

    setCarrier: (id, carrier) => editIndividual(id, (ind, draft) => { applyCarrier(ind, carrier, draft); }),

    setPresymptomatic: (id, presymptomatic) => editIndividual(id, (ind, draft) => {
      // One carrier status: with one condition, its carrier state goes too.
      if (presymptomatic) applyCarrier(ind, false, draft);
      setOptional(ind, "presymptomatic", presymptomatic);
    }),

    setDeceased: (id, deceased) => editIndividual(id, ind => {
      ind.deceased = deceased;
      if (!deceased) delete ind.dod;
    }),

    setAge: (id, age) => editIndividual(id, ind => {
      setOptional(ind, "age", age.trim() !== "" && age);
      setOptional(ind, "ageEnteredOn", age.trim() !== "" && !isAgeAtDeath(age) && storedDate(partialDateOf(new Date())));
    }),

    setDateOfDeath: (id, dod) => editIndividual(id, ind => {
      if (dod) { ind.dod = dod; ind.deceased = true; }
      else delete ind.dod;
    }),

    /**
     * Set or clear the pregnancy / loss status. Clearing is always allowed.
     * Setting is refused when the individual has a partner or children, since
     * a pregnancy or pregnancy loss can have neither.
     */
    setLifeStatus: (id, status) => {
      if (status !== undefined && hasPartnerOrChild(get().pedigree, id)) {
        console.warn("Cannot mark an individual with a partner or children as a pregnancy or pregnancy loss");
        return;
      }
      editIndividual(id, ind => {
        setOptional(ind, "lifeStatus", status);
        if (!status) { delete ind.gestationalAge; delete ind.fetalSexBy; }
        if (status !== "pregnancy") delete ind.lmp;
      });
    },

    setGestationalAge: (id, value) => editIndividual(id, ind => { setOptional(ind, "gestationalAge", value.trim() !== "" && value); }),

    setFetalSexBy: (id, method) => editIndividual(id, ind => { setOptional(ind, "fetalSexBy", method); }),

    setLmp: (id, value) => editIndividual(id, ind => { setOptional(ind, "lmp", value.trim() !== "" && value); }),

    setKaryotype: (id, value) => editIndividual(id, ind => { setOptional(ind, "karyotype", value.trim() !== "" && value); }),
    setVsc: (id, on) => editIndividual(id, ind => { setOptional(ind, "vsc", on); }),
    setGroupSize: (id, size) => editIndividual(id, ind => { setOptional(ind, "groupSize", size); }),

    setEvaluations: (id, evaluations) => editIndividual(id, ind => {
      setOptional(ind, "evaluations", evaluations.length > 0 && evaluations.map(e => ({ ...e })));
    }),

    /** Make `id` the only proband, or nobody when they already are. */
    setProband: (id) => {
      mutate(draft => {
        const already = !!draft.individuals.find(i => i.id === id)?.proband;
        for (const ind of draft.individuals) setOptional(ind, "proband", !already && ind.id === id);
      });
    },

    setConsultand: (id, consultand) => editIndividual(id, ind => { setOptional(ind, "consultand", consultand); }),

    setFamilyHistoryUnknown: (id, unknown) => editIndividual(id, ind => { setOptional(ind, "familyHistoryUnknown", unknown); }),

    setAdopted: (id, status) => editIndividual(id, ind => { setOptional(ind, "adopted", status); }),

    setReproductiveRole: (id, role) => {
      const problem = reproductiveRoleProblem(get().pedigree, id, role);
      if (problem) { get().setNotice({ kind: "error", text: problem }); return; }
      editIndividual(id, ind => { setOptional(ind, "reproductiveRole", role); });
    },

    setCarriedBy: (childId, carrierId) => editIndividual(childId, ind => {
      setOptional(ind, "carriedBy", carrierId !== childId && carrierId);
    }),

    setSocialParents: (childId, parentIds) => editIndividual(childId, ind => {
      const ids = [...new Set(parentIds)].filter(id => id !== childId);
      setOptional(ind, "socialParents", ids.length > 0 && ids);
    }),

    setIndividualTag: (individualId, tagId, on) => {
      // A condition tag means affected with it: ticking sets affected, unticking the last clears it.
      if (get().pedigree.tags?.some(t => t.id === tagId && isConditionTag(t))) {
        get().setConditionStatus(individualId, tagId, on ? "affected" : "none");
        return;
      }
      editIndividual(individualId, (ind, draft) => { setPlainTag(ind, tagId, on, draft); });
    },

    setOnset: (individualId, tagId, value) => editIndividual(individualId, ind => {
      const keep = value.trim() !== "";
      if (tagId === null) setOptional(ind, "onset", keep && value);
      else if (keep) ind.tagOnset = { ...(ind.tagOnset ?? {}), [tagId]: value };
      else removeTagOnset(ind, tagId);
    }),

    setAffectedMany: (ids, affected) => {
      const { pedigree } = get();
      mutateEach(ids, ind => dryRun(ind, c => applyAffected(c, affected, pedigree)), ind => {
        applyAffected(ind, affected, pedigree);
      }, n => `Marked ${n} ${affected ? "affected" : "unaffected"}.`);
    },

    setAffectedUnknownMany: (ids, unknown) => {
      const { pedigree } = get();
      const status = unknown ? "unknown" : "unaffected";
      mutateEach(ids, ind => dryRun(ind, c => applyAffectedStatus(c, status, pedigree)), ind => {
        applyAffectedStatus(ind, status, pedigree);
      }, n => unknown ? `Marked affected status not known for ${n}.` : `Marked ${n} unaffected.`);
    },

    setDeceasedMany: (ids, deceased) => {
      mutateEach(ids, ind => !!ind.deceased !== deceased, ind => {
        ind.deceased = deceased;
        if (!deceased) delete ind.dod;
      }, n => `Marked ${n} ${deceased ? "deceased" : "living"}.`);
    },

    setCarrierStatusMany: (ids, status) => {
      const { pedigree } = get();
      mutateEach(ids, ind => carrierStatusOf(ind, pedigree) !== status, ind => {
        // With one condition, carrier records it (`applyCarrier`).
        if (status === "carrier") applyCarrier(ind, true, pedigree);
        else if (status === "presymptomatic") { applyCarrier(ind, false, pedigree); ind.presymptomatic = true; }
        else { applyCarrier(ind, false, pedigree); delete ind.presymptomatic; }
      }, n => status === "none" ? `Cleared the carrier status of ${n}.`
        : `Marked ${n} ${status === "carrier" ? "carrier" : "presymptomatic carrier"}.`);
    },

    setPresymptomaticMany: (ids, presymptomatic) => {
      const { pedigree } = get();
      mutateEach(ids, ind => !!ind.presymptomatic !== presymptomatic, ind => {
        if (presymptomatic) applyCarrier(ind, false, pedigree);
        setOptional(ind, "presymptomatic", presymptomatic);
      }, n => presymptomatic ? `Marked ${n} presymptomatic.` : `Cleared presymptomatic from ${n}.`);
    },

    setConsultandMany: (ids, consultand) => {
      mutateEach(ids, ind => !!ind.consultand !== consultand, ind => { setOptional(ind, "consultand", consultand); },
        n => consultand ? `Marked ${n} as ${n === 1 ? "consultand" : "consultands"}.` : `Unmarked ${n} as ${n === 1 ? "consultand" : "consultands"}.`);
    },

    setFamilyHistoryUnknownMany: (ids, unknown) => {
      mutateEach(ids, ind => !!ind.familyHistoryUnknown !== unknown, ind => { setOptional(ind, "familyHistoryUnknown", unknown); },
        n => unknown ? `Marked family history not known for ${n}.` : `Cleared family history not known for ${n}.`);
    },

    setAdoptedMany: (ids, status) => {
      mutateEach(ids, ind => ind.adopted !== status, ind => { setOptional(ind, "adopted", status); },
        n => status ? `Marked ${n} adopted ${status}.` : `Cleared adoption for ${n}.`);
    },

    setSexMany: (ids, sex) => {
      const { pedigree } = get();
      const problem = batchSexProblem(pedigree, ids, sex);
      if (problem) { get().setNotice({ kind: "error", text: problem }); return problem; }
      mutateEach([...batchSexTargets(pedigree, ids)], ind => ind.sex !== sex, ind => { ind.sex = sex; },
        n => `Set ${n} to ${sex === "unknown" ? "unknown sex" : sex}.`);
      return null;
    },

    setIndividualTagMany: (ids, tagId, on) => {
      const tag = get().pedigree.tags?.find(t => t.id === tagId);
      if (!tag) return;
      // A condition tag is "affected with it": same rule as setConditionStatus. A trait is a plain tag.
      if (isConditionTag(tag)) {
        const { pedigree } = get();
        const state: ConditionState = on ? "affected" : "none";
        mutateEach(ids, ind => (ind.tags?.includes(tagId) ?? false) !== on, ind => {
          applyConditionState(ind, tagId, state, pedigree);
        }, n => `${on ? "Added" : "Removed"} ${tag.label} ${on ? "to" : "from"} ${n}.`);
        return;
      }
      const { pedigree } = get();
      mutateEach(ids, ind => (ind.tags?.includes(tagId) ?? false) !== on, ind => { setPlainTag(ind, tagId, on, pedigree); },
        n => `${on ? "Added" : "Removed"} ${tag.label} ${on ? "to" : "from"} ${n}.`);
    },

    setConditionStatusMany: (ids, tagId, state) => {
      const { pedigree } = get();
      const tag = pedigree.tags?.find(t => t.id === tagId && isConditionTag(t));
      if (!tag) return;
      mutateEach(ids, ind => dryRun(ind, c => applyConditionState(c, tagId, state, pedigree)), ind => {
        applyConditionState(ind, tagId, state, pedigree);
      }, n => state === "affected" ? `Marked ${n} affected with ${tag.label}.`
        : state === "carrier" ? `Marked ${n} ${n === 1 ? "carrier" : "carriers"} of ${tag.label}.`
          : `Cleared ${tag.label} from ${n}.`);
    },
  };
}
