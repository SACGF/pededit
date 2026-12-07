// Pedigrees kept on this device only (#256) and read-only links (#40):
// made, edited, reloaded and closed mid-edit without one request carrying
// the pedigree; a link that holds the pedigree opens read only and keeps a
// copy; moving a pedigree online and back; a pedigree kept for one tab.
export default {
  name: "on-device",
  about: "A pedigree kept on this device is saved in the browser and never sent to the server, survives a reload and a tab closed mid-edit, shares as a read-only link that keeps a copy, moves online and back, and a tab-only one is gone in another tab",
  async run(t) {
    const pedigreeRequests = [];
    const watch = page => page.on("request", r => { if (new URL(r.url()).pathname.startsWith("/api/pedigrees")) pedigreeRequests.push(`${r.method()} ${new URL(r.url()).pathname}`); });
    const localId = () => new URL(t.page.url()).pathname.match(/^\/local\/([0-9a-f-]{36})$/)?.[1] ?? null;

    await t.open("/");
    watch(t.page);
    await t.click('[data-testid="keep-on-device-box"]');
    await t.click('button:has-text("Create blank pedigree")');
    await t.waitFor('button[title="Add female"]');
    const id = localId();
    t.ok(!!id, `a new pedigree kept on this device opens at /local/<id> (${t.page.url()})`);
    t.match(await t.text('[data-testid="device-notice"]'), /kept in this browser only/, "the sidebar says where it is kept");
    await t.click('button[title="Add female"]');
    await t.fill('input[aria-label="Name"]', "Linnea");
    await t.press("Tab");
    await t.saved();
    const inDb = await t.eval(async id => (await import("/src/store/devicePedigrees.ts")).indexedDbBackend.get(id).then(r => r?.data.individuals.map(i => i.name)), id);
    t.equal(inDb, ["Linnea"], "the pedigree is in the browser's IndexedDB");

    await t.reload();
    await t.waitFor('button[title="Add female"]');
    t.equal((await t.pedigree()).individuals.map(i => i.name), ["Linnea"], "a reload opens it from the browser");

    // An edit, and the tab closed before the auto-save: the flush keeps it.
    await t.click('[data-individual-id]');
    await t.fill('input[aria-label="Name"]', "Linnea Ek");
    await t.press("Tab");
    await t.page.close({ runBeforeUnload: true });
    t.page = null;
    await t.newTab();
    watch(t.page);
    await t.open(`/local/${id}`);
    await t.waitFor('button[title="Add female"]');
    t.equal((await t.pedigree()).individuals.map(i => i.name), ["Linnea Ek"], "an edit made just before the tab closed is kept");

    await t.open("/");
    await t.waitFor('[data-testid="on-this-device-only"]');
    t.match(await t.text('[data-testid="on-this-device-only"]'), /Untitled|Linnea|pedigree/i, "the home page lists it under On this device only");
    t.equal(pedigreeRequests, [], "no request to /api/pedigrees/ was made for it");

    // A read-only link with the pedigree in it.
    await t.open(`/local/${id}`);
    await t.waitFor('[data-testid="where-kept"]');
    t.match(await t.text('[data-testid="where-kept-now"]'), /In this browser only/, "the Pedigree tab says where it is kept");
    await t.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await t.click('[data-testid="where-kept"] button:has-text("Copy read-only link")');
    await t.waitFor('[data-testid="share-link-copied"]');
    const link = await t.eval(() => navigator.clipboard.readText());
    t.match(link, /\/shared#data=[A-Za-z0-9_-]+$/, "Copy read-only link puts a /shared#data= link on the clipboard");
    await t.open(new URL(link).pathname + new URL(link).hash);
    await t.waitFor('[data-testid="shared-figure"]');
    t.match(await t.text('[data-testid="shared-notice"]'), /read only/i, "the link opens read only");
    t.equal(await t.eval(() => document.querySelector('[data-testid="shared-figure"]').naturalWidth > 0), true, "and draws the pedigree");
    t.equal(pedigreeRequests, [], "opening the link sends the server nothing");
    await t.click('button:has-text("Keep a copy on this device")');
    await t.waitFor('button[title="Add female"]');
    const copyId = localId();
    t.ok(!!copyId && copyId !== id, "Keep a copy on this device opens a new pedigree kept here");
    t.equal((await t.pedigree()).individuals.map(i => i.name), ["Linnea Ek"], "with the pedigree from the link");
    await t.open("/shared#data=H4sIAAAA");
    await t.waitFor('[data-testid="shared-error"]');
    t.match(await t.text('[data-testid="shared-error"]'), /cut short/, "a link cut short says so");

    // Online and back.
    await t.open(`/local/${copyId}`);
    await t.click('[data-testid="where-kept"] button:has-text("Save online")');
    await t.click('[data-testid="where-kept-confirm"] button:has-text("Save online")');
    await t.page.waitForURL(/\/p\/[0-9a-f-]{36}$/, { timeout: 5000 });
    const onlineId = t.currentId();
    t.equal((await t.stored(onlineId)).data?.individuals?.map(i => i.name), ["Linnea Ek"], "Save online puts it on the server at a new link");
    t.equal(await t.eval(async id => !!(await (await import("/src/store/devicePedigrees.ts")).deviceStore().get(id)), copyId), false, "and removes it from this browser");
    await t.click('[data-testid="where-kept"] button:has-text("Keep on this device only")');
    await t.click('[data-testid="where-kept-confirm"] button:has-text("Keep on this device")');
    await t.page.waitForURL(/\/local\/[0-9a-f-]{36}$/, { timeout: 5000 });
    const backId = localId();
    await t.status(await t.api(`/api/pedigrees/${onlineId}/`), 404, "Keep on this device only deletes the server copy");
    t.equal((await t.pedigree()).individuals.map(i => i.name), ["Linnea Ek"], "and keeps the pedigree open, now on this device");
    await t.reload();
    await t.waitFor('button[title="Add female"]');
    t.equal((await t.pedigree()).individuals.map(i => i.name), ["Linnea Ek"], "where a reload finds it");

    // For this tab only: another tab cannot open it.
    await t.open("/");
    await t.click('[data-testid="keep-on-device-box"]');
    await t.click('[data-testid="tab-only-box"]');
    await t.click('button:has-text("Create blank pedigree")');
    await t.waitFor('button[title="Add female"]');
    const tabId = localId();
    await t.click('button[title="Add male"]');
    await t.saved();
    t.equal(await t.eval(id => !!sessionStorage.getItem(`pededitTabPedigree:${id}`), tabId), true, "a tab-only pedigree is in the tab's own storage");
    await t.reload();
    await t.waitFor('button[title="Add female"]');
    t.equal(await t.people(), 1, "it survives a reload of its tab");
    await t.newTab();
    await t.open(`/local/${tabId}`);
    await t.waitFor('text=No pedigree with this link is kept in this browser');
    t.ok(true, "another tab cannot open it");

    // Delete from Settings.
    await t.open(`/local/${backId}`);
    await t.click('button[title="Pedigree settings"]');
    await t.click('button:has-text("Delete this pedigree")');
    await t.click('button:text-is("Delete permanently")');
    await t.page.waitForURL(u => new URL(u).pathname === "/", { timeout: 5000 });
    for (const gone of [id, backId]) {
      if (gone === id) continue;
      t.equal(await t.eval(async id => !!(await (await import("/src/store/devicePedigrees.ts")).deviceStore().get(id)), gone), false, "Delete in Settings removes it from this browser");
    }
    await t.eval(async ids => { const s = (await import("/src/store/devicePedigrees.ts")).deviceStore(); for (const i of ids) await s.delete(i); }, [id, copyId, backId]);
  },
};
