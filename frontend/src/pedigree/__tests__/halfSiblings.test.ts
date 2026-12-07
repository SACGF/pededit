import { describe, expect, it } from "vitest";
import type { Individual, Partnership, Pedigree } from "@pedigree-editor/layout-engine";
import { M, F, couple, build } from "../../fixtures/features";
import { buildScene, type Scene } from "../scene";
import { lintScene } from "../renderLint";
import { sceneDrawing } from "../sceneDrawing";
import type { Segment } from "../geometryTypes";

/**
 * Half siblings (#44) and cross-generation couples (#43) over many families
 * built here, beyond the examples: what the render lint checks, plus lines
 * of descent crossing each other or another couple's line, which it does not.
 */

/** Do a horizontal and a vertical segment cross, each away from its ends? */
function crosses(a: Segment, b: Segment): boolean {
  const E = 1.5;
  const inside = (v: number, l: number, h: number) => v > Math.min(l, h) + E && v < Math.max(l, h) - E;
  const horizontal = (s: Segment) => Math.abs(s[1] - s[3]) < 0.01, vertical = (s: Segment) => Math.abs(s[0] - s[2]) < 0.01;
  if (horizontal(a) && vertical(b)) return inside(b[0], a[0], a[2]) && inside(a[1], b[1], b[3]);
  if (vertical(a) && horizontal(b)) return crosses(b, a);
  return false;
}

/** Lines of descent that cross another family's line of descent or another couple's line. */
function crossings(scene: Scene): string[] {
  const d = sceneDrawing(scene);
  const out: string[] = [];
  const couples = d.couples.flatMap(c => c.paths.flatMap(pts => pts.slice(1).map((q, k): { key: string; seg: Segment } =>
    ({ key: [c.edge.source, c.edge.target].sort().join("|"), seg: [pts[k]![0], pts[k]![1], q[0], q[1]] }))));
  d.sibships.forEach((s, i) => {
    const own = [s.edge.data.leftParentId, s.edge.data.rightParentId].sort().join("|");
    for (const a of s.segments) {
      for (const t of d.sibships.slice(i + 1)) for (const b of t.segments) if (crosses(a, b)) out.push(`${s.edge.id} x ${t.edge.id}`);
      for (const c of couples) if (c.key !== own && crosses(a, c.seg)) out.push(`${s.edge.id} x couple ${c.key}`);
    }
  });
  return out;
}

function rng(seed: number) {
  return () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
}

/**
 * A family in which H (with parents and sometimes siblings) has children
 * by two to four partners. Some partners have parents of their own, some
 * children have a partner and a child, and with `chains` a partner may have
 * children by someone else too.
 */
function halfSibFamily(seed: number, chains: number): { pedigree: Pedigree; hub: string; partnersWithParents: number } {
  const r = rng(seed);
  const people: Individual[] = [], couples: Partnership[] = [], parentOf: Record<string, string[]> = {};
  let n = 0;
  const add = (sex: "male" | "female") => { const id = `i${++n}`; people.push(sex === "male" ? M(id) : F(id)); return id; };
  const sex = () => (r() < 0.5 ? "male" : "female") as "male" | "female";
  const other = (s: "male" | "female") => (s === "male" ? "female" : "male");
  const pair = (a: string, b: string, kids: string[]) => {
    const id = `${a}+${b}`;
    if (!parentOf[id]) { couples.push(couple(id, a, b)); parentOf[id] = []; }
    parentOf[id]!.push(...kids);
  };
  const withChild = (a: string, aSex: "male" | "female") => { const sp = add(other(aSex)); pair(a, sp, [add(sex())]); };

  const gf = add("male"), gm = add("female");
  const hSex = sex(), hub = add(hSex);
  pair(gf, gm, [hub]);
  for (let k = Math.floor(r() * 3); k > 0; k--) {
    const s = sex(), sib = add(s);
    pair(gf, gm, [sib]);
    if (r() < 0.4) withChild(sib, s);
  }
  let partnersWithParents = 0;
  for (let j = 2 + Math.floor(r() * 3); j > 0; j--) {
    const p = add(other(hSex));
    if (r() < 0.3) {
      partnersWithParents++;
      const pf = add("male"), pm = add("female");
      pair(pf, pm, [p]);
      if (r() < 0.5) pair(pf, pm, [add(sex())]);
    }
    for (let c = 1 + Math.floor(r() * 3); c > 0; c--) {
      const s = sex(), child = add(s);
      pair(hub, p, [child]);
      if (r() < 0.25) withChild(child, s);
    }
    if (r() < chains) {
      const o = add(hSex);
      for (let c = 1 + Math.floor(r() * 2); c > 0; c--) pair(o, p, [add(sex())]);
    }
  }
  return { pedigree: build(people, couples, parentOf), hub, partnersWithParents };
}

