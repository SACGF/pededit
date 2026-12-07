import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { Button } from "@/components/ui/button";
import { decodeShareFragment, type DecodedShare } from "../io/share/encode";
import { exportSvg } from "../io/svg/index";
import { exportJson } from "../io/json/index";
import { chartTitle } from "../pedigree/labels";
import { useAppStore } from "../store/useAppStore";
import { downloadText } from "../utils/download";
import { requestErrorMessage } from "../api/errors";

const REASONS: Record<Exclude<DecodedShare, { ok: true }>["reason"], string> = {
  missing: "This link has no pedigree in it. A shared pedigree's link ends in #data= and a long run of letters; check that all of it was copied.",
  corrupt: "This link's pedigree cannot be read: the link was probably cut short. Chat apps and some email programs shorten long links. Ask for it again, or for the pedigree as a JSON file.",
  invalid: "This link holds something that is not a pedigree PedEdit can open.",
};

/**
 * `/shared#data=...` (#40, #256): a pedigree carried in the link's fragment,
 * which browsers never send to the server. Drawn read-only as the export
 * figure; nothing is stored until the reader keeps a copy, on this device or
 * online. Leaving it, the fragment stays in the browser's history.
 */
export default function SharedPedigreePage() {
  const navigate = useNavigate();
  const { createDevicePedigree, createPedigreeFromData } = useAppStore();
  const [shared, setShared] = useState<DecodedShare | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const read = () => { decodeShareFragment(window.location.hash).then(d => { if (live) setShared(d); }); };
    read();
    // A second link pasted into the address bar changes only the fragment.
    window.addEventListener("hashchange", read);
    return () => { live = false; window.removeEventListener("hashchange", read); };
  }, []);

  const title = shared?.ok ? shared.title : null;
  useEffect(() => {
    document.title = title ? `PedEdit: ${title} (shared)` : "PedEdit: shared pedigree";
  }, [title]);

  const figure = useMemo(() => {
    if (!shared?.ok) return null;
    const svg = exportSvg(shared.pedigree, { title: chartTitle(shared.pedigree, shared.title) || undefined });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [shared]);

  async function keep(where: "device" | "online", pedigree: Pedigree, name: string) {
    setBusy(true);
    setError(null);
    try {
      if (where === "device") navigate(`/local/${await createDevicePedigree(name, structuredClone(pedigree))}`);
      else navigate(`/p/${await createPedigreeFromData(name, pedigree)}`);
    } catch (err) {
      setError(where === "device"
        ? "This browser refused to store the pedigree. Download it as a JSON file instead."
        : requestErrorMessage(err, "Could not save the pedigree online. Check your connection and try again."));
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <header className="border-b px-4 sm:px-8 py-4 flex items-center justify-between gap-4">
        <Link to="/" className="text-lg font-medium tracking-tight">PedEdit</Link>
      </header>
      <main className="flex-1 px-4 sm:px-8 py-8">
        <div className="w-full max-w-5xl mx-auto" data-testid="shared-page">
          {!shared ? null : !shared.ok ? (
            <p className="text-sm text-gray-600 max-w-xl" role="alert" data-testid="shared-error">{REASONS[shared.reason]}</p>
          ) : (
            <>
              <h1 className="text-xl font-medium tracking-tight mb-1">{shared.title}</h1>
              <p className="text-sm text-gray-500 mb-4 max-w-2xl" data-testid="shared-notice">
                Shared, read only. The pedigree is in this link itself and was not sent to PedEdit's server.
                To change it, keep a copy.
              </p>
              <div className="flex flex-wrap gap-2 mb-2">
                <Button className="h-8 text-sm" disabled={busy} onClick={() => keep("device", shared.pedigree, shared.title)}>
                  Keep a copy on this device
                </Button>
                <Button variant="outline" className="h-8 text-sm" disabled={busy} onClick={() => keep("online", shared.pedigree, shared.title)}>
                  Save a copy online
                </Button>
                <Button variant="outline" className="h-8 text-sm" disabled={busy}
                  onClick={() => downloadText(exportJson(shared.pedigree, { title: shared.title }), "application/json", `${shared.title}.json`)}>
                  Download JSON
                </Button>
              </div>
              <p className="text-xs text-gray-400 mb-6 max-w-2xl">
                On this device: kept in this browser only, never sent to the server. Online: saved on this server at a new link.
              </p>
              {error && <p className="text-sm text-red-600 mb-4" role="alert">{error}</p>}
              {figure && <img src={figure} alt={`Pedigree: ${shared.title}`} className="max-w-full h-auto border" data-testid="shared-figure" />}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
