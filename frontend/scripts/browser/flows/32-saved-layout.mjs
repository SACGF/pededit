import { readFileSync } from "node:fs";

// The layout of a large pedigree is saved with it (#257), so reopening its
// link draws it without running the layout engine. A saved layout that no
// longer fits (another structure, another engine version, tampered with) is
// ignored and the pedigree laid out as usual, and the editor saves the
// layout it computed.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const misses = t => t.eval(() => window.__pededit.layoutCacheStats.misses);

/** How long (ms) the editor is given to save the layout it computed on opening. */
const OPENED_SAVE_TIMEOUT_MS = 10_000;

/** The pedigree as stored once its layout is one `fits` accepts (by default: any layout), or null after the timeout. */
async function storedWithLayout(t, id, fits = layout => !!layout) {
  const end = Date.now() + OPENED_SAVE_TIMEOUT_MS;
  for (;;) {
    const stored = await t.stored(id);
    if (fits(stored.layout)) return stored;
    if (Date.now() > end) return null;
    await new Promise(r => setTimeout(r, 250));
  }
}

export default {
  name: "saved-layout",
  about: "a 101-person pedigree saves its layout beside the data; one made through the API gets it on first opening, without counting as an edit; reopened, it is drawn with no layout computed; a change of structure saves the new one; a layout of another structure or engine version is ignored and replaced",
  async run(t) {
    const data = JSON.parse(readFileSync(t.file("test-data/pedigrees/size/family-100.json"), "utf8")).pedigree;
    const created = await t.api("/api/pedigrees/", { method: "POST", json: { title: "saved layout", data } });
    await t.status(created, 201, "a pedigree is made through the API");
    const made = await created.json();
    t.created.push(made.id);
    const id = made.id;
    t.equal(made.layout, null, "a pedigree made through the API has no layout");
    await t.open(`/p/${id}`);
    const people = await t.people();
    t.equal((await t.drawn()).length, people, "the pedigree is drawn");
    t.equal(await misses(t), 1, "laid out on opening");

    // Opened, the editor saves the layout it computed, as no edit.
    const opened = await storedWithLayout(t, id);
    t.ok(opened && opened.layout.result.n.length > 1, "opening it saves the layout the editor computed");
    t.equal(opened.updated, made.updated, "which is not an edit: the pedigree's time of change is kept");
    await t.reload();
    await t.waitFor(t.person(opened.data.individuals[0].id));
    t.equal(await misses(t), 0, "the next opening computes no layout");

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
    // Each is replaced by the layout computed on opening.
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
      t.ok(await storedWithLayout(t, id, l => same(l, second)), `and replaced by the layout computed on opening (${what})`);
    }
    await t.reload();
    await t.waitFor(t.person(someone));
    t.equal(await misses(t), 0, "which the next opening uses");
  },
};
