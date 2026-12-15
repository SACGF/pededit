import { useEffect, useState } from "react";
import { isAxiosError } from "axios";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { Button } from "@/components/ui/button";
import { imageApi, type PublishedImageInfo } from "@/api/client";
import { requestErrorMessage } from "@/api/errors";
import { imageLink, type ImageLinkOptions } from "@/io/share/encode";
import { useAppStore } from "@/store/useAppStore";
import { WEB_PAGE_GUIDE_PATH } from "@/guides/guides";

/** The longest image link pededit.com takes: Gunicorn's request line limit (deploy/gunicorn.conf.py) less room for the request's method and protocol. */
const IMAGE_LINK_MAX = 8000;

/** What the figure in the export dialog is drawn from, as a link or a published image carries it. */
export interface FigureRequest {
  /** The whole pedigree, de-identified (`deidentifyWhole`) when the dialog is. */
  pedigree: Pedigree;
  title: string;
  options: ImageLinkOptions;
}

interface Props {
  /** Null when the figure cannot be drawn by the server, with `unavailable` saying why. */
  request: FigureRequest | null;
  unavailable: string | null;
  format: "svg" | "png" | "pdf";
  pngDpi: number;
  deidentified: boolean;
}

type Published = { state: "loading" } | { state: "none" } | { state: "published"; info: PublishedImageInfo } | { state: "not-owned" } | { state: "error" };

/**
 * The export dialog's "Image link" (#38, #280), for the format picked. An
 * SVG has a `render-svg?data=` link, which carries the pedigree itself and is
 * drawn on every view; signed in, it can instead be published there. A PNG
 * needs the server to keep the image, so it is only published: the server
 * draws the figure the dialog shows and keeps it at a short link, one per
 * user per pedigree, which "Update image" redraws. A pedigree saved to an
 * account is published by that account only; one saved to none by anyone
 * signed in, each with their own image (#285). An example with no saved
 * copy yet is published like one saved to none: Publish saves the copy
 * first, as the first edit would. A PDF has none.
 */
