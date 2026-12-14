import type { Pedigree } from "@pedigree-editor/layout-engine";

/**
 * Pedigrees kept on this device only (#256): stored in the browser and never
 * sent to the server. Opened at `/local/<id>`.
 *
 * - Kept: IndexedDB (database `pededit`, store `pedigrees`), which holds far
 *   more than localStorage's few MB. Its writes are asynchronous, and one
 *   still running when the tab closes can be lost, so `flush` (on hide and
 *   unload) also writes the pedigree synchronously to a localStorage journal
 *   (`pededitDeviceJournal:<id>`), cleared once IndexedDB has the same save.
 *   Reading prefers a journal entry, which is never older than the store.
 * - This tab only ("Don't keep after this tab closes"): sessionStorage
 *   (`pededitTabPedigree:<id>`), which the browser empties when the tab
 *   closes and which survives a reload of that tab. Never in IndexedDB.
 *
 * Framework-free and backend-injectable so it can be unit tested without a
 * browser (`__tests__/devicePedigrees.test.ts`); the IndexedDB backend runs
 * in the browser flows.
 */

export interface DevicePedigree {
  id: string;
  title: string;
  data: Pedigree;
  /** The saved layout of a large pedigree (`layoutToSave`), as the server keeps it. */
  layout?: unknown;
  created: string;
  updated: string;
  /** Kept in this tab only: gone when it closes. */
  tabOnly?: boolean;
}

export type DevicePedigreeMeta = Pick<DevicePedigree, "id" | "title" | "created" | "updated" | "tabOnly">;

/** Where kept pedigrees are stored: IndexedDB in the browser, a map in tests. */
export interface DeviceBackend {
  get(id: string): Promise<DevicePedigree | undefined>;
  put(record: DevicePedigree): Promise<void>;
  delete(id: string): Promise<void>;
  all(): Promise<DevicePedigree[]>;
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

const JOURNAL_PREFIX = "pededitDeviceJournal:";
const TAB_PREFIX = "pededitTabPedigree:";

const DB_NAME = "pededit";
const STORE = "pedigrees";

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: "id" }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch(err => { dbPromise = null; throw err; });
  return dbPromise;
}

/** Resolves when the transaction has committed, so a put is on disk before the journal is cleared. */
async function inStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  const tx = db.transaction(STORE, mode);
  const result = request(run(tx.objectStore(STORE)));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("The browser's storage refused the save"));
  });
  return result;
}

export const indexedDbBackend: DeviceBackend = {
  get: id => inStore("readonly", s => s.get(id) as IDBRequest<DevicePedigree | undefined>),
  put: async record => { await inStore("readwrite", s => s.put(record)); },
  delete: async id => { await inStore("readwrite", s => s.delete(id)); },
  all: () => inStore("readonly", s => s.getAll() as IDBRequest<DevicePedigree[]>),
};

function storageOr(get: () => StorageLike): StorageLike | null {
  try { return get(); } catch { return null; }
}

function readJson(storage: StorageLike | null, key: string): DevicePedigree | undefined {
  if (!storage) return undefined;
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as DevicePedigree) : undefined;
  } catch {
    return undefined;
  }
}

function keysWith(storage: StorageLike | null, prefix: string): string[] {
  if (!storage) return [];
  const out: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k?.startsWith(prefix)) out.push(k);
  }
  return out;
}

export interface DeviceStore {
  create(title: string, data: Pedigree, options?: { tabOnly?: boolean; layout?: unknown }): Promise<DevicePedigree>;
  get(id: string): Promise<DevicePedigree | undefined>;
  /** Save a change; resolves once it is stored. */
  save(id: string, change: Partial<Pick<DevicePedigree, "data" | "title" | "layout">>): Promise<void>;
  /**
   * Store the pedigree now, synchronously, for a tab being hidden or closed.
   * False when the browser refused (storage full or blocked).
   */
  flush(id: string, change: Pick<DevicePedigree, "data"> & Partial<Pick<DevicePedigree, "title" | "layout">>): boolean;
  delete(id: string): Promise<void>;
  /** Every pedigree on this device, this tab's included, most recently changed first. */
  list(): Promise<DevicePedigreeMeta[]>;
}

