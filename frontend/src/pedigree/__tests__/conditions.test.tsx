import { describe, it, expect, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Individual, NotationEdition, Pedigree, Tag } from "@pedigree-editor/layout-engine";
import {
  affectedControlOn, applyAffected, applyCarrier, applyConditionState, carrierConditions, conditionMode, isAffected, isCarrier,
  plainAffected, plainCarrier, resolvePlainAffected, CONDITIONS_AND_TAGS,
} from "../conditions";
import { keyRows, keyTagRows, statusKeyRows } from "../keyRows";
import { symbolPaint, sectionCount, sectionName, sectorAngles, sectorPath, conditionSection, conditionPaint, conditionCarrierPaint, carrierFillClash, quadrantTags, PLAIN_CARRIER_TAG } from "../tags";
import { carrierPaintFrom, tagPaint, tint, CARRIER_TINT, PLAIN_CARRIER_PAINT, TAG_FILL_OPTIONS, CARRIER_FILL_OPTIONS } from "../tagFills";
import { TagSwatchSvg } from "../chart/keySwatches";
import { notationOf, withCurrentNotation } from "../notation";
import { SymbolShape, standaloneGlyph } from "../chart/symbols";
import { Legend } from "../../components/Legend";
import { ConditionsAndTags } from "../../components/ConditionsAndTags";
import { exportSvg } from "../../io/svg/svgExporter";
import { exportUShapeSvg } from "../../io/svg/uShapeExporter";
import { lintExport } from "../../io/svg/exportLint";
import { lintUShape } from "../../io/svg/uShapeLint";
import { buildScene } from "../scene";
import { lintScene } from "../renderLint";
import { exportCsv } from "../../io/csv/exporter";
import { exportJson, importJson } from "../../io/json";
import { exportPed, importPed } from "../../io/ped";
import { EXAMPLES } from "../../data/examples";
import { affectedOnlySeeds } from "../viewFilters";
import { batchStatus, personTagRows } from "../batch";
import { findProblems } from "../validation";
import { usePedigreeStore } from "../../store/usePedigreeStore";
import { F, couple, build } from "../../fixtures/features";
import { expectNoEdit, expectOneUndoStep } from "../../store/__tests__/undoSteps";
import { pedigreeApi } from "../../api/client";

const CF: Tag = { id: "cf", label: "Cystic fibrosis", color: "#d62728", style: "quadrant" };
const TS: Tag = { id: "ts", label: "Tay-Sachs", color: "#1f77b4", style: "quadrant" };

/** A woman unless `extra` gives a sex, named by her id. */
const ind = (id: string, extra: Partial<Individual> = {}): Individual => F(id, { name: id, ...extra });

/**
 * Parents and seven children covering every combination (#115). Recording a
 * condition does not set the plain flag (#118), so `affected` here is only
 * on d and g, affected with nothing recorded.
 */
function family(tags: Tag[] = [CF, TS], notation?: NotationEdition, tagFills?: "monochrome"): Pedigree {
  const p = build(
    [
      ind("gf", { sex: "male", carrierTags: ["cf"] }),
      ind("gm", { carrierTags: ["cf", "ts"] }),
      ind("a", { sex: "male", tags: ["cf"] }),
      ind("b", { carrierTags: ["cf"] }),
      ind("c", { sex: "male", tags: ["ts"], carrierTags: ["cf"] }),
      ind("d", { affected: true }),
      ind("e", { sex: "male", carrier: true }),
      ind("f", { carrier: true, tags: ["ts"] }),
      ind("g", { sex: "male", affected: true, carrierTags: ["ts"] }),
    ],
    [couple("p", "gf", "gm")],
    { p: ["a", "b", "c", "d", "e", "f", "g"] },
    { tags, canvasSettings: { nodesMoveable: false, snapToGrid: false, snapGridSize: 5, ...(notation ? { notation } : {}), ...(tagFills ? { tagFills } : {}) } },
  );
  // No notation and no fill setting: a pedigree saved before either existed.
  if (!notation && !tagFills) delete p.canvasSettings;
  return p;
}

const byId = (p: Pedigree, id: string) => p.individuals.find(i => i.id === id)!;

/** The export key's condition and tag rows, as [label, the section its swatch shows]. */
const keyTagSections = (p: Pedigree) => {
  const key = keyRows(p, "export");
  return key.tags.map(r => r.kind === "tag" ? [r.label, conditionSection(r.tag, key.pedigree).angles] : [r.label]);
};

describe("notation default (#115)", () => {
  it("absent means NSGC 2008, so saved pedigrees keep their look", () => {
    expect(notationOf(family())).toBe("nsgc2008");
    expect(notationOf(undefined)).toBe("nsgc2008");
    expect(notationOf(family([CF], "nsgc2022"))).toBe("nsgc2022");
  });

  it("new pedigrees, PED imports and every example are written in NSGC 2022", () => {
    expect(withCurrentNotation<Pick<Pedigree, "canvasSettings">>({}).canvasSettings).toEqual({ nodesMoveable: false, snapToGrid: false, snapGridSize: 5, notation: "nsgc2022" });
    expect(withCurrentNotation(family([], "nsgc2008")).canvasSettings!.notation).toBe("nsgc2008");
    const ped = importPed("F 1 0 0 1 1\nF 2 0 0 2 1\nF 3 1 2 1 2\n");
    expect(ped.pedigrees[0]!.pedigree.canvasSettings!.notation).toBe("nsgc2022");
    for (const e of EXAMPLES) expect(notationOf(e.data), e.label).toBe("nsgc2022");
  });

  it("a blank pedigree is created with NSGC 2022", async () => {
    const { apiClient } = await import("../../api/client");
    let sent: unknown;
    const orig = apiClient.post;
    apiClient.post = (async (_url: string, body: unknown) => { sent = body; return { data: {} }; }) as typeof apiClient.post;
    try { await pedigreeApi.create("x"); } finally { apiClient.post = orig; }
    expect((sent as { data: Pedigree }).data.canvasSettings!.notation).toBe("nsgc2022");
  });

  it("JSON import keeps what the file says", () => {
    const old = importJson(exportJson(family())).pedigree!;
    expect(old.canvasSettings).toBeUndefined();
    expect(notationOf(importJson(exportJson(family([CF], "nsgc2022"))).pedigree!)).toBe("nsgc2022");
  });
});

