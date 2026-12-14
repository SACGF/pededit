import { create } from "zustand";
import { authApi, pedigreeApi, PedigreeMeta, PedigreeOwner, PedigreePayload, UserInfo, setSignedOutHandler } from "../api/client";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { usePedigreeStore } from "./usePedigreeStore";
import { recordRecentPedigree, renameRecentPedigree, forgetRecentPedigree } from "../utils/recentPedigrees";
import type { ExamplePedigree } from "../data/examples";
import { DEFAULT_PEDIGREE_NAME } from "../pedigree/labels";
import { readStoredPedigree as normalise } from "../io/json/stored";
import { layoutToSave, restoreSavedLayout } from "../pedigree/savedLayout";
import { askToPersist, deviceStore } from "./devicePedigrees";
import { withCurrentNotation } from "../pedigree/notation";

interface AppState {
  // ── Auth ───────────────────────────────────────────────────────────────────
  user: UserInfo | null;
  isAuthenticated: boolean;

  // ── Pedigree list (only populated for authenticated users) ─────────────────
  pedigrees: PedigreeMeta[];

  // ── Active pedigree ────────────────────────────────────────────────────────
  activePedigreeId: string | null;
  /** Server title of the active pedigree. Set on open for anonymous pedigrees too. */
  activeTitle: string | null;
  /**
   * The account the active pedigree is saved to, as the server answered
   * when it was opened or created. Anyone with the link can open and edit
   * it either way (#285); only its owner deletes it or publishes its image.
   */
  activeOwner: PedigreeOwner;
  /**
   * A built-in example drawn from the bundle with no saved copy yet
   * (`/example/<slug>`, #151). The first edit saves it as the visitor's own
   * pedigree, which sets `activePedigreeId` and clears this.
   */
  example: { slug: string; label: string } | null;
  /**
   * The open pedigree is kept on this device only (#256, `/local/<id>`):
   * saved to the browser, never to the server. `activePedigreeId` is null.
   * `tabOnly`: kept in this tab only, gone when it closes.
   */
  device: { id: string; tabOnly: boolean } | null;

  // ── Actions ────────────────────────────────────────────────────────────────
  googleLogin: (credential: string) => Promise<void>;
  githubLogin: (code: string) => Promise<void>;
  logout: () => Promise<void>;
  /**
   * Delete the account on the server: the server deletes its pedigrees
   * and My library with it. Then forget those pedigrees in Recent on this
   * device, since their links no longer work, and sign out.
   */
  deleteAccount: () => Promise<void>;
  fetchMe: () => Promise<void>;
  loadPedigrees: () => Promise<void>;
  openPedigree: (id: string) => Promise<void>;
  /** Draw an example in the editor without saving anything. */
  openExample: (example: ExamplePedigree) => void;
  /**
   * Leave the editor: save unsaved edits, then empty the editing store, so
   * the next pedigree opened starts from a blank canvas instead of flashing
   * the last one.
   */
  closePedigree: () => void;
  /** Open a pedigree kept on this device; rejects with `DeviceNotFound` when this browser has none with that id. */
  openDevicePedigree: (id: string) => Promise<void>;
  /** Keep a new pedigree on this device only, blank or with `data`; the id for `/local/<id>`. */
  createDevicePedigree: (title: string, data?: Pedigree, options?: { tabOnly?: boolean }) => Promise<string>;
  deleteDevicePedigree: (id: string) => Promise<void>;
  /** The open on-device pedigree saved online and removed from this device; the new `/p/<id>`. */
  moveActiveOnline: () => Promise<string>;
  /**
   * The open online pedigree kept on this device instead, then deleted from
   * the server; the new `/local/<id>`. If the delete fails the device copy
   * stays open and the error is thrown, so the caller can say both exist.
   */
  moveActiveToDevice: (options?: { tabOnly?: boolean }) => Promise<string>;
  createPedigree: (title: string) => Promise<string>;
  createPedigreeFromData: (title: string, data: Pedigree) => Promise<string>;
  deletePedigree: (id: string) => Promise<void>;
  /** Save the active pedigree, which has no owner, to the signed-in account: "Add to your pedigrees". */
  addActiveToAccount: () => Promise<void>;
  /**
   * Save a copy of the open server pedigree at a new link, as it is now,
   * and make the copy the open one; its id for `/p/<id>`. Signed in, the
   * copy is the user's; signed out, it has no owner. Unsaved edits are
   * saved to the original first, so both hold them.
   */
  copyActivePedigree: () => Promise<string>;
  /** Save the edits; for an open example, create the visitor's copy first. */
  saveActivePedigree: () => Promise<void>;
  /**
   * Save unsaved edits now, as the page is hidden or unloading. Sent
   * with fetch keepalive when the body fits, so it finishes after the tab
   * closes. Returns "keepalive" when that was sent (or one is in flight for
   * these edits), "request" for an ordinary save that a close may cut off,
   * "none" when nothing needed saving.
   */
  flushActivePedigree: () => "keepalive" | "request" | "stored" | "none";
  /** The last save attempt failed (offline, server error). Cleared by a save that works. */
  lastSaveFailed: boolean;
  renamePedigree: (id: string, title: string) => Promise<void>;
  /**
   * Rename the pedigree open in the editor (#247), signed in or not. On an
   * example with no saved copy yet this is its first edit: the copy is
   * saved under the new name. A blank name changes nothing.
   */
  renameActivePedigree: (title: string) => Promise<void>;
}

