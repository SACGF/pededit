import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { EXAMPLES } from "../../data/examples";
import { importPed } from "../../io/ped";
import { lintExport } from "../../io/svg/exportLint";
import { pathPoints } from "../couplePath";
import { duplicateArcD, duplicateArcPoints } from "../duplicateArc";
import { arcCollisions, chooseArcRoute } from "../duplicateArc";
import { buildScene } from "../scene";
import type { Scene } from "../scene";
import { lintScene } from "../renderLint";

const HALF = 20, SLOT = 80, BULGE = 28;
const arcCodes = (p: Pedigree, flow: Scene) => lintScene(p, flow).filter(f => f.code.startsWith("arc-")).map(f => `${f.code} ${f.individuals[1]}`);
/** The flow with every arc drawn as the usual curve. */
const unrouted = (flow: Scene): Scene =>
  ({ ...flow, duplicates: flow.duplicates.map(e => ({ ...e, data: { bulge: e.data.bulge } })) });
const example = (label: string) => EXAMPLES.find(e => e.label === label)!.data;

describe("pathPoints", () => {
  it("follows M, L and Q", () => {
    expect(pathPoints("M 0 0 L 10 0 Q 20 0 20 10", 2)).toEqual([[0, 0], [10, 0], [17.5, 2.5], [20, 10]]);
  });

  it("gives the usual curve's ends and the routed arc's corners", () => {
    const usual = duplicateArcPoints({ a: { x: 0, y: 0 }, b: { x: 240, y: 120 }, bulge: BULGE, half: HALF });
    expect(usual[0]).toEqual([HALF, 0]);
    expect(usual.at(-1)).toEqual([240, 120 - HALF]);
    const routed = duplicateArcPoints({ a: { x: 0, y: 0 }, b: { x: 240, y: 120 }, bulge: BULGE, half: HALF, legDx: SLOT / 2 });
    expect(routed[0]).toEqual([HALF, 0]);
    expect(routed.at(-1)).toEqual([240, 120 - HALF]);
    // Down the gap beside the upper copy, then along above the lower row.
    expect(routed.some(([x, y]) => x === SLOT / 2 && y > HALF && y < 120 - HALF - BULGE)).toBe(true);
    expect(routed.filter(([, y]) => y === 120 - HALF - BULGE).length).toBeGreaterThan(1);
    expect(Math.max(...routed.map(([, y]) => y))).toBe(120 - HALF);
  });
});

describe("duplicateArcD with a leg", () => {
  it("ignores the leg for copies on one row", () => {
    expect(duplicateArcD({ a: { x: 0, y: 0 }, b: { x: 240, y: 0 }, bulge: BULGE, half: HALF, legDx: 40 })).toBe(duplicateArcD({ a: { x: 0, y: 0 }, b: { x: 240, y: 0 }, bulge: BULGE, half: HALF }));
  });

  it("goes straight down when the lower copy is under the leg", () => {
    expect(duplicateArcD({ a: { x: 0, y: 0 }, b: { x: 40, y: 120 }, bulge: BULGE, half: HALF, legDx: 40 })).toBe("M 20 0 L 30 0 Q 40 0 40 10 L 40 100");
  });

  it("leaves from the side the leg is on, whichever copy is given first", () => {
    expect(duplicateArcD({ a: { x: 240, y: 120 }, b: { x: 0, y: 0 }, bulge: BULGE, half: HALF, legDx: -40 })).toMatch(/^M -20 0 L -30 0 Q -40 0 -40 10 /);
  });
});

