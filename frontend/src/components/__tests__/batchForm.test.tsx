import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Pedigree, Tag } from "@pedigree-editor/layout-engine";
import { F, M, U, build, couple } from "../../fixtures/features";
import { usePedigreeStore } from "../../store/usePedigreeStore";
import { expectNoEdit, expectOneUndoStep } from "../../store/__tests__/undoSteps";
import { batchStatus, batchTagRows, personTagRows, shared, sharedValue } from "../../pedigree/batch";
import { BatchForm } from "../panel/BatchForm";
import { SelectionPanel } from "../SelectionPanel";

// #254: the Person tab's form for several selected people.

const CF: Tag = { id: "cf", label: "Cystic fibrosis", color: "#d62728", style: "quadrant" };
const TS: Tag = { id: "ts", label: "Tay-Sachs", color: "#1f77b4", style: "quadrant" };
const DNA: Tag = { id: "dna", label: "DNA stored", color: "#9467bd", style: "dot" };

/** dad + mum with kid and kid2; x and y unrelated. `tags` are the pedigree's. */
const fam = (tags: Tag[] = []): Pedigree => build(
  [
    M("dad", { deceased: true, consultand: true, adopted: "in" }),
    F("mum", { adopted: "in", familyHistoryUnknown: true }),
    F("kid", { affected: tags.length === 0, tags: tags.some(t => t.id === "dna") ? ["dna"] : [] }),
    M("kid2", { presymptomatic: true }),
    U("x", { carrier: true }),
    U("y", { carrier: true }),
  ],
  [couple("p", "dad", "mum")],
  { p: ["kid", "kid2"] },
  { tags },
);

const store = () => usePedigreeStore.getState();
/** Render with the store holding `p`, as menuGaps.test.tsx does. */
function render(p: Pedigree, ids: string[], panel = false): string {
  store().initialize(p);
  store().setSelection(ids);
  const initial = usePedigreeStore.getInitialState();
  const saved = { ...initial };
  Object.assign(initial, store());
  try {
    return renderToStaticMarkup(panel ? <SelectionPanel /> : <BatchForm ids={ids} />);
  } finally {
    Object.assign(initial, saved);
  }
}
/** The `<input>` named `name`, or the `<select>` labelled `name`: its tag and what is inside it. */
const control = (html: string, name: string) =>
  new RegExp(`<input[^>]*name="${name}"[^>]*>`).exec(html)?.[0]
  ?? new RegExp(`<select[^>]*aria-label="${name}"[^>]*>[^]*?</select>`).exec(html)?.[0]
  ?? "";
const boxState = (html: string, name: string) => {
  const tag = control(html, name);
  if (!tag) return "absent";
  return /aria-checked="mixed"/.test(tag) ? "mixed" : /\schecked=""/.test(tag) ? "all" : "none";
};
const selected = (html: string, name: string) => /<option value="([^"]*)"[^>]*selected=""/.exec(control(html, name))?.[1];
const pressedSex = (html: string) => [...html.matchAll(/data-sex="(\w+)" aria-pressed="true"/g)].map(m => m[1]);

describe("shared and sharedValue", () => {
  it("say all, none or mixed, and the one value everybody has", () => {
    expect([shared(0, 3), shared(3, 3), shared(1, 3)]).toEqual(["none", "all", "mixed"]);
    expect(sharedValue({ male: 2, female: 0, unknown: 0 }, 2)).toBe("male");
    expect(sharedValue({ male: 1, female: 1, unknown: 0 }, 2)).toBeNull();
  });
});

describe("batchStatus", () => {
  it("counts consultands, family history not known and adoption", () => {
    const st = batchStatus(fam(), ["dad", "mum", "kid"]);
    expect(st.consultand).toBe(1);
    expect(st.familyHistoryUnknown).toBe(1);
    expect(st.adopted).toEqual({ in: 2, out: 0, none: 1 });
  });
});

describe("the rows of Conditions and tags", () => {
  const p = build(
    [M("a", { tags: ["cf", "dna"] }), F("b", { tags: ["cf"], carrierTags: ["ts"] }), U("c", { carrierTags: ["ts"] })],
    [], {}, { tags: [CF, TS, DNA] },
  );
  it("for several: a condition's state when they agree, null when they differ, and how many have a tag", () => {
    const ab = batchTagRows(batchStatus(p, ["a", "b"]));
    expect(ab.people).toBe(2);
    expect(ab.conditionState("cf")).toBe("affected");
    expect(ab.conditionState("ts")).toBeNull();
    expect(ab.tagCount("dna")).toBe(1);
    expect(batchTagRows(batchStatus(p, ["b", "c"])).conditionState("ts")).toBe("carrier");
  });
  it("for one person are that person's", () => {
    const b = personTagRows(p.individuals[1]!);
    expect([b.people, b.conditionState("cf"), b.conditionState("ts"), b.tagCount("dna")]).toEqual([1, "affected", "carrier", 0]);
  });
});

