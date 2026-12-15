/**
 * The GA4GH Pedigree Standard, as its FHIR Implementation Guide writes it: a
 * FHIR R4 document Bundle whose first entry is the `Pedigree` Composition,
 * then a `Patient` per person, a `FamilyMemberHistory` per relationship
 * (coded with KIN), a `Condition` per condition someone is affected with and
 * `Observation`s for affected status and HPO terms. What the file cannot
 * carry is listed by `exportLosses` in `../losses.ts`.
 */
import { isAffected, isAffectionUnknown, isConditionTag, type Individual, type Pedigree, type Tag } from "@pedigree-editor/layout-engine";
import { exportIds } from "../ped/exporter.js";
import { consanguinityTest } from "../../pedigree/consanguinity";
import { conditionTerm } from "../phenopackets/terms.js";
import { KIN, KIN_SYSTEM, type KinCoding } from "./kin.js";
import {
  ADOPTED_EXTENSION, AFFECTED_STATUS_CODE, AFFECTED_STATUS_PROFILE, DATA_ABSENT_SYSTEM, EMPTY_REASON_SYSTEM, FHIR_DATE,
  GENDER_CODES, GENDER_IDENTITY_EXTENSION, HPO_SYSTEM, INDIVIDUAL_PROFILE, PEDIGREE_PROFILE, PEDIGREE_TYPE, PERSON_ID_SYSTEM,
  PHENOTYPE_CODE, RELATIONSHIP_PROFILE, RELATIVE_EXTENSION, SECTION_SYSTEM, SNOMED, UNBORN_EXTENSION, termCoding,
} from "./fhir.js";

type Resource = Record<string, unknown> & { resourceType: string; id: string };

export interface Ga4ghPedigreeExportOptions {
  /** The Composition's date and the Bundle's timestamp, an ISO timestamp; default now. */
  created?: string;
  /** Makes the UUIDs of the Bundle's identifier and its entries' `fullUrl`s; default random. */
  uuid?: () => string;
}

/** The person marked proband who goes in the Composition's proband section, which holds one. */
export function sectionProband(pedigree: Pedigree): Individual | undefined {
  return pedigree.individuals.find(i => i.proband);
}

/**
 * The conditions of the pedigree in the order the file first names them, as
 * an import makes them: by person, then in the pedigree's order. A condition
 * nobody is affected with is not in the file.
 */
export function conditionsWritten(pedigree: Pedigree): Tag[] {
  const conditions = (pedigree.tags ?? []).filter(isConditionTag);
  const out: Tag[] = [];
  for (const ind of pedigree.individuals) {
    for (const t of conditions) if (ind.tags?.includes(t.id) && !out.includes(t)) out.push(t);
  }
  return out;
}

/**
 * The donor of a couple whose children were conceived with a donated sperm
 * or egg: the partner marked donor. Their relationship to the children is
 * written as KIN's sperm or ovum donor.
 */
export function donorOf(pedigree: Pedigree, partnership: { individual1: string; individual2: string; donorConception?: boolean }): Individual | undefined {
  if (!partnership.donorConception) return undefined;
  return [partnership.individual1, partnership.individual2]
    .map(id => pedigree.individuals.find(i => i.id === id))
    .find(i => i?.reproductiveRole === "donor");
}

/**
 * A name as FHIR's HumanName: the text as typed, which PedEdit reads back,
 * and the words split as Open Pedigree splits a text (the last word the
 * family name), since Open Pedigree reads `given` and `family` first and
 * fails on a one-word text with neither.
 */
function humanName(name: string) {
  const words = name.split(/\s+/);
  return { text: name, ...(words.length > 1 && { family: words.at(-1)! }), given: words.length > 1 ? words.slice(0, -1) : words };
}

const ref = (r: Resource) => ({ reference: `${r.resourceType}/${r.id}` });
const coding = (c: KinCoding) => ({ system: KIN_SYSTEM, code: c.code, display: c.display });

/** What a genetic parent is to the child, by sex. */
function parentCode(parent: Individual): KinCoding {
  if (parent.sex === "male") return KIN.biologicalFather;
  if (parent.sex === "female") return KIN.biologicalMother;
  return KIN.biologicalParent;
}

/**
 * The pedigree as a GA4GH Pedigree FHIR document Bundle, as JSON. Resources
 * are referred to as `Patient/person-1`, which Open Pedigree and the REDCap
 * plugin both resolve; the entries' `fullUrl`s are UUIDs.
 */
