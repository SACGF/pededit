import { describe, it, expect } from "vitest";
import { buildScene } from "../scene";
import { nodesToHold, sceneToFlow, sceneToFlowReusing, sameData } from "../sceneToFlow";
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
    // The lists themselves too: a new array is something new to React Flow.
    expect(after.nodes).toBe(before.nodes);
    expect(after.edges).toBe(before.edges);
  });

  it("lists every edge once, and anew when one of them changed", () => {
    const before = sceneToFlow(buildScene(targaryen));
    expect(before.edges).toHaveLength(before.coupleEdges.length + before.sibshipEdges.length + before.duplicateEdges.length + before.assistedEdges.length);
    const [first, ...rest] = targaryen.partnerships;
    const after = sceneToFlowReusing(buildScene({ ...targaryen, partnerships: [{ ...first!, ended: true }, ...rest] }), before);
    expect(after.edges).not.toBe(before.edges);
    expect(after.edges.filter((e, i) => e !== before.edges[i])).toHaveLength(1);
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

  it("after a change of structure, people who only moved keep their data object", () => {
    const before = sceneToFlow(buildScene(targaryen));
    const parent = targaryen.individuals.find(i => targaryen.partnerships.some(p => p.individual1 === i.id || p.individual2 === i.id))!;
    const partnership = targaryen.partnerships.find(p => p.individual1 === parent.id || p.individual2 === parent.id)!;
    const edited: Pedigree = {
      ...targaryen,
      individuals: [...targaryen.individuals, { id: "new-son", sex: "male" } as Pedigree["individuals"][number]],
      parentOf: { ...targaryen.parentOf, [partnership.id]: [...(targaryen.parentOf[partnership.id] ?? []), "new-son"] },
    };
    const fresh = sceneToFlow(buildScene(edited));
    const after = sceneToFlowReusing(buildScene(edited), before);
    expect(sameData(after, fresh)).toBe(true);
    const old = new Map(before.nodes.map(n => [n.id, n]));
    const moved = after.nodes.filter(n => { const o = old.get(n.id); return o && sameData(o.data, n.data) && !sameData(o.position, n.position); });
    expect(moved.length).toBeGreaterThan(10);
    for (const n of moved) expect(n.data).toBe(old.get(n.id)!.data);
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

describe("nodesToHold (#259)", () => {
  const { nodes } = sceneToFlow(buildScene(targaryen));
  // What React Flow holds once it has measured every node: copies.
  const measured = nodes.map(n => ({ ...n, measured: { width: 40, height: 40 } }));
  const none = () => false;

  it("keeps React Flow's measured copies when nothing changed", () => {
    const next = nodesToHold(measured, nodes, none);
    expect(next).toBe(measured);
  });

  it("passes on the scene's node when a field the scene sets changed", () => {
    const changed = nodes.map((n, i) => (i === 3 ? { ...n, data: { ...n.data } } : n));
    const next = nodesToHold(measured, changed, none);
    expect(next[3]).toBe(changed[3]);
    next.forEach((n, i) => i !== 3 && expect(n).toBe(measured[i]));
  });

  it("moves React Flow's measured copy of a node that only moved, so it is not measured again", () => {
    const moved = nodes.map((n, i) => (i === 3 ? { ...n, position: { x: 0, y: 0 } } : n));
    const next = nodesToHold(measured, moved, none);
    expect(next[3]).toEqual({ ...measured[3], position: { x: 0, y: 0 }, selected: false });
    expect(next[3]!.data).toBe(measured[3]!.data);
    next.forEach((n, i) => i !== 3 && expect(n).toBe(measured[i]));
  });

  it("follows the selection, and keeps the copy once it has it", () => {
    const who = nodes[5]!.id;
    const pick = (n: { id: string }) => n.id === who;
    const next = nodesToHold(measured, nodes, pick);
    expect(next[5]!.selected).toBe(true);
    // React Flow's copy, so the selected person is not measured again.
    expect(next[5]!.measured).toEqual({ width: 40, height: 40 });
    expect(next.filter((n, i) => n !== measured[i])).toEqual([next[5]]);
    const held = next.map((n, i) => (i === 5 ? { ...n, measured: { width: 40, height: 40 } } : n));
    expect(nodesToHold(held, nodes, pick)[5]).toBe(held[5]);
    expect(nodesToHold(held, nodes, none)[5]!.selected).toBeFalsy();
  });
});
