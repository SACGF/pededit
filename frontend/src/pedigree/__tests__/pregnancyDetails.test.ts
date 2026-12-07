import { describe, it, expect, beforeEach } from "vitest";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { detailLines, detailSections, karyotypeLines, labelMaxWidth, textWidth, ELLIPSIS, KARYOTYPE_LINES } from "../labels";
import { SLOT_WIDTH } from "../constants";
import { exportSvg } from "../../io/svg/svgExporter";
import { parseExportSvg } from "../../io/svg/exportLint";
import { deidentify } from "../../io/svg/deidentify";
import { exportJson, importJson } from "../../io/json";
import { usePedigreeStore } from "../../store/usePedigreeStore";
import { expectOneUndoStep } from "../../store/__tests__/undoSteps";
import { F, M, U, build, couple } from "../../fixtures/features";

const max = labelMaxWidth(SLOT_WIDTH);

/** A couple with a pregnancy, a miscarriage, a stillbirth and a born son, each with what NSGC writes under it. */
const family = (): Pedigree => build(
  [
    M("h"), F("w"),
    F("p", { lifeStatus: "pregnancy", gestationalAge: "20 wk", lmp: "2026-07-01" }),
    U("m", { lifeStatus: "miscarriage", gestationalAge: "< 10 wk" }),
    M("sb", { lifeStatus: "stillbirth", gestationalAge: "28 wk", lmp: "2026-01-01" }),
    M("son", { name: "Sam", gestationalAge: "40 wk", lmp: "2000-01-01" }),
  ],
  [couple("c", "h", "w")],
  { c: ["p", "m", "sb", "son"] },
);
const person = (p: Pedigree, id: string) => p.individuals.find(i => i.id === id)!;
const lines = (p: Pedigree, id: string) => detailLines(detailSections(person(p, id), max, p));

describe("gestational age and LMP under a pregnancy or loss (#112)", () => {
  it("are written first under the symbol, as NSGC 2008 Fig. 1 does", () => {
    const p = family();
    // The date alone fills a slot, so "LMP:" goes on a line of its own.
    expect(lines(p, "p")).toEqual(["20 wk", "LMP:", "2026-07-01"]);
    expect(lines(p, "m")).toEqual(["< 10 wk"]);
    const q = { ...p, individuals: p.individuals.map(i => (i.id === "p" ? { ...i, age: "mother 30y" } : i)) };
    expect(lines(q, "p")).toEqual(["20 wk", "LMP:", "2026-07-01", "mother 30y"]);
  });

  it("give a stillbirth its age under SB, and draw an LMP only for a pregnancy", () => {
    const p = family();
    expect(lines(p, "sb")).toEqual(["28 wk"]);
    expect(lines(p, "son")).toEqual([]);
  });

  it("are drawn in the export as text under the symbol", () => {
    const texts = parseExportSvg(exportSvg(family(), { key: false })).texts.map(t => t.text);
    for (const t of ["20 wk", "LMP:", "2026-07-01", "< 10 wk", "28 wk"]) expect(texts).toContain(t);
    expect(texts).not.toContain("40 wk");
  });

  it("keep the gestational age and drop the LMP in a de-identified copy", () => {
    const copy = deidentify(family());
    expect(person(copy, "p").gestationalAge).toBe("20 wk");
    expect(person(copy, "p").lmp).toBeUndefined();
  });

  it("survive a JSON round trip", () => {
    const p = family();
    const back = importJson(exportJson(p));
    expect(back.hasErrors).toBe(false);
    expect(person(back.pedigree!, "p")).toMatchObject({ gestationalAge: "20 wk", lmp: "2026-07-01" });
  });
});

describe("setGestationalAge, setLmp and setLifeStatus (#112)", () => {
  const store = () => usePedigreeStore.getState();
  const find = (id: string) => person(store().pedigree, id);
  beforeEach(() => store().initialize(family()));

  it("set the fields as one undo step each, and a blank value removes them", () => {
    expectOneUndoStep(() => store().setGestationalAge("m", "12 wk"));
    expect(find("m").gestationalAge).toBe("12 wk");
    expectOneUndoStep(() => store().setLmp("p", "2026-08-02"));
    expect(find("p").lmp).toBe("2026-08-02");
    store().setGestationalAge("m", "  ");
    store().setLmp("p", "");
    expect("gestationalAge" in find("m")).toBe(false);
    expect("lmp" in find("p")).toBe(false);
  });

  it("a pregnancy that becomes a loss loses its LMP, and one that is born loses both", () => {
    store().setLifeStatus("p", "miscarriage");
    expect(find("p")).toMatchObject({ gestationalAge: "20 wk" });
    expect("lmp" in find("p")).toBe(false);
    store().setLifeStatus("p", undefined);
    expect("gestationalAge" in find("p")).toBe(false);
  });
});