describe("chooseArcRoute", () => {
  const a = { x: 0, y: 0 }, b = { x: 240, y: 120 };
  const person = (id: string, x: number, y: number) => ({ id, x, y, text: null });

  it("keeps the usual curve when it passes through nobody", () => {
    expect(chooseArcRoute({ a, b, bulge: BULGE, half: HALF }, { slotWidth: SLOT, others: [person("far", 400, 0)], lines: [] })).toBeUndefined();
    expect(chooseArcRoute({ a, b: { x: 240, y: 0 }, bulge: BULGE, half: HALF }, { slotWidth: SLOT, others: [person("between", 80, 0)], lines: [] })).toBeUndefined();
  });

  it("flattens an arc on one row to pass under text hanging from the row above", () => {
    const text = { x: 120, halfWidth: 30, top: -100, bottom: -HALF - 12 };
    expect(chooseArcRoute({ a, b: { x: 240, y: 0 }, bulge: 15.4, half: HALF }, { slotWidth: SLOT, others: [{ id: "above", x: 120, y: -120, text }], lines: [] })).toEqual({ bulge: 15.4 - 7 });
  });

  it("goes down the gap facing the lower copy when someone is between the copies", () => {
    expect(chooseArcRoute({ a, b, bulge: BULGE, half: HALF }, { slotWidth: SLOT, others: [person("between", 80, 0)], lines: [] })).toEqual({ legDx: 40, bulge: BULGE });
    expect(chooseArcRoute({ a: b, b: { x: 480, y: 0 }, bulge: BULGE, half: HALF }, { slotWidth: SLOT, others: [person("between", 400, 0)], lines: [] })).toEqual({ legDx: -40, bulge: BULGE });
  });

  it("goes round the far side when a couple line leaves the facing side", () => {
    expect(chooseArcRoute({ a, b, bulge: BULGE, half: HALF }, { slotWidth: SLOT, others: [person("partner", 80, 0)], lines: [[0, 0, 80, 0]] })?.legDx).toBe(-40);
  });

  it("runs clear of a sibship bar at the usual height, and of another routed arc", () => {
    const bar: [number, number, number, number] = [-200, 120 - HALF - BULGE, 400, 120 - HALF - BULGE];
    expect(chooseArcRoute({ a, b, bulge: BULGE, half: HALF }, { slotWidth: SLOT, others: [person("between", 80, 0)], lines: [bar] })).toEqual({ legDx: 40, bulge: BULGE - 7 });
    expect(chooseArcRoute({ a, b, bulge: BULGE, half: HALF }, { slotWidth: SLOT, others: [person("between", 80, 0)], lines: [], taken: [BULGE] })).toEqual({ legDx: 40, bulge: BULGE - 7 });
  });

  it("goes round a line the usual curve crosses", () => {
    expect(chooseArcRoute({ a, b, bulge: BULGE, half: HALF }, { slotWidth: SLOT, others: [], lines: [[120, -10, 120, 40]] })).toEqual({ legDx: 40, bulge: BULGE });
    // A line meeting the arc's end (a drop into the lower copy) is not crossed.
    expect(chooseArcRoute({ a, b, bulge: BULGE, half: HALF }, { slotWidth: SLOT, others: [], lines: [[240, 60, 240, 100]] })).toBeUndefined();
  });

  it("crosses a line rather than pass through someone", () => {
    const line: [number, number, number, number] = [30, 40, 60, 40];
    // The facing route's leg crosses the line, so the far side is taken while it is clear...
    expect(chooseArcRoute({ a, b, bulge: BULGE, half: HALF }, { slotWidth: SLOT, others: [person("between", 80, 0)], lines: [line] })?.legDx).toBe(-40);
    // ...and the crossing is kept when the far side passes through someone.
    expect(chooseArcRoute({ a, b, bulge: BULGE, half: HALF }, { slotWidth: SLOT, others: [person("between", 80, 0), person("left", -40, 60)], lines: [line] })).toEqual({ legDx: 40, bulge: BULGE });
  });

  it("counts a symbol from inside its box and text from its box", () => {
    // An arc on one row, 30px above the symbol tops at y = 0.
    const pts: [number, number][] = [[0, 0], [0, -30], [100, -30], [100, 0]];
    const text = { x: 50, halfWidth: 10, top: -60, bottom: -25 };
    const at = (o: Partial<typeof text>) => arcCollisions(pts, [{ id: "s", x: 500, y: 500, text: { ...text, ...o } }], HALF).labels;
    expect(arcCollisions(pts, [{ id: "s", x: 50, y: -30, text: null }], HALF).symbols).toEqual(["s"]);
    expect(arcCollisions(pts, [{ id: "s", x: 50, y: -30 - HALF, text: null }], HALF).symbols).toEqual([]);
    expect(at({})).toEqual(["s"]);
    expect(at({ bottom: -30 })).toEqual([]);
    // Text hanging to the symbol tops leaves no room for any arc, so it is not counted.
    expect(at({ bottom: -5 })).toEqual([]);
  });
});

describe("dashed arcs keep off other people (#192)", () => {
  it("House Targaryen: Daemon's arc is routed, and as a plain curve it would run through his brother, Alicent and Viserys I", () => {
    const p = example("House Targaryen");
    for (const compact of [false, true]) {
      const flow = buildScene(p, { compact });
      expect(flow.duplicates.filter(e => e.data.legDx !== undefined).map(e => e.id)).toEqual(["duplicate-Daemon-0"]);
      expect(arcCodes(p, flow)).toEqual([]);
      expect(arcCodes(p, unrouted(flow))).toEqual(expect.arrayContaining(["arc-through-symbol Aegon_Baelon", "arc-through-symbol Alicent_Hightower", "arc-through-label Viserys_I"]));
    }
  });

  it("Spanish Habsburgs: Philip IV's arc goes down between the labels beside him", () => {
    const p = example("Spanish Habsburgs");
    const flow = buildScene(p);
    expect(flow.duplicates.filter(e => e.data.legDx !== undefined).map(e => e.id)).toEqual(["duplicate-Philip_IV-0"]);
    expect(arcCodes(p, flow)).toEqual([]);
    expect(arcCodes(p, unrouted(flow))).toEqual(["arc-through-label Maria_Anna_of_Austria"]);
  });

  it("the kinship2 sample: two routed arcs ending on one row run at different heights", () => {
    const file = path.resolve(__dirname, "../../../../test-data/ped/large/kinship2_sample.ped");
    const p = importPed(fs.readFileSync(file, "utf8")).pedigrees[0]!.pedigree;
    for (const compact of [false, true]) {
      const flow = buildScene(p, { compact });
      const routed = flow.duplicates.filter(e => e.data.legDx !== undefined);
      expect(routed.length).toBe(2);
      expect(new Set(routed.map(e => e.data.bulge)).size).toBe(2);
      expect(arcCodes(p, flow)).toEqual([]);
      expect(arcCodes(p, unrouted(flow)).filter(c => c.startsWith("arc-through-symbol")).length).toBeGreaterThan(8);
      expect(lintExport(p, { compact }).filter(f => f.code.startsWith("arc-"))).toEqual([]);
    }
  });

  it("Grandparent and grandchild's partner: Z's arc goes round rather than cross GF's line of descent (#276)", () => {
    const p = example("Grandparent and grandchild's partner");
    const flow = buildScene(p);
    expect(flow.duplicates.filter(e => e.data.legDx !== undefined).map(e => e.id)).toEqual(["duplicate-Z-0"]);
    expect(arcCodes(p, flow)).toEqual([]);
  });

  it("an arc that passes through nobody and crosses no line is left as the usual curve", () => {
    for (const ex of EXAMPLES.filter(e => !["House Targaryen", "Spanish Habsburgs", "Grandparent and grandchild's partner"].includes(e.label))) {
      expect(buildScene(ex.data).duplicates.filter(e => e.data.legDx !== undefined).map(e => `${ex.label} ${e.id}`)).toEqual([]);
    }
  });
});
