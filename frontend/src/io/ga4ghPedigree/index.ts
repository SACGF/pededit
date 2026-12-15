/**
 * Reading the GA4GH Pedigree Standard as its FHIR Implementation Guide writes
 * it (http://purl.org/ga4gh/pedigree-fhir-ig): a document Bundle with the
 * `Pedigree` Composition first, or a bare Composition with its resources
 * `contained`, as Open Pedigree reads both. The parents become PED rows and go
 * through the PED validator and converter, as a Phenopackets family does;
 * then everything else the file says is added to the pedigree. The writer is
 * `export.ts`.
 */
import type { Individual, Partnership, Pedigree, Zygosity } from "@pedigree-editor/layout-engine";
import { importPedRows } from "../ped/index.js";
import { DEFAULT_FAMILY_ID } from "../ped/parser.js";
import type { ImportResult, IssueSeverity, PedRow, ValidationIssue } from "../ped/types.js";
import { isObject, list, text, type Obj } from "../phenopackets/read.js";
import { conditionTagId, conditionTagsFor, genderOf, type OntologyClass } from "../phenopackets/terms.js";
import { parentCoupleOf, pairKey } from "../../pedigree/graph";
import { consanguinityTest } from "../../pedigree/consanguinity";
import { KIN_MEANING, KIN_SYSTEM, type KinMeaning } from "./kin.js";
import {
  ADOPTED_EXTENSION, AFFECTED_STATUS_CODE, DATA_ABSENT_SYSTEM, FHIR_DATE, GENDER_CODES, GENDER_IDENTITY_EXTENSION,
  HPO_SYSTEM, PEDIGREE_PROFILE, PERSON_ID_SYSTEM, RELATIVE_EXTENSION, SNOMED, UNBORN_EXTENSION, conceptTerm,
  type CodeableConcept,
} from "./fhir.js";

export { exportGa4ghPedigree } from "./export.js";

export enum Ga4ghPedigreeIssueCode {
  INVALID_JSON        = "INVALID_JSON",
  NOT_A_PEDIGREE      = "NOT_A_PEDIGREE",      // neither a Bundle nor a Composition with people
  NO_PATIENTS         = "NO_PATIENTS",
  OTHER_SEX           = "OTHER_SEX",           // gender "other" read as unknown sex
  UNRESOLVED          = "UNRESOLVED",          // a relationship naming someone not in the file
  TOO_MANY_PARENTS    = "TOO_MANY_PARENTS",
  TWINS_NOT_SIBLINGS  = "TWINS_NOT_SIBLINGS",
  NOT_READ            = "NOT_READ",            // what of the file is not read, in one info issue
}

interface Ga4ghPedigreeIssue {
  severity: IssueSeverity;
  code: Ga4ghPedigreeIssueCode;
  message: string;
}

export interface Ga4ghPedigreeImportResult extends Omit<ImportResult, "issues"> {
  issues: Array<ValidationIssue | Ga4ghPedigreeIssue>;
}

/** A resource with the ways the file may refer to it. */
interface Entry { resource: Obj; type: string; refs: string[] }

const hasProfile = (o: Obj, profile: string) =>
  isObject(o.meta) && Array.isArray(o.meta.profile) && o.meta.profile.includes(profile);

/** The resources of a Bundle or a Composition, each with every way it may be referred to. */
function entriesOf(doc: unknown): { composition?: Obj; entries: Entry[] } | null {
  if (!isObject(doc)) return null;
  const entry = (resource: Obj, fullUrl?: string): Entry => {
    const type = text(resource.resourceType);
    const id = text(resource.id);
    const refs = [fullUrl, id && `${type}/${id}`, id && `#${id}`, id].filter((r): r is string => !!r);
    return { resource, type, refs };
  };
  if (doc.resourceType === "Bundle") {
    const entries = list(doc, "entry").filter(e => isObject(e.resource)).map(e => entry(e.resource as Obj, text(e.fullUrl) || undefined));
    return { composition: entries.find(e => e.type === "Composition")?.resource, entries };
  }
  if (doc.resourceType === "Composition") {
    return { composition: doc, entries: list(doc, "contained").map(r => entry(r)) };
  }
  return null;
}