describe("karyotype under the symbol (#112)", () => {
  const withKaryotype = (id: string, karyotype: string, more = {}): Pedigree => {
    const p = family();
    return { ...p, individuals: p.individuals.map(i => (i.id === id ? { ...i, karyotype, ...more } : i)) };
  };

  it("follows a pregnancy's gestational age and LMP, as NSGC 2008 Fig. 1 does", () => {
    expect(lines(withKaryotype("p", "47,XY,+21"), "p")).toEqual(["20 wk", "LMP:", "2026-07-01", "47,XY,+21"]);
  });

  it("is written under anyone, after the sex assigned at birth and before the evaluations", () => {
    const p = withKaryotype("w", "46,XX", { genderIdentity: "man", evaluations: [{ detail: "SRY", result: "positive" }] });
    expect(lines(p, "w")).toEqual(["AFAB", "46,XX", "SRY +"]);
  });

  it("breaks after a comma, then after a ; or ), and is cut at three lines", () => {
    expect(karyotypeLines("47,XY,+21", max)).toEqual(["47,XY,+21"]);
    expect(karyotypeLines("46,XY,t(11;22)(q23;q11.2)", max)).toEqual(["46,XY,", "t(11;22)", "(q23;q11.2)"]);
    const long = karyotypeLines("46,XX,del(5)(p15.2),dup(9)(q34.1q34.3),inv(2)(p11.2q13)", max);
    expect(long).toHaveLength(KARYOTYPE_LINES);
    expect(long.at(-1)!.endsWith(ELLIPSIS)).toBe(true);
    for (const l of long) expect(textWidth(l)).toBeLessThanOrEqual(max);
    expect(karyotypeLines("  ", max)).toEqual([]);
  });

  it("is drawn in the export, set as one undo step and survives a JSON round trip", () => {
    const p = withKaryotype("m", "45,X");
    expect(parseExportSvg(exportSvg(p, { key: false })).texts.map(t => t.text)).toContain("45,X");
    expect(person(importJson(exportJson(p)).pedigree!, "m").karyotype).toBe("45,X");
    const store = () => usePedigreeStore.getState();
    store().initialize(family());
    expectOneUndoStep(() => store().setKaryotype("son", "47,XXY"));
    expect(person(store().pedigree, "son").karyotype).toBe("47,XXY");
    store().setKaryotype("son", " ");
    expect("karyotype" in person(store().pedigree, "son")).toBe(false);
  });
});

describe("how the sex of a pregnancy was found (#112)", () => {
  const withMethod = (id: string, fields: Partial<Pedigree["individuals"][number]>): Pedigree => {
    const p = family();
    return { ...p, individuals: p.individuals.map(i => (i.id === id ? { ...i, ...fields } : i)) };
  };

  it("is written with the sex after the gestational age, as NSGC 2022 does (\"female by US\")", () => {
    expect(lines(withMethod("p", { fetalSexBy: "ultrasound" }), "p")).toEqual(["20 wk", "female by US", "LMP:", "2026-07-01"]);
    expect(lines(withMethod("sb", { fetalSexBy: "karyotype", karyotype: "46,XY" }), "sb")).toEqual(["28 wk", "male by", "karyotype", "46,XY"]);
    expect(lines(withMethod("p", { fetalSexBy: "cfdna" }), "p")).toEqual(["20 wk", "female by", "cfDNA", "LMP:", "2026-07-01"]);
  });

  it("is not drawn without a known sex, or for someone born", () => {
    expect(lines(withMethod("m", { fetalSexBy: "ultrasound" }), "m")).toEqual(["< 10 wk"]);
    expect(lines(withMethod("son", { fetalSexBy: "ultrasound" }), "son")).toEqual([]);
  });

  it("is kept in a de-identified copy, survives JSON and is drawn in the export", () => {
    const p = withMethod("p", { fetalSexBy: "ultrasound" });
    expect(person(deidentify(p), "p").fetalSexBy).toBe("ultrasound");
    expect(person(importJson(exportJson(p)).pedigree!, "p").fetalSexBy).toBe("ultrasound");
    expect(parseExportSvg(exportSvg(p, { key: false })).texts.map(t => t.text)).toContain("female by US");
  });

  describe("store", () => {
    const store = () => usePedigreeStore.getState();
    const find = (id: string) => person(store().pedigree, id);
    beforeEach(() => store().initialize(family()));

    it("setFetalSexBy sets it in one undo step and clears it with no key left; a birth clears it", () => {
      expectOneUndoStep(() => store().setFetalSexBy("p", "cfdna"));
      expect(find("p").fetalSexBy).toBe("cfdna");
      store().setFetalSexBy("p", undefined);
      expect("fetalSexBy" in find("p")).toBe(false);
      store().setFetalSexBy("p", "ultrasound");
      store().setLifeStatus("p", "miscarriage");
      expect(find("p").fetalSexBy).toBe("ultrasound");
      store().setLifeStatus("p", undefined);
      expect("fetalSexBy" in find("p")).toBe(false);
    });
  });
});