export function exportGa4ghPedigree(pedigree: Pedigree, options: Ga4ghPedigreeExportOptions = {}): string {
  const created = options.created ?? new Date().toISOString();
  const uuid = options.uuid ?? (() => crypto.randomUUID());
  // JSON has no delimiter to protect, so names keep their spaces as in the R dialect.
  const ids = exportIds(pedigree, true);
  const byId = new Map(pedigree.individuals.map(i => [i.id, i]));
  const proband = sectionProband(pedigree);
  const conditions = (pedigree.tags ?? []).filter(isConditionTag);

  const patients = new Map<string, Resource>();
  pedigree.individuals.forEach((ind, i) => {
    const extension: Record<string, unknown>[] = [];
    if (ind.genderIdentity) extension.push({ url: GENDER_IDENTITY_EXTENSION, valueCodeableConcept: { coding: [GENDER_CODES[ind.genderIdentity]] } });
    if (ind.lifeStatus) extension.push({ url: UNBORN_EXTENSION, valueBoolean: true });
    if (ind.adopted) extension.push({ url: ADOPTED_EXTENSION, valueCode: ind.adopted });
    const name = ind.name?.trim();
    // A pregnancy is unborn; a loss is unborn and deceased.
    const deceased = ind.lifeStatus
      ? ind.lifeStatus !== "pregnancy" && { deceasedBoolean: true }
      : ind.dod && FHIR_DATE.test(ind.dod) ? { deceasedDateTime: ind.dod }
      : (ind.deceased || ind.dod) && { deceasedBoolean: true };
    patients.set(ind.id, {
      resourceType: "Patient",
      id: `person-${i + 1}`,
      meta: { profile: [INDIVIDUAL_PROFILE] },
      ...(extension.length > 0 && { extension }),
      identifier: [{ system: PERSON_ID_SYSTEM, value: ids.get(ind.id)! }],
      ...(name && { name: [humanName(name)] }),
      // Administrative gender carries biological sex, as the guide maps it.
      gender: ind.sex === "male" ? "male" : ind.sex === "female" ? "female" : "unknown",
      ...(ind.dob && FHIR_DATE.test(ind.dob) && { birthDate: ind.dob }),
      ...deceased,
    });
  });
  const patient = (id: string) => patients.get(id)!;

  const relationships: Resource[] = [];
  const relate = (personId: string, relativeId: string, code: KinCoding) => {
    if (!byId.has(personId) || !byId.has(relativeId)) return;
    relationships.push({
      resourceType: "FamilyMemberHistory",
      id: `relationship-${relationships.length + 1}`,
      meta: { profile: [RELATIONSHIP_PROFILE] },
      extension: [{ url: RELATIVE_EXTENSION, valueReference: ref(patient(relativeId)) }],
      status: "completed",
      patient: ref(patient(personId)),
      relationship: { coding: [coding(code)] },
    });
  };

  // Parents first, child by child, then what else a child has; then couples and twins.
  const related = consanguinityTest(pedigree);
  for (const p of pedigree.partnerships) {
    const donor = donorOf(pedigree, p);
    for (const childId of pedigree.parentOf[p.id] ?? []) {
      const child = byId.get(childId);
      if (!child) continue;
      for (const parentId of [p.individual1, p.individual2]) {
        const parent = byId.get(parentId);
        if (!parent) continue;
        relate(childId, parentId, child.adopted === "in" ? KIN.adoptiveParent : parentCode(parent));
        // A donor is a genetic parent too: Open Pedigree reads only the parent code, and refuses
        // a file in which someone is joined to nobody, so the donor code comes as well.
        if (parent === donor && parent.sex !== "unknown") relate(childId, parentId, parent.sex === "male" ? KIN.spermDonor : KIN.ovumDonor);
      }
    }
  }
  for (const ind of pedigree.individuals) {
    if (ind.carriedBy) relate(ind.id, ind.carriedBy, KIN.gestationalCarrier);
    for (const social of ind.socialParents ?? []) relate(ind.id, social, KIN.parentFigure);
  }
  for (const p of pedigree.partnerships) {
    if (!p.donorConception) {
      const consanguineous = related(p.individual1, p.individual2);
      relate(p.individual1, p.individual2, consanguineous ? KIN.consanguineousPartner : KIN.partner);
      // Separated as well: Open Pedigree reads no separated code from KIN (it has its own, 048 and
      // 049, not in the released KIN), so the partner code above keeps the couple together there.
      if (p.ended) relate(p.individual1, p.individual2, consanguineous ? KIN.separatedConsanguineousPartner : KIN.separatedPartner);
    }
    for (const set of p.twins ?? []) {
      const code = set.zygosity === "monozygotic" ? KIN.monozygoticTwin : set.zygosity === "dizygotic" ? KIN.polyzygoticTwin : KIN.twin;
      for (const member of set.members.slice(1)) relate(set.members[0]!, member, code);
    }
  }

  // A Condition for each condition someone is affected with, with its onset as written.
  const conditionsOf = new Map<string, Resource[]>();
  const observations: Resource[] = [];
  for (const ind of pedigree.individuals) {
    const subject = ref(patient(ind.id));
    const mine: Resource[] = [];
    for (const tag of conditions) {
      if (!ind.tags?.includes(tag.id)) continue;
      const onset = ind.tagOnset?.[tag.id]?.trim();
      mine.push({
        resourceType: "Condition",
        id: "",
        code: { coding: [termCoding(conditionTerm(tag))], text: tag.label },
        subject,
        ...(onset && { onsetString: onset }),
      });
    }
    conditionsOf.set(ind.id, mine);
    // Affected or not, for PED's sake; not known is a value absent with its reason.
    const affected = isAffected(ind, pedigree);
    const unknown = !affected && isAffectionUnknown(ind, pedigree);
    observations.push({
      resourceType: "Observation",
      id: "",
      meta: { profile: [AFFECTED_STATUS_PROFILE] },
      status: "final",
      code: { coding: [{ system: SNOMED, code: AFFECTED_STATUS_CODE }] },
      subject,
      ...(unknown ? { dataAbsentReason: { coding: [{ system: DATA_ABSENT_SYSTEM, code: "unknown" }] } } : { valueBoolean: affected }),
    });
    for (const term of ind.hpoTerms ?? []) {
      observations.push({
        resourceType: "Observation",
        id: "",
        status: "final",
        code: { coding: [{ system: SNOMED, code: PHENOTYPE_CODE, display: "Phenotype" }] },
        subject,
        valueCodeableConcept: { coding: [{ system: HPO_SYSTEM, code: term }] },
      });
    }
  }
  const allConditions = pedigree.individuals.flatMap(i => conditionsOf.get(i.id)!);
  allConditions.forEach((c, i) => { c.id = `condition-${i + 1}`; });
  observations.forEach((o, i) => { o.id = `observation-${i + 1}`; });

  const reason = proband ? conditionsOf.get(proband.id)! : [];
  const section = (code: string, title: string, entries: Resource[]) => ({
    title,
    code: { coding: [{ system: SECTION_SYSTEM, code }] },
    ...(entries.length > 0
      ? { entry: entries.map(ref) }
      : { emptyReason: { coding: [{ system: EMPTY_REASON_SYSTEM, code: "unavailable" }] } }),
  });
  const people = [...patients.values()];
  const composition: Resource = {
    resourceType: "Composition",
    id: "pedigree",
    meta: { profile: [PEDIGREE_PROFILE] },
    status: "final",
    type: { coding: [{ system: SNOMED, code: PEDIGREE_TYPE }] },
    ...(proband && { subject: ref(patient(proband.id)) }),
    date: created,
    author: [{ display: "PedEdit" }],
    title: "Pedigree",
    section: [
      section("proband", "Proband", proband ? [patient(proband.id)] : []),
      section("reason", "Reason", reason),
      section("individuals", "Individuals", people),
      section("relationships", "Relationships", relationships),
      section("other", "Other", [...allConditions.filter(c => !reason.includes(c)), ...observations]),
    ],
  };

  // Open Pedigree takes the first Patient for the proband and reads no proband section, so the
  // proband's Patient comes first; the individuals section keeps the pedigree's order.
  const first = proband ? [patient(proband.id)] : [];
  const resources = [composition, ...first, ...people.filter(r => !first.includes(r)), ...relationships, ...allConditions, ...observations];
  const bundle = {
    resourceType: "Bundle",
    identifier: { system: "urn:ietf:rfc:3986", value: `urn:uuid:${uuid()}` },
    type: "document",
    timestamp: created,
    entry: resources.map(resource => ({ fullUrl: `urn:uuid:${uuid()}`, resource })),
  };
  return JSON.stringify(bundle, null, 2) + "\n";
}