describe("half siblings (#44)", () => {
  it("draw without lint findings or crossing lines, the shared parent once when at most one partner has parents", () => {
    for (let seed = 1; seed <= 120; seed++) {
      const { pedigree, hub, partnersWithParents } = halfSibFamily(seed, 0);
      const scene = buildScene(pedigree);
      expect({ seed, lint: lintScene(pedigree, scene).map(f => f.message) }).toEqual({ seed, lint: [] });
      expect({ seed, crossings: crossings(scene) }).toEqual({ seed, crossings: [] });
      if (partnersWithParents <= 1) {
        expect({ seed, copies: scene.people.filter(p => p.individual.id === hub).length }).toEqual({ seed, copies: 1 });
      }
    }
  });

  it("stay clean when the partners have children by others too", () => {
    for (let seed = 1; seed <= 80; seed++) {
      const { pedigree } = halfSibFamily(seed, 0.5);
      const scene = buildScene(pedigree);
      expect({ seed, lint: lintScene(pedigree, scene).map(f => f.message) }).toEqual({ seed, lint: [] });
      expect({ seed, crossings: crossings(scene) }).toEqual({ seed, crossings: [] });
    }
  });

  it("put someone with two partners between them", () => {
    // H has a child with each of W1 and W2; H's parents and W2's parents are drawn.
    const p = build(
      [M("GF"), F("GM"), M("H"), F("W1"), F("W2"), M("P"), F("Q"), F("a"), M("b"), F("s")],
      [couple("GF+GM", "GF", "GM"), couple("H+W1", "H", "W1"), couple("H+W2", "H", "W2"), couple("P+Q", "P", "Q")],
      { "GF+GM": ["H"], "H+W1": ["a"], "H+W2": ["b"], "P+Q": ["W2", "s"] },
    );
    const scene = buildScene(p);
    const xs = (id: string) => scene.people.filter(n => n.individual.id === id).map(n => n.position.x);
    expect(xs("H")).toHaveLength(1);
    const [h] = xs("H"), [w1] = xs("W1"), [w2] = xs("W2");
    expect(Math.min(w1!, w2!)).toBeLessThan(h!);
    expect(Math.max(w1!, w2!)).toBeGreaterThan(h!);
    expect(lintScene(p, scene)).toEqual([]);
    expect(crossings(scene)).toEqual([]);
  });
});

describe("cross-generation couples (#43)", () => {
  // Each: the couple, the younger partner, and how many people are drawn twice (as kinship2 draws them).
  const cases: { name: string; pedigree: Pedigree; pair: string; younger: string; copies: number }[] = [
    {
      name: "uncle and niece", pair: "U+N", younger: "N", copies: 1,
      pedigree: build([M("A"), F("B"), M("U"), F("S"), M("X"), F("N"), M("c")],
        [couple("A+B", "A", "B"), couple("X+S", "X", "S"), couple("U+N", "U", "N")],
        { "A+B": ["U", "S"], "X+S": ["N"], "U+N": ["c"] }),
    },
    {
      name: "aunt and nephew", pair: "N+T", younger: "N", copies: 1,
      pedigree: build([M("A"), F("B"), F("T"), M("S"), F("Y"), M("N"), F("c")],
        [couple("A+B", "A", "B"), couple("S+Y", "S", "Y"), couple("N+T", "N", "T")],
        { "A+B": ["T", "S"], "S+Y": ["N"], "N+T": ["c"] }),
    },
    {
      name: "great-uncle and grandniece", pair: "U+G", younger: "G", copies: 1,
      pedigree: build([M("A"), F("B"), M("U"), F("S"), M("X"), F("D"), M("Z"), F("G"), M("c")],
        [couple("A+B", "A", "B"), couple("X+S", "X", "S"), couple("Z+D", "Z", "D"), couple("U+G", "U", "G")],
        { "A+B": ["U", "S"], "X+S": ["D"], "Z+D": ["G"], "U+G": ["c"] }),
    },
    {
      name: "grandfather and granddaughter", pair: "A+G", younger: "G", copies: 1,
      pedigree: build([M("A"), F("B"), F("D"), M("X"), F("G"), M("c")],
        [couple("A+B", "A", "B"), couple("X+D", "X", "D"), couple("A+G", "A", "G")],
        { "A+B": ["D"], "X+D": ["G"], "A+G": ["c"] }),
    },
    {
      name: "a man and a woman a generation below him, not related", pair: "H+W", younger: "W", copies: 0,
      pedigree: build([M("A"), F("B"), M("H"), F("S"), M("C"), F("D"), F("M2"), M("X"), F("W"), M("c")],
        [couple("A+B", "A", "B"), couple("C+D", "C", "D"), couple("X+M2", "X", "M2"), couple("H+W", "H", "W")],
        { "A+B": ["H", "S"], "C+D": ["M2"], "X+M2": ["W"], "H+W": ["c"] }),
    },
  ];
  for (const c of cases) {
    it(`${c.name}: the couple line is on the younger partner's row, nothing crosses`, () => {
      const scene = buildScene(c.pedigree);
      expect(lintScene(c.pedigree, scene)).toEqual([]);
      expect(crossings(scene)).toEqual([]);
      expect(scene.duplicates).toHaveLength(c.copies);
      const line = scene.couples.find(e => e.data.partnershipId === c.pair)!;
      const at = new Map(scene.people.map(n => [n.id, n]));
      const younger = scene.people.find(n => n.individual.id === c.younger)!;
      expect(at.get(line.source)!.position.y).toBe(younger.position.y);
      expect(at.get(line.target)!.position.y).toBe(younger.position.y);
    });
  }
});
