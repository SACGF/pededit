import { describe, it, expect, beforeEach } from "vitest";
import { kinshipCoefficients } from "@pedigree-editor/layout-engine";
import type { Pedigree, Sex } from "@pedigree-editor/layout-engine";
import { buildScene } from "../scene";
import { nameCoupleRelationship } from "../relationship";
import { consanguinityLabelText, consanguinityLabelRoom, wrapConsanguinityLabel, consanguinityLabelBaseline, consanguinityLabelTop, highestConsanguinityLabel, placeConsanguinityLabel, consanguinityLabelPlacements } from "../consanguinityLabel";
import { EXAMPLES } from "../../data/examples";
import { chartTitleNode } from "../nodes/ChartTitleNode";
import { NODE_SIZE, ROW_HEIGHT } from "../constants";
import { exportSvg } from "../../io/svg/svgExporter";
import { lintExport } from "../../io/svg/exportLint";
import { lintScene } from "../renderLint";
import { importJson, exportJson } from "../../io/json";
import { usePedigreeStore } from "../../store/usePedigreeStore";
import { drawnSubset } from "../collapse";

const person = (id: string, sex: Sex, name?: string) => ({ id, sex, affected: false, sibOrder: 0, ...(name ? { name } : {}) });

/**
 * Founders gf = gm (marked consanguineous by hand), two children each with a
 * partner who married in, and their children, first cousins, as a couple.
 */
function cousins(): Pedigree {
  return {
    individuals: [
      person("gf", "male", "Grandpa"), person("gm", "female", "Grandma"),
      person("s1", "male"), person("w1", "female"), person("s2", "female"), person("h2", "male"),
      person("c1", "male", "Carl"), person("c2", "female", "Cara"), person("k", "female"),
    ],
    partnerships: [
      { id: "g", individual1: "gf", individual2: "gm", consanguineous: true, consanguinityLabel: "second cousins" },
      { id: "p1", individual1: "s1", individual2: "w1" },
      { id: "p2", individual1: "h2", individual2: "s2" },
      { id: "pc", individual1: "c1", individual2: "c2" },
    ],
    parentOf: { g: ["s1", "s2"], p1: ["c1"], p2: ["c2"], pc: ["k"] },
    siblingOrder: { mode: "insertion", affectedFirst: false },
  };
}

const withSetting = (p: Pedigree): Pedigree =>
  ({ ...p, canvasSettings: { ...p.canvasSettings, nodesMoveable: false, snapToGrid: false, snapGridSize: 20, relationshipLabels: true } });

const labelsByPartnership = (p: Pedigree) =>
  Object.fromEntries(buildScene(p).couples.map(e => [e.data.partnershipId, e.data.consanguinityLabel]));

describe("nameCoupleRelationship (#97)", () => {
  const name = (p: Pedigree, a: string, b: string) => nameCoupleRelationship(p, a, b, kinshipCoefficients(p).kinship(a, b));

  it("puts cousins and siblings in the plural", () => {
    const p = cousins();
    expect(name(p, "c1", "c2")).toBe("first cousins");
    expect(name(p, "s1", "s2")).toBe("siblings");
  });

  it("names both ends of an uncle-niece or parent-child couple", () => {
    const p = cousins();
    expect(name(p, "s1", "c2")).toBe("uncle and niece");
    expect(name(p, "s2", "c1")).toBe("aunt and nephew");
    expect(name(p, "gf", "s2")).toBe("father and daughter");
    expect(name(p, "gm", "c1")).toBe("grandmother and grandson");
    // Descended from her twice over: named, with the kinship that says it is closer.
    expect(name(p, "gm", "k")).toBe("great-grandmother and great-granddaughter (1/8)");
  });

  it("keeps the name and adds the kinship for siblings whose parents are siblings", () => {
    const ex = EXAMPLES.find(e => e.label === "House Targaryen")!.data;
    expect(name(ex, "Aerys_II", "Rhaella")).toBe("siblings (3/8)");
    expect(name(ex, "Jaehaerys_II", "Shaera")).toBe("siblings");
    // Beyond /64 the figure gets two significant figures.
    expect(name(ex, "Daemon", "Rhaenyra")).toBe("uncle and niece (0.36)");
  });

  it("names double first cousins without a number", () => {
    const p = cousins();
    // c2's father h2 becomes s1's wife's brother: two couples of grandparents.
    p.individuals.push(person("wf", "male"), person("wm", "female"));
    p.partnerships.push({ id: "w", individual1: "wf", individual2: "wm" });
    p.parentOf.w = ["w1", "h2"];
    expect(name(p, "c1", "c2")).toBe("double first cousins");
  });

  it("is null for an unrelated couple", () => {
    expect(name(cousins(), "s1", "w1")).toBeNull();
  });
});

