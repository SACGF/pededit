import { describe, expect, it } from "vitest";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { applyPedText, startPedText, PED_TEXT_PLACEHOLDER } from "../pedigree/pedText";
import { EXAMPLES } from "../../data/examples";
import { FEATURE_FIXTURES, build, M, F, couple } from "../../fixtures/features";
import { parentCoupleOf } from "../../pedigree/graph";

const EMPTY = build([], [], {});

/** Dad, Mum and their daughter Kid, with things PED cannot say on each of them. */
const family = (): Pedigree => build(
  [
    M("d", { name: "Dad", notes: "smoker", dob: "1950-03-01" }),
    F("m", { name: "Mum" }),
    F("k", { name: "Kid", affected: true, proband: true }),
    F("t", { name: "Twin" }),
  ],
  [{ ...couple("p", "d", "m"), ended: true, twins: [{ members: ["k", "t"], zygosity: "dizygotic" }] }],
  { p: ["k", "t"] },
);

/** The text of `pedigree` after `edit`, applied. */
function typed(pedigree: Pedigree, edit: (text: string) => string) {
  const { session, text } = startPedText(pedigree);
  return applyPedText(session, edit(text));
}
const named = (p: Pedigree | null, name: string) => p?.individuals.find(i => i.name === name);
const errors = (r: ReturnType<typeof applyPedText>) => r.marks.filter(m => m.severity === "error");

describe("PED text of a pedigree (#218)", () => {
  it("is one aligned row a person, six columns", () => {
    expect(startPedText(family(), "fam1").text).toBe([
      "fam1  Dad   0    0    1  1",
      "fam1  Mum   0    0    2  1",
      "fam1  Kid   Dad  Mum  2  2",
      "fam1  Twin  Dad  Mum  2  1",
      "",
    ].join("\n"));
  });

  it.each([...EXAMPLES.map(e => [e.slug, e.data] as const), ...FEATURE_FIXTURES.map(f => [f.slug, f.data] as const)])(
    "read back unchanged, changes nothing: %s", (_slug, data) => {
      const r = typed(data, text => text);
      expect(r.marks.filter(m => m.severity === "error")).toEqual([]);
      expect(r.pedigree).toBe(data);
    });

  it("leaves out a placeholder partner, whose column is 0", () => {
    const { session, text } = startPedText(EMPTY);
    const made = applyPedText(session, "f kid dad 0 1 1\nf dad 0 0 1 1\n").pedigree!;
    expect(text).toBe("");
    expect(made.individuals).toHaveLength(3);
    expect(startPedText(made, "f").text).toBe("f  kid  dad  0  1  1\nf  dad  0    0  1  1\n");
  });
});