describe("condition state helpers", () => {
  it("modes, plain flags and carriers", () => {
    expect(conditionMode(family([]))).toBe("plain");
    expect(conditionMode(family([CF]))).toBe("single");
    expect(conditionMode(family())).toBe("per-condition");
    const p = family();
    expect(plainAffected(byId(p, "d"), p)).toBe(true);
    expect(plainAffected(byId(p, "a"), p)).toBe(false);
    expect(plainCarrier(byId(p, "e"), p)).toBe(true);
    expect(isCarrier(byId(p, "b"), p)).toBe(true);
    expect(carrierConditions(byId(p, "c"), p).map(t => t.id)).toEqual(["cf"]);
  });

  it("a tag in both lists counts as affected; a non-quadrant carrier tag is ignored", () => {
    const dot: Tag = { id: "dna", label: "DNA", color: "#000", style: "dot" };
    const p = family([CF, dot]);
    const x = ind("x", { tags: ["cf"], carrierTags: ["cf", "dna"] });
    expect(carrierConditions(x, p)).toEqual([]);
  });

  it("applyConditionState keeps a tag in one list and the flags coherent", () => {
    const p = family();
    const x = ind("x", { carrier: true, onset: "40s" });
    expect(applyConditionState(x, "cf", "carrier", p)).toBe(true);
    expect(x).toMatchObject({ carrierTags: ["cf"], carrier: false });
    expect(applyConditionState(x, "cf", "carrier", p)).toBe(false);
    applyConditionState(x, "ts", "affected", p);
    // Recording a condition leaves the plain flag alone (#118).
    expect(x).toMatchObject({ affected: false, tags: ["ts"], carrierTags: ["cf"] });
    x.tagOnset = { ts: "5y" };
    applyConditionState(x, "ts", "carrier", p);
    expect(x.affected).toBe(false);
    expect(x.tags).toBeUndefined();
    expect(x.onset).toBeUndefined();
    expect(x.tagOnset).toBeUndefined();
    expect(x.carrierTags).toEqual(["cf", "ts"]);
    applyConditionState(x, "cf", "none", p);
    applyConditionState(x, "ts", "none", p);
    expect(x.carrierTags).toBeUndefined();
    // Nor does clearing one (#118): the flag is affected with something not recorded.
    const y = ind("y", { affected: true, onset: "30s" });
    applyConditionState(y, "cf", "affected", p);
    applyConditionState(y, "cf", "none", p);
    expect(y).toMatchObject({ affected: true, onset: "30s" });
    expect(y.tags).toBeUndefined();
  });

  it("isAffected is the flag or an affected condition; the control state follows the mode (#118)", () => {
    const p = family();
    expect(["a", "c", "d", "f", "g"].every(id => isAffected(byId(p, id), p))).toBe(true);
    expect(["b", "e", "gf"].some(id => isAffected(byId(p, id), p))).toBe(false);
    // Two conditions: the control is the flag, so "a" (CF only) can still be marked affected.
    expect(affectedControlOn(byId(p, "a"), p)).toBe(false);
    expect(affectedControlOn(byId(p, "d"), p)).toBe(true);
    // The flag beside a recorded condition is plain with two conditions, not with one.
    const both = { ...byId(p, "a"), affected: true };
    expect(plainAffected(both, p)).toBe(true);
    const one = family([CF]);
    expect(plainAffected(both, one)).toBe(false);
    expect(affectedControlOn(byId(one, "a"), one)).toBe(true);
  });

  it("resolvePlainAffected records the flag as a condition or drops it, moving its onset", () => {
    const p = family();
    const x = ind("x", { affected: true, onset: "40s" });
    expect(resolvePlainAffected(x, "cf", p)).toMatchObject({ affected: false, onset: undefined, tags: ["cf"], tagOnset: { cf: "40s" } });
    const y = ind("y", { affected: true, onset: "40s", tags: ["ts"], tagOnset: { ts: "5y" } });
    expect(resolvePlainAffected(y, null, p)).toMatchObject({ affected: false, onset: undefined, tags: ["ts"], tagOnset: { ts: "5y" } });
    const z = ind("z", { affected: true, onset: "40s", tags: ["ts"] });
    expect(resolvePlainAffected(z, null, p)).toMatchObject({ tagOnset: { ts: "40s" } });
  });

  it("with one condition the plain controls record it", () => {
    const p = family([CF]);
    const x = ind("x");
    applyAffected(x, true, p);
    expect(x).toMatchObject({ affected: false, tags: ["cf"] });
    applyCarrier(x, true, p);
    expect(x).toMatchObject({ affected: false, carrierTags: ["cf"] });
    expect(x.tags).toBeUndefined();
    applyCarrier(x, false, p);
    expect(x.carrierTags).toBeUndefined();
    expect(x.carrier).toBeFalsy();
  });

  it("with none or several, the plain controls set only the plain flags; unaffected clears affected conditions", () => {
    const p = family();
    const x = ind("x", { carrierTags: ["ts"] });
    applyCarrier(x, true, p);
    expect(x).toMatchObject({ carrier: true, carrierTags: ["ts"] });
    applyCarrier(x, false, p);
    expect(x).toMatchObject({ carrier: false, carrierTags: ["ts"] });
    applyConditionState(x, "cf", "affected", p);
    applyAffected(x, false, p);
    expect(x.affected).toBe(false);
    expect(x.tags).toBeUndefined();
  });
});