describe("the form with no condition defined", () => {
  it("shows each control as all, none or mixed", () => {
    const html = render(fam(), ["dad", "mum", "kid"]);
    expect(boxState(html, "affected")).toBe("mixed");
    expect(boxState(html, "deceased")).toBe("mixed");
    expect(boxState(html, "consultand")).toBe("mixed");
    expect(boxState(html, "familyHistoryUnknown")).toBe("mixed");
    expect(selected(html, "Carrier status")).toBe("none");
    expect(selected(html, "Adoption")).toBe("mixed");
    expect(pressedSex(html)).toEqual([]);

    const couple = render(fam(), ["dad", "mum"]);
    expect(selected(couple, "Adoption")).toBe("in");
    expect(boxState(couple, "affected")).toBe("none");
    const xy = render(fam(), ["x", "y"]);
    expect(selected(xy, "Carrier status")).toBe("carrier");
    expect(pressedSex(xy)).toEqual(["unknown"]);
    expect(selected(render(fam(), ["x", "kid2"]), "Carrier status")).toBe("mixed");
  });

  it("offers Mixed only while they differ, and never as a choice", () => {
    expect(control(render(fam(), ["dad", "kid"]), "Adoption")).toMatch(/<option value="mixed" disabled="" hidden=""/);
    expect(control(render(fam(), ["dad", "mum"]), "Adoption")).not.toContain("mixed");
  });

  it("greys a sex the selection cannot have, with the reason", () => {
    // Both genetic parents of the children cannot be the same known sex.
    const html = render(fam(), ["dad", "mum"]);
    expect(html).toMatch(/data-sex="male"[^>]*aria-disabled="true"[^>]*title="[^"]+"/);
    expect(html).not.toMatch(/data-sex="unknown"[^>]*aria-disabled="true"/);
  });

  it("has nothing that is one person's own", () => {
    const html = render(fam(), ["dad", "mum"]);
    for (const label of ["Name", "Date of birth", "Date of death", "Age", "Notes", "Pregnancy / loss", "Gender identity", "Age of onset"]) {
      expect(html, label).not.toContain(`aria-label="${label}"`);
    }
    expect(boxState(html, "proband")).toBe("absent");
  });
});

describe("the form with conditions defined", () => {
  it("records conditions in their rows, and keeps only Presymptomatic of the plain status", () => {
    const p = fam([CF, TS, DNA]);
    p.individuals.find(i => i.id === "dad")!.tags = ["cf"];
    p.individuals.find(i => i.id === "mum")!.carrierTags = ["cf"];
    const html = render(p, ["dad", "mum", "kid"]);
    expect(boxState(html, "affected")).toBe("absent");
    expect(control(html, "Carrier status")).toBe("");
    expect(boxState(html, "presymptomatic")).toBe("none");
    expect(boxState(render(p, ["kid", "kid2"]), "presymptomatic")).toBe("mixed");
    expect(selected(html, "Cystic fibrosis status")).toBe("mixed");
    expect(selected(html, "Tay-Sachs status")).toBe("none");
    // The dot tag: one of the three has it.
    const row = html.slice(html.indexOf('data-tag-row="dna"')).split("</label>")[0]!;
    expect(row).toContain("1/3");
    expect(row).toMatch(/aria-checked="mixed"/);
    expect(html).not.toContain("Age of onset");
  });
});

describe("the Person tab with several selected", () => {
  it("is the form, then the More button and the selection's own actions", () => {
    const html = render(fam(), ["x", "y"], true);
    expect(html.indexOf('data-testid="batch-form"')).toBeLessThan(html.indexOf(">More<"));
    expect(html).toContain("Clear selection");
    expect(html).toContain('data-testid="pair-relatedness"');
  });
});

describe("setPresymptomaticMany", () => {
  it("sets the line for everyone as one undo step, taking a carrier status with it as for one person", () => {
    store().initialize(fam());
    expectOneUndoStep(() => store().setPresymptomaticMany(["x", "kid", "kid2"], true));
    const ind = (id: string) => store().pedigree.individuals.find(i => i.id === id)!;
    expect(["x", "kid", "kid2"].map(id => !!ind(id).presymptomatic)).toEqual([true, true, true]);
    expect(ind("x").carrier).toBe(false);
    expectNoEdit(() => store().setPresymptomaticMany(["x", "kid"], true));
  });

  it("clearing it leaves a carrier of the only condition a carrier", () => {
    const p = build([M("a", { presymptomatic: true, carrierTags: ["cf"] }), F("b", { presymptomatic: true })], [], {}, { tags: [CF] });
    store().initialize(p);
    expectOneUndoStep(() => store().setPresymptomaticMany(["a", "b"], false));
    const a = store().pedigree.individuals.find(i => i.id === "a")!;
    expect(a.presymptomatic).toBeUndefined();
    expect(a.carrierTags).toEqual(["cf"]);
  });
});
