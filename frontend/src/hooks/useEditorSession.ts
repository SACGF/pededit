import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DeviceNotFound, useAppStore } from "../store/useAppStore";
import { usePedigreeStore, usePedigreeFields } from "../store/usePedigreeStore";
import { forgetRecentPedigree } from "../utils/recentPedigrees";
import { requestErrorMessage } from "../api/errors";
import type { ExamplePedigree } from "../data/examples";

/** Auto-save waits this long after the last edit. */
const AUTOSAVE_DELAY_MS = 2000;
/** A failed create of an example's copy is tried again after this long. */
const COPY_RETRY_DELAY_MS = 10_000;

/**
 * What `CanvasPage` does to open, save and close the pedigree its URL
 * names: the example of `/example/<slug>`, the saved pedigree of
 * `/p/<id>` or the one kept on this device at `/local/<id>`, auto-save, saving at once when the tab is hidden or closed,
 * emptying the editor on leaving, the pedigree list when signed in, and the
 * page title. True when the server has no pedigree with that id (or could
 * not be reached), or this device none with that local id.
 */
export function useEditorSession({ id, slug, example, localId }: { id?: string; slug?: string; example?: ExamplePedigree; localId?: string }): { notFound: boolean } {
  const navigate = useNavigate();
  const {
    isAuthenticated, activePedigreeId, example: openExampleInfo, device,
    loadPedigrees, openPedigree, openExample, openDevicePedigree, saveActivePedigree, closePedigree,
  } = useAppStore();
  const { isDirty, pedigree, setNotice } = usePedigreeFields("isDirty", "pedigree", "setNotice");
  // Failed creates of an example's copy so far, which spaces out the retries.
  const [copyRetries, setCopyRetries] = useState(0);
  // The id the server had no pedigree for; a different URL is not "not found".
  const [notFoundId, setNotFoundId] = useState<string | null>(null);
  const notFound = (id !== undefined && notFoundId === id) || (localId !== undefined && notFoundId === localId);

  // Draw the example named by the URL; nothing is saved until it is edited.
  useEffect(() => {
    if (example) openExample(example);
  }, [example, openExample]);

  // The first edit saved the example's copy: the URL becomes its link.
  useEffect(() => {
    if (slug !== undefined && activePedigreeId) navigate(`/p/${activePedigreeId}`, { replace: true });
  }, [slug, activePedigreeId, navigate]);

  // Load the pedigree identified by the URL param
  useEffect(() => {
    if (!id) return;
    // Already in the editor: the example copy just created.
    if (useAppStore.getState().activePedigreeId === id) return;
    openPedigree(id).then(() => setNotFoundId(null), (err: unknown) => {
      setNotFoundId(id);
      // Gone from the server: drop it from "Recent on this device". A network
      // error keeps the entry, since the pedigree may still exist.
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 404) forgetRecentPedigree(id);
    });
  }, [id, openPedigree]);

  // A pedigree kept on this device. Already in the editor: just moved here
  // from the server ("Remove from the server").
  useEffect(() => {
    if (!localId) return;
    if (useAppStore.getState().device?.id === localId) return;
    openDevicePedigree(localId).then(() => setNotFoundId(null), (err: unknown) => {
      if (err instanceof DeviceNotFound) setNotFoundId(localId);
      else setNotice({ kind: "error", text: "This browser would not open its storage, so the pedigree kept here cannot be shown. A private window cannot open pedigrees kept in an ordinary one." });
    });
  }, [localId, openDevicePedigree, setNotice]);

  // Leaving the editor (back to the landing page) empties it, so the next
  // pedigree opened does not flash the last one first.
  useEffect(() => () => closePedigree(), [closePedigree]);

  // Save at once when the tab is hidden or closed, rather than losing the
  // last 2 s of edits. The browser's own "Leave site?" prompt shows
  // only when the edits may not reach the server: the last save failed, or
  // the pedigree is too big for a keepalive request and the save is still
  // running when the page unloads.
  useEffect(() => {
    const { flushActivePedigree } = useAppStore.getState();
    const onHidden = () => { if (document.visibilityState === "hidden") flushActivePedigree(); };
    const onPageHide = () => { flushActivePedigree(); };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!usePedigreeStore.getState().isDirty) return;
      const sent = useAppStore.getState().flushActivePedigree();
      if ((sent === "keepalive" || sent === "stored") && !useAppStore.getState().lastSaveFailed) return;
      e.preventDefault();
      e.returnValue = "";
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  // Auto-save: debounced after the last mutation so changes survive a reload.
  // An example's first edit saves the copy at once, so the link is the
  // visitor's own from then on; a failed create keeps the edits and retries.
  useEffect(() => {
    if (!isDirty) return;
    if (device) {
      const timer = setTimeout(() => {
        saveActivePedigree().catch(() => {
          setNotice({ kind: "error", text: "Not saved: this browser refused to store the pedigree, perhaps because its storage is full. Export it as a JSON file to keep your changes." });
        });
      }, AUTOSAVE_DELAY_MS);
      return () => clearTimeout(timer);
    }
    if (!activePedigreeId) {
      if (!openExampleInfo) return;
      const timer = setTimeout(() => {
        saveActivePedigree().then(
          () => setCopyRetries(0),
          err => {
            setNotice({ kind: "error", text: `${requestErrorMessage(err, "Could not save your copy of the example. Check your connection.")} Your changes are kept here and saving will be tried again.` });
            setCopyRetries(n => n + 1);
          },
        );
      }, copyRetries ? COPY_RETRY_DELAY_MS : 0);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => { saveActivePedigree().catch(() => {}); }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [pedigree, isDirty, activePedigreeId, openExampleInfo, device, copyRetries, saveActivePedigree, setNotice]);

  // The account's pedigrees, for signing out while offline: logout takes them off "Recent on this device".
  useEffect(() => {
    if (isAuthenticated) loadPedigrees();
  }, [isAuthenticated, loadPedigrees]);

  // Page title
  const activeTitle = useAppStore(s => s.activeTitle) ?? undefined;
  useEffect(() => {
    document.title = activeTitle ? `PedEdit: ${activeTitle}` : "PedEdit: Pedigree Editor";
  }, [activeTitle]);

  return { notFound };
}
