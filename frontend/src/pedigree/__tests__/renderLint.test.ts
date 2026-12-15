import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../../data/examples";
import { buildScene, highestAboveSymbols } from "../scene";
import { lintScene } from "../renderLint";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { importJson } from "../../io/json";
import { exportUShapeSvg } from "../../io/svg/uShapeExporter";
import { lintUShapeSvg } from "../../io/svg/uShapeLint";

/**
 * Examples the canvas currently draws wrong, by label, with the lint codes
 * they raise. Each is a known bug, with a GitHub issue:
 * when a fix makes one draw cleanly this test fails until it is removed here,
 * and any new problem in any example fails straight away.
 */
const KNOWN_BROKEN: Record<string, string[]> = {};

/** Extra findings in compact mode only, by label, as for KNOWN_BROKEN. */
const KNOWN_BROKEN_COMPACT_EXTRA: Record<string, string[]> = {};

// With the example's name as the chart title, as the canvas draws it (#188).
const codes = (p: Pedigree, compact = false, title?: string) =>
  [...new Set(lintScene(p, buildScene(p, { compact }), { title }).map(f => f.code))].sort();

describe("render lint over every example", () => {
  for (const ex of EXAMPLES) {
    it(`${ex.label} draws ${KNOWN_BROKEN[ex.label] ? "with its known problems only" : "cleanly"}`, () => {
      expect(codes(ex.data, false, ex.label)).toEqual(KNOWN_BROKEN[ex.label] ?? []);
    });
  }

  it("compact mode raises the same findings, plus its known extras", () => {
    for (const ex of EXAMPLES) {
      const want = [...new Set([...codes(ex.data, false, ex.label), ...(KNOWN_BROKEN_COMPACT_EXTRA[ex.label] ?? [])])].sort();
      expect({ label: ex.label, codes: codes(ex.data, true, ex.label) }).toEqual({ label: ex.label, codes: want });
    }
  });

  it("names every known-broken label that still exists", () => {
    const labels = new Set(EXAMPLES.map(e => e.label));
    const named = [...Object.keys(KNOWN_BROKEN), ...Object.keys(KNOWN_BROKEN_COMPACT_EXTRA)];
    expect(named.filter(l => !labels.has(l))).toEqual([]);
  });
});

