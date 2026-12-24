// Hide descendants and turn on each view filter: fewer people are drawn,
// nobody is deleted.
export default {
  name: "hide-and-filter",
  about: "Hidden descendants and each view filter change who is drawn and delete nobody",
  async run(t) {
    const id = await t.openFixture("fixture:filter-paternal");
    const total = await t.people();
    const drawn = async () => (await t.drawn()).filter(x => !x.startsWith("collapsed-branch:")).length;
    const filterOff = async () => {
      await t.click('[data-testid="filter-menu"]');
      await t.click('[data-radix-popper-content-wrapper] label:has-text("Both")');
      await t.press("Escape");
    };
    t.ok((await drawn()) < total, "Father's side only draws fewer people than there are");
    t.match(await t.text('[data-testid="filter-banner"]'), /Father's side only: \d+ people not drawn/, "a chip over the canvas says which filter is on and how many it leaves out");
    await filterOff();
    t.equal(await drawn(), total, "with the filter off everyone is drawn");
    t.equal((await t.pedigree()).filters?.side, undefined, "and the pedigree has no side filter");

    // Hide descendants from More options, then show them again from the group symbol.
    await t.menu("pa1", "Hide descendants");
    t.equal((await t.individual("pa1")).descendantsHidden, true, "Hide descendants sets the flag");
    t.equal(await drawn(), total - 3, "her three children are no longer drawn");
    t.equal(await t.count('[data-collapsed-branch]'), 1, "a group symbol stands for them");
    t.match(await t.text('[data-collapsed-branch]'), /3/, "with their number inside");
    t.equal(await t.people(), total, "nobody is deleted");
    await t.click('[data-collapsed-branch]');
    t.equal(await drawn(), total, "clicking the group symbol shows them again");

    // Hide one person for confidentiality (#302): no symbol for them, and the key says so.
    await t.menu("pa1", "Hide person");
    t.equal((await t.individual("pa1")).hidden, true, "Hide person sets the flag");
    const without = await t.drawn();
    t.ok(!without.includes("pa1"), "she is not drawn");
    t.ok(without.length < total - 3, "nor is anyone below her");
    t.equal(await t.count('[data-collapsed-branch]'), 0, "and no group symbol counts them");
    t.match(await t.text('[data-testid="hidden-people-banner"]'), /people hidden/, "a chip over the canvas says how many");
    t.match(await t.text('[data-testid="read-only-link"]'), /without the people you have hidden/, "the read-only link leaves them out");
    await t.reload();
    t.equal((await t.individual("pa1", (await t.stored(id)).data)).hidden, true, "it is saved");
    t.ok(!(await t.drawn()).includes("pa1"), "and still hidden after a reload");
    t.equal(await t.people(), total, "nobody is deleted");
    t.equal(await t.text('[data-testid="legend-relatives-left-out"]'), "Not all relatives are shown", "the legend says so");
    await t.click('[data-testid="hidden-people-banner"]');
    t.equal(await drawn(), total, "Show draws everyone again");

    // The same from the Person tab.
    await t.click('[data-individual-id="pa1"]');
    await t.click('[data-testid="hide-person"]');
    t.ok(!(await t.drawn()).includes("pa1"), "Hide person on the Person tab hides her too");
    await t.click('[data-testid="hidden-people-banner"]');
    t.equal(await drawn(), total, "and Show brings everyone back");

    const turnOn = async label => {
      await t.click('[data-testid="filter-menu"]');
      await t.click(`[data-radix-popper-content-wrapper] label:has-text("${label}")`);
      await t.press("Escape");
    };
    await turnOn("Affected only");
    const affectedOnly = await drawn();
    t.ok(affectedOnly < total, `Affected only draws fewer people (${affectedOnly} of ${total})`);
    t.ok((await t.drawn()).includes("pro"), "the proband is still drawn");
    t.ok(!(await t.drawn()).includes("b1"), "an unaffected sibling is not");
    t.equal(await t.eval(() => window.__pededit.check().map(f => f.code)), [], "the filtered drawing passes the render lint");
    await turnOn("Affected only");
    t.equal(await drawn(), total, "turning it off draws everyone");

    // A married-in partner with parents of his own: the filter leaves them out.
    await t.pill("c8h", "Add parents");
    const withHisParents = await t.people();
    t.equal(withHisParents, total + 2, "Add parents gives the cousin's husband two parents");
    await turnOn("Blood relatives only");
    t.ok((await t.drawn()).includes("c8h"), "Blood relatives only still draws partners, so nobody here is left out who married in");
    t.ok((await t.drawn()).length < withHisParents, "and leaves out his parents");
    t.equal(await t.people(), withHisParents, "nobody is deleted by a filter");
    // The pill asks the stored pedigree, as the Person tab does: he has parents, drawn or not.
    await t.hover('[data-individual-id="c8h"]');
    const pillButton = title => t.eval(title => document.querySelector(`[data-testid="hover-pill"] button[title="${title}"]`)?.disabled, title);
    t.equal(await pillButton("Add parents"), true, "his hover pill does not offer Add parents under the filter");
    t.equal(await pillButton("Add sibling"), false, "and offers Add sibling");
    await t.mouseAway();
    await turnOn("Mother's");
    t.equal((await t.pedigree()).filters, { bloodRelativesOnly: true, side: "maternal" }, "two filters can be on at once");
    t.ok(!(await t.drawn()).includes("pa2"), "Mother's side leaves out the father's brother");

    await t.reload();
    t.equal((await t.stored(id)).data.filters, { bloodRelativesOnly: true, side: "maternal" }, "the filters are saved with the pedigree");
    t.equal((await t.stored(id)).data.individuals.length, withHisParents, "with everyone still in it");
  },
};