describe("what is written above a double line (#97)", () => {
  it("the couple's own text always; the named relationship only with the setting", () => {
    const p = cousins();
    expect(labelsByPartnership(p).pc).toBeUndefined();
    expect(labelsByPartnership(p).g!.join(" ")).toBe("second cousins");
    const named = labelsByPartnership(withSetting(p));
    expect(named.pc).toEqual(["first cousins"]);
    expect(named.g!.join(" ")).toBe("second cousins");
  });

  it("nothing on a single line, whatever is stored", () => {
    const p = cousins();
    p.partnerships[1]!.consanguinityLabel = "not related";
    expect(labelsByPartnership(withSetting(p)).p1).toBeUndefined();
    delete p.partnerships[0]!.consanguineous;
    expect(labelsByPartnership(p).g).toBeUndefined();
  });

  it("blank text counts as none", () => {
    const p = cousins();
    p.partnerships[0]!.consanguinityLabel = "  ";
    expect(consanguinityLabelText(p, p.partnerships[0]!)).toBeUndefined();
  });

  it("keeps a closing kinship on its own line and cuts the name instead", () => {
    const width = 75;
    expect(wrapConsanguinityLabel("first cousins once removed (0.098)", width, ROW_HEIGHT)).toEqual(["first cousins…", "(0.098)"]);
    expect(wrapConsanguinityLabel("uncle and niece (0.36)", width, ROW_HEIGHT)).toEqual(["uncle and", "niece (0.36)"]);
    // Text that fits is wrapped as usual, and one line is cut as usual.
    expect(wrapConsanguinityLabel("siblings (3/8)", width, ROW_HEIGHT)).toEqual(["siblings (3/8)"]);
    expect(wrapConsanguinityLabel("first cousins once removed (0.098)", width, ROW_HEIGHT - 1)).toEqual(["first cousins…"]);
  });

  it("keeps clear of lines of descent and ? marks on the symbol tops", () => {
    const bare = { hasParents: false, familyHistoryUnknown: false };
    const child = { hasParents: true, familyHistoryUnknown: false };
    const unknown = { hasParents: false, familyHistoryUnknown: true };
    const childUnknown = { hasParents: true, familyHistoryUnknown: true };
    // Partners at x 0 and 80; the label is centred at 40. Its left and right edges:
    const edges = (l: typeof bare, r: typeof bare) => {
      const room = consanguinityLabelRoom(0, 80, l, r);
      return [40 - room / 2, 40 + room / 2];
    };
    // With nothing on the symbol tops it may reach their outer edges.
    expect(edges(bare, bare)).toEqual([-NODE_SIZE / 2, 80 + NODE_SIZE / 2]);
    // A line of descent comes into the top centre of each: the label stays between them.
    const [l, r] = edges(child, child);
    expect(l).toBeGreaterThan(0);
    expect(r).toBeLessThan(80);
    expect(edges(child, bare)[0]).toBeGreaterThan(0);
    expect(edges(bare, child)[1]).toBeLessThan(80);
    // A ? over the right symbol's centre: the label stops short of it.
    expect(edges(bare, unknown)[1]).toBeLessThan(80);
    // A ? beside a line of descent takes more room than the line alone.
    expect(edges(child, childUnknown)[1]).toBeLessThan(r);
  });

  it("wraps to the room, one line in compact rows", () => {
    expect(wrapConsanguinityLabel("second cousins once removed", 72, ROW_HEIGHT)).toHaveLength(2);
    expect(wrapConsanguinityLabel("second cousins", 120, ROW_HEIGHT)).toEqual(["second cousins"]);
    expect(wrapConsanguinityLabel("second cousins once removed", 72, 84)).toHaveLength(1);
  });

  it("sits above the symbol tops, or above a line that hops higher", () => {
    expect(consanguinityLabelBaseline(100, 0)).toBeLessThan(100 - NODE_SIZE / 2);
    expect(consanguinityLabelBaseline(100, 60)).toBeLessThan(100 - 60);
    expect(consanguinityLabelTop(100, 0, 2)).toBeLessThan(consanguinityLabelTop(100, 0, 1));
  });
});