describe("lintScene", () => {
  const base: Pedigree = {
    individuals: [
      { id: "f", sex: "male", affected: false, sibOrder: 0 },
      { id: "m", sex: "female", affected: false, sibOrder: 1 },
      { id: "c", sex: "female", affected: false, sibOrder: 0 },
    ],
    partnerships: [{ id: "p", individual1: "f", individual2: "m" }],
    parentOf: { p: ["c"] },
    siblingOrder: { mode: "insertion", affectedFirst: false },
  } as Pedigree;

  it("is clean on a trio", () => {
    expect(lintScene(base, buildScene(base))).toEqual([]);
    expect(lintScene(base, buildScene(base), { title: "A family" })).toEqual([]);
  });

  it("checks the chart title against a couple line hopping high above the top row", () => {
    const titleFindings = (scene: ReturnType<typeof buildScene>, title?: string) =>
      lintScene(base, scene, { title }).filter(f => f.code === "title-collides");
    // A hop added after the scene worked out how high the drawing reaches
    // (`aboveTop`), so the title stays where it was and is drawn through it (#188).
    const scene = buildScene(base);
    scene.couples = scene.couples.map(e => ({ ...e, data: { ...e.data, hopHeight: 50 } }));
    const found = titleFindings(scene, "A family");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("couple line hopping");
    // No title, no check.
    expect(titleFindings(scene)).toEqual([]);
    // With the hop counted, as buildScene counts it, the title is raised clear.
    scene.aboveTop = highestAboveSymbols(scene);
    expect(titleFindings(scene, "A family")).toEqual([]);
  });

  it("keeps the proband arrow clear of the proband's name at any length, and reports text under it (#292)", () => {
    const arrowHits = (p: Pedigree, scene = buildScene(p)) => lintScene(p, scene).filter(f => f.code === "arrow-through-text");
    for (const name of ["Al", "Proband", "Wilhelmina", "Bartholomew", "Wilhelmina Featherstonehaugh-Smythe"]) {
      for (const role of [{ proband: true }, { consultand: true }]) {
        const p = { ...base, individuals: base.individuals.map(i => (i.id === "c" ? { ...i, name, ...role } : i)) };
        expect(arrowHits(p), name).toEqual([]);
      }
    }
    // Someone else's name moved under the arrow is reported.
    const p = { ...base, individuals: base.individuals.map(i => (i.id === "c" ? { ...i, proband: true } : { ...i, name: "Someone" })) };
    const scene = buildScene(p);
    const child = scene.people.find(n => n.individual.id === "c")!;
    const mother = scene.people.find(n => n.individual.id === "m")!;
    mother.position = { x: child.position.x - 30, y: child.position.y - 5 };
    expect(arrowHits(p, scene).map(f => f.individuals)).toEqual([["c", "m"]]);
  });

  it("reports a child whose parent line is gone", () => {
    const flow = buildScene(base);
    flow.sibships = [];
    expect(lintScene(base, flow).map(f => f.code)).toEqual(["child-without-parents"]);
  });

  it("reports a couple line to a node that is not drawn and the missing person", () => {
    const flow = buildScene(base);
    const mother = flow.people.find(n => n.individual.id === "m")!;
    flow.people = flow.people.filter(n => n !== mother);
    const found = lintScene(base, flow).map(f => f.code);
    expect(found).toContain("missing-individual");
    expect(found).toContain("missing-node");
    const msg = lintScene(base, flow).find(f => f.code === "missing-node")!.message;
    expect(msg).toContain(`slot ${mother.id}, m`);
  });

  it("reports a slanted couple line but not a child off its siblings' row", () => {
    const sibs: Pedigree = {
      ...base,
      individuals: [...base.individuals, { id: "d", sex: "male", affected: false, sibOrder: 1 }],
      parentOf: { p: ["c", "d"] },
    } as Pedigree;
    const flow = buildScene(sibs);
    const mother = flow.people.find(n => n.individual.id === "m")!;
    mother.position = { ...mother.position, y: mother.position.y + 30 };
    const d = flow.people.find(n => n.individual.id === "d")!;
    d.position = { ...d.position, y: d.position.y + 40 };
    const found = lintScene(sibs, flow).map(f => f.code);
    expect(found).toContain("couple-line-slanted");
    // Each child has its own drop (sibshipPath.ts), so an off-row child is still reached.
    expect(found).not.toContain("child-off-row");
  });

  it("reports overlapping symbols", () => {
    const flow = buildScene(base);
    flow.people[1]!.position = { ...flow.people[0]!.position };
    expect(lintScene(base, flow).map(f => f.code)).toContain("symbols-overlap");
  });

  it("reports symbols that touch (#74)", () => {
    const flow = buildScene(base);
    const [a, b] = flow.people;
    b!.position = { x: a!.position.x + 40, y: a!.position.y };
    const found = lintScene(base, flow).filter(f => f.code === "symbols-overlap");
    expect(found.map(f => f.message)).toEqual(["f and m touch"]);
  });

  // A trio and someone unrelated beside them, to move into the lines.
  const withStranger: Pedigree = {
    ...base,
    individuals: [...base.individuals, { id: "o", sex: "male", affected: false, sibOrder: 0 }],
  } as Pedigree;
  const placed = () => {
    const flow = buildScene(withStranger);
    const at = (id: string) => flow.people.find(n => n.individual.id === id)!;
    expect(lintScene(withStranger, flow)).toEqual([]);
    return { flow, at };
  };
  const codesOf = (flow: ReturnType<typeof buildScene>) => [...new Set(lintScene(withStranger, flow).map(f => f.code))].sort();

  it("reports a hopping couple line through a symbol", () => {
    const { flow, at } = placed();
    const f = at("f").position, m = at("m").position;
    // The line rises 50px over the gap; someone put on its raised part.
    flow.couples = flow.couples.map(e => ({ ...e, data: { ...e.data, hopHeight: 50 } }));
    at("o").position = { x: (f.x + m.x) / 2, y: f.y - 50 };
    expect(codesOf(flow)).toContain("couple-through-symbol");
  });

  it("reports a sibship line through a symbol", () => {
    const { flow, at } = placed();
    // The child dragged 200px down, and someone put on the drop to them.
    const c = at("c");
    c.position = { ...c.position, y: c.position.y + 200 };
    at("o").position = { x: c.position.x, y: c.position.y - 80 };
    expect(codesOf(flow)).toEqual(["line-through-symbol"]);
  });

  it("reports a line of descent that ends where nothing is drawn", () => {
    const { flow, at } = placed();
    // Hung from a point on the parents' row 200px right of the father, off the couple line.
    flow.sibships = flow.sibships.map(e => ({ ...e, data: { ...e.data, hopDrop: { parentId: at("f").id, dx: 200 } } }));
    expect(codesOf(flow)).toContain("line-ends-nowhere");
  });

  it("reports a couple line that misses its partner's side", () => {
    const { flow } = placed();
    // A hop leaving the left partner 30px above its centre, over the top of the symbol.
    flow.couples = flow.couples.map(e => ({ ...e, data: { ...e.data, hopHeight: 40, hopEnds: { source: { port: 30 }, target: { port: 0 } } } }));
    expect(codesOf(flow)).toContain("line-ends-nowhere");
  });

  it("reports text overlapping as a file writes it, though the canvas cuts it short", () => {
    const { flow, at } = placed();
    const f = at("f"), m = at("m");
    // The canvas's one cut line fits beside his wife's; the file's full lines do not.
    f.glyph = { ...f.glyph, nameLines: ["Alexander M…"], figureNameLines: ["Alexander Montgomery-Smythe", "the Third"] };
    m.glyph = { ...m.glyph, nameLines: ["Mo"], figureNameLines: ["Mo"] };
    // His full name also reaches the line of descent, which the scene,
    // built before the change, did not back it against.
    expect(codesOf(flow)).toEqual(["labels-overlap", "line-through-text"]);
  });
});

