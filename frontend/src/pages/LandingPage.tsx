import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BUILD_DATE, formatDate } from "../utils/buildInfo";
import { useAppStore } from "../store/useAppStore";
import { usePedigreeStore } from "../store/usePedigreeStore";
import { Button } from "@/components/ui/button";
import { ImportPedDialog } from "../components/ImportPedDialog";
import { DeleteAccountDialog } from "../components/DeleteAccountDialog";
import { EXAMPLES, EXAMPLE_GROUPS } from "../data/examples";
import { GUIDES, guidePath } from "../guides/guides";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { listRecentPedigrees, forgetRecentPedigree, type RecentPedigree } from "../utils/recentPedigrees";
import { requestErrorMessage } from "../api/errors";
import { YOUR_DATA_PATH } from "./YourDataPage";
import type { PedigreeMeta } from "../api/client";
import { DEFAULT_PEDIGREE_NAME } from "../pedigree/labels";
import { deviceStore, type DevicePedigreeMeta } from "../store/devicePedigrees";

type KeepWhere = "server" | "browser" | "tab";

/** The home page's choice of where a new or imported pedigree is kept: a short gist beside each, and a hint for the chosen one. */
const KEEP_OPTIONS: { value: KeepWhere; label: string; gist: string; hint: string }[] = [
  {
    value: "server",
    label: "On the server",
    gist: "opens at its link on any computer",
    hint: "Its link is not listed anywhere, but anyone who has it can open it, and it is not lost if this browser's data is cleared.",
  },
  {
    value: "browser",
    label: "In this browser only",
    gist: "never sent to the server",
    hint: "It won't open on another computer or in another browser, and it can be lost: browsers delete site data (Safari after 7 days without a visit), so export it to a file now and then to keep a backup.",
  },
  {
    value: "tab",
    label: "In this tab only",
    gist: "never sent to the server, deleted when the tab closes",
    hint: "For a shared or public computer. Reopening a closed tab can bring it back, so delete it from the home page when you finish. Export it first to keep it.",
  },
];