export function makeDeviceStore(
  backend: DeviceBackend,
  local: StorageLike | null,
  session: StorageLike | null,
  now: () => string = () => new Date().toISOString(),
  newId: () => string = () => crypto.randomUUID(),
): DeviceStore {
  const tabKey = (id: string) => TAB_PREFIX + id;
  const journalKey = (id: string) => JOURNAL_PREFIX + id;

  /** The tab's own copy, else the journal's, else the store's. */
  async function read(id: string): Promise<DevicePedigree | undefined> {
    const tab = readJson(session, tabKey(id));
    if (tab) return tab;
    const journal = readJson(local, journalKey(id));
    const stored = await backend.get(id);
    if (journal) {
      const merged: DevicePedigree = { ...stored, ...journal, created: journal.created || stored?.created || journal.updated };
      // Put it where it belongs; the journal stays until that is done.
      try {
        await backend.put(merged);
        local?.removeItem(journalKey(id));
      } catch { /* kept in the journal, read again next time */ }
      return merged;
    }
    return stored;
  }

  async function write(record: DevicePedigree): Promise<void> {
    if (record.tabOnly) {
      if (!session) throw new Error("This browser does not allow storage for this tab");
      session.setItem(tabKey(record.id), JSON.stringify(record));
      return;
    }
    await backend.put(record);
    // The store has this save or a later one: an older journal entry would hide it.
    const journal = readJson(local, journalKey(record.id));
    if (journal && journal.updated <= record.updated) local?.removeItem(journalKey(record.id));
  }

  return {
    async create(title, data, options = {}) {
      const at = now();
      const record: DevicePedigree = { id: newId(), title, data, created: at, updated: at };
      if (options.layout !== undefined) record.layout = options.layout;
      if (options.tabOnly) record.tabOnly = true;
      await write(record);
      return record;
    },
    get: read,
    async save(id, change) {
      const current = await read(id);
      if (!current) throw new Error("This pedigree is no longer in this browser");
      const next: DevicePedigree = { ...current, ...change, updated: now() };
      if ("layout" in change && change.layout === undefined) delete next.layout;
      await write(next);
    },
    flush(id, change) {
      const tab = readJson(session, tabKey(id));
      const base = tab ?? readJson(local, journalKey(id));
      // A kept pedigree's journal entry needs its created date and title,
      // which the store has and a synchronous call cannot read: the caller
      // passes the title, and `created` is filled in when it is next read.
      const record: DevicePedigree = {
        id,
        title: change.title ?? base?.title ?? "",
        created: base?.created ?? "",
        ...base,
        ...change,
        updated: now(),
      };
      if ("layout" in change && change.layout === undefined) delete record.layout;
      try {
        if (tab) session!.setItem(tabKey(id), JSON.stringify({ ...record, tabOnly: true }));
        else local?.setItem(journalKey(id), JSON.stringify(record));
        return !!(tab ? session : local);
      } catch {
        return false;
      }
    },
    async delete(id) {
      session?.removeItem(tabKey(id));
      local?.removeItem(journalKey(id));
      await backend.delete(id);
    },
    async list() {
      const byId = new Map<string, DevicePedigree>();
      for (const r of await backend.all()) byId.set(r.id, r);
      for (const k of keysWith(local, JOURNAL_PREFIX)) {
        const r = readJson(local, k);
        if (r) byId.set(r.id, { ...byId.get(r.id), ...r, created: r.created || byId.get(r.id)?.created || r.updated });
      }
      for (const k of keysWith(session, TAB_PREFIX)) {
        const r = readJson(session, k);
        if (r) byId.set(r.id, r);
      }
      return [...byId.values()]
        .map(({ id, title, created, updated, tabOnly }) => ({ id, title, created, updated, ...(tabOnly ? { tabOnly } : {}) }))
        .sort((a, b) => (a.updated < b.updated ? 1 : -1));
    },
  };
}

let browserStore: DeviceStore | null = null;
/** The store of this browser. */
export function deviceStore(): DeviceStore {
  browserStore ??= makeDeviceStore(
    indexedDbBackend,
    storageOr(() => localStorage),
    storageOr(() => sessionStorage),
  );
  return browserStore;
}

/**
 * Ask the browser not to delete this site's storage when space runs low,
 * or, in Safari, after 7 days without a visit. Browsers may say no; it is
 * asked once per page load, when a pedigree is first kept on this device.
 */
let persistAsked = false;
export function askToPersist(): void {
  if (persistAsked) return;
  persistAsked = true;
  try { void navigator.storage?.persist?.().catch(() => {}); } catch { /* not offered */ }
}