/**
 * Bumped by every open and close: an open whose fetch returns after a later
 * open or a close (the user went back to the landing page) is dropped, so it
 * cannot put an old pedigree back in the editor.
 */
let openSeq = 0;

/**
 * Browsers cap keepalive request bodies at 64 KiB in total; stay under it.
 * Larger pedigrees (House Targaryen with notes and tags) use an ordinary
 * request, so the beforeunload prompt asks the user to stay while it runs.
 */
const KEEPALIVE_MAX_BYTES = 60 * 1024;

/** The pedigree object a keepalive save is in flight for, so hide and pagehide send it once. */
let keepaliveFor: Pedigree | null = null;

/** A save's body with the layout to keep with `pedigree`, when there is one to send. */
function withLayout<T extends object>(body: T, pedigree: Pedigree): T & { layout?: unknown } {
  const layout = layoutToSave(pedigree);
  return layout === undefined ? body : { ...body, layout };
}

/** How long (ms) to wait for the canvas to lay out a pedigree just opened, and how many times. */
const OPENED_LAYOUT_WAIT_MS = 500;
const OPENED_LAYOUT_TRIES = 10;

/**
 * Save the layout the canvas computes for a pedigree opened with none that
 * fits (one made through the API, saved before layouts were kept, or laid
 * out by another engine version), so the next open does not lay it out.
 * The save is of the layout alone, which the server does not count as an
 * edit. Not once the pedigree is edited: that edit's save carries the
 * layout. Nothing is sent for a small pedigree, or while a view filter
 * draws another one (`layoutToSave`).
 */
function saveLayoutOfOpened(id: string, seq: number, opened: Pedigree) {
  let tries = 0;
  const attempt = () => {
    const { pedigree, isDirty } = usePedigreeStore.getState();
    if (seq !== openSeq || pedigree !== opened || isDirty) return;
    const layout = layoutToSave(pedigree);
    if (layout === undefined && ++tries < OPENED_LAYOUT_TRIES) setTimeout(attempt, OPENED_LAYOUT_WAIT_MS);
    // Only time is lost if it fails: the pedigree is laid out on opening, as now.
    if (layout) pedigreeApi.update(id, { layout }).catch(() => {});
  };
  setTimeout(attempt, OPENED_LAYOUT_WAIT_MS);
}

/** The create of an open example's copy in flight, so every save while it runs waits for the one request. */
let copyRequest: Promise<void> | null = null;

/**
 * The pedigree the editor held when it was closed while a copy was being
 * created, so edits made during that request are not lost.
 */
let closedDuringCopy: Pedigree | null = null;

async function createExampleCopy() {
  const { example, isAuthenticated } = useAppStore.getState();
  if (!example) return;
  const pedigree = usePedigreeStore.getState().getPedigree();
  const seq = openSeq;
  let created: PedigreePayload;
  try {
    ({ data: created } = await pedigreeApi.createWithData(example.label, pedigree));
  } catch (err) {
    useAppStore.setState({ lastSaveFailed: true });
    throw err;
  }
  recordRecentPedigree(created.id, created.title);
  if (isAuthenticated) useAppStore.setState(s => ({ pedigrees: [created, ...s.pedigrees] }));
  if (seq !== openSeq) {
    // The editor was closed while the copy was being made: save what it held then.
    const last = closedDuringCopy;
    closedDuringCopy = null;
    if (last && last !== pedigree) await pedigreeApi.update(created.id, { data: last });
    return;
  }
  useAppStore.setState({ activePedigreeId: created.id, activeTitle: created.title, activeOwner: created.owner, example: null });
  markSaved(pedigree);
}

/** No pedigree with this id is kept on this device. */
export class DeviceNotFound extends Error {
  constructor() { super("This pedigree is not in this browser"); }
}