describe("applying PED text (#218)", () => {
  it("builds a pedigree typed from nothing, rows split by a mix of spaces and tabs", () => {
    const { session } = startPedText(EMPTY);
    const r = applyPedText(session, "fam1 dad\t0  0 1 1\nfam1\tmum 0 0\t2 1\nfam1  kid dad\tmum 2   2\n");
    expect(errors(r)).toEqual([]);
    expect(r.familyId).toBe("fam1");
    expect(r.pedigree!.individuals.map(i => i.name)).toEqual(["dad", "mum", "kid"]);
    expect(named(r.pedigree, "kid")).toMatchObject({ sex: "female", affected: true });
    const parents = parentCoupleOf(r.pedigree!, named(r.pedigree, "kid")!.id)!;
    expect([parents.individual1, parents.individual2]).toEqual([named(r.pedigree, "dad")!.id, named(r.pedigree, "mum")!.id]);
    expect(applyPedText(startPedText(EMPTY).session, PED_TEXT_PLACEHOLDER).pedigree!.individuals).toHaveLength(3);
  });

  it("a new person is the same person at every reading", () => {
    const { session, text } = startPedText(family());
    const one = applyPedText(session, text + "1 Son Dad Mum 1 1\n").pedigree!;
    const two = applyPedText(session, text + "1 Son Dad Mum 1 2\n").pedigree!;
    expect(named(one, "Son")!.id).toBe(named(two, "Son")!.id);
    expect(named(two, "Son")!.affected).toBe(true);
  });

  it("changes only what a row says differently", () => {
    const base = family();
    const r = typed(base, text => text.replace(/Mum   0    0    2  1/, "Mum   0    0    2  2"));
    expect(named(r.pedigree, "Mum")!.affected).toBe(true);
    expect(named(r.pedigree, "Dad")).toBe(named(base, "Dad"));
    expect(r.pedigree!.partnerships).toBe(base.partnerships);
  });

  it("affection 0 is not known, written back as 0, and 1 or 2 clears it (#287)", () => {
    const base = family();
    const r = typed(base, text => text.replace(/Mum   0    0    2  1/, "Mum   0    0    2  0").replace(/Kid   Dad  Mum  2  2/, "Kid   Dad  Mum  2  -9"));
    expect([named(r.pedigree, "Mum"), named(r.pedigree, "Kid")].map(i => [i!.affected, i!.affectedUnknown])).toEqual([[false, true], [false, true]]);
    expect(startPedText(r.pedigree!, "fam1").text).toContain("fam1  Kid   Dad  Mum  2  0");
    const again = typed(r.pedigree!, text => text.replace(/Mum   0    0    2  0/, "Mum   0    0    2  1"));
    expect(named(again.pedigree, "Mum")!.affectedUnknown).toBeUndefined();
    expect(errors(again)).toEqual([]);
  });

  it("a deleted row removes the person and keeps the rest", () => {
    const r = typed(family(), text => text.replace(/^.*Twin.*\n/m, ""));
    expect(r.pedigree!.individuals.map(i => i.name)).toEqual(["Dad", "Mum", "Kid"]);
    expect(named(r.pedigree, "Dad")).toMatchObject({ notes: "smoker", dob: "1950-03-01" });
    expect(r.pedigree!.partnerships[0]).toMatchObject({ ended: true });
    expect(r.pedigree!.partnerships[0]!.twins).toBeUndefined();
  });

  it("a row deleted and typed again loses nothing: each reading starts from the same pedigree", () => {
    const base = family();
    const { session, text } = startPedText(base);
    expect(applyPedText(session, text.replace(/^.*Twin.*\n/m, "")).pedigree).not.toBe(base);
    expect(applyPedText(session, text).pedigree).toBe(base);
  });

  it("an ID retyped in its row and its children's rows renames the person", () => {
    const r = typed(family(), text => text.replace(/Dad /g, "Pa  "));
    expect(errors(r)).toEqual([]);
    expect(r.pedigree!.individuals).toHaveLength(4);
    expect(named(r.pedigree, "Pa")).toMatchObject({ id: "d", notes: "smoker", dob: "1950-03-01" });
    expect(r.pedigree!.partnerships[0]!.twins).toHaveLength(1);
  });

  it("a row replaced by someone of another sex is a new person, not a rename", () => {
    const r = typed(family(), text => text.replace(/^.*Twin.*\n/m, "1 Bob Dad Mum 1 1\n"));
    expect(named(r.pedigree, "Bob")!.id).not.toBe("t");
    expect(named(r.pedigree, "Twin")).toBeUndefined();
  });

  it("moves a child to other parents, and to none", () => {
    const moved = typed(family(), text => text.replace(/Twin  Dad  Mum/, "Twin  Dad  Eve") + "1 Eve 0 0 2 1\n");
    expect(errors(moved)).toEqual([]);
    const couple2 = parentCoupleOf(moved.pedigree!, "t")!;
    expect([couple2.individual1, couple2.individual2]).toEqual(["d", named(moved.pedigree, "Eve")!.id]);
    expect(parentCoupleOf(moved.pedigree!, "k")!.id).toBe("p");
    const founder = typed(family(), text => text.replace(/Twin  Dad  Mum/, "Twin  0  0"));
    expect(parentCoupleOf(founder.pedigree!, "t")).toBeUndefined();
    expect(founder.pedigree!.partnerships[0]).toMatchObject({ id: "p", ended: true });
  });

  it("a parent named with no row of their own is added, and warned about", () => {
    const r = typed(family(), text => text + "1 Baby Joe Kid 1 1\n");
    expect(named(r.pedigree, "Joe")).toMatchObject({ sex: "male" });
    expect(r.marks).toEqual([expect.objectContaining({ severity: "warning", line: 5 })]);
  });

  it("two children of one known parent are full siblings", () => {
    const r = applyPedText(startPedText(EMPTY).session, "f a 0 0 2 1\nf b a 0 1 1\nf c a 0 1 1\n");
    expect(r.pedigree!.partnerships).toHaveLength(1);
    expect(r.pedigree!.parentOf[r.pedigree!.partnerships[0]!.id]).toHaveLength(2);
  });

  it("a parent whose row is deleted stays while a child still names them", () => {
    const base = family();
    expect(typed(base, text => text.replace(/^.*Dad   0.*\n/m, "")).pedigree).toBe(base);
  });

  it("a half-typed row is an error on its line and nothing is applied", () => {
    const r = typed(family(), text => text + "1 Son Dad");
    expect(r.pedigree).toBeNull();
    expect(errors(r)).toEqual([expect.objectContaining({ line: 5 })]);
  });

  it("the first row of a new pedigree is not read until it has six columns", () => {
    const r = applyPedText(startPedText(EMPTY).session, "fam1 dad 0 0");
    expect(r.pedigree).toBeNull();
    expect(errors(r)).toEqual([expect.objectContaining({ line: 1 })]);
  });

  it("refuses two parents of the same sex, on the child's line", () => {
    const r = typed(family(), text => text.replace(/Twin  Dad  Mum/, "Twin  Mum  Kid"));
    expect(r.pedigree).toBeNull();
    expect(errors(r).map(m => m.line)).toContain(4);
  });

  it("emptied text is an error, except on an empty pedigree", () => {
    expect(typed(family(), () => " \n").pedigree).toBeNull();
    expect(applyPedText(startPedText(EMPTY).session, "").pedigree).toBe(EMPTY);
  });

  it("reads the first of several families and says so", () => {
    const r = applyPedText(startPedText(EMPTY).session, "A a1 0 0 1 1\nA a2 0 0 2 1\nB b1 0 0 1 2\n");
    expect(r.familyId).toBe("A");
    expect(r.pedigree!.individuals.map(i => i.name)).toEqual(["a1", "a2"]);
    expect(r.note).toMatch(/2 families/);
  });
});
