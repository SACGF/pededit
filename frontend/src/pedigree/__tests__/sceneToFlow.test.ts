import { describe, it, expect } from "vitest";
import { buildScene } from "../scene";
import { sceneToFlow, sceneToFlowReusing, sameData } from "../sceneToFlow";
import { exampleBySlug } from "../../data/examples";
import type { Pedigree } from "@pedigree-editor/layout-engine";

const targaryen = exampleBySlug("targaryen")!.data;

describe("sceneToFlowReusing (#259)", () => {
  it("keeps every node and edge after an edit that changes nothing drawn", () => {
    const before = sceneToFlow(buildScene(targaryen));
    const after = sceneToFlowReusing(buildScene({ ...targaryen }), before);
    for (const k of ["nodes", "coupleEdges", "sibshipEdges", "duplicateEdges", "assistedEdges"] as const) {
      expect(after[k].length).toBe(before[k].length);
      after[k].forEach((item, i) => expect(item).toBe(before[k][i]));
    }
  });

  it("gives new objects only for what an edit changed, equal to a fresh build", () => {
    const before = sceneToFlow(buildScene(targaryen));
    const who = targaryen.individuals[10]!.id;
    const edited: Pedigree = { ...targaryen, individuals: targaryen.individuals.map(i => i.id === who ? { ...i, affected: !i.affected } : i) };
    const fresh = sceneToFlow(buildScene(edited));
    const after = sceneToFlowReusing(buildScene(edited), before);
    expect(sameData(after, fresh)).toBe(true);
    const changed = after.nodes.filter((n, i) => n !== before.nodes[i]);
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.every(n => n.data.individual.id === who)).toBe(true);
    expect(after.coupleEdges.every((e, i) => e === before.coupleEdges[i])).toBe(true);
  });
});

describe("sameData", () => {
  it("compares as data", () => {
    expect(sameData({ a: [1, { b: "x" }] }, { a: [1, { b: "x" }] })).toBe(true);
    expect(sameData({ a: [1, { b: "x" }] }, { a: [1, { b: "y" }] })).toBe(false);
    expect(sameData({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(sameData([1, 2], { 0: 1, 1: 2 })).toBe(false);
    expect(sameData(NaN, NaN)).toBe(true);
    expect(sameData(null, {})).toBe(false);
  });
});
