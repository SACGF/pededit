// The layout saved with a large pedigree (#257): restored only when it is
// this engine's layout of this structure, and then drawn exactly as a layout
// computed afresh.
import { LAYOUT_VERSION } from "@pedigree-editor/layout-engine";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { EXAMPLES } from "../../data/examples";
import { DATASET, datasetFileText } from "../../fixtures/dataset";
import { FEATURE_FIXTURES } from "../../fixtures/features";
import { importJson } from "../../io/json";
import { cachedLayout, clearLayoutCache, layoutCacheStats, layoutKey } from "../layoutCache";
import { drawnPedigree } from "../collapse";
import { buildScene } from "../scene";
import { SAVED_LAYOUT_MIN_PEOPLE, fits, keyHash, layoutToSave, restoreSavedLayout } from "../savedLayout";

function everyPedigree(): { name: string; pedigree: Pedigree }[] {
  const out = [
    ...EXAMPLES.map(e => ({ name: `example ${e.label}`, pedigree: e.data })),
    ...FEATURE_FIXTURES.map(f => ({ name: `fixture ${f.slug}`, pedigree: f.data })),
  ];
  for (const c of DATASET) {
    const result = importJson(datasetFileText(c));
    if (!result.hasErrors && result.pedigree) out.push({ name: c.file, pedigree: result.pedigree });
  }
  return out;
}

/** What the server stores and gives back: JSON. */
const overTheWire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const plain = (value: unknown) => JSON.parse(JSON.stringify(value, (_k, v) => (ArrayBuffer.isView(v) ? Array.from(v as unknown as number[]) : v)));
const savedFor = (p: Pedigree) => {
  const drawn = drawnPedigree(p);
  return overTheWire({ version: LAYOUT_VERSION, key: keyHash(layoutKey(drawn)), result: cachedLayout(drawn) });
};

describe("restoreSavedLayout", () => {
  const all = everyPedigree();
  const large = all.find(a => a.name.includes("family-200"))!.pedigree;

  it("draws every pedigree from its saved layout exactly as from a fresh one, without laying it out", () => {
    expect(all.length).toBeGreaterThan(80);
    for (const { name, pedigree } of all) {
      if (drawnPedigree(pedigree).individuals.length === 0) continue;
      clearLayoutCache();
      let fresh;
      try { fresh = plain(buildScene(pedigree)); } catch { continue; }
      const saved = savedFor(pedigree);
      expect(fits(saved.result, drawnPedigree(pedigree).individuals.length), name).toBe(true);
      clearLayoutCache();
      expect(restoreSavedLayout(overTheWire(pedigree), saved), name).toBe(true);
      const misses = layoutCacheStats.misses;
      expect(plain(buildScene(overTheWire(pedigree))), name).toEqual(fresh);
      expect(layoutCacheStats.misses, name).toBe(misses);
    }
  });

  it("ignores a layout from another engine version", () => {
    clearLayoutCache();
    const saved = savedFor(large);
    clearLayoutCache();
    expect(restoreSavedLayout(large, { ...saved, version: LAYOUT_VERSION - 1 })).toBe(false);
    expect(restoreSavedLayout(large, { ...saved, version: LAYOUT_VERSION + 1 })).toBe(false);
    const misses = layoutCacheStats.misses;
    buildScene(large);
    expect(layoutCacheStats.misses).toBe(misses + 1);
  });

  it("ignores a layout of another structure, and keeps one across an edit that changes none", () => {
    clearLayoutCache();
    const saved = savedFor(large);
    const child = large.individuals[large.individuals.length - 1]!;
    const changed: Pedigree = { ...large, individuals: large.individuals.map(i => i === child ? { ...i, sex: i.sex === "male" ? "female" : "male" } : i) };
    clearLayoutCache();
    expect(restoreSavedLayout(changed, saved)).toBe(false);
    const named: Pedigree = { ...large, individuals: large.individuals.map(i => i === child ? { ...i, name: "Someone", affected: !i.affected } : i) };
    expect(restoreSavedLayout(named, saved)).toBe(true);
  });

  it("ignores what does not fit the pedigree or is not a saved layout", () => {
    clearLayoutCache();
    const saved = savedFor(large);
    const people = large.individuals.length;
    const bad: unknown[] = [
      null, 3, "x", {}, { ...saved, result: null },
      { ...saved, result: { ...saved.result, pos: saved.result.pos.slice(1) } },
      { ...saved, result: { ...saved.result, pos: saved.result.pos.map((r, i) => i === 1 ? r.map(() => NaN) : r) } },
      { ...saved, result: { ...saved.result, pos: saved.result.pos.map((r, i) => i === 1 ? r.map(() => "1") : r) } },
      { ...saved, result: { ...saved.result, nid: saved.result.nid.map(r => r.map(id => (id === 1 ? 2 : id))) } },
      { ...saved, result: { ...saved.result, nid: saved.result.nid.map(r => r.map(id => (id === 1 ? people + 1 : id))) } },
      { ...saved, result: { ...saved.result, n: saved.result.n.map(k => k + 1) } },
    ];
    for (const b of bad) {
      clearLayoutCache();
      expect(restoreSavedLayout(large, b), JSON.stringify(b).slice(0, 80)).toBe(false);
    }
  });
});

describe("layoutToSave", () => {
  it("saves nothing for a small pedigree, and the canvas's layout for a large one", () => {
    const small = EXAMPLES[0]!.data;
    expect(small.individuals.length).toBeLessThan(SAVED_LAYOUT_MIN_PEOPLE);
    expect(layoutToSave(small)).toBeNull();
    const large = EXAMPLES.find(e => e.data.individuals.length >= SAVED_LAYOUT_MIN_PEOPLE)!.data;
    clearLayoutCache();
    // Not laid out yet: nothing to save, and saving does not lay it out.
    expect(layoutToSave(large)).toBeUndefined();
    buildScene(large);
    const saved = layoutToSave(large)!;
    expect(saved.version).toBe(LAYOUT_VERSION);
    expect(saved.key).toBe(keyHash(layoutKey(drawnPedigree(large))));
    expect(saved.key).toMatch(/^[0-9a-f]{28}$/);
    clearLayoutCache();
    expect(restoreSavedLayout(large, overTheWire(saved))).toBe(true);
  });
});
