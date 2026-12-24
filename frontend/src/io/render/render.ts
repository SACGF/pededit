import type { Pedigree } from "@pedigree-editor/layout-engine";
import { importPed } from "../ped";
import { importJson } from "../json/importer";
import { readStoredPedigree } from "../json/stored";
import { decodeShareFragment } from "../share/encode";
import { exportSvg } from "../svg/svgExporter";
import { exportUShapeSvg } from "../svg/ushape/render";
import { escapeXml } from "../svg/ushape/constants";
import type { KeyPosition } from "../svg/types";
import { chartTitle } from "../../pedigree/labels";
import { restoreSavedLayout } from "../../pedigree/savedLayout";
import { withDateOrder, type DateOrder } from "../../utils/dateOrder";
import { svgToPng } from "./png";
import { DEFAULT_PNG_DPI } from "../svg/pngDpi";

/**
 * What the server's render API does (#38), with no Node or process code, so
 * the tests call it directly. `cli.ts` is the program Django runs. Every
 * figure is `exportSvg`, or `exportUShapeSvg` for the U shape, with the
 * options the export dialog passes, so the server draws what the app exports.
 */

/** What each mode reads on stdin and writes on stdout. */
export type RenderMode =
  /** PED text in, the figure of one family out. */
  | "ped-svg"
  /** PedEdit JSON in (a downloaded file's envelope or a bare pedigree), the figure out. */
  | "json-svg"
  /** As json-svg, the figure as a PNG at `RenderOptions.dpi` (#280). */
  | "json-png"
  /** The value of a read-only link's `data=` (`io/share/encode.ts`) in, the figure out. */
  | "data-svg"
  /** A stored pedigree as `{title, data, layout}` in, the figure out. */
  | "stored-svg"
  /** PED text in, `{pedigrees: [{family, pedigree}], warnings}` out. */
  | "ped-json";

export const RENDER_MODES: readonly RenderMode[] = ["ped-svg", "json-svg", "json-png", "data-svg", "stored-svg", "ped-json"];

/** The figure's options, as the API's query parameters give them. */
export interface RenderOptions {
  deidentify?: boolean;
  /** The pedigree is de-identified already, as in the editor's image link (`SvgExportOptions.deidentified`). */
  deidentified?: boolean;
  compact?: boolean;
  keyPosition?: KeyPosition;
  /** How dates are written: the editor's setting, which the server cannot know. Default: "ymd". */
  dateOrder?: DateOrder;
  /** Drawn in the U shape (`exportUShapeSvg`), as the export dialog's "Render in U shape". */
  uShape?: boolean;
  /** U shape only: false draws the founders' descendants by blood only. Default: true. */
  uShapePartners?: boolean;
  /** The title for PED input, which has none, and the base name of each pedigree `ped-json` makes. */
  title?: string;
  /** PED only: the family (FID) to draw. Default: the first in the file. */
  family?: string;
  /**
   * A line of small grey text under the figure, such as "Hosted on
   * pededit.com". The server adds it to the figures its GET calls serve,
   * which end up in other people's pages; the editor's exports and the
   * POST call have none.
   */
  credit?: string;
  /** json-png: the resolution. Lowered for a figure too large at it (`MAX_SERVER_PNG_AREA`). */
  dpi?: number;
}

/** An issue to hand back to the caller: its own data, never logged. */
export interface RenderIssue {
  severity: string;
  code: string;
  message: string;
  path?: string;
  lines?: number[];
}

export type RenderOutcome =
  | { ok: true; contentType: "image/svg+xml" | "application/json"; body: string }
  | { ok: true; contentType: "image/png"; body: Uint8Array }
  | { ok: false; error: string; issues?: RenderIssue[] };

/** The credit line's font size, its band's height under the figure, and its colour. */
const CREDIT_FONT_SIZE = 9;
const CREDIT_BAND = 16;
const CREDIT_FILL = "#767676";

/**
 * The figure with a band added at the bottom holding `credit`, right aligned
 * with the drawing's margin. The band is below everything drawn, so it never
 * crosses the chart or the key.
 */
export function withCredit(svg: string, credit: string): string {
  const size = /^<svg[^>]*?width="(\d+(?:\.\d+)?)" height="(\d+(?:\.\d+)?)"/.exec(svg);
  if (!size) return svg;
  const width = Number(size[1]);
  const height = Number(size[2]);
  const grown = height + CREDIT_BAND;
  const text = `<text class="credit" x="${width - CREDIT_FONT_SIZE}" y="${grown - CREDIT_FONT_SIZE / 2 - 2}" text-anchor="end" font-family="sans-serif" font-size="${CREDIT_FONT_SIZE}" fill="${CREDIT_FILL}">${escapeXml(credit)}</text>`;
  return svg
    .replace(`width="${size[1]}" height="${size[2]}"`, `width="${size[1]}" height="${grown}"`)
    .replace(`viewBox="0 0 ${size[1]} ${size[2]}"`, `viewBox="0 0 ${size[1]} ${grown}"`)
    .replace(`<rect width="${size[1]}" height="${size[2]}" fill="white"/>`, `<rect width="${size[1]}" height="${grown}" fill="white"/>`)
    .replace(/<\/svg>\s*$/, `${text}\n</svg>`);
}

