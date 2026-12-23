import { beforeEach, describe, expect, it } from "vitest";
import type { Individual, Pedigree } from "@pedigree-editor/layout-engine";
import { F, M, build, couple } from "../../fixtures/features";
import { decodeShareFragment, shareLink } from "../../io/share/encode";
import { deidentifyWhole } from "../../io/svg/deidentify";
import { exportSvg } from "../../io/svg/svgExporter";
import { exportUShapeSvg } from "../../io/svg/uShapeExporter";
import { usePedigreeStore } from "../../store/usePedigreeStore";
import { collapseInfo, drawnPedigree, hiddenPeople, hidingProblem, withoutHiddenPeople } from "../collapse";
import { keyRows } from "../keyRows";

/**
 *   gf = gm
 *   ├ aunt = uncle      uncle married in
 *   │   └ cousin = spouse
 *   │       └ baby
 *   ├ single
 *   └ dad = mum
 *       └ pro           proband
 */
const secret = (id: string) => ({ name: `Secret ${id}`, notes: `Private note ${id}` });
function family(...hidden: string[]): Pedigree {
  const p = build(
    [
      M("gf"), F("gm"), F("q-aunt", secret("aunt")), M("q-uncle", secret("uncle")), F("q-cousin", secret("cousin")), M("q-spouse", secret("spouse")),
      F("q-baby", secret("baby")), M("single"), M("dad"), F("mum"), F("pro", { proband: true }),
    ],
    [couple("c0", "gf", "gm"), couple("c1", "q-uncle", "q-aunt"), couple("c2", "q-spouse", "q-cousin"), couple("c3", "dad", "mum")],
    { c0: ["q-aunt", "single", "dad"], c1: ["q-cousin"], c2: ["q-baby"], c3: ["pro"] },
  );
  return { ...p, individuals: p.individuals.map((i): Individual => (hidden.includes(i.id) ? { ...i, hidden: true } : i)) };
}
const ids = (p: Pedigree) => p.individuals.map(i => i.id).sort();
const STAY = ["dad", "gf", "gm", "mum", "pro", "single"];

describe("hidden people (#302)", () => {
  it("go with everyone below them and the partners who only married in", () => {
    const p = family("q-aunt");
    expect(ids(drawnPedigree(p))).toEqual(STAY);
    expect(hiddenPeople(p).size).toBe(5);
    expect(collapseInfo(p).hidden).toEqual(hiddenPeople(p));
    expect(p.individuals).toHaveLength(11);
  });

  it("are never counted by a group symbol, with a branch collapsed or a filter on", () => {
    const collapsed = family("q-cousin");
    collapsed.individuals = collapsed.individuals.map(i => (i.id === "q-aunt" ? { ...i, descendantsHidden: true } : i));
    expect(collapseInfo(collapsed).placeholders.size).toBe(0);
    const filtered: Pedigree = { ...family("q-aunt"), filters: { affectedOnly: true } };
    const groups = [...collapseInfo(filtered).placeholders.values()];
    expect(groups.map(g => [g.children, g.count])).toEqual([[["single"], 1]]);
  });

  it("are said to be missing in the key, without who or how many", () => {
    const rows = (p: Pedigree) => keyRows(p, "export").details.map(r => r.kind === "tag" ? "" : r.label);
    expect(rows(family("q-aunt"))).toEqual(["Not all relatives are shown"]);
    expect(rows(family())).toEqual([]);
  });

  it("are nowhere in a figure or in what a link carries", async () => {
    const p = family("q-aunt");
    const link = await shareLink("https://example.org", withoutHiddenPeople(p), "Family");
    const outputs = {
      svg: exportSvg(p), compact: exportSvg(p, { compact: true }), deidentified: exportSvg(p, { deidentify: true }), uShape: exportUShapeSvg(p),
      share: JSON.stringify(await decodeShareFragment(new URL(link).hash)),
      whole: JSON.stringify(deidentifyWhole(p, { deidentifyKeep: { notes: true } })),
    };
    for (const [name, text] of Object.entries(outputs)) {
      expect(text, name).not.toMatch(/secret|private|q-/i);
      expect(text, name).toMatch(name === "share" || name === "whole" ? /"relativesLeftOut":true/ : /Not all relatives are shown/);
    }
    // The same checks do find them when they are not hidden.
    expect(exportSvg(family())).toMatch(/Secret/);
  });

  it("cannot take the proband, or everyone, with them", () => {
    expect(hidingProblem(family(), ["q-aunt"])).toBeNull();
    for (const id of ["pro", "dad", "gf"]) expect(hidingProblem(family(), [id]), id).toMatch(/proband/);
    const alone = build([M("a"), F("b")], [couple("c", "a", "b")], {});
    expect(hidingProblem(alone, ["a"])).toMatch(/nobody/);
  });
});

describe("hiding people in the store", () => {
  const store = () => usePedigreeStore.getState();
  beforeEach(() => store().initialize(family()));

  it("hides, deselects, undoes, and shows again", () => {
    store().hidePeople(["q-aunt"]);
    expect(ids(drawnPedigree(store().pedigree))).toEqual(STAY);
    store().undo();
    expect(hiddenPeople(store().pedigree).size).toBe(0);
    store().redo();
    store().showHiddenPeople();
    expect(store().pedigree.individuals.some(i => "hidden" in i)).toBe(false);
  });

  it("refuses the proband's own line", () => {
    const before = store().pedigree;
    store().hidePeople(["dad"]);
    expect(store().pedigree).toBe(before);
  });

  it("keeps people hidden through other edits", () => {
    store().hidePeople(["q-aunt"]);
    store().setAffected("pro", true);
    store().updateViewFilters({ affectedOnly: true });
    store().setAffected("pro", false);
    expect(hiddenPeople(store().pedigree).size).toBe(5);
    expect(ids(drawnPedigree(store().pedigree))).not.toContain("q-aunt");
  });
});
