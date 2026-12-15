import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { isAffected, type Pedigree } from "@pedigree-editor/layout-engine";
import { exportGa4ghPedigree, importGa4ghPedigree, isGa4ghPedigreeJson, Ga4ghPedigreeIssueCode } from "../index.js";
import { isPhenopacketsJson } from "../../phenopackets/index.js";
import { exportJson } from "../../json/index.js";
import { exportPhenopackets } from "../../phenopackets/index.js";
import { M, F, U, couple, build } from "../../../fixtures/features";

const TEST_DATA = join(dirname(fileURLToPath(import.meta.url)), "../../../../../test-data/ga4gh-pedigree");
const read = (file: string) => readFileSync(join(TEST_DATA, file), "utf-8");

const only = (text: string) => {
  const result = importGa4ghPedigree(text);
  expect(result.issues.filter(i => i.severity === "error")).toEqual([]);
  expect(result.pedigrees).toHaveLength(1);
  return result.pedigrees[0]!.pedigree;
};
const byName = (p: Pedigree, name: string) => p.individuals.find(i => i.name === name)!;
/** The names of a person's two parents, sorted, or null for a founder. */
function parentsOf(p: Pedigree, name: string): string[] | null {
  const id = byName(p, name).id;
  const part = p.partnerships.find(x => (p.parentOf[x.id] ?? []).includes(id));
  if (!part) return null;
  const nameOf = (pid: string) => p.individuals.find(i => i.id === pid)!.name ?? pid;
  return [nameOf(part.individual1), nameOf(part.individual2)].sort();
}
const coupleOf = (p: Pedigree, a: string, b: string) => {
  const [x, y] = [byName(p, a).id, byName(p, b).id];
  return p.partnerships.find(q => [q.individual1, q.individual2].sort().join() === [x, y].sort().join());
};

type Resource = Record<string, unknown> & { resourceType: string; id: string };
const resources = (json: string) => (JSON.parse(json).entry as { resource: Resource }[]).map(e => e.resource);
const kinCodes = (json: string) => resources(json)
  .filter(r => r.resourceType === "FamilyMemberHistory")
  .map(r => {
    const patients = resources(json).filter(x => x.resourceType === "Patient");
    const nameOf = (ref: string) => {
      const p = patients.find(x => `Patient/${x.id}` === ref)!;
      return (p.name as { text: string }[] | undefined)?.[0]?.text ?? p.id;
    };
    const relative = (r.extension as { valueReference: { reference: string } }[])[0]!.valueReference.reference;
    return `${nameOf(relative)} ${(r.relationship as { coding: { code: string }[] }).coding[0]!.code} ${nameOf((r.patient as { reference: string }).reference)}`;
  });