describe("symbolPaint (#115)", () => {
  it("NSGC 2022: no dot, recorded conditions are sectors alone, the plain carrier a dotted right half", () => {
    const p = family(undefined, "nsgc2022");
    const paint = (id: string) => symbolPaint(byId(p, id), p);
    expect(paint("a")).toMatchObject({ base: "white", core: false, dot: false });
    // Two conditions: halves, CF on the left.
    expect(paint("b").sectors).toMatchObject([{ tag: CF, carrier: true, fill: "diagonal", start: 180, end: 360 }]);
    expect(paint("d")).toMatchObject({ base: "black", core: false, sectors: [] });
    const e = paint("e");
    expect(e.dot).toBe(false);
    expect(e.sectors).toMatchObject([{ tag: PLAIN_CARRIER_TAG, start: 0, end: 180, fill: "dots" }]);
    // affected with Tay-Sachs, the right half: it covers the plain carrier half, which is left off.
    expect(paint("f").sectors.map(s => s.tag.id)).toEqual(["ts"]);
    // affected with CF, the left half: the plain carrier half is drawn beside it.
    const h = { ...byId(p, "f"), tags: ["cf"] };
    expect(symbolPaint(h, p).sectors.map(s => s.tag.id)).toEqual([PLAIN_CARRIER_TAG.id, "cf"]);
    // affected, condition not recorded, beside a carrier sector: black under it, the black centre on top (#118).
    expect(paint("g")).toMatchObject({ base: "black", core: true });
    // The flag beside a recorded condition is drawn the same way, the condition's section over black.
    const flagged = { ...byId(p, "a"), affected: true };
    expect(symbolPaint(flagged, p)).toMatchObject({ base: "black", core: true, sectors: [{ tag: CF, start: 180, end: 360 }] });
    // With one condition the flag beside it adds nothing: the whole-symbol section alone.
    const one = family([CF], "nsgc2022");
    expect(symbolPaint(flagged, one)).toMatchObject({ base: "white", core: false, sectors: [{ tag: CF, start: 0, end: 360 }] });
  });

  it("NSGC 2008: as before for the plain flags, carrier conditions as sectors", () => {
    const p = family();
    const paint = (id: string) => symbolPaint(byId(p, id), p);
    // Two conditions: a quarter per condition on white; the flag is black under them (#118).
    expect(paint("a")).toMatchObject({ base: "white", core: false });
    expect(symbolPaint({ ...byId(p, "a"), affected: true }, p)).toMatchObject({ base: "black", core: true });
    expect(paint("d")).toMatchObject({ base: "black", core: false });
    // One condition: affected with it is the black fill, as before.
    const one = family([CF]);
    expect(symbolPaint(byId(one, "a"), one)).toMatchObject({ base: "black", core: true });
    expect(paint("e")).toMatchObject({ dot: true, sectors: [] });
    // Affected only with Tay-Sachs: its quarter on white, so the plain carrier's dot shows (#118).
    expect(paint("f")).toMatchObject({ dot: true, base: "white" });
    expect(paint("g").dot).toBe(false);
    expect(paint("b")).toMatchObject({ dot: false, base: "white" });
    expect(paint("b").sectors[0]!.carrier).toBe(true);
  });

  it("carrier paint always differs from the affected one, colour and black and white", () => {
    for (const tags of [[CF, TS], [{ ...CF, fill: "dots" as const }, { ...TS, fill: "shade" as const }]]) {
      for (const mono of [undefined, "monochrome" as const]) {
        const p = family(tags, "nsgc2022", mono);
        for (const t of tags) expect(carrierPaintFrom(tagPaint(t, p))).not.toEqual(tagPaint(t, p));
      }
    }
    const mono = family(undefined, "nsgc2022", "monochrome");
    expect(carrierPaintFrom(tagPaint(CF, mono))).toEqual({ color: "#8c8c8c", fill: tagPaint(CF, mono).fill });
  });
});