/**
 * Whether a JSON file is a GA4GH Pedigree in FHIR, so the import dialog can
 * tell it from PedEdit's own JSON and from Phenopackets: a Composition with
 * the guide's Pedigree profile, alone or first in a Bundle, or a Bundle of
 * Patients and KIN-coded FamilyMemberHistory.
 */
export function isGa4ghPedigreeJson(input: string): boolean {
  try {
    const found = entriesOf(JSON.parse(input));
    if (!found) return false;
    if (found.composition && hasProfile(found.composition, PEDIGREE_PROFILE)) return true;
    return found.entries.some(e => e.type === "Patient") && found.entries.some(e => e.type === "FamilyMemberHistory" && kinCode(e.resource));
  } catch {
    return false;
  }
}

const concept = (v: unknown): CodeableConcept => (isObject(v) ? v as CodeableConcept : {});
const codings = (v: unknown) => (concept(v).coding ?? []).filter(isObject);
const refOf = (v: unknown): string => (isObject(v) ? text(v.reference) : "");
const extensions = (o: Obj, url: string) => list(o, "extension").filter(e => e.url === url);

/** A FamilyMemberHistory's KIN code: in the KIN system, or any coding that looks like one. */
function kinCode(fmh: Obj): string | undefined {
  const all = codings(fmh.relationship);
  const c = all.find(c => c.system === KIN_SYSTEM) ?? all.find(c => /^KIN:\d+$/.test(text(c.code)));
  return c ? text(c.code) : undefined;
}

/** A person's name: the text, else the given names and family name. */
function nameOf(patient: Obj): string {
  for (const n of list(patient, "name")) {
    const t = text(n.text);
    if (t) return t;
    const given = Array.isArray(n.given) ? n.given.map(text).filter(Boolean) : [];
    const whole = [...given, text(n.family)].filter(Boolean).join(" ");
    if (whole) return whole;
  }
  return "";
}

/** An id made by a program, not a name: a UUID, with or without "urn:uuid:", or PedEdit's own "person-3". */
const GENERATED_ID = /^(urn:uuid:)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^person-\d+$/i;

const PATIENT_READ = new Set(["resourceType", "id", "meta", "extension", "identifier", "name", "gender", "birthDate", "deceasedBoolean", "deceasedDateTime", "deceasedString", "multipleBirthBoolean", "multipleBirthInteger", "text"]);
const RESOURCES_READ = new Set(["Composition", "Patient", "FamilyMemberHistory", "Condition", "Observation"]);

/**
 * Read a GA4GH Pedigree FHIR file. Never throws; problems come back as
 * issues, with the PED importer's codes for everything it checks. People keep
 * the IDs PedEdit wrote for them, else get one from their name; someone with
 * no name in the file has none in PedEdit.
 */
