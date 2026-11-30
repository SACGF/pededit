// Several people selected: the Person tab is a form of what can be recorded
// for all of them (#254). Each control is pressed and checked in the
// pedigree, then the whole is checked again after a reload of /p/<id>.
const FORM = '[data-testid="batch-form"]';

export default {
  name: "batch-form",
  about: "With several selected the Person tab is a form: mixed controls, a click applies to everyone as one undo step, conditions and tags, a refused sex with its reason, saved and reloaded",
  async run(t) {
    const select = async ids => {
      await t.press("Escape");
      await t.click(t.person(ids[0]));
      for (const x of ids.slice(1)) await t.holding("Shift", () => t.click(t.person(x)));
    };
    const of = async (ids, read) => {
      const p = await t.pedigree();
      return ids.map(id => read(p.individuals.find(i => i.id === id)));
    };
    /** "all", "none" or "mixed": what a checkbox of the form shows. */
    const box = sel => t.eval(sel => {
      const el = document.querySelector(sel);
      return !el ? "absent" : el.indeterminate ? "mixed" : el.checked ? "all" : "none";
    }, `${FORM} ${sel}`);
    const value = sel => t.eval(sel => document.querySelector(sel)?.value ?? "absent", `${FORM} ${sel}`);

    // No condition defined: the plain Affected box and Carrier select.
    await t.openFixture("example:Three generations");
    const three = ["g1f", "g2b", "g3a"];
    await select(three);
    t.equal(await t.count(FORM), 1, "several selected: the Person tab shows the form");
    const tabLabel = () => t.eval(() => document.querySelector('[data-testid="panel-tab-person"]')?.textContent);
    t.equal(await tabLabel(), "People (3)", "and its tab says how many people");
    t.equal(await t.count('[data-testid="panel-person"] input[aria-label="Name"]'), 0, "without one person's own fields");
    t.equal(await box('input[name="affected"]'), "mixed", "Affected is mixed when only some are affected");
    t.equal(await box('input[name="consultand"]'), "none", "and unticked when nobody is");

    const depth = await t.undoDepth();
    await t.click(`${FORM} input[name="affected"]`);
    t.equal(await of(three, i => !!i.affected), [true, true, true], "a click on a mixed box marks everyone");
    t.equal(await t.undoDepth(), depth + 1, "as one undo step");
    t.equal(await box('input[name="affected"]'), "all", "and the box is ticked");
    await t.click(`${FORM} input[name="affected"]`);
    t.equal(await of(three, i => !!i.affected), [false, false, false], "a second click clears everyone");
    await t.press("Control+z");
    await t.press("Control+z");
    t.equal(await of(three, i => !!i.affected), [true, false, true], "and two undos put each person back as they were");
    t.equal(await box('input[name="affected"]'), "mixed", "with the box mixed again");

    await t.select(`${FORM} select[aria-label="Carrier status"]`, "carrier");
    t.equal(await of(three, i => !!i.carrier), [true, true, true], "the Carrier select marks everyone a carrier");
    await t.click(`${FORM} input[name="deceased"]`);
    await t.click(`${FORM} input[name="familyHistoryUnknown"]`);
    await t.click(`${FORM} input[name="consultand"]`);
    t.equal(await of(three, i => [!!i.deceased, !!i.familyHistoryUnknown, !!i.consultand]), three.map(() => [true, true, true]),
      "Deceased, Family history not known and Consultand apply to everyone");

    // Sex: g2b married in, so making all three male would give g3a two fathers.
    const male = await t.eval(sel => {
      const b = document.querySelector(sel);
      return { disabled: b.getAttribute("aria-disabled"), title: b.getAttribute("title") };
    }, `${FORM} button[data-sex="male"]`);
    t.equal(male.disabled, "true", "a sex the selected people cannot all have is greyed out");
    t.match(male.title, /genetic parents/i, "with the reason as its tooltip");
    const sexes = await of(three, i => i.sex);
    // The harness will not click a greyed-out button, so the page does.
    await t.eval(sel => document.querySelector(sel).click(), `${FORM} button[data-sex="male"]`);
    t.equal(await of(three, i => i.sex), sexes, "and clicking it changes nobody");
    const kids = ["g3a", "g3b"];
    await select(kids);
    await t.click(`${FORM} button[data-sex="unknown"]`);
    t.equal(await of(kids, i => i.sex), ["unknown", "unknown"], "a sex they can all have applies to everyone");
    t.equal(await t.eval(sel => document.querySelector(sel).getAttribute("aria-pressed"), `${FORM} button[data-sex="unknown"]`), "true", "and its button is pressed");

    // Conditions defined: they are recorded in their rows.
    const id = await t.openFixture("fixture:status");
    const sibs = ["s1", "s2", "s3"];
    await select(sibs);
    t.equal(await box('input[name="affected"]'), "absent", "with conditions defined there is no plain Affected box");
    t.equal(await box('input[name="presymptomatic"]'), "mixed", "Presymptomatic is mixed: one of the three has the line");
    t.equal(await value('[data-condition-row="hcm"] select'), "mixed", "a condition they differ on shows Mixed");
    t.equal(await t.count(`${FORM} input[aria-label^="Age of onset"]`), 0, "and no age of onset, which is each person's own");

    const before = await t.undoDepth();
    await t.select(`${FORM} [data-condition-row="hcm"] select`, "affected");
    t.equal(await of(sibs, i => i.tags?.includes("hcm") ?? false), [true, true, true], "choosing Affected records the condition for everyone");
    t.equal(await t.undoDepth(), before + 1, "as one undo step");
    await t.select(`${FORM} [data-condition-row="bc"] select`, "carrier");
    t.equal(await of(sibs, i => i.carrierTags?.includes("bc") ?? false), [true, true, true], "and Carrier makes everyone a carrier of it");

    t.equal(await box('[data-tag-row="dna"] input'), "none", "a tag nobody has is unticked");
    await select(["s3", "s5"]);
    t.equal(await box('[data-tag-row="dna"] input'), "mixed", "and mixed when one of two has it");
    t.match(await t.text(`${FORM} [data-tag-row="dna"]`), /1\/2/, "with how many have it");
    await t.click(`${FORM} [data-tag-row="dna"] input`);
    t.equal(await of(["s3", "s5"], i => i.tags?.includes("dna") ?? false), [true, true], "a click gives the tag to both");

    await t.click(`${FORM} input[name="presymptomatic"]`);
    t.equal(await of(["s3", "s5"], i => !!i.presymptomatic), [true, true], "Presymptomatic applies to both");
    await t.select(`${FORM} select[aria-label="Adoption"]`, "in");
    t.equal(await of(["s3", "s5"], i => i.adopted), ["in", "in"], "and Adoption");

    await t.reload();
    const saved = (await t.stored(id)).data;
    const s = idOf => saved.individuals.find(i => i.id === idOf);
    t.ok(sibs.every(x => s(x).tags?.includes("hcm") && s(x).carrierTags?.includes("bc")), "the conditions are saved");
    t.ok(["s3", "s5"].every(x => s(x).tags.includes("dna") && s(x).presymptomatic && s(x).adopted === "in"), "and the tag, the presymptomatic line and the adoption");
  },
};