describe("lines from a donor or surrogate clear of names (#294)", () => {
  const twoFathers = () => importJson(readFileSync(join(__dirname, "../../../../test-data/pedigrees/reproduction/two-fathers.json"), "utf8")).pedigree!;

  it("the surrogate's line passes Birch's name on a white backing, and the lint finds it without one", () => {
    const p = twoFathers();
    const scene = buildScene(p);
    expect(scene.people.filter(n => n.glyph.labelsBacked).map(n => n.individual.name)).toEqual(["Birch"]);
    expect(lintScene(p, scene).filter(f => f.code === "line-through-text")).toEqual([]);
    for (const n of scene.people) n.glyph.labelsBacked = false;
    expect(lintScene(p, scene).filter(f => f.code === "line-through-text").map(f => f.individuals)).toEqual([["b"]]);
  });

  it("in the U-shape, each donor line leaves its symbol clear of the name, and the lint finds a line that does not", () => {
    const svg = exportUShapeSvg(twoFathers());
    expect(lintUShapeSvg(svg)).toEqual([]);
    // A line down from the bottom middle of Ash's symbol, in his own frame.
    const at = svg.lastIndexOf('<g transform="translate(20 20)"', svg.indexOf(">Ash<"));
    const crossed = svg.slice(0, at) + `<line x1="20" y1="40" x2="20" y2="70" stroke="black" stroke-width="2"/>` + svg.slice(at);
    expect(lintUShapeSvg(crossed).map(f => f.code)).toEqual(["text-crossed"]);
  });
});

describe("sibship lines clear of names (#295)", () => {
  const read = (f: string) => importJson(readFileSync(join(__dirname, "../../../../test-data/pedigrees/drawn", f), "utf8")).pedigree!;

  it("lowers a bar that the descenders of the text above reach, with no backing", () => {
    const ex = EXAMPLES.find(e => e.label === "House Targaryen")!;
    const scene = buildScene(ex.data);
    expect(scene.people.find(n => n.individual.id === "Laena_Velaryon")!.glyph.labelsBacked).toBeFalsy();
    expect(lintScene(ex.data, scene).filter(f => f.code === "line-through-text")).toEqual([]);
  });

  it("backs names a bar runs through when the text reaches the children's symbols, and the lint finds them without", () => {
    const p = read("text.json");
    const scene = buildScene(p, { compact: true });
    const backed = scene.people.filter(n => n.glyph.labelsBacked).map(n => n.individual.id).sort();
    expect(backed).toEqual(["gf", "gm", "m"]);
    expect(lintScene(p, scene).filter(f => f.code === "line-through-text")).toEqual([]);
    for (const n of scene.people) n.glyph.labelsBacked = false;
    const found = lintScene(p, scene).filter(f => f.code === "line-through-text").flatMap(f => f.individuals).sort();
    // Gm's text is backed for the bar of her own children too.
    expect(found).toEqual(["gf", "m"]);
  });

  it("counts detail lines with their own backing as backed", () => {
    const p = read("text-notes.json");
    const scene = buildScene(p);
    const gf = scene.people.find(n => n.individual.id === "gf")!;
    expect(gf.glyph.detailsBacked).toBe(true);
    expect(lintScene(p, scene).filter(f => f.code === "line-through-text")).toEqual([]);
    gf.glyph.detailsBacked = false;
    expect(lintScene(p, scene).filter(f => f.code === "line-through-text").flatMap(f => f.individuals)).toContain("gf");
  });
});