export function importGa4ghPedigree(input: string): Ga4ghPedigreeImportResult {
  const fail = (code: Ga4ghPedigreeIssueCode, message: string): Ga4ghPedigreeImportResult =>
    ({ pedigrees: [], issues: [{ severity: "error", code, message }], hasErrors: true });
  let doc: unknown;
  try {
    doc = JSON.parse(input);
  } catch {
    return fail(Ga4ghPedigreeIssueCode.INVALID_JSON, "The file is not valid JSON");
  }
  const found = entriesOf(doc);
  if (!found) return fail(Ga4ghPedigreeIssueCode.NOT_A_PEDIGREE, "Not a GA4GH pedigree: expected a FHIR Bundle or Composition");
  // People in the order of the Composition's individuals section, which PedEdit writes in the
  // pedigree's own order (its Bundle puts the proband first, for Open Pedigree); else as they come.
  const listed = list(list(found.composition ?? {}, "section").find(s => codings(s.code).some(c => c.code === "individuals")) ?? {}, "entry").map(refOf);
  const place = (e: Entry) => {
    const at = listed.findIndex(r => e.refs.includes(r));
    return at < 0 ? listed.length : at;
  };
  const patients = found.entries.filter(e => e.type === "Patient").map((e, i) => ({ e, i }))
    .sort((a, b) => place(a.e) - place(b.e) || a.i - b.i).map(x => x.e);
  if (patients.length === 0) return fail(Ga4ghPedigreeIssueCode.NO_PATIENTS, "The pedigree has no people (no Patient resources)");

  const issues: Ga4ghPedigreeIssue[] = [];
  const unread = new Set<string>();
  for (const e of found.entries) if (!RESOURCES_READ.has(e.type)) unread.add(e.type || "a resource with no type");

  // Each person's PED ID: the one PedEdit wrote, else their name, else a resource id that is not a
  // UUID, else ind1, ind2 as `exportIds` makes them; made unique.
  // Someone with no name is named from a resource id that reads as one ("Mother" in the guide's trio).
  const pedIds: string[] = [];
  const named: string[] = [];
  const taken = new Set<string>();
  patients.forEach((p, i) => {
    const written = list(p.resource, "identifier").find(id => id.system === PERSON_ID_SYSTEM);
    const resourceId = text(p.resource.id);
    named.push(nameOf(p.resource) || (!written && !GENERATED_ID.test(resourceId) ? resourceId : ""));
    let id = (written && text(written.value)) || named[i] || (GENERATED_ID.test(resourceId) ? "" : resourceId);
    if (id === "0" || id === "NA") id = "";
    if (!id) id = `ind${i + 1}`;
    if (taken.has(id)) {
      let n = 2;
      while (taken.has(`${id}_${n}`)) n++;
      id = `${id}_${n}`;
    }
    taken.add(id);
    pedIds.push(id);
  });
  const indexOf = new Map<string, number>();
  patients.forEach((p, i) => { for (const r of p.refs) if (!indexOf.has(r)) indexOf.set(r, i); });
  const who = (reference: string) => indexOf.get(reference);

  // The relationships, from each relative's side.
  interface Rel { person: number; relative: number; meaning: KinMeaning }
  const rels: Rel[] = [];
  const kinNotRead = new Set<string>();
  let unresolved = 0;
  for (const e of found.entries.filter(e => e.type === "FamilyMemberHistory")) {
    const code = kinCode(e.resource);
    if (!code) {
      unread.add("FamilyMemberHistory without a KIN code");
      continue;
    }
    const person = who(refOf(e.resource.patient));
    const relativeRef = extensions(e.resource, RELATIVE_EXTENSION).map(x => refOf(x.valueReference)).find(Boolean) ?? "";
    const relative = who(relativeRef);
    if (person === undefined || relative === undefined || person === relative) {
      unresolved++;
      continue;
    }
    const known = KIN_MEANING[code];
    if (!known) {
      const label = codings(e.resource.relationship).map(c => text(c.display)).find(Boolean);
      kinNotRead.add(label ? `${code} ${label}` : code);
      continue;
    }
    rels.push(known.swap ? { person: relative, relative: person, meaning: known.meaning } : { person, relative, meaning: known.meaning });
  }
  if (unresolved > 0) {
    issues.push({ severity: "warning", code: Ga4ghPedigreeIssueCode.UNRESOLVED, message: `${unresolved} relationship${unresolved === 1 ? "" : "s"} name${unresolved === 1 ? "s" : ""} someone not in the file, so ${unresolved === 1 ? "it is" : "they are"} not read` });
  }
  if (kinNotRead.size > 0) unread.add(`relationships ${[...kinNotRead].join(", ")} (implied by the parents or not drawn)`);

  // Affected status, conditions and HPO terms by person.
  const affection = new Map<number, string>();
  const hpo = new Map<number, string[]>();
  for (const e of found.entries.filter(e => e.type === "Observation")) {
    const subject = who(refOf(e.resource.subject));
    if (subject === undefined) continue;
    const code = codings(e.resource.code);
    const value = codings(e.resource.valueCodeableConcept);
    if (code.some(c => c.system === SNOMED && c.code === AFFECTED_STATUS_CODE)) {
      if (typeof e.resource.valueBoolean === "boolean") affection.set(subject, e.resource.valueBoolean ? "2" : "1");
      else if (codings(e.resource.dataAbsentReason).some(c => c.system === DATA_ABSENT_SYSTEM)) affection.set(subject, "0");
    } else if (value.some(c => c.system === HPO_SYSTEM || /^HP:\d{7}$/.test(text(c.code)))) {
      const term = text(value.find(c => /^HP:\d{7}$/.test(text(c.code)))?.code);
      if (term) hpo.set(subject, [...new Set([...(hpo.get(subject) ?? []), term])]);
    } else {
      unread.add("Observation (other than affected status and HPO terms)");
    }
  }
  const conditionTerms: OntologyClass[] = [];
  const affectedWith = new Map<number, { term: OntologyClass; onset?: string }[]>();
  for (const e of found.entries.filter(e => e.type === "Condition")) {
    const subject = who(refOf(e.resource.subject));
    const term = conceptTerm(concept(e.resource.code));
    if (subject === undefined || !term) continue;
    // A condition ruled out is not one the person has.
    if (codings(e.resource.verificationStatus).some(c => c.code === "refuted" || c.code === "entered-in-error")) continue;
    conditionTerms.push(term);
    const onset = text(e.resource.onsetString) || (isObject(e.resource.onsetAge) ? ageText(e.resource.onsetAge) : "");
    affectedWith.set(subject, [...(affectedWith.get(subject) ?? []), { term, ...(onset && { onset }) }]);
  }

  // Genetic parents per child, from the codes, then the parents' sex.
  const sexCode = (p: Obj) => (p.gender === "male" ? "1" : p.gender === "female" ? "2" : "0");
  const parentsOf = new Map<number, { parent: number; role?: "father" | "mother"; donor?: boolean }[]>();
  const adoptiveOf = new Map<number, number[]>();
  const add = <T,>(m: Map<number, T[]>, k: number, v: T) => m.set(k, [...(m.get(k) ?? []), v]);
  for (const r of rels) {
    if (r.meaning.kind === "parent") {
      // One parent may have two codes, biological father and sperm donor.
      const known = (parentsOf.get(r.person) ?? []).find(p => p.parent === r.relative);
      if (known) {
        known.role ??= r.meaning.role;
        known.donor ||= r.meaning.donor;
      } else {
        add(parentsOf, r.person, { parent: r.relative, role: r.meaning.role, donor: r.meaning.donor });
      }
    }
    if (r.meaning.kind === "adoptive" && !(adoptiveOf.get(r.person) ?? []).includes(r.relative)) add(adoptiveOf, r.person, r.relative);
  }
  const rows: PedRow[] = patients.map((p, i) => {
    // Adoptive parents are the ones drawn when the file names no genetic ones.
    let parents = parentsOf.get(i) ?? (adoptiveOf.get(i) ?? []).map(parent => ({ parent, role: undefined, donor: undefined }));
    if (parents.length > 2) {
      issues.push({ severity: "warning", code: Ga4ghPedigreeIssueCode.TOO_MANY_PARENTS, message: `'${pedIds[i]}' has ${parents.length} genetic parents in the file; the first two are read` });
      parents = parents.slice(0, 2);
    }
    const roleOf = (x: { parent: number; role?: "father" | "mother" }) =>
      x.role ?? (sexCode(patients[x.parent]!.resource) === "1" ? "father" : sexCode(patients[x.parent]!.resource) === "2" ? "mother" : undefined);
    let father = parents.find(x => roleOf(x) === "father");
    let mother = parents.find(x => x !== father && roleOf(x) === "mother");
    for (const x of parents) {
      if (x === father || x === mother) continue;
      if (!father) father = x;
      else if (!mother) mother = x;
    }
    if (p.resource.gender === "other") {
      issues.push({ severity: "warning", code: Ga4ghPedigreeIssueCode.OTHER_SEX, message: `'${pedIds[i]}': gender "other" is drawn as unknown sex` });
    }
    for (const key of Object.keys(p.resource)) if (!PATIENT_READ.has(key)) unread.add(`Patient.${key}`);
    return {
      familyId: DEFAULT_FAMILY_ID,
      individualId: pedIds[i]!,
      fatherId: father ? pedIds[father.parent]! : "0",
      motherId: mother ? pedIds[mother.parent]! : "0",
      sex: sexCode(p.resource),
      affection: affectedWith.has(i) ? "2" : affection.get(i) ?? "1",
      lineNumber: i + 1,
      extraColumns: [],
    };
  });

  const result = importPedRows(rows);
  if (result.hasErrors) return { ...result, issues: [...issues, ...result.issues] };
  const pedigree = result.pedigrees[0]!.pedigree;
  const ind = (i: number) => pedigree.individuals.find(x => x.id === pedIds[i])!;

  patients.forEach((p, i) => readPatient(p.resource, ind(i), named[i]!, unread));
  hpo.forEach((terms, i) => { ind(i).hpoTerms = terms; });

  // The proband: the proband section, else the Composition's subject.
  const composition = found.composition ?? {};
  const probandSection = list(composition, "section").find(s => codings(s.code).some(c => c.code === "proband"));
  const proband = who(refOf(list(probandSection ?? {}, "entry")[0])) ?? who(refOf(composition.subject));
  if (proband !== undefined) ind(proband).proband = true;

  // Conditions become tags; someone affected with one is affected through it, not the plain flag.
  const tags = conditionTagsFor(conditionTerms);
  if (tags.length > 0) {
    pedigree.tags = tags;
    affectedWith.forEach((mine, i) => {
      const person = ind(i);
      const tagIds = new Set(mine.map(m => conditionTagId(m.term)));
      person.tags = tags.filter(t => tagIds.has(t.id)).map(t => t.id);
      person.affected = false;
      delete person.affectedUnknown;
      for (const m of mine) if (m.onset) person.tagOnset = { ...person.tagOnset, [conditionTagId(m.term)]: m.onset };
    });
  }

  // Adoption, donors, carriers and social parents.
  rels.forEach(r => {
    const child = ind(r.person), relative = ind(r.relative);
    if (r.meaning.kind === "carrier") child.carriedBy ??= relative.id;
    if (r.meaning.kind === "social" || (r.meaning.kind === "adoptive" && parentsOf.has(r.person))) {
      if (!child.socialParents?.includes(relative.id)) child.socialParents = [...(child.socialParents ?? []), relative.id];
    }
  });
  adoptiveOf.forEach((_, i) => { if (!parentsOf.has(i)) ind(i).adopted ??= "in"; });
  parentsOf.forEach((parents, i) => {
    const donor = parents.find(x => x.donor);
    if (!donor) return;
    ind(donor.parent).reproductiveRole = "donor";
    const couple = parentCoupleOf(pedigree, ind(i).id);
    if (couple) couple.donorConception = true;
  });

  // Couples, and the twins among their children.
  const couples = new Map(pedigree.partnerships.map(p => [pairKey(p.individual1, p.individual2), p]));
  const partners = rels.filter(r => r.meaning.kind === "partner");
  for (const r of partners) {
    const a = ind(r.person).id, b = ind(r.relative).id;
    if (couples.has(pairKey(a, b))) continue;
    let id = `p_${a}_${b}`;
    while (pedigree.partnerships.some(p => p.id === id)) id += "_";
    const couple: Partnership = { id, individual1: a, individual2: b };
    pedigree.partnerships.push(couple);
    pedigree.parentOf[id] = [];
    couples.set(pairKey(a, b), couple);
  }
  const related = consanguinityTest(pedigree);
  for (const r of partners) {
    if (r.meaning.kind !== "partner") continue;
    const couple = couples.get(pairKey(ind(r.person).id, ind(r.relative).id))!;
    if (r.meaning.consanguineous && !related(couple.individual1, couple.individual2)) couple.consanguineous = true;
    if (r.meaning.ended) couple.ended = true;
  }
  readTwins(pedigree, rels.flatMap(r => (r.meaning.kind === "twin" ? [{ a: ind(r.person), b: ind(r.relative), zygosity: r.meaning.zygosity }] : [])), issues);

  if (unread.size > 0) {
    issues.push({ severity: "info", code: Ga4ghPedigreeIssueCode.NOT_READ, message: `Not read from the file: ${[...unread].join(", ")}` });
  }
  return { ...result, issues: [...issues, ...result.issues] };
}

