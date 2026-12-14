import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/store/useAppStore";
import { usePedigreeStore } from "@/store/usePedigreeStore";
import { requestErrorMessage } from "@/api/errors";

/**
 * Where the open pedigree is kept (#256), on the Pedigree tab: on the server
 * at its link, in this browser only, or in this tab only. It moves either
 * way, each move asked for twice since it deletes the copy it leaves. Not shown for an example before its first edit.
 * On the server it says which account it is saved to, and a signed-in user
 * can add one saved to none to theirs (#285). One saved to another account
 * cannot be removed from the server: only that account deletes it. "Make a
 * copy" saves it at a new link, the user's own when signed in.
 */
export function WhereKeptSection() {
  const navigate = useNavigate();
  const { activePedigreeId, activeOwner, isAuthenticated, device, moveActiveOnline, moveActiveToDevice, addActiveToAccount, copyActivePedigree } = useAppStore();
  const setNotice = usePedigreeStore(s => s.setNotice);
  const [asking, setAsking] = useState<"device" | "online" | null>(null);
  const [tabOnly, setTabOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!activePedigreeId && !device) return null;

  const where = device ? (device.tabOnly ? "In this tab only" : "In this browser only") : "On the server, at this page's link";
  const account = device ? null
    : activeOwner === "you" ? "Saved to your account, under Your pedigrees."
    : activeOwner === "other" ? "Saved to another account. Anyone with the link can open and edit it."
    : "Not saved to an account.";

  async function makeCopy() {
    setBusy(true);
    try {
      // The editor stays mounted and the copy is already open, so nothing is
      // fetched again. Pushed, not replaced: Back returns to the original.
      navigate(`/p/${await copyActivePedigree()}`);
      setNotice({
        kind: "info",
        text: isAuthenticated ? "This is your copy, saved to your account at its own link." : "This is a copy at its own link.",
      });
    } catch (err) {
      setNotice({ kind: "error", text: requestErrorMessage(err, "Could not make a copy. Check your connection and try again.") });
    } finally {
      setBusy(false);
    }
  }

  async function addToAccount() {
    setBusy(true);
    try {
      await addActiveToAccount();
    } catch (err) {
      setNotice({ kind: "error", text: requestErrorMessage(err, "Could not add it to your pedigrees. Check your connection and try again.") });
    } finally {
      setBusy(false);
    }
  }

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
          : requestErrorMessage(err, asking === "online" ? "Could not save it to the server. Check your connection and try again." : "This browser refused to store the pedigree."),
      });
      if (moved) navigate(`/local/${useAppStore.getState().device!.id}`, { replace: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 border-t pt-3 text-xs" data-testid="where-kept">
      <div>
        <div className="font-medium text-gray-700">Where it is kept</div>
        <p className="text-gray-500" data-testid="where-kept-now">{where}{device ? ", never sent to the server." : "."}</p>
        {account && <p className="text-gray-500" data-testid="where-kept-account">{account}</p>}
      </div>
      {asking === null ? (
        <div className="flex flex-wrap gap-1">
          {device
            ? <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setAsking("online")}>Save to the server…</Button>
            : activeOwner !== "other" && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setAsking("device")}>Remove from the server…</Button>}
          {!device && activeOwner === null && isAuthenticated && (
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={addToAccount} data-testid="add-to-account">
              Add to your pedigrees
            </Button>
          )}
          {!device && (
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={makeCopy} data-testid="make-copy">
              Make a copy
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-2 border p-2" data-testid="where-kept-confirm">
          <p className="text-gray-600">
            {asking === "online"
              ? "It will be saved on this server at a new link and removed from this browser. It will then open at that link on any computer, for anyone who has the link, and is not lost if this browser's data is cleared."
              : "It will be deleted from the server, and its current link will stop working for anyone who has it. It will then open only here and can be lost if this browser's data is cleared, so export a backup."}
          </p>
          {asking === "device" && (
            <fieldset className="space-y-1" data-testid="where-kept-choice">
              {([[false, "In this browser only"], [true, "In this tab only, deleted when it closes"]] as const).map(([tab, label]) => (
                <label key={label} className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" name="where-kept-choice" checked={tabOnly === tab} onChange={() => setTabOnly(tab)}
                    data-testid={tab ? "where-kept-tab" : "where-kept-browser"} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
          )}
          <div className="flex flex-wrap gap-1">
            <Button size="sm" className="h-7 text-xs" disabled={busy} onClick={move}>
              {asking === "online" ? "Save to the server" : "Remove from the server"}
            </Button>
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={() => setAsking(null)}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}
