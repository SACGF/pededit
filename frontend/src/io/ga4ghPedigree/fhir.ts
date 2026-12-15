/**
 * The FHIR URLs and codes of the GA4GH Pedigree FHIR Implementation Guide
 * (http://purl.org/ga4gh/pedigree-fhir-ig, FHIR R4), and the few outside it
 * that PedEdit writes, shared by the reader and the writer.
 */
import type { GenderIdentity } from "@pedigree-editor/layout-engine";
import type { OntologyClass } from "../phenopackets/terms.js";
import { LOCAL_PREFIX } from "../phenopackets/terms.js";

const IG = "http://purl.org/ga4gh/pedigree-fhir-ig";
export const PEDIGREE_PROFILE = `${IG}/StructureDefinition/Pedigree`;
export const INDIVIDUAL_PROFILE = `${IG}/StructureDefinition/PedigreeIndividual`;
export const RELATIONSHIP_PROFILE = `${IG}/StructureDefinition/PedigreeRelationship`;
export const AFFECTED_STATUS_PROFILE = `${IG}/StructureDefinition/AffectedStatus`;
export const SECTION_SYSTEM = `${IG}/CodeSystem/SectionType`;
export const UNBORN_EXTENSION = `${IG}/StructureDefinition/patient-unborn`;

/** HL7's extensions: the relative of a FamilyMemberHistory, and a Patient's gender identity. */
export const RELATIVE_EXTENSION = "http://hl7.org/fhir/StructureDefinition/familymemberhistory-patient-record";
export const GENDER_IDENTITY_EXTENSION = "http://hl7.org/fhir/StructureDefinition/patient-genderIdentity";
export const GENDER_IDENTITY_SYSTEM = "http://hl7.org/fhir/gender-identity";

/**
 * Adoption, as Open Pedigree and the CSIRO REDCap plugin write it: the
 * guide has no field for it. Its value is the code "in" or "out", PedEdit's
 * own two values.
 */
export const ADOPTED_EXTENSION = "https://aehrc.github.io/open-pedigree/fhir/StructureDefinition/adopted";

export const SNOMED = "http://snomed.info/sct";
/** The Composition's type: SNOMED CT "Pedigree". */
export const PEDIGREE_TYPE = "422432008";
/** The AffectedStatus Observation's code, fixed by the guide. */
export const AFFECTED_STATUS_CODE = "103309006";
/** An HPO term's Observation: SNOMED CT "Phenotype", the term as its value. */
export const PHENOTYPE_CODE = "8116006";
export const DATA_ABSENT_SYSTEM = "http://terminology.hl7.org/CodeSystem/data-absent-reason";
export const EMPTY_REASON_SYSTEM = "http://terminology.hl7.org/CodeSystem/list-empty-reason";

/**
 * Who each person is in PedEdit (the ID a PED or Phenopackets export gives
 * them, from their name), so the people of a file PedEdit wrote come back
 * with the same IDs. Under `.invalid` (RFC 2606) like the Phenopackets
 * condition terms: a name, never a link.
 */
export const PERSON_ID_SYSTEM = "https://pededit.invalid/person";
/** A condition defined in PedEdit, with no code outside the file: its tag id. */
export const LOCAL_CONDITION_SYSTEM = "https://pededit.invalid/condition";

/**
 * Code systems for the prefixes of condition and phenotype terms, and
 * whether the code is the whole CURIE, as the guide writes HPO
 * ("HP:0001250"), or the local part, as SNOMED CT and OMIM number theirs.
 * PedEdit's own conditions are in the local system by their tag id.
 */
const TERM_SYSTEMS: Record<string, { system: string; curie: boolean }> = {
  HP: { system: "http://purl.obolibrary.org/obo/hp.fhir", curie: true },
  MONDO: { system: "http://purl.obolibrary.org/obo/mondo.owl", curie: true },
  SNOMEDCT: { system: SNOMED, curie: false },
  OMIM: { system: "http://www.omim.org", curie: false },
  ORPHA: { system: "http://www.orpha.net", curie: false },
  [LOCAL_PREFIX]: { system: LOCAL_CONDITION_SYSTEM, curie: false },
};
export const HPO_SYSTEM = TERM_SYSTEMS.HP!.system;

export interface Coding { system?: string; code?: string; display?: string }
export interface CodeableConcept { coding?: Coding[]; text?: string }

const CURIE = /^[A-Za-z][A-Za-z0-9_.]*:\S+$/;

/** A term as a FHIR coding: in its ontology's system when known, else the CURIE as the code. */
export function termCoding(term: OntologyClass): Coding {
  const colon = term.id.indexOf(":");
  const known = TERM_SYSTEMS[term.id.slice(0, colon)];
  const code = known && !known.curie ? term.id.slice(colon + 1) : term.id;
  return { ...(known && { system: known.system }), code, ...(term.label && { display: term.label }) };
}

/** The term of a CodeableConcept, the other way round; its text alone when no coding reads. */
export function conceptTerm(concept: CodeableConcept): OntologyClass | undefined {
  for (const c of concept.coding ?? []) {
    const code = typeof c.code === "string" ? c.code.trim() : "";
    if (!code) continue;
    const label = (typeof c.display === "string" && c.display.trim()) || (typeof concept.text === "string" && concept.text.trim()) || code;
    const prefix = Object.keys(TERM_SYSTEMS).find(p => TERM_SYSTEMS[p]!.system === c.system);
    if (prefix && !TERM_SYSTEMS[prefix]!.curie) return { id: `${prefix}:${code}`, label };
    if (CURIE.test(code)) return { id: code, label };
  }
  const text = typeof concept.text === "string" ? concept.text.trim() : "";
  return text ? { id: "", label: text } : undefined;
}

/** Gender identity in HL7's gender identity code system. */
export const GENDER_CODES: Record<GenderIdentity, Coding> = {
  man: { system: GENDER_IDENTITY_SYSTEM, code: "male", display: "male" },
  woman: { system: GENDER_IDENTITY_SYSTEM, code: "female", display: "female" },
  nonbinary: { system: GENDER_IDENTITY_SYSTEM, code: "non-binary", display: "non-binary" },
};

/** A FHIR date as PedEdit keeps one: "YYYY", "YYYY-MM" or "YYYY-MM-DD". */
export const FHIR_DATE = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/;
