// Shift+click and rubber band selection, then a batch change from the
// "N selected" menu, as one undo step.
// Screen pixels, for where a rubber band starts and ends round a symbol.
/** Clear of a symbol's edge, on the empty background. */
const BAND_CLEAR = 30;
/** Below a symbol, past its lower edge. */
const BAND_BELOW = 14;
/** Either side of a symbol's centre, for the centre rule. */
const PAST_CENTRE = 4;

export default {
  name: "multi-select-batch",
  about: "Select several people by Shift+click and by rubber band, change them all from the menu, undo in one step",
  async run(t) {
    await t.openFixture("example:Three generations");
    const selected = () => t.eval(() => [...window.__pededit.usePedigreeStore.getState().selectedIds].sort());

    await t.click(t.person("g3a"));
    t.equal(await selected(), ["g3a"], "a click selects one person");
    await t.holding("Shift", () => t.click(t.person("g3b")));
    t.equal(await selected(), ["g3a", "g3b"], "Shift+click adds a second");
    await t.holding("Shift", () => t.click(t.person("g3a")));
    t.equal(await selected(), ["g3b"], "Shift+click on a selected person takes them out");

    // Rubber band: Shift+drag on the background. Symbols are measured on
    // the page, so only the gaps round them are fixed here.
    const rect = id => t.eval(i => {
      const b = document.querySelector(`[data-individual-id="${i}"]`).getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, centreX: (b.left + b.right) / 2 };
    }, id);
    const shiftDrag = async (from, to) => {
      await t.page.keyboard.down("Shift");
      await t.page.mouse.move(from.x, from.y);
      await t.page.mouse.down();
      await t.page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
      await t.page.mouse.move(to.x, to.y, { steps: 5 });
      await t.page.mouse.up();
      await t.page.keyboard.up("Shift");
      await t.sleep(300);
    };

    // The band takes a symbol when it covers the symbol's centre: just past
    // the centre is in, just short of it is out.
    const bandTo = async (pastCentre) => {
      await t.press("Escape");
      const f = await rect("g1f");
      await shiftDrag(
        { x: f.left - BAND_CLEAR, y: f.top - BAND_CLEAR },
        { x: f.centreX + pastCentre, y: f.bottom + BAND_BELOW },
      );
      return selected();
    };
    t.equal(await bandTo(PAST_CENTRE), ["g1f"], "a band over the centre of a symbol selects it, without covering it all");
    t.equal(await bandTo(-PAST_CENTRE), [], "a band short of the centre does not");

    // From above-left of the top couple to below-right of them.
    await t.press("Escape");
    t.equal(await selected(), [], "Escape clears the selection");
    const a = await rect("g1f"), b = await rect("g1m");
    await shiftDrag(
      { x: Math.min(a.left, b.left) - BAND_CLEAR, y: a.top - BAND_CLEAR },
      { x: Math.max(a.right, b.right) + BAND_CLEAR, y: a.bottom + BAND_BELOW },
    );
    t.equal(await selected(), ["g1f", "g1m"], "Shift+drag selects the two people inside the box");

    const depth = await t.undoDepth();
    const affected = async () => (await t.pedigree()).individuals.filter(i => i.affected).map(i => i.id).sort();
    const was = await affected();
    await t.rightClick(t.person("g1m"));
    t.match(await t.text("[data-context-menu]"), /2 selected/i, "the menu on a selected person is about both");
    await t.click('[data-context-menu] button:text-is("Mark 2 affected")');
    t.equal(await affected(), [...new Set([...was, "g1f", "g1m"])].sort(), "the batch item marks them both affected");
    t.equal(await t.undoDepth(), depth + 1, "as one undo step");
    await t.press("Control+z");
    t.equal(await affected(), was, "and one undo puts both back");

    await t.click(t.person("g3a"));
    await t.holding("Shift", () => t.click(t.person("g3c")));
    await t.press("d");
    const p = await t.pedigree();
    t.equal(p.individuals.filter(i => ["g3a", "g3c"].includes(i.id)).map(i => !!i.deceased), [true, true], "the D key marks every selected person deceased");

    const wasAffected = await affected();
    await t.press("a");
    t.equal(await affected(), [...new Set([...wasAffected, "g3a", "g3c"])].sort(), "the A key marks every selected person affected");
    const people = await t.people();
    const steps = await t.undoDepth();
    await t.press("Delete");
    const left = (await t.pedigree()).individuals.map(i => i.id);
    t.ok(!left.includes("g3a") && !left.includes("g3c"), "the Delete key removes every selected person");
    t.equal(left.length, people - 2, "and nobody else");
    t.equal(await selected(), [], "nobody is left selected");
    t.equal(await t.undoDepth(), steps + 1, "as one undo step");
    await t.press("Control+z");
    t.equal(await t.people(), people, "and one undo brings them back");

    // Deleting someone else from the right-click menu leaves the selection alone.
    await t.press("Escape");
    await t.click(t.person("g3a"));
    await t.rightClick(t.person("g3b"));
    await t.click('[data-context-menu] button:text-is("Delete")');
    t.ok(!(await t.pedigree()).individuals.some(i => i.id === "g3b"), "Delete in the menu of an unselected person removes them");
    t.equal(await selected(), ["g3a"], "and whoever was selected stays selected");
  },
};