/** An Age as text PedEdit draws: "45y" from 45 years. */
function ageText(age: Obj): string {
  const value = typeof age.value === "number" ? age.value : undefined;
  if (value === undefined) return "";
  const unit = text(age.code) || text(age.unit);
  const short: Record<string, string> = { a: "y", mo: "mo", wk: "wk", d: "d", year: "y", years: "y", month: "mo", months: "mo", week: "wk", weeks: "wk", day: "d", days: "d" };
  const s = short[unit] ?? unit;
  return s === "wk" ? `${value} wk` : `${value}${s}`;
}

/** What a Patient says beyond sex and parents; `name` is theirs, or empty for none. */
function readPatient(patient: Obj, ind: Individual, name: string, unread: Set<string>) {
  if (name) ind.name = name;
  else delete ind.name;
  const dob = text(patient.birthDate);
  if (dob) {
    if (FHIR_DATE.test(dob)) ind.dob = dob;
    else unread.add("Patient.birthDate");
  }
  const dod = text(patient.deceasedDateTime).slice(0, 10);
  if (patient.deceasedBoolean === true || dod) {
    ind.deceased = true;
    if (FHIR_DATE.test(dod)) ind.dod = dod;
  }
  for (const g of extensions(patient, GENDER_IDENTITY_EXTENSION)) {
    const c = concept(g.valueCodeableConcept);
    const byCode = (Object.keys(GENDER_CODES) as (keyof typeof GENDER_CODES)[]).find(k => (c.coding ?? []).some(x => x.code === GENDER_CODES[k].code));
    const byCodeTransgender = (c.coding ?? []).map(x => x.code).find(code => code === "transgender-male" || code === "transgender-female");
    const gender = byCode ?? (byCodeTransgender === "transgender-male" ? "man" : byCodeTransgender === "transgender-female" ? "woman" : undefined)
      ?? genderOf({ id: c.coding?.[0]?.code, label: c.text ?? c.coding?.[0]?.display });
    if (gender) ind.genderIdentity = gender;
    else unread.add("Patient gender identity");
  }
  for (const a of extensions(patient, ADOPTED_EXTENSION)) {
    if (a.valueCode === "in" || a.valueCode === "out") ind.adopted = a.valueCode;
  }
  // Unborn: a pregnancy, or a loss when also deceased. Open Pedigree names the loss in deceasedString.
  const loss = text(patient.deceasedString).match(/^(stillborn|miscarriage|aborted|unborn)(?: (\d+) weeks)?/);
  if (loss) {
    ind.lifeStatus = ({ stillborn: "stillbirth", miscarriage: "miscarriage", aborted: "termination", unborn: "pregnancy" } as const)[loss[1] as "stillborn"];
    if (loss[2]) ind.gestationalAge = `${loss[2]} wk`;
  } else if (extensions(patient, UNBORN_EXTENSION).some(e => e.valueBoolean === true)) {
    ind.lifeStatus = ind.deceased ? "miscarriage" : "pregnancy";
  }
  if (ind.lifeStatus) {
    delete ind.deceased;
    delete ind.dod;
  } else if (text(patient.deceasedString)) {
    ind.deceased = true;
  }
}