describe("the label in exports and over the title (#97)", () => {
  it("the export writes the text, raises the title above it, and lints clean", () => {
    const p = withSetting(cousins());
    const svg = exportSvg(p, { title: "Title" });
    expect(svg).toContain('<g class="consanguinity-labels">');
    expect(svg).toContain(">first cousins</text>");
    expect(lintExport(p, { title: "Title" })).toEqual([]);
    expect(lintExport(p, { compact: true })).toEqual([]);
    // The title baseline sits well above the founders' label. Without the
    // key, so the first group placed is the chart's (a key beside it moves it).
    const bare = exportSvg(p, { title: "Title", key: false });
    const titleY = Number(/class="chart-title"><text[^>]* y="([\d.]+)"/.exec(bare)![1]);
    const translateY = Number(/<g transform="translate\([\d.e+-]+ ([\d.e+-]+)\)">/.exec(bare)![1]);
    const top = highestConsanguinityLabel(buildScene(p)) + translateY;
    expect(titleY).toBeLessThan(top - 10);
  });

  it("clears the ? of family history not known (#100)", () => {
    const p = withSetting(cousins());
    for (const ind of p.individuals) ind.familyHistoryUnknown = true;
    expect(lintExport(p)).toEqual([]);
    expect(lintExport(p, { compact: true })).toEqual([]);
    // A label forced over a "?" is caught.
    const flow = buildScene(p);
    // The founders' label slid along its line until it is over the right partner's "?".
    const x = (id: string) => flow.people.find(n => n.id === id)!.position.x;
    const slid = { ...flow, couples: flow.couples.map(e => e.data.partnershipId === "g"
      ? { ...e, data: { ...e.data, consanguinityLabelOffset: { dx: (x(e.target) - x(e.source)) / 2, dy: 0 } } } : e) };
    expect(lintScene(p, slid).map(f => f.message).join()).toContain('"?"');
  });

  it("the canvas title is raised the same way", () => {
    const p = cousins();
    const flow = buildScene(p);
    const plain = chartTitleNode("T", flow.people)!;
    const raised = chartTitleNode("T", flow.people, highestConsanguinityLabel(flow))!;
    expect(raised.position.y).toBeLessThan(plain.position.y);
  });

  it("the render lint catches a label drawn over a symbol", () => {
    const p = cousins();
    const flow = buildScene(p);
    expect(lintScene(p, flow)).toEqual([]);
    // The founders' label moved down onto the row of symbols.
    const moved = { ...flow, couples: flow.couples.map(e => e.data.consanguinityLabel?.length
      ? { ...e, data: { ...e.data, consanguinityLabelOffset: { dx: 0, dy: NODE_SIZE } } } : e) };
    expect(lintScene(p, moved).map(f => f.code)).toContain("consanguinity-label-collides");
  });
});

