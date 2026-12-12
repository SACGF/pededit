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
 * The export dialog's "Image link" (#38, #280). A signed-in user's own saved
 * pedigree is published: the server draws the figure the dialog shows, as
 * SVG or PNG, and keeps it at a short link, one per pedigree, which
 * "Update image" redraws. Anyone else gets a `render-svg?data=` link, which
 * carries the pedigree itself and is drawn on every view.
 */
export function ImageLinkSection({ request, unavailable, format, pngDpi, deidentified }: Props) {
  const isAuthenticated = useAppStore(s => s.isAuthenticated);
  const pedigreeId = useAppStore(s => s.activePedigreeId);
  const canPublish = isAuthenticated && !!pedigreeId;

  // Whether the pedigree has a published image, asked each time the dialog shows this.
  const [published, setPublished] = useState<Published>({ state: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!canPublish) return;
    let current = true;
    imageApi.get(pedigreeId!).then(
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
  useEffect(() => {
    if (!request || publishes) return;
    let current = true;
    imageLink(window.location.origin, request.pedigree, request.title, request.options)
      .then(l => { if (current) setMade({ request, link: l }); }, () => {});
    return () => { current = false; };
  }, [request, publishes]);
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
    if (!request || format === "pdf") return;
    setBusy(true);
    setError(null);
    try {
      const { data } = await imageApi.publish(pedigreeId!, {
        pedigree: request.pedigree,
        title: request.title || undefined,
        format,
        ...(format === "png" ? { dpi: pngDpi } : {}),
        ...request.options,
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

  let body;
  if (publishes && published.state === "loading") {
    body = null;
  } else if (publishes && published.state === "published") {
    const info = published.info;
    body = (
      <>
        {linkRow(info.url)}
        <p className="text-muted-foreground" data-testid="image-published">
          Published as {info.format.toUpperCase()}{info.dpi ? ` at ${info.dpi} dpi` : ""}, {new Date(info.updated).toLocaleString()}.
          Anyone with the link can see it. Update image redraws it as shown above, at the same link. {guide}
        </p>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy || !request || format === "pdf"} onClick={publish}>Update image</Button>
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={unpublish}>Unpublish</Button>
        </div>
        {!request ? <p className="text-muted-foreground">{unavailable}</p> : format === "pdf" && <p className="text-muted-foreground">Pick SVG or PNG to update it.</p>}
      </>
    );
  } else if (!request) {
    body = <p className="text-muted-foreground">{unavailable}</p>;
  } else if (publishes) {
    body = (
      <>
        <p className="text-muted-foreground">
          Put the figure above at a short link, as {format === "png" ? `a PNG at ${pngDpi} dpi` : "an SVG"}, to show in a web page, a wiki, a document or an email.
          Anyone with the link can see it. {contents} {guide}
        </p>
        {format === "pdf"
          ? <p className="text-muted-foreground">Pick SVG or PNG to publish it.</p>
          : <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={publish} data-testid="image-publish">{busy ? "Publishing…" : "Publish image"}</Button>}
      </>
    );
  } else if (dataLink && dataLink.length > IMAGE_LINK_MAX) {
    body = (
      <p className="text-muted-foreground" data-testid="image-link-too-long">
        This pedigree is too large for a link ({Math.round(dataLink.length / 1000)} KB, the most is 8 KB). Download the SVG and put that where the image goes.
      </p>
    );
  } else if (dataLink) {
    body = (
      <>
        {linkRow(dataLink)}
        <p className="text-muted-foreground">
          The figure above as an SVG, drawn from the link alone, to put where an image goes.{" "}
          {deidentified
            ? "The pedigree in it is de-identified as chosen above."
            : "The whole pedigree is in it, names included: anyone with the link can read them, and the server's logs keep it."}{" "}
          {canPublish
            ? "Publishing needs a pedigree saved to your account."
            : "Sign in to publish it at a short link instead, as SVG or PNG."}{" "}
          {guide}
        </p>
      </>
    );
  }

  return (
    <div className="space-y-1 border-t pt-3 text-xs min-w-0" data-testid="image-link">
      <div className="font-medium text-gray-700">Image link</div>
      {body}
      {error && <p className="text-red-700" role="alert">{error}</p>}
    </div>
  );
}