describe("sections follow the number of conditions in use (NSGC 2022)", () => {
  const T3: Tag = { id: "t3", label: "Third", color: "#2ca02c", style: "quadrant" };
  const T4: Tag = { id: "t4", label: "Fourth", color: "#f2c80f", style: "quadrant" };
  const angles = (p: Pedigree, id: string) => symbolPaint(byId(p, id), p).sectors.map(s => [s.tag.id, s.start, s.end]);

  it("one condition: the whole symbol, affected and carrier", () => {
    const p = family([CF], "nsgc2022");
    expect(sectionCount(p)).toBe(1);
    expect(angles(p, "a")).toEqual([["cf", 0, 360]]);
    expect(angles(p, "b")).toEqual([["cf", 0, 360]]);
    expect(symbolPaint(byId(p, "b"), p).sectors[0]).toMatchObject({ carrier: true, fill: "diagonal" });
    // A plain carrier still draws the dotted right half, told apart by its size and black dots.
    expect(symbolPaint(byId(p, "e"), p).sectors).toMatchObject([{ tag: PLAIN_CARRIER_TAG, start: 0, end: 180, fill: "dots", color: "#000000" }]);
    expect(sectorAngles(0, p)).toEqual([0, 360]);
    expect(sectionName(CF, p).name).toBe("whole symbol");
  });

  it("two conditions: left and right halves", () => {
    const p = family([CF, TS], "nsgc2022");
    expect(sectionCount(p)).toBe(2);
    expect(angles(p, "gm")).toEqual([["cf", 180, 360], ["ts", 0, 180]]);
    expect(angles(p, "c")).toEqual([["ts", 0, 180], ["cf", 180, 360]].sort((x, y) => (x[0]! < y[0]! ? -1 : 1)));
    expect([sectionName(CF, p).name, sectionName(TS, p).name]).toEqual(["left half", "right half"]);
  });

  /** `family(tags)` plus one person with each of `extra` (so those conditions are in use). */
  const using = (tags: Tag[], extra: string[], mono?: "monochrome") => {
    const p = family(tags, "nsgc2022", mono);
    p.individuals.push(...extra.map((t, i) => ind(`x${i}`, { affected: true, tags: [t], sibOrder: 7 + i })));
    p.parentOf.p = [...p.parentOf.p!, ...extra.map((_, i) => `x${i}`)];
    return p;
  };

  it("three or four conditions in use: quarters; five or six: sixths; more: eighths, each in the same place on everyone", () => {
    const p3 = using([CF, TS, T3], ["t3"]);
    expect(sectionCount(p3)).toBe(4);
    expect(angles(p3, "gm")).toEqual([["cf", 270, 360], ["ts", 0, 90]]);
    expect(angles(p3, "x0")).toEqual([["t3", 90, 180]]);
    const T5: Tag = { id: "t5", label: "Fifth", color: "#ff7f0e", style: "quadrant" };
    const p5 = using([CF, TS, T3, T4, T5], ["t3", "t4", "t5"]);
    expect(sectionCount(p5)).toBe(6);
    expect(angles(p5, "gm")).toEqual([["cf", 300, 360], ["ts", 0, 60]]);
    // The fifth has its own sixth, and the people without it are divided the same way.
    expect(angles(p5, "x0")).toEqual([["t3", 60, 120]]);
    expect(angles(p5, "x2")).toEqual([["t5", 180, 240]]);
    const more: Tag[] = [6, 7].map(n => ({ id: `t${n}`, label: `Tag ${n}`, color: "#8c564b", style: "quadrant" }));
    const p7 = using([CF, TS, T3, T4, T5, ...more], ["t3", "t4", "t5", "t6", "t7"]);
    expect(sectionCount(p7)).toBe(8);
    expect(angles(p7, "gm")).toEqual([["cf", 315, 360], ["ts", 0, 45]]);
    expect(angles(p7, "x4")).toEqual([["t7", 225, 270]]);
    // Four in use out of five defined: everyone has a fixed quarter, the fifth defined one is unused.
    const p4 = using([CF, TS, T3, T4, T5], ["t5", "t4"]);
    expect(angles(p4, "x0")).toEqual([["t5", 180, 270]]);
  });

  it("a condition defined but not in use changes nothing", () => {
    // Nobody has Tay-Sachs: the CF fill stays the whole symbol.
    const strip = (p: Pedigree) => {
      for (const i of p.individuals) {
        if (i.tags) i.tags = i.tags.filter(t => t !== "ts");
        if (i.carrierTags) i.carrierTags = i.carrierTags.filter(t => t !== "ts");
      }
      return p;
    };
    const p = strip(family([CF, TS], "nsgc2022"));
    expect(sectionCount(p)).toBe(1);
    expect(angles(p, "a")).toEqual([["cf", 0, 360]]);
    expect(angles(p, "gm")).toEqual([["cf", 0, 360]]);
    // The unused one is shown where it would go once someone has it.
    expect(conditionSection(TS, p)).toMatchObject({ inUse: false, count: 2, angles: [0, 180] });
    expect(sectionName(TS, p)).toMatchObject({ name: "right half", title: expect.stringContaining("No one has it yet") });
    expect(sectionName(CF, p)).toMatchObject({ name: "whole symbol" });
    // Positions follow tag order among the conditions in use: an unused first tag leaves the left half to CF.
    const q = family([T3, CF, TS], "nsgc2022");
    expect(sectionCount(q)).toBe(2);
    expect(angles(q, "gm")).toEqual([["cf", 180, 360], ["ts", 0, 180]]);
    // The key's swatch is the whole symbol too, and lists no Tay-Sachs row (nobody has it).
    expect(keyTagSections(p)).toEqual([["Cystic fibrosis", [0, 360]], ["Cystic fibrosis carrier", [0, 360]]]);
    // NSGC 2008 keeps a quarter per defined condition.
    const old = strip(family([CF, TS]));
    expect(sectionCount(old)).toBe(4);
    expect(angles(old, "gm")).toEqual([["cf", 270, 360]]);
  });

  it("people in a collapsed branch do not count (drawn pedigree)", () => {
    // The only Tay-Sachs carrier is gm's grandchild bk. Collapsing gf draws
    // his children (affected and carriers are not grouped, #1) but hides
    // their partners and children, so bk does not count.
    const p = family([CF, TS], "nsgc2022");
    byId(p, "gm").carrierTags = ["cf"];
    for (const id of ["c", "f", "g"]) p.individuals = p.individuals.filter(i => i.id !== id);
    p.parentOf.p = ["a", "b", "d", "e"];
    p.individuals.push(ind("bp", { sex: "male" }), ind("bk", { carrierTags: ["ts"] }));
    p.partnerships.push({ id: "bb", individual1: "bp", individual2: "b" });
    p.parentOf.bb = ["bk"];
    expect(sectionCount(p)).toBe(2);
    byId(p, "gf").descendantsHidden = true;
    const hidden = { ...p };
    expect(sectionCount(hidden)).toBe(1);
    expect(angles(hidden, "a")).toEqual([["cf", 0, 360]]);
    expect(keyTagSections(hidden)).toEqual([["Cystic fibrosis", [0, 360]], ["Cystic fibrosis carrier", [0, 360]]]);
  });

  it("NSGC 2008 and pedigrees with no notation keep the quarters", () => {
    for (const notation of [undefined, "nsgc2008" as const]) {
      const p = family([CF], notation);
      expect(sectionCount(p)).toBe(4);
      expect(angles(p, "b")).toEqual([["cf", 270, 360]]);
      expect(angles(family([CF, TS], notation), "gm")).toEqual([["cf", 270, 360], ["ts", 0, 90]]);
    }
  });

  it("the affected core still sits over a whole-symbol carrier fill", () => {
    const p = family([CF], "nsgc2022");
    const g = { ...byId(p, "g"), carrierTags: ["cf"] };
    expect(symbolPaint(g, p)).toMatchObject({ base: "black", core: true, sectors: [{ start: 0, end: 360, carrier: true }] });
  });

  // The canvas, the exports and both keys draw with the same components
  // (`chart/`), so the section is tested once on the symbol, once in the key's
  // data, and once as "the export contains the symbol".
  it("the symbol draws its section, and the export contains it", () => {
    for (const [tags, start, end] of [[[CF], 0, 360], [[CF, TS], 180, 360]] as const) {
      const p = family([...tags], "nsgc2022");
      const a = byId(p, "a");
      // The canvas symbol has its corner at 0 0; the exporters centre it on 0 0. Radius = size.
      const drawn = sectorPath(20, 20, 40, start, end);
      expect(renderToStaticMarkup(<svg><SymbolShape glyph={{ ...standaloneGlyph(a), paint: symbolPaint(a, p) }} size={40} clipId="k" /></svg>)).toContain(drawn);
      expect(exportSvg(p)).toContain(drawn);
    }
  });

  it("the key's condition swatch is the section: whole with one condition, the left half with two, a quarter in 2008", () => {
    expect(keyTagSections(family([CF], "nsgc2022"))[0]).toEqual(["Cystic fibrosis", [0, 360]]);
    expect(keyTagSections(family([CF, TS], "nsgc2022"))[0]).toEqual(["Cystic fibrosis", [180, 360]]);
    expect(keyTagSections(family([CF, TS]))[0]).toEqual(["Cystic fibrosis", [270, 360]]);
    // The swatch draws the section it is given (16px, at 6 6).
    const p = family([CF, TS], "nsgc2022");
    expect(renderToStaticMarkup(<TagSwatchSvg tag={CF} pedigree={p} />)).toContain(sectorPath(14, 14, 16, 180, 360));
  });
});