export function ImageLinkSection({ request, unavailable, format, pngDpi, deidentified }: Props) {
  const isAuthenticated = useAppStore(s => s.isAuthenticated);
  const pedigreeId = useAppStore(s => s.activePedigreeId);
  const owner = useAppStore(s => s.activeOwner);
  const example = useAppStore(s => s.example);
  const canPublish = isAuthenticated && (!!pedigreeId || !!example) && owner !== "other";

  // Whether the pedigree has a published image, asked each time the dialog shows this.
  const [fetched, setPublished] = useState<Published>({ state: "loading" });
  // An example with no copy yet has nothing published.
  const published: Published = pedigreeId ? fetched : { state: "none" };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // An image that is not de-identified is public with names: publishing it
  // needs the user to say the family agreed. The server refuses it otherwise.
  const [consent, setConsent] = useState(false);
  const mayPublish = deidentified || consent;
  useEffect(() => {
    if (!canPublish || !pedigreeId) return;
    let current = true;
    imageApi.get(pedigreeId).then(
      r => { if (current) setPublished({ state: "published", info: r.data }); },
      err => {
        if (!current) return;
        const code = isAxiosError(err) ? err.response?.status : undefined;
        setPublished({ state: code === 404 ? "none" : code === 403 ? "not-owned" : "error" });
      },
    );
    return () => { current = false; };
  }, [canPublish, pedigreeId]);

  const publishes = canPublish && published.state !== "not-owned" && published.state !== "error";

  // The data link, made for a request and shown while that request is current.
  const [made, setMade] = useState<{ request: FigureRequest; link: string } | null>(null);
  const wantsDataLink = format === "svg" && !(publishes && (published.state === "published" || published.state === "loading"));
  useEffect(() => {
    if (!request || !wantsDataLink) return;
    let current = true;
    imageLink(window.location.origin, request.pedigree, request.title, request.options)
      .then(l => { if (current) setMade({ request, link: l }); }, () => {});
    return () => { current = false; };
  }, [request, wantsDataLink]);
  const dataLink = request && made?.request === request ? made.link : null;

  const [copied, setCopied] = useState<string | null>(null);
  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(link);
    } catch {
      setError("The browser would not copy the link.");
    }
  }

  async function publish() {
    if (!request || format === "pdf" || !publishes || !mayPublish) return;
    setBusy(true);
    setError(null);
    try {
      // An example is saved as the user's own copy first, so the image has a pedigree to belong to.
      if (!pedigreeId) await useAppStore.getState().saveActivePedigree();
      const id = useAppStore.getState().activePedigreeId;
      if (!id) throw new Error("The example could not be saved.");
      const { data } = await imageApi.publish(id, {
        pedigree: request.pedigree,
        title: request.title || undefined,
        format,
        ...(format === "png" ? { dpi: pngDpi } : {}),
        ...request.options,
        ...(deidentified ? {} : { identifiedConsent: true }),
      });
      setPublished({ state: "published", info: data });
    } catch (err) {
      const detail = isAxiosError(err) ? (err.response?.data as { detail?: string } | undefined)?.detail : undefined;
      setError(requestErrorMessage(err, detail ?? "The image could not be published. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function unpublish() {
    setBusy(true);
    setError(null);
    try {
      await imageApi.unpublish(pedigreeId!);
      setPublished({ state: "none" });
    } catch (err) {
      setError(requestErrorMessage(err, "The image could not be unpublished. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const linkRow = (link: string) => (
    <div className="flex items-center gap-2 min-w-0">
      <a href={link} target="_blank" rel="noopener noreferrer" className="truncate min-w-0 text-black underline underline-offset-2" data-testid="image-link-href">
        {link}
      </a>
      <Button size="sm" variant="outline" className="h-7 text-xs shrink-0" onClick={() => copy(link)}>
        {copied === link ? "Copied" : "Copy"}
      </Button>
    </div>
  );
  const guide = <a href={WEB_PAGE_GUIDE_PATH} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">How to use it</a>;
  const contents = deidentified
    ? "The pedigree in it is de-identified as chosen above."
    : "It is not de-identified: names and everything else drawn are in it.";

  if (format === "pdf") return null;
  const FORMAT = format.toUpperCase();
  const asFormat = format === "png" ? `a PNG at ${pngDpi} dpi` : "an SVG";
  const publishButton = (
    <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy || !mayPublish} onClick={publish} data-testid="image-publish">
      {busy ? "Publishing…" : `Publish ${FORMAT}`}
    </Button>
  );
  // Shown wherever a Publish or Update button is, while the figure has names.
  const consentBox = !deidentified && (
    <label className="flex items-start gap-2 cursor-pointer">
      <input type="checkbox" className="mt-0.5" checked={consent} onChange={e => setConsent(e.target.checked)} data-testid="image-consent" />
      <span>
        The family agreed to it being public with their names.
        {!consent && <span className="text-muted-foreground"> Or tick De-identify above.</span>}
      </span>
    </label>
  );
  // Why there is no publishing, for anyone who cannot publish this pedigree.
  const cannotPublish = !isAuthenticated
    ? `Sign in to publish the ${FORMAT} at a short link.`
    : "Only the account this pedigree is saved to can publish it. Make a copy (Pedigree tab) to publish your own.";

  let body;
  if (publishes && published.state === "loading") {
    body = null;
  } else if (publishes && published.state === "published") {
    const info = published.info;
    const same = info.format === format;
    body = (
      <>
        {linkRow(info.url)}
        <p className="text-muted-foreground" data-testid="image-published">
          Published as {info.format.toUpperCase()}{info.dpi ? ` at ${info.dpi} dpi` : ""}, {new Date(info.updated).toLocaleString()}.
          Anyone with the link can see it.{" "}
          {same
            ? "Update image redraws it as shown above, at the same link."
            : `Publish as ${FORMAT} replaces it with ${asFormat} of the figure above; the link then ends in .${format}.`}{" "}
          {guide}
        </p>
        {consentBox}
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy || !request || !mayPublish} onClick={publish}>
            {same ? "Update image" : `Publish as ${FORMAT}`}
          </Button>
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={unpublish}>Unpublish</Button>
        </div>
        {!request && <p className="text-muted-foreground">{unavailable}</p>}
      </>
    );
  } else if (!request) {
    body = <p className="text-muted-foreground">{unavailable}</p>;
  } else if (format === "png") {
    body = publishes ? (
      <>
        <p className="text-muted-foreground">
          Publish the PNG above, at {pngDpi} dpi, at a short link to show in a web page, a wiki, a document or an email.
          Anyone with the link can see it. {contents} {guide}
        </p>
        {consentBox}
        {publishButton}
      </>
    ) : (
      <p className="text-muted-foreground" data-testid="image-link-png">
        A PNG link needs PedEdit to keep the image. {cannotPublish} Or pick SVG for a link that carries the pedigree itself. {guide}
      </p>
    );
  } else {
    const tooLong = !!dataLink && dataLink.length > IMAGE_LINK_MAX;
    body = (
      <>
        {tooLong ? (
          <p className="text-muted-foreground" data-testid="image-link-too-long">
            This pedigree is too large for a link ({Math.round(dataLink.length / 1000)} KB, the most is 8 KB).{" "}
            {publishes ? "Publish it at a short link instead, or download" : "Download"} the SVG and put that where the image goes.
          </p>
        ) : dataLink && (
          <>
            {linkRow(dataLink)}
            <p className="text-muted-foreground">
              The figure above as an SVG, drawn from the link alone, to put where an image goes.{" "}
              {deidentified
                ? "The pedigree in it is de-identified as chosen above."
                : "The whole pedigree is in it, names included: anyone with the link can read them, and the server's logs keep it."}{" "}
              {publishes ? "" : `${cannotPublish} `}
              {guide}
            </p>
          </>
        )}
        {publishes && (
          <>
            {!tooLong && <p className="text-muted-foreground">Or publish it at a short link, which keeps the pedigree out of the link.</p>}
            {consentBox}
            {publishButton}
          </>
        )}
      </>
    );
  }

  return (
    <div className="space-y-1 border-t pt-3 text-xs min-w-0" data-testid="image-link">
      <div className="font-medium text-gray-700">{FORMAT} image link</div>
      {body}
      {error && <p className="text-red-700" role="alert">{error}</p>}
    </div>
  );
}
