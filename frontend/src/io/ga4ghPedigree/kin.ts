/**
 * The Kinship Ontology (KIN) codes the GA4GH Pedigree Standard codes
 * relationships with, as its FHIR code system (http://purl.org/ga4gh/kin.fhir,
 * GA4GH-Pedigree-Standard/family_history_terminology, `kin-fhir.json`).
 *
 * In the FHIR Implementation Guide a relationship is a `FamilyMemberHistory`:
 * `patient` is one person, the `patient-record` extension their relative, and
 * the code says what the RELATIVE is to the patient. So KIN:027 with the child
 * as patient and the mother as relative reads "the mother isBiologicalMotherOf
 * the child".
 */

export const KIN_SYSTEM = "http://purl.org/ga4gh/kin.fhir";

/** The codes PedEdit writes, with the ontology's labels. */
export const KIN = {
  biologicalParent: { code: "KIN:003", display: "isBiologicalParentOf" },
  spermDonor: { code: "KIN:004", display: "isSpermDonorOf" },
  gestationalCarrier: { code: "KIN:005", display: "isGestationalCarrierOf" },
  twin: { code: "KIN:009", display: "isTwinOf" },
  monozygoticTwin: { code: "KIN:010", display: "isMonozygoticTwinOf" },
  polyzygoticTwin: { code: "KIN:011", display: "isPolyzygoticTwinOf" },
  parentFigure: { code: "KIN:020", display: "isParentFigureOf" },
  adoptiveParent: { code: "KIN:022", display: "isAdoptiveParentOf" },
  partner: { code: "KIN:026", display: "isPartnerOf" },
  biologicalMother: { code: "KIN:027", display: "isBiologicalMotherOf" },
  biologicalFather: { code: "KIN:028", display: "isBiologicalFatherOf" },
  consanguineousPartner: { code: "KIN:030", display: "isConsanguineousPartnerOf" },
  ovumDonor: { code: "KIN:038", display: "isOvumDonorOf" },
  separatedPartner: { code: "KIN:050", display: "isSeparatedPartnerOf" },
  separatedConsanguineousPartner: { code: "KIN:051", display: "isSeparatedConsanguineousPartnerOf" },
} as const;

export type KinCoding = (typeof KIN)[keyof typeof KIN];

/** How a relationship read from a file is used. */
export type KinMeaning =
  /** The relative is a genetic parent of the patient; `donor` when they gave the sperm or egg. */
  | { kind: "parent"; role?: "father" | "mother"; donor?: boolean }
  /** The relative raised the patient as an adoptive parent. */
  | { kind: "adoptive" }
  /** The relative is a parent who is not a genetic one (foster, step, parent figure). */
  | { kind: "social" }
  /** The relative carried the patient. */
  | { kind: "carrier" }
  | { kind: "partner"; consanguineous: boolean; ended: boolean }
  | { kind: "twin"; zygosity: "monozygotic" | "dizygotic" | "unknown" };

/**
 * What each KIN code read means, from the relative's side. The "has..."
 * codes and isBiologicalChildOf say what the relative has, or is, to the
 * patient the other way round, so they are read with the two swapped
 * (`swap`). KIN:048 and KIN:049 are the "broken" partner codes Open Pedigree
 * writes for separated couples. Siblings, grandparents, cousins and the other
 * extended relationships are implied by the parents and are not read.
 */
export const KIN_MEANING: Record<string, { meaning: KinMeaning; swap?: true }> = {
  "KIN:003": { meaning: { kind: "parent" } },
  "KIN:004": { meaning: { kind: "parent", role: "father", donor: true } },
  "KIN:005": { meaning: { kind: "carrier" } },
  "KIN:006": { meaning: { kind: "parent", role: "mother", donor: true } },
  "KIN:009": { meaning: { kind: "twin", zygosity: "unknown" } },
  "KIN:010": { meaning: { kind: "twin", zygosity: "monozygotic" } },
  "KIN:011": { meaning: { kind: "twin", zygosity: "dizygotic" } },
  "KIN:020": { meaning: { kind: "social" } },
  "KIN:021": { meaning: { kind: "social" } },
  "KIN:022": { meaning: { kind: "adoptive" } },
  "KIN:023": { meaning: { kind: "social" } },
  "KIN:026": { meaning: { kind: "partner", consanguineous: false, ended: false } },
  "KIN:027": { meaning: { kind: "parent", role: "mother" } },
  "KIN:028": { meaning: { kind: "parent", role: "father" } },
  "KIN:030": { meaning: { kind: "partner", consanguineous: true, ended: false } },
  "KIN:032": { meaning: { kind: "parent" }, swap: true },
  "KIN:033": { meaning: { kind: "parent" } },
  "KIN:034": { meaning: { kind: "parent" }, swap: true },
  "KIN:038": { meaning: { kind: "parent", role: "mother", donor: true } },
  "KIN:039": { meaning: { kind: "carrier" }, swap: true },
  "KIN:040": { meaning: { kind: "parent", role: "father" }, swap: true },
  "KIN:041": { meaning: { kind: "parent", role: "mother" }, swap: true },
  "KIN:042": { meaning: { kind: "parent", role: "mother", donor: true }, swap: true },
  "KIN:043": { meaning: { kind: "parent", role: "mother", donor: true }, swap: true },
  "KIN:044": { meaning: { kind: "parent", role: "father", donor: true }, swap: true },
  "KIN:048": { meaning: { kind: "partner", consanguineous: false, ended: true } },
  "KIN:049": { meaning: { kind: "partner", consanguineous: true, ended: true } },
  "KIN:050": { meaning: { kind: "partner", consanguineous: false, ended: true } },
  "KIN:051": { meaning: { kind: "partner", consanguineous: true, ended: true } },
};