describe("a condition's chosen carrier fill (#129)", () => {
  const carrierSector = (p: Pedigree, id = "b") => symbolPaint(byId(p, id), p).sectors.find(s => s.carrier && s.tag.id === "cf")!;

  it("colour: carriers are drawn in the chosen fill in the condition's colour; absent is the automatic choice", () => {
    const p = family([{ ...CF, carrierFill: "dots" }, TS], "nsgc2022");
    expect(carrierSector(p)).toMatchObject({ fill: "dots", color: "#d62728", start: 180, end: 360 });
    expect(carrierSector(family([CF, TS], "nsgc2022"))).toMatchObject({ fill: "diagonal", color: "#d62728" });
    // The affected section keeps its own fill.
    expect(symbolPaint(byId(p, "a"), p).sectors[0]).toMatchObject({ fill: "solid", color: "#d62728" });
    expect(carrierFillClash(p.tags![0]!, p)).toBeNull();
  });

  it("a carrier fill that would look like someone affected is drawn in the lighter tint", () => {
    // Its own fill.
    const own = family([{ ...CF, fill: "vertical", carrierFill: "vertical" }, TS], "nsgc2022");
    expect(carrierSector(own)).toMatchObject({ fill: "vertical", color: tint("#d62728", CARRIER_TINT) });
    expect(carrierFillClash(own.tags![0]!, own)).toMatchObject({ kind: "section", tag: { id: "cf" } });
    // Black and white: TS is given horizontal lines, so CF carriers in horizontal lines are mid grey.
    const mono = family([{ ...CF, carrierFill: "horizontal" }, TS], "nsgc2022", "monochrome");
    expect(tagPaint(TS, mono)).toEqual({ color: "#000000", fill: "horizontal" });
    expect(carrierSector(mono)).toMatchObject({ fill: "horizontal", color: "#8c8c8c" });
    expect(carrierFillClash(mono.tags![0]!, mono)).toMatchObject({ kind: "section", tag: { id: "ts" } });
    // A pattern no one has stays black.
    const free = family([{ ...CF, carrierFill: "vertical" }, TS], "nsgc2022", "monochrome");
    expect(carrierSector(free)).toMatchObject({ fill: "vertical", color: "#000000" });
    // Black dots are the plain carrier's half.
    const dots = family([{ ...CF, carrierFill: "dots" }, TS], "nsgc2022", "monochrome");
    expect(carrierFillClash(dots.tags![0]!, dots)).toEqual({ kind: "carrier" });
    expect(carrierSector(dots).color).toBe("#8c8c8c");
  });

  it("a carrier is never solid: not offered, refused on import, and drawn as the automatic choice", () => {
    expect(CARRIER_FILL_OPTIONS.map(o => o.value)).toEqual(TAG_FILL_OPTIONS.map(o => o.value).filter(v => v !== "solid"));
    for (const fill of TAG_FILL_OPTIONS.map(o => o.value)) {
      const solid = { ...CF, fill, carrierFill: "solid" } as unknown as Tag;
      const p = family([solid, TS], "nsgc2022");
      expect(conditionCarrierPaint(solid, p), fill).toEqual(carrierPaintFrom(conditionPaint(solid, p)));
      expect(conditionCarrierPaint(solid, p).fill, fill).not.toBe("solid");
      expect(carrierFillClash(solid, p)).toBeNull();
    }
    const file = JSON.parse(exportJson(family([{ ...CF, carrierFill: "dots" }, TS], "nsgc2022")));
    file.pedigree.tags[0].carrierFill = "solid";
    const result = importJson(JSON.stringify(file));
    expect(result.hasErrors).toBe(true);
    expect(JSON.stringify(result)).toContain("carrierFill");
  });

  it("every chosen fill, in colour and black and white, keeps carriers and affected people of every condition apart", () => {
    for (const fill of TAG_FILL_OPTIONS.map(o => o.value)) {
      for (const carrierFill of CARRIER_FILL_OPTIONS.map(o => o.value)) {
        for (const notation of ["nsgc2008", "nsgc2022"] as const) {
          for (const mono of [undefined, "monochrome" as const]) {
            for (const tags of [[{ ...CF, fill, carrierFill }], [{ ...CF, fill, carrierFill }, { ...TS, carrierFill }]]) {
              const p = family(tags, notation, mono);
              const affected = [...quadrantTags(p).map(t => conditionPaint(t, p)), { color: "#000000", fill: "solid" }, PLAIN_CARRIER_PAINT];
              for (const t of tags) {
                const carrier = conditionCarrierPaint(t, p);
                expect(carrier.fill).toBe(carrierFill);
                for (const a of affected) expect(carrier, `${fill} ${carrierFill} ${notation} ${mono}`).not.toEqual(a);
              }
            }
          }
        }
      }
    }
  });

  it("a trait has no carriers, and an unknown carrier fill from a newer file is the automatic choice", () => {
    const trait: Tag = { ...CF, kind: "trait", carrierFill: "dots" };
    const p = family([trait, TS], "nsgc2022");
    expect(carrierFillClash(trait, p)).toBeNull();
    expect(conditionCarrierPaint(trait, p)).toEqual(carrierPaintFrom(conditionPaint(trait, p)));
    const odd = { ...CF, carrierFill: "plaid" } as unknown as Tag;
    const q = family([odd, TS], "nsgc2022");
    expect(conditionCarrierPaint(odd, q)).toEqual({ color: "#d62728", fill: "diagonal" });
  });

  it("the \"<condition> carrier\" swatch is drawn with it, the condition's own swatch is not", () => {
    const p = family([{ ...CF, carrierFill: "crosshatch" }, TS], "nsgc2022");
    const cf = p.tags![0]!;
    expect(keyRows(p, "export").tags.filter(r => r.kind === "tag" && r.tag.id === "cf").map(r => r.label)).toEqual(["Cystic fibrosis", "Cystic fibrosis carrier"]);
    expect(conditionCarrierPaint(cf, p)).toEqual({ fill: "crosshatch", color: "#d62728" });
    expect(conditionPaint(cf, p).fill).not.toBe("crosshatch");
    // The swatch component draws the paint it is given; the figure export draws the carriers with it.
    expect(renderToStaticMarkup(<TagSwatchSvg tag={cf} pedigree={p} carrier />)).toContain(`data-tag-fill="crosshatch"`);
    expect(exportSvg(p)).toContain(`data-tag-fill="crosshatch"`);
  });

  it("JSON keeps it; the importer refuses a fill name it does not know", () => {
    const p = family([{ ...CF, carrierFill: "dots" }, TS], "nsgc2022");
    expect(importJson(exportJson(p)).pedigree!.tags![0]!.carrierFill).toBe("dots");
    const bad = JSON.parse(exportJson(p));
    bad.pedigree.tags[0].carrierFill = "plaid";
    const result = importJson(JSON.stringify(bad));
    expect(result.hasErrors).toBe(true);
    expect(JSON.stringify(result)).toContain("carrierFill");
  });
});