/** The figure, drawn as the export dialog draws it. A de-identified figure has no title. */
function figure(pedigree: Pedigree, name: string | null | undefined, options: RenderOptions): RenderOutcome {
  const draw = options.uShape ? exportUShapeSvg : exportSvg;
  const drawn = withDateOrder(options.dateOrder ?? "ymd", () => draw(pedigree, {
    deidentify: options.deidentify,
    deidentified: options.deidentified,
    compact: options.compact,
    title: options.deidentify || options.deidentified ? undefined : chartTitle(pedigree, name) || undefined,
    ...(options.keyPosition ? { keyPosition: options.keyPosition } : {}),
    ...(options.uShape ? { uShapePartners: options.uShapePartners ?? true } : {}),
  }));
  const svg = options.credit ? withCredit(drawn, options.credit) : drawn;
  return { ok: true, contentType: "image/svg+xml", body: svg };
}

function pedIssues(issues: ReturnType<typeof importPed>["issues"]): RenderIssue[] {
  return issues.map(i => ({ severity: i.severity, code: i.code, message: i.message, ...(i.lineNumbers ? { lines: i.lineNumbers } : {}) }));
}

function readPed(text: string): { ok: true; result: ReturnType<typeof importPed> } | Extract<RenderOutcome, { ok: false }> {
  const result = importPed(text);
  if (result.hasErrors) return { ok: false, error: "The PED file has errors.", issues: pedIssues(result.issues.filter(i => i.severity === "error")) };
  if (result.pedigrees.length === 0) return { ok: false, error: "The PED file has no families." };
  return { ok: true, result };
}

export async function render(mode: RenderMode, input: string, options: RenderOptions = {}): Promise<RenderOutcome> {
  switch (mode) {
    case "ped-svg": {
      const read = readPed(input);
      if (!read.ok) return read;
      const families = read.result.pedigrees;
      const chosen = options.family === undefined ? families[0] : families.find(f => f.familyId === options.family);
      if (!chosen) return { ok: false, error: "The PED file has no family with that ID." };
      return figure(chosen.pedigree, options.title, options);
    }
    case "ped-json": {
      const read = readPed(input);
      if (!read.ok) return read;
      const body = {
        pedigrees: read.result.pedigrees.map(f => ({ family: f.familyId, pedigree: f.pedigree })),
        warnings: pedIssues(read.result.issues.filter(i => i.severity !== "error")),
      };
      return { ok: true, contentType: "application/json", body: JSON.stringify(body) };
    }
    case "json-svg":
    case "json-png": {
      const result = importJson(input);
      if (result.hasErrors || !result.pedigree) {
        return {
          ok: false,
          error: "The JSON is not a pedigree PedEdit can read.",
          issues: result.issues.filter(i => i.severity === "error").map(i => ({ severity: i.severity, code: i.code, message: i.message, ...(i.path ? { path: i.path } : {}) })),
        };
      }
      const drawn = figure(result.pedigree, options.title ?? result.title, options);
      if (mode === "json-svg" || !drawn.ok || drawn.contentType !== "image/svg+xml") return drawn;
      return { ok: true, contentType: "image/png", body: svgToPng(drawn.body, options.dpi ?? DEFAULT_PNG_DPI).png };
    }
    case "data-svg": {
      const decoded = await decodeShareFragment(`data=${input.trim()}`);
      if (!decoded.ok) {
        const why = {
          missing: "The data parameter is empty.",
          corrupt: "The data parameter cannot be read: it is cut short or not gzip and base64url.",
          invalid: "The data parameter unpacks, but is not a pedigree PedEdit can read.",
        }[decoded.reason];
        return { ok: false, error: why };
      }
      return figure(decoded.pedigree, decoded.title, options);
    }
    case "stored-svg": {
      const stored = JSON.parse(input) as { title?: string | null; data: Pedigree; layout?: unknown };
      const pedigree = readStoredPedigree(stored.data);
      // A large pedigree's saved layout spares laying it out again, as on opening it.
      restoreSavedLayout(pedigree, stored.layout);
      return figure(pedigree, stored.title, options);
    }
  }
}
