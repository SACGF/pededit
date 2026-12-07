import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/store/useAppStore";
import { usePedigreeStore } from "@/store/usePedigreeStore";
import { requestErrorMessage } from "@/api/errors";
import { shareLink } from "@/io/share/encode";
import { DEFAULT_PEDIGREE_NAME } from "@/pedigree/labels";

/**
 * Where the open pedigree is kept (#256), on the Pedigree tab: on the server
 * at its link, in this browser only, or in this tab only. It moves either
 * way, each move asked for twice since it deletes the copy it leaves, and
 * "Copy read-only link" puts the pedigree itself in a link (#40) that opens
 * at /shared. Not shown for an example before its first edit.
 */
export function WhereKeptSection() {
  const navigate = useNavigate();
  const { activePedigreeId, device, activeTitle, moveActiveOnline, moveActiveToDevice } = useAppStore();
  const setNotice = usePedigreeStore(s => s.setNotice);
  const [asking, setAsking] = useState<"device" | "online" | null>(null);
  const [tabOnly, setTabOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<{ length: number } | null>(null);
  if (!activePedigreeId && !device) return null;

  const where = device ? (device.tabOnly ? "In this tab only" : "In this browser only") : "On this server, at this page's link";

  async function move() {
    setBusy(true);
    try {
      if (asking === "online") navigate(`/p/${await moveActiveOnline()}`, { replace: true });
      else navigate(`/local/${await moveActiveToDevice({ tabOnly })}`, { replace: true });
      setAsking(null);
    } catch (err) {
      const moved = useAppStore.getState().device !== null && asking === "device";
      setNotice({
        kind: "error",
        text: moved
          ? "Kept on this device, but the server copy could not be deleted. Delete it from Settings once you are online, or it stays at the old link."
          : requestErrorMessage(err, asking === "online" ? "Could not save it online. Check your connection and try again." : "This browser refused to store the pedigree."),
      });
      if (moved) navigate(`/local/${useAppStore.getState().device!.id}`, { replace: true });
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    const pedigree = usePedigreeStore.getState().getPedigree();
    const link = await shareLink(window.location.origin, pedigree, activeTitle ?? DEFAULT_PEDIGREE_NAME);
    try {
      await navigator.clipboard.writeText(link);
      setCopied({ length: link.length });
    } catch {
      setNotice({ kind: "error", text: "The browser would not copy the link." });
    }
  }

  return (
    <div className="space-y-2 border-t pt-3 text-xs" data-testid="where-kept">
      <div>
        <div className="font-medium text-gray-700">Where it is kept</div>
        <p className="text-gray-500" data-testid="where-kept-now">{where}{device ? ", never sent to the server." : "."}</p>
      </div>
      {asking === null ? (
        <div className="flex flex-wrap gap-1">
          {device
            ? <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setAsking("online")}>Save online…</Button>
            : <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setAsking("device")}>Keep on this device only…</Button>}
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={copyLink} title="A link with the pedigree in it, for reading only">
            Copy read-only link
          </Button>
        </div>
      ) : (
        <div className="space-y-2 border p-2" data-testid="where-kept-confirm">
          <p className="text-gray-600">
            {asking === "online"
              ? "It will be saved on this server at a new link, which anyone who has it can open, and removed from this browser."
              : "It will be kept in this browser only and deleted from the server. Its current link will stop working for anyone who has it."}
          </p>
          {asking === "device" && (
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={tabOnly} onChange={e => setTabOnly(e.target.checked)} />
              <span>Don't keep after this tab closes</span>
            </label>
          )}
          <div className="flex flex-wrap gap-1">
            <Button size="sm" className="h-7 text-xs" disabled={busy} onClick={move}>
              {asking === "online" ? "Save online" : "Keep on this device"}
            </Button>
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={() => setAsking(null)}>Cancel</Button>
          </div>
        </div>
      )}
      {copied && (
        <p className="text-gray-500" data-testid="share-link-copied">
          Copied. The link holds the whole pedigree ({Math.ceil(copied.length / 1000)} KB) and opens read only; it is not stored on the server.
          Anyone with the link can read it, and it stays in browser history, chat and email, so share it as you would the pedigree itself.
          Some chat apps cut long links.
        </p>
      )}
    </div>
  );
}