describe("one condition in black and white is solid black (NSGC 2022)", () => {
  /** One condition, no one affected without it recorded (d, f and g would be a plain black fill). */
  const single = (tagFills?: "monochrome", notation: NotationEdition | "none" = "nsgc2022", tags: Tag[] = [CF]) => {
    const p = family(tags, notation === "none" ? undefined : notation, tagFills);
    const drop = new Set(["d", "f", "g"]);
    p.individuals = p.individuals.filter(i => !drop.has(i.id));
    p.parentOf.p = p.parentOf.p!.filter(id => !drop.has(id));
    return p;
  };
  const paint = (p: Pedigree, id: string) => symbolPaint(byId(p, id), p);

  it("affected is solid black, its carrier black hatch, the plain carrier a dotted half", () => {
    const p = single("monochrome");
    expect(paint(p, "a")).toMatchObject({ base: "white", core: false, sectors: [{ tag: CF, start: 0, end: 360, fill: "solid", color: "#000000" }] });
    expect(paint(p, "b").sectors).toMatchObject([{ tag: CF, start: 0, end: 360, fill: "diagonal", color: "#000000", carrier: true }]);
    expect(paint(p, "e").sectors).toMatchObject([{ tag: PLAIN_CARRIER_TAG, start: 0, end: 180, fill: "dots" }]);
    expect(conditionPaint(CF, p)).toEqual({ color: "#000000", fill: "solid" });
    expect(conditionCarrierPaint(CF, p)).toEqual({ color: "#000000", fill: "diagonal" });
    // A second condition defined but unused keeps it solid black.
    const two = single("monochrome", "nsgc2022", [CF, TS]);
    two.individuals = two.individuals.map(i => ({ ...i, tags: i.tags?.filter(t => t !== "ts"), carrierTags: i.carrierTags?.filter(t => t !== "ts") }));
    expect(paint(two, "a").sectors).toMatchObject([{ start: 0, end: 360, fill: "solid", color: "#000000" }]);
  });

  it("colour keeps the tag colour; 2008, a chosen pattern, two conditions and a plain black fill keep the pattern", () => {
    expect(paint(single(), "a").sectors).toMatchObject([{ fill: "solid", color: CF.color }]);
    expect(paint(single(), "b").sectors).toMatchObject([{ fill: "diagonal", color: CF.color }]);
    for (const notation of ["none", "nsgc2008"] as const) {
      const p = single("monochrome", notation);
      expect(paint(p, "a").sectors).toMatchObject([{ start: 270, end: 360, fill: tagPaint(CF, p).fill }]);
      expect(tagPaint(CF, p).fill).not.toBe("solid");
    }
    const own = single("monochrome", "nsgc2022", [{ ...CF, fill: "crosshatch" }]);
    expect(paint(own, "a").sectors).toMatchObject([{ fill: "crosshatch" }]);
    const both = family([CF, TS], "nsgc2022", "monochrome");
    expect(paint(both, "a").sectors[0]!.fill).not.toBe("solid");
    // Someone affected with no condition recorded is solid black: the condition keeps its hatch.
    const plain = family([CF], "nsgc2022", "monochrome");
    expect(paint(plain, "d").base).toBe("black");
    expect(paint(plain, "a").sectors[0]!.fill).toBe("diagonal");
  });

  it("the key names it: a solid black whole swatch for the condition, then its carriers, hatched; no plain Affected row", () => {
    const p = single("monochrome");
    expect(keyTagSections(p)).toEqual([["Cystic fibrosis", [0, 360]], ["Cystic fibrosis carrier", [0, 360]]]);
    expect(keyRows(p, "export").symbols.map(r => r.kind)).not.toContain("affected");
    // The export contains the black symbol.
    expect(exportSvg(p)).toContain(`<path d="${sectorPath(20, 20, 40, 0, 360)}" fill="#000000"`);
    expect(lintExport(p)).toEqual([]);
    expect(lintUShape(p)).toEqual([]);
    expect(lintScene(p, buildScene(p))).toEqual([]);
  });
});