/** After a save of `saved`: clean only when nothing was edited while it ran. */
function markSaved(saved: Pedigree) {
  if (usePedigreeStore.getState().pedigree === saved) usePedigreeStore.setState({ isDirty: false });
  useAppStore.setState({ lastSaveFailed: false });
}

export const useAppStore = create<AppState>()((set, get) => ({
  user: null,
  isAuthenticated: !!localStorage.getItem("access_token"),
  pedigrees: [],
  activePedigreeId: null,
  activeTitle: null,
  activeOwner: null,
  example: null,
  device: null,
  lastSaveFailed: false,

  googleLogin: async (credential) => {
    const { data } = await authApi.googleLogin(credential);
    localStorage.setItem("access_token", data.access);
    localStorage.setItem("refresh_token", data.refresh);
    set({ isAuthenticated: true });
    await get().fetchMe();
  },

  githubLogin: async (code) => {
    const { data } = await authApi.githubLogin(code);
    localStorage.setItem("access_token", data.access);
    localStorage.setItem("refresh_token", data.refresh);
    set({ isAuthenticated: true });
    await get().fetchMe();
  },

  logout: async () => {
    const { activePedigreeId, example, device } = get();
    if ((activePedigreeId || example || device) && usePedigreeStore.getState().isDirty) {
      await get().saveActivePedigree();
    }
    // The account's pedigrees leave "Recent on this device": their titles
    // and links would stay for the next person here.
    let owned: { id: string }[] = get().pedigrees;
    try { owned = (await pedigreeApi.list()).data; } catch { /* offline: what the list last held */ }
    for (const p of owned) forgetRecentPedigree(p.id);
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    usePedigreeStore.getState().reset();
    set({ user: null, isAuthenticated: false, pedigrees: [], activePedigreeId: null, activeTitle: null, activeOwner: null, example: null, device: null });
  },

  deleteAccount: async () => {
    // Listed first: afterwards there is no account to ask.
    const { data: owned } = await pedigreeApi.list();
    await authApi.deleteAccount();
    for (const p of owned) forgetRecentPedigree(p.id);
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    usePedigreeStore.getState().reset();
    set({ user: null, isAuthenticated: false, pedigrees: [], activePedigreeId: null, activeTitle: null, activeOwner: null, example: null, device: null });
  },

  fetchMe: async () => {
    const { data } = await authApi.me();
    set({ user: data });
  },

  loadPedigrees: async () => {
    if (!get().isAuthenticated) return;
    try {
      const { data } = await pedigreeApi.list();
      set({ pedigrees: data });
    } catch (err) {
      // The token was rejected and the page is now signed out (#191): nothing to list.
      if (!get().isAuthenticated) return;
      throw err;
    }
  },

  openPedigree: async (id) => {
    const { activePedigreeId, example, device } = get();
    if ((example || device || (activePedigreeId && activePedigreeId !== id)) && usePedigreeStore.getState().isDirty) {
      await get().saveActivePedigree();
    }
    const seq = ++openSeq;
    const { data } = await pedigreeApi.get(id);
    if (seq !== openSeq) return;
    const opened = normalise(data.data as Pedigree);
    // A large pedigree's layout comes with it, so it is not laid out again.
    const restored = restoreSavedLayout(opened, data.layout);
    usePedigreeStore.getState().initialize(opened);
    if (!restored) saveLayoutOfOpened(id, seq, opened);
    set({ activePedigreeId: id, activeTitle: data.title ?? null, activeOwner: data.owner ?? null, example: null, device: null, lastSaveFailed: false });
    recordRecentPedigree(id, data.title ?? DEFAULT_PEDIGREE_NAME);
  },

  openDevicePedigree: async (id) => {
    const { activePedigreeId, example, device } = get();
    if ((example || activePedigreeId || (device && device.id !== id)) && usePedigreeStore.getState().isDirty) {
      await get().saveActivePedigree();
    }
    const seq = ++openSeq;
    const record = await deviceStore().get(id);
    if (seq !== openSeq) return;
    if (!record) throw new DeviceNotFound();
    const opened = normalise(structuredClone(record.data));
    restoreSavedLayout(opened, record.layout);
    usePedigreeStore.getState().initialize(opened);
    set({ activePedigreeId: null, activeTitle: record.title, example: null, device: { id, tabOnly: !!record.tabOnly }, lastSaveFailed: false });
  },

  createDevicePedigree: async (title, data, options = {}) => {
    const pedigree = data ?? withCurrentNotation<Pedigree>({ individuals: [], partnerships: [], parentOf: {}, siblingOrder: { mode: "insertion", affectedFirst: false } });
    if (!options.tabOnly) askToPersist();
    return (await deviceStore().create(title, pedigree, { tabOnly: options.tabOnly })).id;
  },

  deleteDevicePedigree: async (id) => {
    await deviceStore().delete(id);
    if (get().device?.id === id) set({ device: null, activeTitle: null });
  },

  moveActiveOnline: async () => {
    const { device, activeTitle } = get();
    if (!device) throw new Error("No pedigree on this device is open");
    const pedigree = usePedigreeStore.getState().getPedigree();
    const { data: created } = await pedigreeApi.createWithData(activeTitle ?? DEFAULT_PEDIGREE_NAME, pedigree);
    // A large pedigree's layout, so the server copy opens without laying it out; only time is lost if it fails.
    const layout = layoutToSave(pedigree);
    if (layout) await pedigreeApi.update(created.id, { layout }).catch(() => {});
    await deviceStore().delete(device.id);
    recordRecentPedigree(created.id, created.title);
    if (get().isAuthenticated) set(s => ({ pedigrees: [created, ...s.pedigrees] }));
    set({ device: null, activePedigreeId: created.id, activeTitle: created.title, activeOwner: created.owner });
    markSaved(pedigree);
    return created.id;
  },

  moveActiveToDevice: async (options = {}) => {
    const { activePedigreeId, activeTitle } = get();
    if (!activePedigreeId) throw new Error("No online pedigree is open");
    const pedigree = usePedigreeStore.getState().getPedigree();
    if (!options.tabOnly) askToPersist();
    const made = await deviceStore().create(activeTitle ?? DEFAULT_PEDIGREE_NAME, pedigree, { tabOnly: options.tabOnly, layout: layoutToSave(pedigree) });
    set({ activePedigreeId: null, device: { id: made.id, tabOnly: !!options.tabOnly } });
    markSaved(pedigree);
    await pedigreeApi.delete(activePedigreeId);
    forgetRecentPedigree(activePedigreeId);
    set(s => ({ pedigrees: s.pedigrees.filter(p => p.id !== activePedigreeId) }));
    return made.id;
  },

  openExample: (ex) => {
    openSeq++;
    usePedigreeStore.getState().initialize(normalise(structuredClone(ex.data)));
    set({ activePedigreeId: null, activeTitle: ex.label, example: { slug: ex.slug, label: ex.label }, device: null, lastSaveFailed: false });
  },

  closePedigree: () => {
    if (copyRequest) closedDuringCopy = usePedigreeStore.getState().pedigree;
    // Reads the pedigree before the reset below; the request carries on.
    // Before the bump, so an example copy this starts knows it was closed.
    get().flushActivePedigree();
    openSeq++;
    usePedigreeStore.getState().reset();
    set({ activePedigreeId: null, activeTitle: null, example: null, device: null });
  },

  createPedigree: async (title) => {
    const { data } = await pedigreeApi.create(title);
    if (get().isAuthenticated) {
      set((state) => ({ pedigrees: [data, ...state.pedigrees] }));
    }
    return data.id;
  },

  createPedigreeFromData: async (title, data) => {
    const { data: created } = await pedigreeApi.createWithData(title, data);
    if (get().isAuthenticated) {
      set((state) => ({ pedigrees: [created, ...state.pedigrees] }));
    }
    return created.id;
  },

  addActiveToAccount: async () => {
    const { activePedigreeId } = get();
    if (!activePedigreeId) return;
    const { data } = await pedigreeApi.own(activePedigreeId);
    set(s => ({
      activeOwner: s.activePedigreeId === data.id ? "you" : s.activeOwner,
      pedigrees: s.pedigrees.some(p => p.id === data.id) ? s.pedigrees : [data, ...s.pedigrees],
    }));
  },

  copyActivePedigree: async () => {
    const { activePedigreeId, activeTitle } = get();
    if (!activePedigreeId) throw new Error("No online pedigree is open");
    if (usePedigreeStore.getState().isDirty) await get().saveActivePedigree();
    const pedigree = usePedigreeStore.getState().getPedigree();
    // The same name: with no chart title set the name is drawn as the title, so a new one would change the figure.
    const { data: created } = await pedigreeApi.createWithData(activeTitle ?? DEFAULT_PEDIGREE_NAME, pedigree);
    // A large pedigree's layout, so the copy opens without laying it out; only time is lost if it fails.
    const layout = layoutToSave(pedigree);
    if (layout) await pedigreeApi.update(created.id, { layout }).catch(() => {});
    recordRecentPedigree(created.id, created.title);
    if (get().isAuthenticated) set(s => ({ pedigrees: [created, ...s.pedigrees] }));
    set({ activePedigreeId: created.id, activeTitle: created.title, activeOwner: created.owner });
    markSaved(pedigree);
    return created.id;
  },

  deletePedigree: async (id) => {
    await pedigreeApi.delete(id);
    forgetRecentPedigree(id);
    set((state) => ({
      pedigrees: state.pedigrees.filter((p) => p.id !== id),
      activePedigreeId: state.activePedigreeId === id ? null : state.activePedigreeId,
      activeTitle: state.activePedigreeId === id ? null : state.activeTitle,
    }));
  },

  saveActivePedigree: async () => {
    const { activePedigreeId, example, device, activeTitle } = get();
    if (device) {
      const pedigree = usePedigreeStore.getState().getPedigree();
      try {
        await deviceStore().save(device.id, { data: pedigree, title: activeTitle ?? DEFAULT_PEDIGREE_NAME, layout: layoutToSave(pedigree) });
      } catch (err) {
        set({ lastSaveFailed: true });
        throw err;
      }
      markSaved(pedigree);
      return;
    }
    if (!activePedigreeId && example) {
      copyRequest ??= createExampleCopy().finally(() => { copyRequest = null; });
      await copyRequest;
      return;
    }
    if (!activePedigreeId) return;
    const pedigree = usePedigreeStore.getState().getPedigree();
    try {
      await pedigreeApi.update(activePedigreeId, withLayout({ data: pedigree }, pedigree));
    } catch (err) {
      set({ lastSaveFailed: true });
      throw err;
    }
    markSaved(pedigree);
  },

  flushActivePedigree: () => {
    const { activePedigreeId, example, device, activeTitle } = get();
    const { isDirty, pedigree } = usePedigreeStore.getState();
    if (!isDirty) return "none";
    if (device) {
      // Synchronous, so it is stored before the tab goes (`DeviceStore.flush`).
      const stored = deviceStore().flush(device.id, { data: pedigree, title: activeTitle ?? DEFAULT_PEDIGREE_NAME, layout: layoutToSave(pedigree) });
      if (stored) markSaved(pedigree);
      else set({ lastSaveFailed: true });
      return stored ? "stored" : "none";
    }
    if (!activePedigreeId) {
      if (!example) return "none";
      // The copy's id is only known from the answer, so this cannot be a
      // keepalive sent and forgotten.
      void get().saveActivePedigree().catch(() => {});
      return "request";
    }
    if (keepaliveFor === pedigree) return "keepalive";
    const body = JSON.stringify(withLayout({ data: pedigree }, pedigree));
    if (new TextEncoder().encode(body).length > KEEPALIVE_MAX_BYTES) {
      void get().saveActivePedigree().catch(() => {});
      return "request";
    }
    const token = localStorage.getItem("access_token");
    keepaliveFor = pedigree;
    fetch(`/api/pedigrees/${activePedigreeId}/`, {
      method: "PATCH",
      keepalive: true,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body,
    })
      .then(async res => {
        if (res.ok) markSaved(pedigree);
        // An expired token cannot be refreshed here; if the page is still
        // open (only hidden), the ordinary save refreshes it.
        else if (res.status === 401) await get().saveActivePedigree();
        else set({ lastSaveFailed: true });
      })
      .catch(() => set({ lastSaveFailed: true }))
      .finally(() => { if (keepaliveFor === pedigree) keepaliveFor = null; });
    return "keepalive";
  },

  renameActivePedigree: async (title) => {
    const name = title.trim();
    const { activePedigreeId, example, activeTitle, device } = get();
    if (!name || name === activeTitle) return;
    if (device) {
      await deviceStore().save(device.id, { title: name });
      set({ activeTitle: name });
      return;
    }
    if (activePedigreeId) return get().renamePedigree(activePedigreeId, name);
    if (!example) return;
    set({ example: { ...example, label: name }, activeTitle: name });
    await get().saveActivePedigree();
  },

  renamePedigree: async (id, title) => {
    const { data } = await pedigreeApi.update(id, { title });
    renameRecentPedigree(id, data.title);
    set(state => ({
      activeTitle: state.activePedigreeId === id ? data.title : state.activeTitle,
      pedigrees: state.pedigrees.map(p =>
        p.id === id
          ? { id: data.id, title: data.title, created: data.created, updated: data.updated }
          : p
      ),
    }));
  },
}));

// Tokens the server rejected and could not refresh were dropped (#191): show
// the page signed out. The pedigree open stays open; it was opened anonymously.
setSignedOutHandler(() => useAppStore.setState({ user: null, isAuthenticated: false, pedigrees: [] }));
