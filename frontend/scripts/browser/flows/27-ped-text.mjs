// The Text tab (#218): the pedigree as PED text in the side panel, typed
// into with the chart as the drawing. A bad row is underlined and the chart
// keeps the last good text; what is recorded on the chart survives a text
// edit; a stretch of typing is one undo step; an edit on the chart writes the
// text again.
/** Longer than the pause after which the box reads its text (READ_DELAY_MS, PedTextTab.tsx). */
const PAST_READ_DELAY_MS = 600;

export default {
  name: "ped-text",
  about: "Import dialog's PED text link opens a blank pedigree on the Text tab; typed rows are drawn, a bad row is underlined and the chart stays; a note survives a text edit; one undo step; a chart edit rewrites the text; Export > PED as text; Copy",
  async run(t) {
    const box = '[data-testid="ped-text-input"]';
    const value = () => t.eval(sel => document.querySelector(sel).value, box);
    const typed = async text => { await t.fill(box, text); await t.sleep(PAST_READ_DELAY_MS); };
    const named = async name => (await t.pedigree()).individuals.find(i => i.name === name);

    await t.open("/");
    await t.click('button:has-text("Import from PED or JSON file")');
    await t.click('[data-testid="ped-text-link"]');
    await t.waitFor(box);
    t.currentId();
    t.equal(await value(), "", "the link opens a blank pedigree on the Text tab, the box empty");

    const good = "fam1 dad\t0  0 1 1\nfam1\tmum 0 0\t2 1\nfam1  kid dad\tmum 2   2\n";
    await typed(good);
    t.equal((await t.drawn()).length, 3, "mixed spaces and tabs: three people are drawn on the chart");
    t.equal(await t.count('[data-testid="ped-text-errors"]'), 0, "with no error");
    t.equal((await named("kid"))?.affected, true, "and the affected column read");

    await typed(good + "fam1 son dad");
    t.match(await t.text('[data-testid="ped-text-errors"]'), /Line 4: .*column/i, "a half-typed row says what is wrong, with its line");
    t.equal(await t.eval(() => [...document.querySelectorAll('[data-testid="panel-text"] [data-mark]')].map(e => `${[...e.parentElement.children].indexOf(e) + 1}:${e.dataset.mark}`)), ["4:error"], "and only that row is underlined");
    t.equal((await t.drawn()).length, 3, "and the chart keeps the last good text");

    await typed(good + "fam1 son dad mum 1 1\n");
    t.equal((await t.drawn()).length, 4, "the finished row is drawn");
    t.equal(await t.undoDepth(), 1, "all of the typing is one undo step");

    // Something PED cannot say, recorded on the chart, survives a text edit.
    const kid = (await named("kid")).id;
    await t.eval(id => window.__pededit.usePedigreeStore.getState().updateIndividual(id, { notes: "seen 2026" }), kid);
    await t.sleep(200);
    const rewritten = await value();
    t.equal(rewritten.split("\n")[2], "fam1  kid  dad  mum  2  2", "an edit on the chart writes the text again, columns lined up");
    await typed(rewritten.replace("kid  dad  mum  2  2", "kid  dad  mum  1  2"));
    t.equal(await named("kid").then(k => [k.id, k.sex, k.notes]), [kid, "male", "seen 2026"], "a row's sex changed in the text: the same person, the note kept");
    await t.saved();
    const stored = (await t.stored(t.currentId())).data.individuals.find(i => i.id === kid);
    t.equal([stored.sex, stored.notes], ["male", "seen 2026"], "and saved");

    await t.click('button[title^="Undo"]');
    t.equal((await named("kid")).sex, "female", "undo takes the text edit back");
    t.equal((await value()).split("\n")[2], "fam1  kid  dad  mum  2  2", "and the text follows");

    // Adding someone on the chart selects them, which shows the Person tab; the Export menu leads back.
    await t.click('button[title="Add male"]');
    t.ok(await t.visible('[data-testid="panel-person"]'), "adding a person on the chart shows the Person tab");
    await t.click(await t.exportMenu("Show the pedigree as PED text"));
    t.equal((await value()).trim().split("\n").length, 5, "Export > PED as text opens the Text tab, the new person a row");

    await t.page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: t.base });
    await t.click('[data-testid="ped-text-copy"]');
    t.equal(await t.text('[data-testid="ped-text-copy"]'), "Copied", "Copy says it copied");
    t.equal(await t.eval(() => navigator.clipboard.readText()), await value(), "and the clipboard holds the text");
  },
};
