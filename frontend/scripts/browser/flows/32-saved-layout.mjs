// The layout of a large pedigree is saved with it (#257), so reopening its
// link draws it without running the layout engine. A saved layout that no
// longer fits (another structure, another engine version, tampered with) is
// ignored and the pedigree laid out as usual.
const misses = t => t.eval(() => window.__pededit.layoutCacheStats.misses);

export default {
  name: "saved-layout",
  about: "a 101-person pedigree saves its layout beside the data; reopened, it is drawn with no layout computed; a change of structure saves the new one; a layout of another structure or engine version is ignored",
  async run(t) {
    const id = await t.openFixture("test-data/pedigrees/size/family-100.json");
    const people = await t.people();
    t.equal((await t.drawn()).length, people, "the pedigree is drawn");
    t.equal((await t.stored(id)).layout, null, "a pedigree saved through the API has no layout");

    // An edit that changes no structure: the layout goes with the save.
    const someone = (await t.pedigree()).individuals[40].id;
    await t.click(t.person(someone));
    await t.press("a");
    await t.saved();
    const first = (await t.stored(id)).layout;
    t.ok(first && typeof first.version === "number" && /^[0-9a-f]{28}$/.test(first.key) && first.result.n.length > 1, "the save carries the layout: version, key and result");
    t.equal("layout" in (await t.stored(id)).data, false, "beside the pedigree, not in it");

    await t.reload();
    await t.waitFor(t.person(someone));
    t.equal((await t.drawn()).length, people, "reopened, everyone is drawn");
    t.equal(await misses(t), 0, "with no layout computed");

    // A change of structure lays out again and saves the new layout.
    await t.pill(someone, "Add son");
    await t.saved();
    const second = (await t.stored(id)).layout;
    t.ok(second.key !== first.key, "a change of structure saves a layout under a new key");
    await t.reload();
    await t.waitFor(t.person(someone));
    t.equal(await misses(t), 0, "which is used when the pedigree is reopened");
    const grown = await t.people();
    t.ok(grown > people, "the son was added");
    t.equal((await t.drawn()).length, grown, "and everyone, the son included, is drawn");

    // A layout that does not fit is ignored.
    for (const [what, layout] of [
      ["of another structure", { ...second, key: first.key }],
      ["of another engine version", { ...second, version: second.version + 1 }],
      ["with a person missing", { ...second, result: { ...second.result, nid: second.result.nid.map(r => r.map(n => (n === 1 ? 2 : n))) } }],
    ]) {
      await t.status(await t.api(`/api/pedigrees/${id}/`, { method: "PATCH", json: { layout } }), 200, `a layout ${what} can be stored`);
      await t.reload();
      await t.waitFor(t.person(someone));
      t.equal(await misses(t), 1, `a layout ${what} is ignored and the pedigree laid out`);
      t.equal((await t.drawn()).length, grown, `and drawn whole (${what})`);
    }
  },
};