describe("renderers (#115)", () => {
  const html = (p: Pedigree, id: string) =>
    renderToStaticMarkup(<svg><SymbolShape glyph={{ ...standaloneGlyph(byId(p, id)), paint: symbolPaint(byId(p, id), p) }} size={40} clipId="k" /></svg>);

  it("canvas symbol: carrier sectors are marked, no dot in 2022, the dot in 2008", () => {
    const p22 = family(undefined, "nsgc2022"), p08 = family();
    expect(html(p22, "b")).toContain(`data-carrier-sector="cf"`);
    expect(html(p22, "e")).toContain(`data-carrier-sector="${PLAIN_CARRIER_TAG.id}"`);
    expect(symbolPaint(byId(p22, "e"), p22).dot).toBe(false);
    expect(symbolPaint(byId(p08, "e"), p08)).toMatchObject({ dot: true, sectors: [] });
    expect(html(p08, "e")).not.toContain("data-carrier-sector");
  });

  it("key rows: conditions and their carriers, plain flags not recorded", () => {
    const p = family(undefined, "nsgc2022");
    expect(keyTagRows(p).map(r => r.label)).toEqual(["Cystic fibrosis", "Cystic fibrosis carrier", "Tay-Sachs", "Tay-Sachs carrier"]);
    const st = statusKeyRows(p);
    expect(st).toMatchObject({
      affectedLabel: "Affected (condition not recorded)", carrierLabel: "Carrier (condition not recorded)", carrierHalf: true,
      coreLabel: "Affected, condition not recorded (black centre)",
    });
    expect(st.affected!.id).toBe("d");
    // One condition: plain labels.
    const one = family([CF], "nsgc2022");
    expect(statusKeyRows(one).carrierLabel).toBe("Carrier");
    // A condition with carriers only lists just the carrier row.
    const carriersOnly = { ...family(undefined, "nsgc2022"), individuals: [ind("z", { carrierTags: ["ts"] })] };
    expect(keyTagRows(carriersOnly).map(r => r.label)).toEqual(["Tay-Sachs carrier"]);
  });

  it("app legend lists the carrier rows and the plain rows", () => {
    const out = renderToStaticMarkup(<Legend pedigree={family(undefined, "nsgc2022")} />);
    expect(out).toContain(`data-legend-carrier-row="cf"`);
    expect(out).toContain("Cystic fibrosis carrier");
    expect(out).toContain("Carrier (condition not recorded)");
    expect(out).toContain(`data-carrier-sector="${PLAIN_CARRIER_TAG.id}"`);
    const old = renderToStaticMarkup(<Legend pedigree={family([])} />);
    expect(old).toContain(">Carrier<");
  });

  it("Person tab section (#136): conditions first with a status select and carrier swatch, then other tags as checkboxes", () => {
    const trait: Tag = { id: "tall", label: "Tall", color: "#2ca02c", style: "quadrant", kind: "trait" };
    const p = { ...family([trait, CF, TS], "nsgc2022"), individuals: family().individuals.map(i => i.id === "c" ? { ...i, tags: ["ts", "tall"] } : i) };
    const noop = () => {};
    const out = renderToStaticMarkup(
      <ConditionsAndTags pedigree={p} {...personTagRows(byId(p, "c"))} onConditionState={noop} onToggleTag={noop} onset={{ of: () => "", set: noop }} actions={{ condition: "person.condition", tag: "person.tag" }} />,
    );
    expect(out).toContain(CONDITIONS_AND_TAGS);
    // Conditions before the trait, although the trait is defined first.
    expect(out.indexOf('data-condition-row="cf"')).toBeLessThan(out.indexOf('data-tag-row="tall"'));
    expect(out.indexOf('data-condition-row="ts"')).toBeLessThan(out.indexOf('data-tag-row="tall"'));
    // c is a carrier of CF and affected with Tay-Sachs: the selects say so, the CF swatch is the carrier one.
    const row = (id: string) => out.slice(out.indexOf(`data-condition-row="${id}"`) + 1).split(/data-(condition|tag)-row/)[0]!;
    expect(row("cf")).toMatch(/<option value="carrier" selected/);
    expect(row("cf")).toContain("legend-clip-cf-carrier");
    expect(row("ts")).toMatch(/<option value="affected" selected/);
    expect(row("ts")).toContain('aria-label="Age of onset of Tay-Sachs"');
    expect(row("cf")).not.toContain("Age of onset");
    // The trait is a checkbox, ticked.
    expect(out.slice(out.indexOf('data-tag-row="tall"'))).toMatch(/type="checkbox"[^>]*checked/);
  });

  it("the legend lists conditions and tags under the shared name (#136)", () => {
    expect(renderToStaticMarkup(<Legend pedigree={family(undefined, "nsgc2022")} />)).toContain(CONDITIONS_AND_TAGS);
  });

  for (const notation of ["nsgc2022", "nsgc2008"] as const) {
    for (const mono of [undefined, "monochrome" as const]) {
      it(`exports draw it and lint clean (${notation}${mono ? ", black and white" : ""})`, () => {
        const p = family(undefined, notation, mono);
        const svg = exportSvg(p);
        expect(svg).toContain("Cystic fibrosis carrier");
        expect(svg).toContain("Carrier (condition not recorded)");
        expect(lintExport(p)).toEqual([]);
        expect(lintUShape(p)).toEqual([]);
        expect(exportUShapeSvg(p)).toContain("Tay-Sachs carrier");
        expect(lintScene(p, buildScene(p))).toEqual([]);
        // The plain carrier row: the 2008 dot, the 2022 dotted half.
        expect(keyRows(p, "export").symbols.filter(r => r.kind === "carrier")).toEqual([
          { kind: "carrier", shape: expect.any(String), half: notation === "nsgc2022", label: "Carrier (condition not recorded)" },
        ]);
      });
    }
  }

  it("export: no white slash over a 2022 condition-affected stillbirth (white base)", () => {
    const p = family(undefined, "nsgc2022");
    byId(p, "a").lifeStatus = "stillbirth";
    expect(exportSvg(p)).not.toContain(`stroke="white" clip-path="url(#`);
  });
});

describe("data (#115)", () => {
  it("round-trips carrierTags through JSON and warns on an unknown id", () => {
    const p = family(undefined, "nsgc2022");
    const back = importJson(exportJson(p)).pedigree!;
    expect(byId(back, "gm").carrierTags).toEqual(["cf", "ts"]);
    const bad = JSON.parse(exportJson(p));
    bad.pedigree.individuals[0].carrierTags = ["nope"];
    expect(importJson(JSON.stringify(bad)).issues.some(i => i.path?.includes("carrierTags"))).toBe(true);
    bad.pedigree.individuals[0].carrierTags = "cf";
    expect(importJson(JSON.stringify(bad)).hasErrors).toBe(true);
  });

  it("CSV: carrier is any carrier, carrier_of names the conditions", () => {
    const [header, ...rows] = exportCsv(family()).split("\n");
    const cols = header!.split(",");
    const at = (row: string, col: string) => JSON.parse(`[${row}]`)[cols.indexOf(col)];
    expect(cols.indexOf("carrier_of")).toBe(cols.indexOf("dod") + 1);
    expect(at(rows[1]!, "carrier_of")).toBe("Cystic fibrosis;Tay-Sachs");
    expect(at(rows[1]!, "carrier")).toBe("1");
    expect(at(rows[6]!, "carrier")).toBe("1");
    expect(at(rows[6]!, "carrier_of")).toBe("");
  });

  it("Affected only seeds carriers of a condition", () => {
    const p: Pedigree = { ...family(), individuals: [ind("x"), ind("y", { carrierTags: ["ts"] })], partnerships: [], parentOf: {} };
    expect([...affectedOnlySeeds(p)]).toEqual(["y"]);
  });

  it("batch status counts each condition's states", () => {
    const st = batchStatus(family(), ["a", "b", "c"]);
    expect(st.conditions.cf).toEqual({ affected: 1, carrier: 2, none: 0 });
    expect(st.conditions.ts).toEqual({ affected: 1, carrier: 0, none: 2 });
  });
});

describe("condition-not-recorded warning (#115)", () => {
  it("only with two or more conditions, one fix per condition", () => {
    const rule = (p: Pedigree) => findProblems(p).filter(x => x.rule === "condition-not-recorded");
    expect(rule(family([CF]))).toEqual([]);
    const probs = rule(family());
    expect(probs.map(x => x.individualId)).toEqual(["d", "e", "f", "g"]);
    const d = probs.find(x => x.individualId === "d")!;
    expect(d.field).toBe("conditions");
    expect([d.fix!.label, ...d.moreFixes!.map(f => f.label)]).toEqual(["Record as Cystic fibrosis", "Record as Tay-Sachs"]);
    const e = probs.find(x => x.individualId === "e")!;
    expect(e.moreFixes![0]!.label).toBe("Record as Tay-Sachs carrier");
  });

  it("the fix records the condition and clears the warning", () => {
    usePedigreeStore.getState().initialize(family());
    const problems = () => findProblems(usePedigreeStore.getState().pedigree).filter(x => x.rule === "condition-not-recorded");
    usePedigreeStore.getState().applyFix(problems().find(x => x.individualId === "e")!.moreFixes![0]!);
    const e = usePedigreeStore.getState().pedigree.individuals.find(i => i.id === "e")!;
    expect(e).toMatchObject({ carrier: false, carrierTags: ["ts"] });
    usePedigreeStore.getState().applyFix(problems().find(x => x.individualId === "d")!.fix!);
    expect(problems().map(x => x.individualId)).toEqual(["f", "g"]);
  });
});

