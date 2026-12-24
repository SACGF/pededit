import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/store/useAppStore";
import { usePedigreeFields, usePedigreeStore } from "@/store/usePedigreeStore";
import { shareLink } from "@/io/share/encode";
import { withoutHiddenPeople } from "@/pedigree/collapse";
import { DEFAULT_PEDIGREE_NAME } from "@/pedigree/labels";

/** The issue tracker, not the new-issue form, so people can search for an existing report first. */
const ISSUES_URL = "https://github.com/SACGF/pededit/issues";

/** How long the pedigree must stay unchanged before its read-only link is encoded again. */
const LINK_DEBOUNCE_MS = 300;

/**
 * The open pedigree's read-only link (#40): a plain link, not a copy button,
 * so people can open it to see what it gives before copying it. Its address
 * follows the pedigree as it is edited.
 */
function ReadOnlyLink() {
  const pedigree = usePedigreeStore(s => s.pedigree);
  const title = useAppStore(s => s.activeTitle) ?? DEFAULT_PEDIGREE_NAME;
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      void shareLink(window.location.origin, withoutHiddenPeople(pedigree), title).then(link => { if (live) setHref(link); });
    }, LINK_DEBOUNCE_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [pedigree, title]);
  if (!href) return null;
  return (
    <p className="mb-2 text-[10px] text-gray-400 leading-relaxed" data-testid="read-only-link">
      <a href={href} target="_blank" rel="noopener noreferrer" className="text-black underline underline-offset-1">
        Read-only link
      </a>
      : {withoutHiddenPeople(pedigree) === pedigree ? "the whole pedigree" : "the pedigree without the people you have hidden"} is in this link, not on the server. Anyone with it can read the pedigree, so share it as
      you would the pedigree itself.
    </p>
  );
}

/**
 * The editor's left sidebar: sign in or out, where a signed-out pedigree is
 * kept, its read-only link, how to use the canvas, the feedback link and the
 * Save button. It is about the open pedigree only: starting, importing and
 * listing pedigrees are on the home page, so other families' names are not on
 * screen while one is being edited. Small screens hide it until `open`, and
 * then it lies over the canvas.
 */
export function CanvasSidebar({ open }: { open: boolean }) {
  const navigate = useNavigate();
  const {
    isAuthenticated, activePedigreeId, example: openExampleInfo, device,
    logout, saveActivePedigree,
  } = useAppStore();
  const { isDirty, uShapeView } = usePedigreeFields("isDirty", "uShapeView");
  return (
    <div
      className={`${open ? "flex absolute inset-y-0 left-0 z-30" : "hidden"} lg:flex lg:static w-56 border-r bg-white flex-col shrink-0`}
      data-testid="sidebar"
    >
      <div className="p-3 border-b flex items-center justify-between">
        <Link to="/" className="text-xs font-medium hover:underline">
          PedEdit
        </Link>
        {isAuthenticated ? (
          <Button variant="ghost" size="sm" className="h-6 text-xs px-2" onClick={logout}>
            Sign out
          </Button>
        ) : (
          <Button variant="ghost" size="sm" className="h-6 text-xs px-2" onClick={() => navigate("/login")}>
            Sign in
          </Button>
        )}
      </div>

      <div className="p-3 flex-1 overflow-y-auto">
        {/* Kept on this device (#256): where it is, and that a backup is up to the user. */}
        {device && (
          <p className="mb-3 text-[10px] text-gray-600 leading-relaxed" data-testid="device-notice">
            {device.tabOnly
              ? "This pedigree is kept in this tab only and was never sent to the server. Closing the tab deletes it, but reopening a closed tab can bring it back, so on a shared computer delete it from the home page when you finish. Export it to keep it."
              : "This pedigree is kept in this browser only and was never sent to the server. Browsers can delete site data, so export it to a JSON file now and then to keep a backup."}
            {" "}Where it is kept can be changed on the Pedigree tab.
          </p>
        )}
        {!isAuthenticated && (
          <p className="mb-2 text-[10px] text-gray-400 leading-relaxed">
            {device ? <>The home page lists it under "In this browser only".</> : openExampleInfo
              ? "This example is not saved. Change anything and it is saved as your own copy, at a new URL that you can bookmark or share."
              : <>This pedigree is saved at this URL and nowhere else. Bookmark it or copy the link to come back to it.
                The home page also lists it under "Recent on this device" in this browser.</>}
          </p>
        )}
        {(activePedigreeId || device) && <ReadOnlyLink />}
      </div>

      {/* How to select and move around: there is no select mode (#122), so it is said here, always in view. */}
      <div className="px-3 py-2 border-t text-[11px] text-gray-500 leading-snug" data-testid="canvas-help">
        <p className="text-gray-700 mb-1">{uShapeView ? "Using the U-shape view" : "Using the canvas"}</p>
        {/* By touch, in place of the list below. */}
        <ul className="space-y-0.5 hidden pointer-coarse:block">
          <li>Tap a person to see and edit them</li>
          <li>Add relatives and find more options from the buttons shown for a selected person</li>
          <li>Drag to pan, pinch to zoom</li>
          <li>Selecting several people needs a mouse or keyboard</li>
        </ul>
        {uShapeView ? (
        <ul className="space-y-0.5 pointer-coarse:hidden">
          <li>Click a person to select them and edit them on the Person tab</li>
          <li><b className="font-medium text-gray-700">Shift+click</b> to add or remove from the selection</li>
          <li>Drag to pan, scroll to zoom</li>
          <li>The U is laid out for you: nobody is dragged, and there are no menus on it</li>
        </ul>
        ) : (
        <ul className="space-y-0.5 pointer-coarse:hidden">
          <li>Click a person to select and edit them</li>
          <li><b className="font-medium text-gray-700">Shift+click</b> to add or remove from the selection</li>
          <li><b className="font-medium text-gray-700">Shift+drag</b> to select an area</li>
          <li>Drag the background to pan, scroll to zoom</li>
          <li>Click ··· by a person for more, or right-click a person or couple line</li>
        </ul>
        )}
      </div>

      {/* Feedback */}
      <div className="px-3 py-2 border-t text-[10px] text-gray-400 leading-relaxed" data-testid="feedback-links">
        <p>
          Found a bug or want a feature?{" "}
          <a
            href={ISSUES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-black underline underline-offset-1"
          >
            Tell us on GitHub
          </a>
        </p>
      </div>

      {/* Save button */}
      <div className="p-3 border-t">
        <Button
          size="sm"
          variant={isDirty ? "default" : "outline"}
          className="w-full h-7 text-xs"
          onClick={saveActivePedigree}
          disabled={!isDirty}
        >
          {isDirty ? "Save" : openExampleInfo ? "Not saved (example)" : "Saved"}
        </Button>
      </div>
    </div>
  );
}