describe("GA4GH Pedigree import", () => {
  it("reads the Implementation Guide's trio: parents by KIN's biological parent, conditions and affected status", () => {
    const result = importGa4ghPedigree(read("trio.json"));
    const p = only(read("trio.json"));
    // In the order of the individuals section, not of the Bundle's entries.
    expect(p.individuals.map(i => [i.name, i.sex])).toEqual([["Proband", "female"], ["Mother", "female"], ["Father", "male"]]);
    expect(parentsOf(p, "Proband")).toEqual(["Father", "Mother"]);
    expect(byName(p, "Proband").proband).toBe(true);
    expect(p.tags?.map(t => [t.id, t.label])).toEqual([["HP:0001640", "HP:0001640"], ["HP:0002362", "HP:0002362"], ["HP:0007240", "HP:0007240"]]);
    expect(byName(p, "Father").tags).toEqual(["HP:0001640", "HP:0002362"]);
    expect(isAffected(byName(p, "Father"), p)).toBe(true);
    expect(isAffected(byName(p, "Mother"), p)).toBe(false);
    expect(result.issues.find(i => i.code === Ga4ghPedigreeIssueCode.NOT_READ)?.message).toBe("Not read from the file: Organization");
  });

  it("reads a Bundle as Open Pedigree writes it: urn:uuid references, names in parts, twins, adoption and a loss", () => {
    const result = importGa4ghPedigree(read("open_pedigree.json"));
    const p = only(read("open_pedigree.json"));
    expect(parentsOf(p, "Ray Hart")).toEqual(["June Hart", "Walter Hart"]);
    expect(byName(p, "Walter Hart")).toMatchObject({ dob: "1941-06-02", dod: "2010-11-05", deceased: true });
    expect(byName(p, "Lena Hart")).toMatchObject({ proband: true, hpoTerms: ["HP:0002110"], tags: ["OMIM:219700"] });
    expect(p.tags?.map(t => [t.id, t.label])).toEqual([["OMIM:219700", "Cystic fibrosis"]]);
    expect(coupleOf(p, "Ray Hart", "Mia Hart")!.twins).toEqual([{ members: [byName(p, "Lena Hart").id, byName(p, "Liv Hart").id], zygosity: "monozygotic" }]);
    // Ray and Mia are not related on the chart, so the KIN code marks them.
    expect(coupleOf(p, "Ray Hart", "Mia Hart")!.consanguineous).toBe(true);
    // Adoptive parents are drawn as the parents of a child adopted in.
    expect(parentsOf(p, "Sam Okafor")).toEqual(["Mia Hart", "Ray Hart"]);
    expect(byName(p, "Sam Okafor").adopted).toBe("in");
    const loss = p.individuals.find(i => i.lifeStatus)!;
    expect(loss).toMatchObject({ lifeStatus: "stillbirth", gestationalAge: "30 wk" });
    // Named from nothing, and its UUID is no ID to write to a PED file.
    expect(loss.name).toBeUndefined();
    expect(loss.id).toBe("ind8");
    expect(loss.deceased).toBeUndefined();
    // Open Pedigree's "broken" partner code is a couple that has ended, with no children.
    expect(coupleOf(p, "Ana Hart", "Tom Reed")).toMatchObject({ ended: true });
    expect(byName(p, "Ana Hart").genderIdentity).toBe("nonbinary");
    expect(result.issues.find(i => i.code === Ga4ghPedigreeIssueCode.NOT_READ)?.message).toMatch(/Organization.*KIN:014 isCousin/);
  });

  it("is told apart from PedEdit's own JSON and from Phenopackets", () => {
    const p = build([M("a", { name: "Al" })], [], {});
    expect(isGa4ghPedigreeJson(read("trio.json"))).toBe(true);
    expect(isGa4ghPedigreeJson(read("open_pedigree.json"))).toBe(true);
    expect(isGa4ghPedigreeJson(exportGa4ghPedigree(p))).toBe(true);
    expect(isPhenopacketsJson(exportGa4ghPedigree(p))).toBe(false);
    expect(isGa4ghPedigreeJson(exportJson(p, { title: "x" }))).toBe(false);
    expect(isGa4ghPedigreeJson(exportPhenopackets(p))).toBe(false);
    expect(isGa4ghPedigreeJson("not json")).toBe(false);
  });

  it("refuses what is not a pedigree, and a pedigree with nobody in it", () => {
    expect(importGa4ghPedigree("{").issues.map(i => i.code)).toEqual([Ga4ghPedigreeIssueCode.INVALID_JSON]);
    expect(importGa4ghPedigree('{"resourceType": "Patient"}').issues.map(i => i.code)).toEqual([Ga4ghPedigreeIssueCode.NOT_A_PEDIGREE]);
    expect(importGa4ghPedigree('{"resourceType": "Bundle", "type": "document", "entry": []}').issues.map(i => i.code)).toEqual([Ga4ghPedigreeIssueCode.NO_PATIENTS]);
  });

  it("reads the inverse KIN codes, and warns about a relationship to someone not in the file", () => {
    const bundle = {
      resourceType: "Bundle", type: "collection",
      entry: [
        { fullUrl: "urn:uuid:1", resource: { resourceType: "Patient", id: "kid", name: [{ text: "Kid" }], gender: "female" } },
        { fullUrl: "urn:uuid:2", resource: { resourceType: "Patient", id: "mum", name: [{ text: "Mum" }], gender: "female" } },
        { fullUrl: "urn:uuid:3", resource: { resourceType: "Patient", id: "dad", name: [{ text: "Dad" }], gender: "male" } },
        // "The relative isBiologicalChildOf the patient", the other way round from KIN:003.
        { resource: { resourceType: "FamilyMemberHistory", patient: { reference: "urn:uuid:2" }, relationship: { coding: [{ system: "http://purl.org/ga4gh/kin.fhir", code: "KIN:032" }] }, extension: [{ url: "http://hl7.org/fhir/StructureDefinition/familymemberhistory-patient-record", valueReference: { reference: "Patient/kid" } }] } },
        // "The relative (the kid) hasBiologicalFather the patient (the dad)".
        { resource: { resourceType: "FamilyMemberHistory", patient: { reference: "urn:uuid:3" }, relationship: { coding: [{ system: "http://purl.org/ga4gh/kin.fhir", code: "KIN:040" }] }, extension: [{ url: "http://hl7.org/fhir/StructureDefinition/familymemberhistory-patient-record", valueReference: { reference: "#kid" } }] } },
        { resource: { resourceType: "FamilyMemberHistory", patient: { reference: "Patient/kid" }, relationship: { coding: [{ system: "http://purl.org/ga4gh/kin.fhir", code: "KIN:027" }] }, extension: [{ url: "http://hl7.org/fhir/StructureDefinition/familymemberhistory-patient-record", valueReference: { reference: "Patient/nobody" } }] } },
      ],
    };
    const text = JSON.stringify(bundle);
    expect(isGa4ghPedigreeJson(text)).toBe(true);
    const result = importGa4ghPedigree(text);
    expect(parentsOf(only(text), "Kid")).toEqual(["Dad", "Mum"]);
    expect(result.issues.find(i => i.code === Ga4ghPedigreeIssueCode.UNRESOLVED)?.message).toBe("1 relationship names someone not in the file, so it is not read");
  });
});