export default function LandingPage() {
  const { isAuthenticated, user, fetchMe, createPedigree, createPedigreeFromData, createDevicePedigree, logout, pedigrees, loadPedigrees } = useAppStore();
  // Where a new or imported pedigree is kept (#256): on the server by
  // default, in this browser only, or in this tab only.
  const [keep, setKeep] = useState<KeepWhere>("server");
  const onDevice = keep !== "server";
  const deviceOptions = { tabOnly: keep === "tab" };
  const deviceFailed = "This browser refused to store the pedigree. A private window or blocked site data can do this; choose \"On the server\" to save it there.";
  const navigate = useNavigate();
  const [importOpen, setImportOpen] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [loading, setLoading] = useState<string | null>(null);
  // Signed in, the account's pedigrees are listed first and left out of
  // Recent on this device, so both lists wait for them: a failed fetch shows
  // Recent in full and no account list.
  const [ownedLoaded, setOwnedLoaded] = useState(false);
  const [ownedFailed, setOwnedFailed] = useState(false);
  useEffect(() => {
    if (!isAuthenticated) return;
    let live = true;
    loadPedigrees()
      .catch(() => { if (live) setOwnedFailed(true); })
      .finally(() => { if (live) setOwnedLoaded(true); });
    return () => { live = false; };
  }, [isAuthenticated, loadPedigrees]);
  const listsReady = !isAuthenticated || ownedLoaded;
  const owned = isAuthenticated && !ownedFailed ? pedigrees : [];
  // Why the last create or import failed: the rate limit's wait, or a plain failure.
  const [createError, setCreateError] = useState<string | null>(null);

  // Populate user state after a page reload. fetchMe will trigger the token
  // refresh interceptor if the access token is expired, so this also warms up
  // the auth state before loadPedigrees runs.
  useEffect(() => {
    if (isAuthenticated && !user) {
      fetchMe().catch(() => { /* interceptor handles auth failures */ });
    }
  }, [isAuthenticated, user, fetchMe]);

  const handleCreateBlank = async () => {
    setLoading("blank");
    setCreateError(null);
    try {
      if (onDevice) navigate(`/local/${await createDevicePedigree(DEFAULT_PEDIGREE_NAME, undefined, deviceOptions)}`);
      else navigate(`/p/${await createPedigree(DEFAULT_PEDIGREE_NAME)}`);
    } catch (err) {
      setCreateError(onDevice ? deviceFailed : requestErrorMessage(err, "Could not create the pedigree. Check your connection and try again."));
    } finally {
      setLoading(null);
    }
  };

  // "or type or paste PED text": a blank pedigree, opened on the side panel's Text tab.
  const handleStartText = async () => {
    setLoading("import");
    setCreateError(null);
    try {
      const path = onDevice
        ? `/local/${await createDevicePedigree(DEFAULT_PEDIGREE_NAME, undefined, deviceOptions)}`
        : `/p/${await createPedigree(DEFAULT_PEDIGREE_NAME)}`;
      usePedigreeStore.getState().wantTab("text");
      navigate(path);
    } catch (err) {
      setCreateError(onDevice ? deviceFailed : requestErrorMessage(err, "Could not create the pedigree. Check your connection and try again."));
    } finally {
      setLoading(null);
    }
  };

  const handleImport = async (pending: { title: string; pedigree: Pedigree }[]) => {
    if (!pending.length) return;
    setLoading("import");
    setCreateError(null);
    let lastPath: string | null = null;
    try {
      for (const { title, pedigree } of pending) {
        lastPath = onDevice
          ? `/local/${await createDevicePedigree(title, pedigree, deviceOptions)}`
          : `/p/${await createPedigreeFromData(title, pedigree)}`;
      }
    } catch (err) {
      setCreateError(onDevice ? deviceFailed : requestErrorMessage(err, "Could not save the imported pedigree. Check your connection and try again."));
      lastPath = null;
    } finally {
      setLoading(null);
    }
    if (lastPath) navigate(lastPath);
  };

  return (
    <div className="min-h-screen bg-white flex flex-col">
      {/* Header */}
      <header className="border-b px-8 py-4 flex items-center justify-between">
        <h1 className="text-lg font-medium tracking-tight">PedEdit</h1>
        <div className="flex items-center gap-1 sm:gap-3">
          {isAuthenticated ? (
            <>
              {/* Left out on a phone, where it squeezes against the name of the app. */}
              <span className="hidden sm:inline text-sm text-gray-500">
                {user?.first_name
                  ? `${user.first_name} ${user.last_name}`.trim()
                  : user?.email || user?.username}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-sm px-3"
                onClick={logout}
              >
                Sign out
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-sm px-3 text-gray-400 hover:text-red-600"
                onClick={() => setDeleteAccountOpen(true)}
              >
                Delete account
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-sm px-3"
                onClick={() => navigate("/login")}
              >
                Sign in
              </Button>
            </>
          )}
        </div>
      </header>

      {/* Main */}
      <main className="flex-1 flex flex-col items-center justify-center px-8 py-16 max-lg:py-4">
        <div className="w-full max-w-4xl">
          <p className="text-base text-gray-500 mb-3">
            Automatic layout from <a href="https://cran.r-project.org/package=kinship2" target="_blank" rel="noopener noreferrer" className="text-black underline underline-offset-2">kinship2</a>, handling consanguinity and complex families. Drag-and-drop repositioning. <a href="https://github.com/SACGF/pededit" target="_blank" rel="noopener noreferrer" className="text-black underline underline-offset-2">Open source</a>, so for patient data you can{" "}
            <a href="https://github.com/SACGF/pededit/blob/main/INSTALL.md" target="_blank" rel="noopener noreferrer" className="text-black underline underline-offset-2">host your own copy</a> so it stays on your network.
          </p>
          {!isAuthenticated && (
            <p className="text-base text-gray-500 mb-8 max-lg:mb-4">
              <span className="text-black font-medium">No account required.</span>{" "}
              Choose where to keep it, then start drawing. Bookmark a pedigree&apos;s link to come back to it, or{" "}
              <span
                className="text-black underline underline-offset-2 cursor-pointer"
                onClick={() => navigate("/login")}
              >sign in</span> to see all your pedigrees in one place.
            </p>
          )}
          {isAuthenticated && <div className="mb-8 max-lg:mb-4" />}

          {/* Where the next pedigree is kept (#256) */}
          <fieldset className="mb-4 space-y-1 text-sm" data-testid="keep-where">
            <legend className="mb-1 font-medium">Where to keep it</legend>
            {KEEP_OPTIONS.map(o => (
              <label key={o.value} className="flex items-center gap-2 cursor-pointer w-fit">
                <input type="radio" name="keep-where" value={o.value} checked={keep === o.value}
                  onChange={() => setKeep(o.value)} data-testid={`keep-${o.value}`} />
                <span>{o.label}<span className="text-gray-500">: {o.gist}</span></span>
              </label>
            ))}
            <p className="pt-1 text-xs text-gray-500" data-testid="keep-hint">
              {KEEP_OPTIONS.find(o => o.value === keep)!.hint}{" "}
              <Link to={YOUR_DATA_PATH} className="underline underline-offset-2 hover:text-gray-700">
                What is stored and who can read it
              </Link>
            </p>
          </fieldset>
          {/* Primary actions */}
          <div className="flex flex-wrap gap-2 mb-10">
            <Button
              className="h-8 text-sm px-4"
              onClick={handleCreateBlank}
              disabled={loading !== null}
            >
              {loading === "blank" ? "Creating…" : "Create blank pedigree"}
            </Button>
            <Button
              variant="outline"
              className="h-8 text-sm px-4"
              onClick={() => setImportOpen(true)}
              disabled={loading !== null}
            >
              Import from PED or JSON file…
            </Button>
          </div>
          {createError && (
            <p role="alert" data-testid="create-error" className="-mt-8 mb-10 text-sm text-red-600 max-w-xl">{createError}</p>
          )}

          {listsReady && <MyPedigrees pedigrees={owned} />}

          <OnThisDeviceOnly disabled={loading !== null} />

          {/* Recent on this device: per browser, no account needed */}
          {/* Keyed on sign-in so Delete account's forgotten pedigrees leave the list. */}
          {listsReady && (
            <RecentOnThisDevice
              key={String(isAuthenticated)}
              disabled={loading !== null}
              hiddenIds={new Set(owned.map(p => p.id))}
            />
          )}

          {/* Examples */}
          <div>
            <p className="text-sm text-gray-400 uppercase tracking-wider mb-3">
              Start from an example
            </p>
            {EXAMPLE_GROUPS.map(group => (
              <div key={group} className="mb-4">
                {group && (
                  <p className="text-xs text-gray-400 uppercase tracking-wider mb-2">{group}</p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {EXAMPLES.map(ex => (ex.group ?? "") === group && (
                    // A link, so it can be copied or opened in a new tab; the copy is saved on its first edit.
                    <Link
                      key={ex.slug}
                      to={`/example/${ex.slug}`}
                      className="block text-left border rounded p-3 hover:bg-gray-50 transition-colors"
                    >
                      <span className="block text-sm font-medium mb-0.5">{ex.label}</span>
                      <span className="block text-xs text-gray-400">{ex.description}</span>
                      {ex.citation && (
                        <span className="block text-xs text-gray-400 mt-0.5">{ex.citation}</span>
                      )}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Guides (#202) */}
          <div className="mt-6" data-testid="guides">
            <p className="text-sm text-gray-400 uppercase tracking-wider mb-3">
              Guides
            </p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
              {GUIDES.map(g => (
                <li key={g.slug}>
                  <Link to={guidePath(g.slug)} className="text-sm text-black underline underline-offset-2">{g.title}</Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t px-8 py-4 flex flex-wrap justify-center text-sm text-gray-400">
        <a
          href="https://github.com/SACGF/pededit"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-gray-600 transition-colors"
        >
          GitHub
        </a>
        <span className="mx-2 text-gray-300">·</span>
        <a
          href="https://github.com/SACGF/pededit/blob/main/LICENSE"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-gray-600 transition-colors"
          title="GNU Affero General Public License, version 3 or later"
        >
          AGPL-3.0 licence
        </a>
        <span className="mx-2 text-gray-300">·</span>
        <Link to="/guides" className="hover:text-gray-600 transition-colors">Guides</Link>
        <span className="mx-2 text-gray-300">·</span>
        <Link to={YOUR_DATA_PATH} className="hover:text-gray-600 transition-colors">Your data</Link>
        <span className="mx-2 text-gray-300">·</span>
        <Link to="/changelog" className="hover:text-gray-600 transition-colors" title="Changelog">
          {BUILD_DATE ? `Updated ${formatDate(BUILD_DATE)}` : "Changelog"}
        </Link>
      </footer>

      <DeleteAccountDialog open={deleteAccountOpen} onClose={() => setDeleteAccountOpen(false)} />

      <ImportPedDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImport={handleImport}
        onStartText={handleStartText}
      />
    </div>
  );
}

/**
 * Every pedigree kept in this browser (#256), however old: unlike Recent on
 * this device it is the only way back to one, since its link opens nowhere
 * else. A pedigree kept for one tab is listed in that tab only.
 */
function OnThisDeviceOnly({ disabled }: { disabled: boolean }) {
  const navigate = useNavigate();
  const [kept, setKept] = useState<DevicePedigreeMeta[] | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const refresh = () => { deviceStore().list().then(setKept, () => setKept([])); };
  useEffect(refresh, []);
  if (!kept?.length) return null;
  const remove = async (id: string) => {
    await deviceStore().delete(id);
    setConfirming(null);
    refresh();
  };
  return (
    <div className="mb-10" data-testid="on-this-device-only">
      <p className="text-sm text-gray-400 uppercase tracking-wider mb-1">
        In this browser only
      </p>
      <p className="text-xs text-gray-400 mb-3">
        Kept in this browser and never sent to the server. Export them to a file to keep a backup: browsers can delete site data.
      </p>
      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1">
        {kept.map(p => (
          <li key={p.id} className="flex items-stretch gap-1">
            {confirming === p.id ? (
              <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded border text-xs">
                <span className="flex-1">Delete {p.title || DEFAULT_PEDIGREE_NAME} from this device? It cannot be undone.</span>
                <button className="text-red-600 underline" onClick={() => remove(p.id)}>Delete</button>
                <button className="underline" onClick={() => setConfirming(null)}>Cancel</button>
              </div>
            ) : (
              <>
                <button
                  className="flex-1 min-w-0 text-left px-3 py-2 rounded border hover:bg-gray-50 transition-colors disabled:opacity-50"
                  onClick={() => navigate(`/local/${p.id}`)}
                  disabled={disabled}
                >
                  <span className="block text-sm font-medium truncate">{p.title || DEFAULT_PEDIGREE_NAME}</span>
                  <span className="block text-xs text-gray-400">
                    {p.tabOnly ? "This tab only, changed " : "Changed "}{new Date(p.updated).toLocaleDateString()}
                  </span>
                </button>
                <button
                  className="px-2 text-sm text-gray-400 hover:text-black rounded border hover:bg-gray-50 transition-colors"
                  onClick={() => setConfirming(p.id)}
                  aria-label={`Delete ${p.title || DEFAULT_PEDIGREE_NAME} from this device`}
                  title="Delete from this device"
                >
                  ×
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** hiddenIds: pedigrees listed under Your pedigrees, left out here. */
function RecentOnThisDevice({ disabled, hiddenIds }: { disabled: boolean; hiddenIds: Set<string> }) {
  const navigate = useNavigate();
  const [stored, setRecent] = useState<RecentPedigree[]>(() => listRecentPedigrees());
  const recent = stored.filter(p => !hiddenIds.has(p.id));

  if (!recent.length) return null;

  const forget = (id: string) => {
    forgetRecentPedigree(id);
    setRecent(listRecentPedigrees());
  };

  return (
    <div className="mb-10" data-testid="recent-on-this-device">
      <p className="text-sm text-gray-400 uppercase tracking-wider mb-1">
        Recent on this device
      </p>
      <p className="text-xs text-gray-400 mb-3">
        Pedigrees opened in this browser. The list is stored here only, so it does not follow you to another device or browser.
      </p>
      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1">
        {recent.map(p => (
          <li key={p.id} className="flex items-stretch gap-1">
            <button
              className="flex-1 min-w-0 text-left px-3 py-2 rounded border hover:bg-gray-50 transition-colors disabled:opacity-50"
              onClick={() => navigate(`/p/${p.id}`)}
              disabled={disabled}
              title={`/p/${p.id}`}
            >
              <span className="block text-sm font-medium truncate">{p.title || DEFAULT_PEDIGREE_NAME}</span>
              <span className="block text-xs text-gray-400">
                Opened {new Date(p.openedAt).toLocaleDateString()}
              </span>
            </button>
            <button
              className="px-2 text-sm text-gray-400 hover:text-black rounded border hover:bg-gray-50 transition-colors"
              onClick={() => forget(p.id)}
              aria-label={`Remove ${p.title || DEFAULT_PEDIGREE_NAME} from recent`}
              title="Remove from this list (the pedigree itself is not deleted)"
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MyPedigrees({ pedigrees }: { pedigrees: PedigreeMeta[] }) {
  const navigate = useNavigate();

  if (!pedigrees.length) return null;

  return (
    <div className="mb-10" data-testid="your-pedigrees">
      <p className="text-sm text-gray-400 uppercase tracking-wider mb-3">
        Your pedigrees
      </p>
      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1">
        {pedigrees.map((p) => (
          <li key={p.id}>
            <button
              className="w-full text-left px-3 py-2 rounded border hover:bg-gray-50 transition-colors"
              onClick={() => navigate(`/p/${p.id}`)}
            >
              <span className="block text-sm font-medium">{p.title}</span>
              <span className="block text-xs text-gray-400">
                {new Date(p.updated).toLocaleDateString()}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
