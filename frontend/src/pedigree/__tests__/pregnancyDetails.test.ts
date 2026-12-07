import { describe, it, expect, beforeEach } from "vitest";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { detailLines, detailSections, labelMaxWidth } from "../labels";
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