describe("GA4GH Pedigree export", () => {
  const p = build(
    [
      M("gf", { name: "George" }), F("gm", { name: "Gwen", proband: true, tags: ["bc"], tagOnset: { bc: "45y" } }),
      M("s", { name: "Sid" }), F("w", { name: "Wren", dob: "1960", affectedUnknown: true }),
      F("t1", { name: "Tia" }), F("t2", { name: "Tess" }),
      M("donor", { name: "Don", reproductiveRole: "donor" }), F("c", { name: "Cal", carriedBy: "sur", socialParents: ["s"] }),
      F("sur", { name: "Sue" }), U("baby", { lifeStatus: "pregnancy" }),
    ],
    [
      couple("g", "gf", "gm"),
      couple("sw", "s", "w", { consanguineous: true, ended: true, twins: [{ members: ["t1", "t2"], zygosity: "dizygotic" }] }),
      couple("dw", "w", "donor", { donorConception: true }),
    ],
    { g: ["s"], sw: ["t1", "t2", "baby"], dw: ["c"] },
    { tags: [{ id: "bc", label: "Breast cancer", color: "#d62728", style: "quadrant" }] },
  );
  const json = exportGa4ghPedigree(p, { created: "2026-12-15T00:00:00.000Z", uuid: (() => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`; })() });

  it("writes a document Bundle with the Pedigree Composition first, its sections in the guide's order", () => {
    const doc = JSON.parse(json);
    expect(doc).toMatchObject({ resourceType: "Bundle", type: "document", timestamp: "2026-12-15T00:00:00.000Z" });
    const composition = doc.entry[0].resource;
    expect(composition.meta.profile).toEqual(["http://purl.org/ga4gh/pedigree-fhir-ig/StructureDefinition/Pedigree"]);
    expect(composition.section.map((s: { code: { coding: { code: string }[] } }) => s.code.coding[0]!.code)).toEqual(["proband", "reason", "individuals", "relationships", "other"]);
    expect(composition.subject).toEqual({ reference: "Patient/person-2" });
    // The proband's Patient comes first, which Open Pedigree takes for the proband; the
    // individuals section keeps the pedigree's order, which PedEdit reads.
    expect(doc.entry[1].resource.id).toBe("person-2");
    expect(composition.section[2].entry[0]).toEqual({ reference: "Patient/person-1" });
    // Every reference in the file is to a resource in it.
    const ids = new Set(resources(json).map(r => `${r.resourceType}/${r.id}`));
    const refs = [...json.matchAll(/"reference": "([^"]+)"/g)].map(m => m[1]!);
    expect(refs.filter(r => !ids.has(r))).toEqual([]);
    expect(new Set(doc.entry.map((e: { fullUrl: string }) => e.fullUrl)).size).toBe(doc.entry.length);
  });

  it("codes each relationship with KIN, from the relative's side", () => {
    expect(kinCodes(json)).toEqual([
      "George KIN:028 Sid", "Gwen KIN:027 Sid",
      "Sid KIN:028 Tia", "Wren KIN:027 Tia", "Sid KIN:028 Tess", "Wren KIN:027 Tess", "Sid KIN:028 person-10", "Wren KIN:027 person-10",
      "Wren KIN:027 Cal", "Don KIN:028 Cal", "Don KIN:004 Cal",
      "Sue KIN:005 Cal", "Sid KIN:020 Cal",
      "Gwen KIN:026 George",
      "Wren KIN:030 Sid", "Wren KIN:051 Sid",
      "Tess KIN:011 Tia",
    ]);
  });

  it("writes biological sex as the administrative gender, an unborn pregnancy, a condition's onset and affected status not known", () => {
    const rs = resources(json);
    const patient = (name: string) => rs.find(r => r.resourceType === "Patient" && (r.name as { text: string }[] | undefined)?.[0]?.text === name)!;
    expect(patient("Wren")).toMatchObject({ gender: "female", birthDate: "1960" });
    expect(rs.find(r => r.id === "person-10")).toMatchObject({ gender: "unknown", extension: [{ url: "http://purl.org/ga4gh/pedigree-fhir-ig/StructureDefinition/patient-unborn", valueBoolean: true }] });
    expect(rs.find(r => r.resourceType === "Condition")).toMatchObject({ subject: { reference: "Patient/person-2" }, onsetString: "45y", code: { text: "Breast cancer" } });
    const affected = rs.filter(r => r.resourceType === "Observation" && (r.subject as { reference: string }).reference === "Patient/person-4");
    expect(affected).toEqual([expect.objectContaining({ dataAbsentReason: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/data-absent-reason", code: "unknown" }] } })]);
  });

  it("comes back as it was written", () => {
    const back = only(json);
    // Everyone in the same order, the proband (second) included.
    expect(back.individuals.map(i => i.name)).toEqual(p.individuals.map(i => i.name));
    expect(parentsOf(back, "Sid")).toEqual(["George", "Gwen"]);
    expect(parentsOf(back, "Cal")).toEqual(["Don", "Wren"]);
    expect(byName(back, "Cal")).toMatchObject({ carriedBy: "Sue", socialParents: ["Sid"] });
    expect(byName(back, "Don").reproductiveRole).toBe("donor");
    expect(coupleOf(back, "Wren", "Don")!.donorConception).toBe(true);
    expect(coupleOf(back, "Sid", "Wren")).toMatchObject({ consanguineous: true, ended: true, twins: [{ members: ["Tia", "Tess"], zygosity: "dizygotic" }] });
    expect(byName(back, "Gwen")).toMatchObject({ proband: true, tags: ["bc"], tagOnset: { bc: "45y" } });
    expect(byName(back, "Wren").affectedUnknown).toBe(true);
    const baby = back.individuals.find(i => i.lifeStatus)!;
    expect(baby).toMatchObject({ id: "baby", lifeStatus: "pregnancy", sex: "unknown" });
    expect(baby.name).toBeUndefined();
  });
});
