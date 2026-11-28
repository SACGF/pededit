import { beforeEach, describe, expect, it } from "vitest";
import { usePedigreeStore } from "../usePedigreeStore";
import { applyPedText, startPedText } from "../pedigree/pedText";
import { build, M, F, couple } from "../../fixtures/features";
import { expectNoEdit, expectOneUndoStep } from "./undoSteps";

const store = () => usePedigreeStore.getState();

beforeEach(() => {
  store().initialize(build([M("d", { name: "Dad" }), F("m", { name: "Mum" }), F("k", { name: "Kid", notes: "seen" })], [couple("p", "d", "m")], { p: ["k"] }));
});

describe("editAsText (#218)", () => {
  it("every reading of one stretch of typing is one undo step between them", () => {
    const { session, text } = startPedText(store().pedigree);
    const read = (typed: string) => store().editAsText(applyPedText(session, typed).pedigree!, session.base);
    expectOneUndoStep(() => {
      read(text + "1 Son Dad Mum 1 1\n");
      read(text + "1 Son Dad Mum 1 2\n");
      read(text.replace("Kid  Dad  Mum  2  1", "Kid  Dad  Mum  1  1") + "1 Son Dad Mum 1 2\n");
    });
    expect(store().pedigree.individuals.map(i => [i.name, i.sex, i.notes])).toContainEqual(["Kid", "male", "seen"]);
    expect(store().pedigree.individuals).toHaveLength(4);
  });

  it("text typed back to what it was leaves no undo step", () => {
    store().updateIndividual("d", { notes: "an earlier edit" });
    const { session, text } = startPedText(store().pedigree);
    store().editAsText(applyPedText(session, text + "1 Son Dad Mum 1 1\n").pedigree!, session.base);
    store().editAsText(applyPedText(session, text).pedigree!, session.base);
    expect(store().pedigree).toBe(session.base);
    store().undo();
    expect(store().pedigree.individuals.find(i => i.id === "d")!.notes).not.toBe("an earlier edit");
  });

  it("a reading of text the pedigree has moved on from is dropped", () => {
    const { session, text } = startPedText(store().pedigree);
    const late = applyPedText(session, text + "1 Son Dad Mum 1 1\n").pedigree!;
    store().updateIndividual("d", { notes: "edited on the chart" });
    expectNoEdit(() => store().editAsText(late, session.base));
  });
});
