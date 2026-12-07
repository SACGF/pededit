import { describe, it, expect, beforeEach } from "vitest";
import { alignPedigreeByFamily, drawnLeftPartner } from "@pedigree-editor/layout-engine";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { M, F, couple, build } from "../../fixtures/features";
import { expectNoEdit, expectOneUndoStep } from "../../store/__tests__/undoSteps";
import { swapSidesPlan } from "../partners";
import { buildScene } from "../scene";
import { lintScene } from "../renderLint";
import { usePedigreeStore } from "../../store/usePedigreeStore";
import { importJson, exportJson } from "../../io/json";
import { EXAMPLES } from "../../data/examples";

/** Swap sides (#106). */

/** H1 = W = H2: W has a child with each husband; W's parents F, M are drawn. */
function pedigree(): Pedigree {
  return build(
    [
      M("F"),
      F("M"),
      F("W"),
      M("S"),
      M("H1"),
      M("H2"),
      M("a"),
      F("b"),
      M("x"),
      F("y"),
    ],
    [
      couple("FM", "F", "M"),
      couple("W1", "H1", "W"),
      couple("W2", "H2", "W"),
      couple("xy", "x", "y"),
    ],
    { FM: ["W", "S"], W1: ["a"], W2: ["b"], xy: [] },
  );
}

const store = () => usePedigreeStore.getState();
const leftOf = (p: Pedigree, pid: string) => drawnLeftPartner(p, alignPedigreeByFamily(p), pid);

describe("swap sides (#106)", () => {
  beforeEach(() => store().initialize(pedigree()));

  it("swaps a childless couple, as one undo step, pinning nobody", () => {
    expect(leftOf(store().pedigree, "xy")).toBe("x");
    expect(expectOneUndoStep(() => store().swapPartnerSides("xy"))).toBeNull();
    expect(store().pedigree.partnerships.find(p => p.id === "xy")!.leftPartner).toBe("y");
    expect(leftOf(store().pedigree, "xy")).toBe("y");
    expect(store().pedigree.pinnedPositions ?? {}).toEqual({});
    store().swapPartnerSides("xy");
    expect(leftOf(store().pedigree, "xy")).toBe("x");
    store().undo();
    expect(leftOf(store().pedigree, "xy")).toBe("y");
    store().undo();
    expect(store().pedigree.partnerships.find(p => p.id === "xy")!.leftPartner).toBeUndefined();
  });

  it("trades the places of a person's two partners", () => {
    const before = buildScene(store().pedigree);
    const x0 = (id: string) => before.people.find(n => n.individual.id === id)!.position.x;
    expect(x0("H1")).toBeLessThan(x0("W"));
    expect(x0("H2")).toBeGreaterThan(x0("W"));
    expect(store().swapPartnerSides("W1")).toBeNull();
    const sides = Object.fromEntries(store().pedigree.partnerships.map(p => [p.id, p.leftPartner]));
    expect(sides).toMatchObject({ W1: "W", W2: "H2" });
    const after = buildScene(store().pedigree);
    const x1 = (id: string) => after.people.find(n => n.individual.id === id)!.position.x;
    expect(x1("H2")).toBeLessThan(x1("W"));
    expect(x1("H1")).toBeGreaterThan(x1("W"));
    expect(lintScene(store().pedigree, after)).toEqual([]);
    // And back again.
    expect(store().swapPartnerSides("W2")).toBeNull();
    const again = buildScene(store().pedigree);
    const x2 = (id: string) => again.people.find(n => n.individual.id === id)!.position.x;
    expect(x2("H1")).toBeLessThan(x2("W"));
    expect(x2("H2")).toBeGreaterThan(x2("W"));
  });

  it("refuses, with a notice and no undo step, a swap that would draw someone twice", () => {
    const ex = EXAMPLES.find(e => e.label === "House Lannister (TV show)")!;
    const refused = ex.data.partnerships.find(p => "problem" in swapSidesPlan(ex.data, p.id))!;
    store().initialize(ex.data);
    const problem = expectNoEdit(() => store().swapPartnerSides(refused.id));
    expect(problem).toMatch(/cannot swap sides/);
    expect(store().notice?.text).toBe(problem);
  });

  it("swaps half brothers who are partners of one woman by swapping their father's partners too (#130)", () => {
    const ex = EXAMPLES.find(e => e.label === "5/8 siblings")!;
    for (const id of ["F1+M", "F2+M"]) {
      const plan = swapSidesPlan(ex.data, id);
      if (!("sides" in plan)) throw new Error(`${id}: ${plan.problem}`);
      // The two sons trade places, and so do their mothers.
      expect(Object.keys(plan.sides).sort()).toEqual(["F1+M", "F2+M", "GF+GM1", "GF+GM2"]);
      const next = { ...ex.data, partnerships: ex.data.partnerships.map(q => plan.sides[q.id] ? { ...q, leftPartner: plan.sides[q.id] } : q) };
      for (const [pid, left] of Object.entries(plan.sides)) expect(leftOf(next, pid), pid).toBe(left);
      const scene = buildScene(next);
      expect(lintScene(next, scene)).toEqual([]);
      expect(scene.duplicates).toEqual([]);
    }
  });

  it("survives a JSON round trip, and the importer checks the id", () => {
    store().swapPartnerSides("xy");
    const back = importJson(exportJson(store().pedigree));
    expect(back.hasErrors).toBe(false);
    expect(back.pedigree!.partnerships.find(p => p.id === "xy")!.leftPartner).toBe("y");
    const bad = JSON.parse(exportJson(store().pedigree));
    const doc = bad.pedigree ?? bad;
    doc.partnerships.find((p: { id: string }) => p.id === "xy").leftPartner = "W";
    expect(importJson(JSON.stringify(doc)).hasErrors).toBe(true);
  });

  it("every drawn couple of every example either swaps cleanly or is refused with a reason", () => {
    let swapped = 0, refused = 0;
    for (const ex of EXAMPLES) {
      for (const p of ex.data.partnerships) {
        if (p.donorConception) continue;
        const plan = swapSidesPlan(ex.data, p.id);
        if ("problem" in plan) { refused++; expect(plan.problem).toMatch(/\S/); continue; }
        swapped++;
        const next = { ...ex.data, partnerships: ex.data.partnerships.map(q => plan.sides[q.id] ? { ...q, leftPartner: plan.sides[q.id] } : q) };
        expect(leftOf(next, p.id), `${ex.label} ${p.id}`).toBe(plan.sides[p.id]);
      }
    }
    console.log(`swap sides over the examples: ${swapped} swapped, ${refused} refused`);
    expect(swapped).toBeGreaterThan(refused);
    // 23 were refused when only the couple, or a trade of places, was tried (#130).
    expect(refused).toBeLessThanOrEqual(20);
    // About 13 s on its own, lays out every example many times; over the
    // default 30 s while the suite runs beside the page-check servers.
  }, 120_000);
});
