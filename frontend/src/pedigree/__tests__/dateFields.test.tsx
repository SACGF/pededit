import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import type { Individual } from "@pedigree-editor/layout-engine";
import { F, build, couple } from "../../fixtures/features";
import { usePedigreeStore } from "../../store/usePedigreeStore";
import { PersonForm } from "../../components/panel/PersonForm";
import { CLINICAL_DETAIL_OPTIONS } from "../clinicalDetails";
import { PERSON_DATE_FIELDS, readDate } from "../dateFields";
import { RULES, findProblems } from "../validation";
import { problemSubject, problemTarget, problemsOf } from "../../components/problemList";

// Every date field is listed once in dateFields.ts and checked wherever it is edited.

const schema = JSON.parse(readFileSync(resolve(__dirname, "../../../../docs/pedigree-json-schema.json"), "utf8")) as {
  $defs: Record<string, { properties?: Record<string, unknown> }>;
};

/** Every property the schema describes as a date, as "Def.field". */
function schemaDates(): string[] {
  return Object.entries(schema.$defs).flatMap(([def, d]) =>
    Object.entries(d.properties ?? {})
      // A date is text; a setting that mentions one is not.
      .filter(([, v]) => (v as { type?: unknown }).type !== "boolean")
      // The editor writes this one; nobody types it.
      .filter(([field]) => field !== "ageEnteredOn")
      .filter(([, v]) => /\bdates?\b|YYYY/i.test(JSON.stringify(v)))
      .map(([field]) => `${def}.${field}`));
}

describe("date fields", () => {
  it("every date in the schema is listed: a person's in PERSON_DATE_FIELDS, a clinical detail with date: true", () => {
    const listed = [
      ...PERSON_DATE_FIELDS.map(f => `Individual.${f.field}`),
      ...CLINICAL_DETAIL_OPTIONS.filter(o => o.date).map(o => `ClinicalDetails.${o.field}`),
    ];
    expect(schemaDates().sort()).toEqual(listed.sort());
  });

  it("each person date field has its rule, which flags text that is not a date and nothing else", () => {
    for (const f of PERSON_DATE_FIELDS) {
      expect(RULES.map(r => r.id)).toContain(`${f.field}-unparseable`);
      const rulesFor = (value: string) => findProblems(build([F("a", { [f.field]: value, deceased: true, lifeStatus: f.field === "lmp" ? "pregnancy" : undefined } as Partial<Individual>)], [], {}))
        .filter(p => p.field === f.field).map(p => p.rule);
      expect(rulesFor("202-01-22"), f.field).toEqual([`${f.field}-unparseable`]);
      expect(rulesFor("2026-02-30"), f.field).toEqual([`${f.field}-unparseable`]);
      expect(rulesFor("2024-02-29"), f.field).toEqual([]);
      expect(rulesFor("2024-02"), f.field).toEqual(f.partial ? [] : [`${f.field}-unparseable`]);
    }
  });

  it("shows each warning on the Person tab, on its own field", () => {
    const junk = Object.fromEntries(PERSON_DATE_FIELDS.map(f => [f.field, "202-01-22"]));
    // A pregnancy has no date of death drawn, so the person and the pregnancy are two.
    const p = build(
      [F("mum", { ...junk, lmp: undefined, deceased: true }), F("m2"), F("preg", { lifeStatus: "pregnancy", lmp: "202-01-22" })],
      [couple("c", "m2", "mum")],
      { c: ["preg"] },
    );
    const store = usePedigreeStore.getState();
    store.initialize(p);
    const initial = usePedigreeStore.getInitialState();
    const saved = { ...initial };
    Object.assign(initial, usePedigreeStore.getState());
    try {
      const html = (id: string) => renderToStaticMarkup(<PersonForm individual={p.individuals.find(i => i.id === id)!} />);
      for (const f of PERSON_DATE_FIELDS) {
        const id = f.field === "lmp" ? "preg" : "mum";
        expect(html(id), f.field).toContain(`data-problem-message="${f.field}-unparseable:${id}"`);
      }
    } finally {
      Object.assign(initial, saved);
    }
  });

  describe("the clinical details' date", () => {
    const ped = (recordedOn: string, ages = false) => ({
      ...build([F("a")], [], {}), clinicalDetails: { recordedOn },
      canvasSettings: { nodesMoveable: false, snapToGrid: false, snapGridSize: 20, showLivingAges: ages },
    });
    const messages = (p: ReturnType<typeof ped>) => findProblems(p).map(x => `${x.id} ${x.message}`);

    it("has a warning about the whole pedigree, on nobody", () => {
      for (const o of CLINICAL_DETAIL_OPTIONS.filter(x => x.date)) expect(RULES.map(r => r.id)).toContain(`${o.field}-unparseable`);
      const p = ped("99/99/1980");
      expect(messages(p)).toEqual([expect.stringMatching(/^recordedOn-unparseable:pedigree Not read as a date, so written in the key as typed\. Use a date/)]);
      const { all, byIndividual, warnings } = problemsOf(p);
      expect([warnings, byIndividual.size]).toEqual([1, 0]);
      expect(problemTarget(p, all[0]!)).toBeUndefined();
      expect(problemSubject(p, all[0]!)).toBe("Clinical details");
      for (const fine of ["2026-11-16", "", " "]) expect(messages(ped(fine)), fine).toEqual([]);
      expect(messages(ped("2026-11"))).toHaveLength(1);
    });

    it("says when living people's ages are counted to today because of it", () => {
      expect(messages(ped("99/99/1980", true))[0]).toContain("and ages are counted to today");
    });

    afterEach(() => { vi.unstubAllGlobals(); });

    it("is seen without unfolding anything, and a pedigree with no details stays folded", async () => {
      // The tab's app store reads the sign-in tokens from here when it loads.
      vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
      const { PedigreeTab } = await import("../../components/panel/PedigreeTab");
      const initial = usePedigreeStore.getInitialState();
      const saved = { ...initial };
      const html = (p: ReturnType<typeof ped>) => {
        usePedigreeStore.getState().initialize(p);
        Object.assign(initial, usePedigreeStore.getState());
        return renderToStaticMarkup(<MemoryRouter><PedigreeTab pedigree={p} /></MemoryRouter>);
      };
      try {
        expect(html(ped("99/99/1980"))).toContain('data-problem-message="recordedOn-unparseable:pedigree"');
        expect(html(ped("2026-11-16"))).toContain('aria-expanded="true"');
        expect(html(ped(""))).toContain('aria-expanded="false"');
      } finally {
        Object.assign(initial, saved);
      }
    });
  });

  it("reads a date against the calendar, and a partial one only where allowed", () => {
    expect(readDate("2026-04-31", true)).toBeUndefined();
    expect(readDate("2026-04-30", false)).toEqual({ y: 2026, m: 4, d: 30 });
    expect(readDate(" 1950 ", true)).toEqual({ y: 1950 });
    expect(readDate("1950", false)).toBeUndefined();
    expect(readDate("", true)).toBeUndefined();
  });
});