describe("trait quadrants (#118)", () => {
  const COHORT: Tag = { id: "cohort", label: "Cohort", color: "#2ca02c", style: "quadrant", kind: "trait" };
  /** One condition (CF) and one trait: x has the trait only, y the trait and the plain flag. */
  function withTrait(notation: NotationEdition = "nsgc2022", tagFills?: "monochrome"): Pedigree {
    const p = family([CF, COHORT], notation, tagFills);
    p.individuals.push(ind("x", { tags: ["cohort"], sibOrder: 7 }), ind("y", { affected: true, tags: ["cohort"], sibOrder: 8 }));
    p.parentOf.p!.push("x", "y");
    return p;
  }

  it("is not a condition: modes, affected, PED and CSV, the Affected only filter", () => {
    const p = withTrait();
    expect(conditionMode(p)).toBe("single");
    expect(isAffected(byId(p, "x"), p)).toBe(false);
    expect(affectedOnlySeeds(p).has("x")).toBe(false);
    // PED rows follow the individuals; the sixth column is affection (1 unaffected).
    const rows = exportPed(p).split("\n").filter(l => l.trim() && !l.startsWith("#"));
    const row = rows[rows.length - p.individuals.length + p.individuals.findIndex(i => i.id === "x")]!;
    expect(row.split("\t")[5]).toBe("1");
    const csv = exportCsv(p).split("\n");
    const col = csv[0]!.split(",").indexOf("affected");
    expect(csv.find(l => l.split(",")[1] === '"x"')!.split(",")[col]).toBe('"0"');
  });

  it("takes a section like a condition, and never the solid black of NSGC shading", () => {
    const p = withTrait();
    expect(sectionCount(p)).toBe(2);
    expect(symbolPaint(byId(p, "x"), p)).toMatchObject({ base: "white", core: false, sectors: [{ tag: COHORT }] });
    const alone = family([COHORT], "nsgc2022", "monochrome");
    alone.individuals.push(ind("x", { tags: ["cohort"] }));
    alone.parentOf.p!.push("x");
    expect(conditionPaint(COHORT, alone).fill).not.toBe("solid");
  });

  it("affected with a trait: black under its section, the black centre on top, no warning with one condition", () => {
    for (const notation of ["nsgc2022", "nsgc2008"] as const) {
      const p = withTrait(notation);
      expect(symbolPaint(byId(p, "y"), p), notation).toMatchObject({ base: "black", core: true });
      expect(findProblems(p).filter(x => x.individualId === "y" && x.rule === "condition-not-recorded")).toEqual([]);
    }
  });

  it("the store and the menus treat a trait as a plain tag", () => {
    usePedigreeStore.getState().initialize(withTrait());
    usePedigreeStore.getState().setIndividualTag("b", "cohort", true);
    const b = usePedigreeStore.getState().pedigree.individuals.find(i => i.id === "b")!;
    expect(b.tags).toEqual(["cohort"]);
    expect(b.carrierTags).toEqual(["cf"]);
    expect(batchStatus(usePedigreeStore.getState().pedigree, ["b"]).conditions).toEqual({ cf: { affected: 0, carrier: 1, none: 0 } });
  });

  it("survives JSON export and import; an unknown kind is reported", () => {
    const p = withTrait();
    expect(importJson(exportJson(p)).pedigree!.tags!.find(t => t.id === "cohort")!.kind).toBe("trait");
    const bad = JSON.parse(exportJson(p));
    bad.pedigree.tags[1].kind = "maybe";
    expect(importJson(JSON.stringify(bad)).issues.some(i => i.path?.includes("kind"))).toBe(true);
  });
});

describe("store actions (#115)", () => {
  const get = () => usePedigreeStore.getState();
  const who = (id: string) => get().pedigree.individuals.find(i => i.id === id)!;
  beforeEach(() => get().initialize(family()));

  it("setConditionStatus is one undo step, and a no-op makes none", () => {
    expectOneUndoStep(() => get().setConditionStatus("d", "cf", "carrier"));
    expect(who("d")).toMatchObject({ carrierTags: ["cf"], affected: true });
    expectNoEdit(() => get().setConditionStatus("d", "cf", "carrier"));
    get().undo();
    expect(who("d").carrierTags).toBeUndefined();
  });

  it("setConditionStatusMany marks several in one step", () => {
    expectOneUndoStep(() => get().setConditionStatusMany(["a", "b", "d"], "ts", "carrier"));
    for (const id of ["a", "b", "d"]) expect(who(id).carrierTags).toContain("ts");
    expect(get().notice?.text).toBe("Marked 3 carriers of Tay-Sachs.");
  });

  it("ticking a condition tag records affected; deleting a tag drops it from carrierTags", () => {
    get().setIndividualTag("b", "ts", true);
    expect(who("b")).toMatchObject({ affected: false, tags: ["ts"] });
    get().deleteTag("cf");
    expect(who("gm").carrierTags).toEqual(["ts"]);
    expect(who("gf").carrierTags).toBeUndefined();
  });

  it("with one condition, setAffected, setCarrier and the batch apply it", () => {
    get().initialize(family([CF]));
    get().setAffected("d", true);
    get().setCarrier("e", true);
    get().setAffectedMany(["b"], true);
    get().setCarrierStatusMany(["gf", "a"], "carrier");
    expect(who("b")).toMatchObject({ affected: false, tags: ["cf"] });
    expect(who("a")).toMatchObject({ carrierTags: ["cf"] });
    expect(who("a").tags).toBeUndefined();
    get().setPresymptomatic("a", true);
    expect(who("a").carrierTags).toBeUndefined();
  });
});

describe("every example in both notations and in black and white (#115)", () => {
  for (const ex of EXAMPLES) {
    for (const notation of ["nsgc2022", "nsgc2008"] as const) {
      it(`${ex.label}, ${notation}`, () => {
        for (const tagFills of ["color", "monochrome"] as const) {
          const p: Pedigree = { ...ex.data, canvasSettings: { ...ex.data.canvasSettings!, notation, tagFills } };
          expect(lintExport(p), "export").toEqual([]);
          expect(lintUShape(p), "u-shape").toEqual([]);
          expect(lintScene(p, buildScene(p)), "render").toEqual([]);
        }
      });
    }
  }
});
