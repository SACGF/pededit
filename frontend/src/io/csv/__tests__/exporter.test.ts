import { describe, it, expect } from "vitest";
import { exportCsv } from "../exporter";
import type { Pedigree } from "@pedigree-editor/layout-engine";

function makePedigree(overrides: Partial<Pedigree> = {}): Pedigree {
  return {
    individuals: [],
    partnerships: [],
    parentOf: {},
    siblingOrder: { mode: "insertion", affectedFirst: false },
    ...overrides,
  };
}

function parseRows(csv: string): Record<string, string>[] {
  const [headerLine, ...dataLines] = csv.split("\n");
  const headers = headerLine!.split(",");
  return dataLines
    .filter(l => l.trim() !== "")
    .map(line => {
      // parse quoted CSV values
      const values: string[] = [];
      let current = "";
      let inQuote = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i]!;
        if (ch === '"') {
          if (inQuote && line[i + 1] === '"') { current += '"'; i++; }
          else inQuote = !inQuote;
        } else if (ch === "," && !inQuote) {
          values.push(current); current = "";
        } else {
          current += ch;
        }
      }
      values.push(current);
      return Object.fromEntries(headers.map((h, i) => [h, values[i] ?? ""]));
    });
}

describe("exportCsv", () => {
  it("exports correct header", () => {
    const ped = makePedigree();
    const csv = exportCsv(ped);
    expect(csv.startsWith("family_id,id,name,sex,dob,age,affected,deceased,carrier,proband,father_id,mother_id,notes")).toBe(true);
  });

  it("empty pedigree produces only header row", () => {
    const ped = makePedigree();
    const lines = exportCsv(ped).split("\n").filter(l => l.trim() !== "");
    expect(lines).toHaveLength(1);
  });

  it("individual without parents has empty father_id and mother_id", () => {
    const ped = makePedigree({
      individuals: [{ id: "i1", sex: "male", affected: false, sibOrder: 0 }],
    });
    const rows = parseRows(exportCsv(ped));
    expect(rows[0]!.father_id).toBe("");
    expect(rows[0]!.mother_id).toBe("");
  });

  it("individual with parents has correct father_id and mother_id", () => {
    const ped = makePedigree({
      individuals: [
        { id: "dad",   sex: "male",   affected: false, sibOrder: 0 },
        { id: "mom",   sex: "female", affected: false, sibOrder: 1 },
        { id: "child", sex: "male",   affected: false, sibOrder: 0 },
      ],
      partnerships: [{ id: "p1", individual1: "dad", individual2: "mom" }],
      parentOf: { p1: ["child"] },
    });
    const rows = parseRows(exportCsv(ped));
    const child = rows.find(r => r.id === "child")!;
    expect(child.father_id).toBe("dad");
    expect(child.mother_id).toBe("mom");
  });

  it("keeps the commas in notes, inside the quoted cell", () => {
    const ped = makePedigree({
      individuals: [{ id: "i1", sex: "male", affected: false, sibOrder: 0, notes: "seen 2019, then 2021" }],
    });
    const rows = parseRows(exportCsv(ped));
    expect(rows[0]!.notes).toBe("seen 2019, then 2021");
  });

  // A parent of unknown sex takes whichever role the other parent leaves (#226).
  it.each([
    ["unknown", "female", "a", "b"],
    ["female", "unknown", "b", "a"],
    ["unknown", "male", "b", "a"],
    ["male", "unknown", "a", "b"],
    ["unknown", "unknown", "a", "b"],
  ] as const)("a couple of %s and %s: father and mother by role", (sexA, sexB, father, mother) => {
    const ped = makePedigree({
      individuals: [
        { id: "a", sex: sexA, affected: false, sibOrder: 0 },
        { id: "b", sex: sexB, affected: false, sibOrder: 1 },
        { id: "kid", sex: "male", affected: false, sibOrder: 0 },
      ],
      partnerships: [{ id: "p", individual1: "a", individual2: "b" }],
      parentOf: { p: ["kid"] },
    });
    const kid = parseRows(exportCsv(ped)).find(r => r.id === "kid")!;
    expect([kid.father_id, kid.mother_id]).toEqual([father, mother]);
  });

  it("leaves a parent missing from the pedigree blank instead of throwing", () => {
    const ped = makePedigree({
      individuals: [
        { id: "mum", sex: "female", affected: false, sibOrder: 0 },
        { id: "kid", sex: "male", affected: false, sibOrder: 0 },
      ],
      partnerships: [{ id: "p", individual1: "gone", individual2: "mum" }],
      parentOf: { p: ["kid"] },
    });
    const kid = parseRows(exportCsv(ped)).find(r => r.id === "kid")!;
    expect([kid.father_id, kid.mother_id]).toEqual(["", "mum"]);
  });

  it("affected and deceased flags are encoded as 1/0", () => {
    const ped = makePedigree({
      individuals: [
        { id: "i1", sex: "male",   affected: true,  deceased: true,  sibOrder: 0 },
        { id: "i2", sex: "female", affected: false, deceased: false, sibOrder: 1 },
      ],
    });
    const rows = parseRows(exportCsv(ped));
    expect(rows[0]!.affected).toBe("1");
    expect(rows[0]!.deceased).toBe("1");
    expect(rows[1]!.affected).toBe("0");
    expect(rows[1]!.deceased).toBe("0");
  });

  it("proband flag is encoded as 1/0", () => {
    const ped = makePedigree({
      individuals: [
        { id: "i1", sex: "male",   affected: true,  proband: true,  sibOrder: 0 },
        { id: "i2", sex: "female", affected: false, sibOrder: 1 },
      ],
    });
    const rows = parseRows(exportCsv(ped));
    expect(rows[0]!.proband).toBe("1");
    expect(rows[1]!.proband).toBe("0");
  });

  it("hpo_terms are semicolon-joined", () => {
    const ped = makePedigree({
      individuals: [{
        id: "i1", sex: "male", affected: false, sibOrder: 0,
        hpoTerms: ["HP:0001250", "HP:0002069"],
      }],
    });
    const rows = parseRows(exportCsv(ped));
    expect(rows[0]!.hpo_terms).toBe("HP:0001250;HP:0002069");
  });

  it("hpo_terms is empty string when undefined", () => {
    const ped = makePedigree({
      individuals: [{ id: "i1", sex: "male", affected: false, sibOrder: 0 }],
    });
    const rows = parseRows(exportCsv(ped));
    expect(rows[0]!.hpo_terms).toBe("");
  });

  it("tags column holds tag labels, semicolon-joined", () => {
    const ped = makePedigree({
      individuals: [
        { id: "i1", sex: "male", affected: false, sibOrder: 0, tags: ["t1", "t2"] },
        { id: "i2", sex: "female", affected: false, sibOrder: 1 },
      ],
      tags: [
        { id: "t1", label: "Tremor", color: "#000", style: "quadrant" },
        { id: "t2", label: "Sequenced", color: "#2ca02c", style: "dot" },
      ],
    });
    const rows = parseRows(exportCsv(ped));
    expect(rows[0]!.tags).toBe("Tremor;Sequenced");
    expect(rows[1]!.tags).toBe("");
  });

  it("gestational_age, lmp, karyotype and fetal_sex_by columns carry what was recorded (#112)", () => {
    const ped = makePedigree({
      individuals: [{ id: "i1", sex: "female", affected: false, sibOrder: 0, lifeStatus: "pregnancy", gestationalAge: "20 wk", lmp: "2026-07-01", karyotype: "47,XY,+21", fetalSexBy: "ultrasound", vsc: true, groupSize: "n" }],
    });
    const rows = parseRows(exportCsv(ped));
    expect(rows[0]).toMatchObject({ gestational_age: "20 wk", lmp: "2026-07-01", karyotype: "47,XY,+21", fetal_sex_by: "ultrasound", vsc: "yes", group_size: "n" });
  });

  it("life_status column carries the pregnancy / loss status, empty when born", () => {
    const ped = makePedigree({
      individuals: [
        { id: "i1", sex: "unknown", affected: false, sibOrder: 0, lifeStatus: "stillbirth" },
        { id: "i2", sex: "male",    affected: false, sibOrder: 1 },
      ],
    });
    const csv = exportCsv(ped);
    expect(csv.split("\n")[0]!).toContain(",life_status");
    const rows = parseRows(csv);
    expect(rows[0]!.life_status).toBe("stillbirth");
    expect(rows[1]!.life_status).toBe("");
  });

  it("uses custom familyId when provided", () => {
    const ped = makePedigree({
      individuals: [{ id: "i1", sex: "male", affected: false, sibOrder: 0 }],
    });
    const rows = parseRows(exportCsv(ped, "CUSTOM_FAM"));
    expect(rows[0]!.family_id).toBe("CUSTOM_FAM");
  });
});