/**
 * Twins: each pair joins a set, and a set goes on the couple whose children
 * its members are. The set's zygosity is the pairs' when they agree.
 */
function readTwins(pedigree: Pedigree, pairs: { a: Individual; b: Individual; zygosity: Zygosity }[], issues: Ga4ghPedigreeIssue[]) {
  const sets: { members: Set<string>; zygosities: Set<Zygosity> }[] = [];
  for (const { a, b, zygosity } of pairs) {
    const hits = sets.filter(s => s.members.has(a.id) || s.members.has(b.id));
    const set = { members: new Set([a.id, b.id, ...hits.flatMap(s => [...s.members])]), zygosities: new Set([zygosity, ...hits.flatMap(s => [...s.zygosities])]) };
    for (const h of hits) sets.splice(sets.indexOf(h), 1);
    sets.push(set);
  }
  for (const set of sets) {
    const members = [...set.members];
    const couple = parentCoupleOf(pedigree, members[0]!);
    if (!couple || members.some(m => parentCoupleOf(pedigree, m) !== couple)) {
      const names = members.map(m => pedigree.individuals.find(i => i.id === m)?.name ?? m);
      issues.push({ severity: "warning", code: Ga4ghPedigreeIssueCode.TWINS_NOT_SIBLINGS, message: `${names.join(" and ")} are twins in the file but do not share both parents, so they are not drawn as twins` });
      continue;
    }
    const zygosity = set.zygosities.size === 1 ? [...set.zygosities][0]! : "unknown";
    couple.twins = [...(couple.twins ?? []), { members, zygosity }];
  }
}
