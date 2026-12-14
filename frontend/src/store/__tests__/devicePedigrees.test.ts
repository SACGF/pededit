import { describe, expect, it } from "vitest";
import { makeDeviceStore, type DeviceBackend, type DevicePedigree } from "../devicePedigrees";
import { build, couple, F, M } from "../../fixtures/features";

const family = build([M("a"), F("b")], [couple("c", "a", "b")], {});

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
}

function memoryBackend(): DeviceBackend & { map: Map<string, DevicePedigree> } {
  const map = new Map<string, DevicePedigree>();
  return {
    map,
    get: async id => (map.has(id) ? structuredClone(map.get(id)) : undefined),
    put: async r => { map.set(r.id, structuredClone(r)); },
    delete: async id => { map.delete(id); },
    all: async () => [...map.values()].map(r => structuredClone(r)),
  };
}

function setup() {
  const backend = memoryBackend();
  const local = memoryStorage(), session = memoryStorage();
  let t = 0, n = 0;
  const store = makeDeviceStore(backend, local, session, () => `2026-12-07T00:00:${String(t++).padStart(2, "0")}Z`, () => `id${++n}`);
  return { backend, local, session, store };
}

describe("pedigrees kept on this device (#256)", () => {
  it("creates, reads, saves and lists a kept pedigree", async () => {
    const { store, backend, session } = setup();
    const made = await store.create("Smith", family);
    expect(backend.map.has(made.id)).toBe(true);
    expect(session.map.size).toBe(0);
    await store.save(made.id, { title: "Smith family" });
    const back = await store.get(made.id);
    expect(back?.title).toBe("Smith family");
    expect(back?.data).toEqual(family);
    expect(back!.updated > made.updated).toBe(true);
    expect((await store.list()).map(p => p.title)).toEqual(["Smith family"]);
  });

  it("keeps a tab-only pedigree in the tab's storage, never in the store", async () => {
    const { store, backend, session } = setup();
    const made = await store.create("Tab", family, { tabOnly: true });
    expect(backend.map.size).toBe(0);
    expect(session.map.size).toBe(1);
    await store.save(made.id, { title: "Tab 2" });
    expect((await store.get(made.id))?.tabOnly).toBe(true);
    expect((await store.list())).toEqual([expect.objectContaining({ id: made.id, title: "Tab 2", tabOnly: true })]);
    expect(store.flush(made.id, { data: build([M("x")], [], {}) })).toBe(true);
    expect(backend.map.size).toBe(0);
    expect((await store.get(made.id))?.data.individuals.map(i => i.id)).toEqual(["x"]);
  });

  it("a flush survives a store write that never finished, and is moved into the store on the next read", async () => {
    const { store, backend, local } = setup();
    const made = await store.create("Smith", family);
    const edited = build([M("a"), F("b"), M("kid")], [couple("c", "a", "b")], { c: ["kid"] });
    // The tab closes: the synchronous journal write is all that happens.
    expect(store.flush(made.id, { data: edited, title: "Smith" })).toBe(true);
    expect(backend.map.get(made.id)?.data).toEqual(family);
    const back = await store.get(made.id);
    expect(back?.data).toEqual(edited);
    expect(back?.created).toBe(made.created);
    expect(backend.map.get(made.id)?.data).toEqual(edited);
    expect(local.map.size).toBe(0);
  });

  it("a later save clears an older journal entry, so it cannot hide the save", async () => {
    const { store, local } = setup();
    const made = await store.create("Smith", family);
    store.flush(made.id, { data: family, title: "old" });
    await store.save(made.id, { title: "new" });
    expect(local.map.size).toBe(0);
    expect((await store.get(made.id))?.title).toBe("new");
  });

  it("a refused flush says so", async () => {
    const { store, local } = setup();
    const made = await store.create("Smith", family);
    local.setItem = () => { throw new Error("QuotaExceededError"); };
    expect(store.flush(made.id, { data: family })).toBe(false);
  });

  it("deletes from every place", async () => {
    const { store, backend, local } = setup();
    const made = await store.create("Smith", family);
    store.flush(made.id, { data: family, title: "Smith" });
    await store.delete(made.id);
    expect(backend.map.size + local.map.size).toBe(0);
    expect(await store.get(made.id)).toBeUndefined();
    await expect(store.save(made.id, { title: "x" })).rejects.toThrow(/no longer in this browser/);
  });
});
