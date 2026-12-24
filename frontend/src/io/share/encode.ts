import type { DateOrder } from "../../utils/dateOrder";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { importJson } from "../json/importer";
import { JSON_FORMAT, JSON_VERSION } from "../json/types";

/**
 * A pedigree carried in a link (#40, #256): the JSON export's envelope
 * (format, version, title, pedigree; no export time), gzipped and written as
 * base64url after `#data=`. Browsers never send what follows `#` to the
 * server, so opening the link sends the server nothing of the pedigree.
 * Reading it back goes through the JSON importer, so a link is checked as
 * strictly as a file.
 *
 * Needs `CompressionStream` (Chrome 80, Firefox 113, Safari 16.4, Node 18).
 */

/** The path of the page that reads a link. */
export const SHARED_PATH = "/shared";
const PREFIX = "data=";

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** The fragment (without `#`) that carries `pedigree` and its title. */
export async function encodeShareFragment(pedigree: Pedigree, title: string): Promise<string> {
  const json = JSON.stringify({ format: JSON_FORMAT, version: JSON_VERSION, title, pedigree });
  return PREFIX + toBase64Url(await pipe(new TextEncoder().encode(json), new CompressionStream("gzip")));
}

/** The whole link, on the site at `origin`. */
export async function shareLink(origin: string, pedigree: Pedigree, title: string): Promise<string> {
  return `${origin}${SHARED_PATH}#${await encodeShareFragment(pedigree, title)}`;
}

/** The figure options an image link carries, as the render API's query parameters. */
export interface ImageLinkOptions {
  /** The pedigree passed is de-identified already (`deidentify()`): drawn as such, with nothing more removed. */
  deidentified?: boolean;
  compact?: boolean;
  keyPosition?: string;
  /** How dates are written, as `RenderOptions.dateOrder`. */
  dateOrder?: DateOrder;
  /** The U shape, as `RenderOptions.uShape` (`io/render/render.ts`). */
  uShape?: boolean;
  /** U shape only: false leaves out the married-in partners. Default: true. */
  uShapePartners?: boolean;
}

/** The render API's path for a link's data: the figure as an image (#38). */
export const IMAGE_PATH = "/api/pedigrees/render-svg/";

/**
 * A link to the figure of `pedigree` as an image, drawn by the server from
 * the link alone: the export dialog's "Image link". Unlike a read-only link
 * the pedigree is in the query, so it is sent to the server and kept in its
 * request logs.
 */
export async function imageLink(origin: string, pedigree: Pedigree, title: string, options: ImageLinkOptions = {}): Promise<string> {
  const query = [(await encodeShareFragment(pedigree, title))];
  if (options.deidentified) query.push("deidentified=true");
  if (options.compact) query.push("compact=true");
  if (options.keyPosition) query.push(`keyPosition=${options.keyPosition}`);
  if (options.dateOrder && options.dateOrder !== "ymd") query.push(`dateOrder=${options.dateOrder}`);
  if (options.uShape) query.push("uShape=true");
  if (options.uShape && options.uShapePartners === false) query.push("uShapePartners=false");
  return `${origin}${IMAGE_PATH}?${query.join("&")}`;
}

export type DecodedShare =
  | { ok: true; pedigree: Pedigree; title: string }
  | { ok: false; reason: "missing" | "corrupt" | "invalid" };

/**
 * Read a link's fragment (`location.hash`, with or without `#`). "missing":
 * there is no pedigree in it; "corrupt": it is cut short or not ours;
 * "invalid": it unpacks, but the JSON importer refuses the pedigree.
 */
export async function decodeShareFragment(hash: string): Promise<DecodedShare> {
  const fragment = hash.replace(/^#/, "");
  if (!fragment.startsWith(PREFIX) || fragment.length === PREFIX.length) return { ok: false, reason: "missing" };
  let text: string;
  try {
    const bytes = await pipe(fromBase64Url(fragment.slice(PREFIX.length)), new DecompressionStream("gzip"));
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, reason: "corrupt" };
  }
  const result = importJson(text);
  if (result.hasErrors || !result.pedigree) return { ok: false, reason: "invalid" };
  return { ok: true, pedigree: result.pedigree, title: result.title ?? "Shared pedigree" };
}