describe("keeping the label off the text above (#109)", () => {
  // Partners at 0 and 68 (compact spacing), couple line at y 84, lines of
  // descent on both tops: the label may use 4..64.
  const base = { lx: 0, rx: 68, cy: 84, hop: 0, lines: ["siblings"], limits: [4, 64] as [number, number] };
  const top = consanguinityLabelTop(84, 0, 1);
  const block = (x: number, halfWidth: number, bottom = top + 2) => ({ x, top: 20, bottom, halfWidth });

  it("stays put when nothing above reaches it", () => {
    expect(placeConsanguinityLabel({ ...base, blocks: [block(34, 20, top - 1)] })).toEqual({ dx: 0, dy: 0 });
  });

  it("slides along the line, as little as clears a narrow name above", () => {
    const o = placeConsanguinityLabel({ ...base, blocks: [block(58, 4)] })!;
    expect(o.dy).toBe(0);
    expect(o.dx).toBeLessThan(0);
    // Still inside the room between the lines of descent.
    expect(34 + o.dx - 21).toBeGreaterThanOrEqual(4 - 0.01);
  });

  it("drops to just above the line between partners far enough apart", () => {
    const o = placeConsanguinityLabel({ ...base, rx: 160, limits: [4, 156], blocks: [block(80, 60)] })!;
    expect(o.dx).toBe(0);
    expect(o.dy).toBeGreaterThan(0);
    expect(consanguinityLabelBaseline(84, 0) + o.dy).toBeLessThan(84);
    // Not when the relationship has ended: its strokes cross the line there.
    expect(placeConsanguinityLabel({ ...base, rx: 160, limits: [4, 156], blocks: [block(80, 60)], ended: true })).toBeNull();
  });

  it("is left out when the text above fills the only room", () => {
    expect(placeConsanguinityLabel({ ...base, blocks: [block(34, 20)] })).toBeNull();
  });

  it("House Targaryen in compact rows: no label touches a name, and the normal layout keeps every one", () => {
    const ex = EXAMPLES.find(e => e.label === "House Targaryen")!;
    const p = withSetting(ex.data);
    const count = (compact: boolean) => consanguinityLabelPlacements(buildScene(p, { compact })).length;
    expect(lintExport(p, { compact: true })).toEqual([]);
    expect(count(false)).toBe(p.partnerships.filter(x => consanguinityLabelText(p, x) && buildScene(p).couples.some(e => e.data.partnershipId === x.id && e.double)).length);
    // Nearly every couple here is more closely related than their name says, so
    // the labels carry a kinship and compact rows have room for fewer of them
    // (one fewer since the names of the deceased clear their slashes, #293).
    expect(count(true)).toBe(7);
  });
});

describe("consanguinity label data (#97)", () => {
  beforeEach(() => usePedigreeStore.getState().initialize(cousins()));

  it("the store sets and clears the text", () => {
    usePedigreeStore.getState().setPartnershipConsanguinityLabel("pc", "first cousins");
    expect(usePedigreeStore.getState().pedigree.partnerships[3]!.consanguinityLabel).toBe("first cousins");
    usePedigreeStore.getState().setPartnershipConsanguinityLabel("pc", "");
    expect(usePedigreeStore.getState().pedigree.partnerships[3]).not.toHaveProperty("consanguinityLabel");
  });

  it("text and setting survive a JSON round trip; a wrong type is refused", () => {
    const back = importJson(exportJson(withSetting(cousins())));
    expect(back.hasErrors).toBe(false);
    expect(back.pedigree!.partnerships[0]!.consanguinityLabel).toBe("second cousins");
    expect(back.pedigree!.canvasSettings!.relationshipLabels).toBe(true);
    const bad = JSON.parse(exportJson(cousins()));
    bad.pedigree.partnerships[0].consanguinityLabel = 3;
    expect(importJson(JSON.stringify(bad.pedigree)).hasErrors).toBe(true);
  });
});

describe("a figure of part of the family (#226)", () => {
  it("still names the couple's relationship when the common ancestors are left out", () => {
    const p = withSetting(cousins());
    const pc = (q: Pedigree) => q.partnerships.find(c => c.id === "pc")!;
    expect(consanguinityLabelText(p, pc(p))).toMatch(/^first cousins/);
    const subset = drawnSubset(p, new Set(["c1", "c2", "k"]));
    expect(subset.individuals.map(i => i.id).sort()).toEqual(["c1", "c2", "k"]);
    expect(consanguinityLabelText(subset, pc(subset))).toBe(consanguinityLabelText(p, pc(p)));
  });
});
