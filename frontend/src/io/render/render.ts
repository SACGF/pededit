import type { Pedigree } from "@pedigree-editor/layout-engine";
import { importPed } from "../ped";
import { importJson } from "../json/importer";
import { readStoredPedigree } from "../json/stored";
import { decodeShareFragment } from "../share/encode";
import { exportSvg } from "../svg/svgExporter";
import type { KeyPosition } from "../svg/types";
import { chartTitle } from "../../pedigree/labels";
import { restoreSavedLayout } from "../../pedigree/savedLayout";

/**
 * What the server's render API does (#38), with no Node or process code, so
 * the tests call it directly. `cli.ts` is the program Django runs. Every
 * figure is `exportSvg` with the options the export dialog passes, so the
 * server draws what the app exports.
 */

/** What each mode reads on stdin and writes on stdout. */
export type RenderMode =
  /** PED text in, the figure of one family out. */
  | "ped-svg"
  /** PedEdit JSON in (a downloaded file's envelope or a bare pedigree), the figure out. */
  | "json-svg"
  /** The value of a read-only link's `data=` (`io/share/encode.ts`) in, the figure out. */
  | "data-svg"
  /** A stored pedigree as `{title, data, layout}` in, the figure out. */
  | "stored-svg"
  /** PED text in, `{pedigrees: [{family, pedigree}], warnings}` out. */
  | "ped-json";

export const RENDER_MODES: readonly RenderMode[] = ["ped-svg", "json-svg", "data-svg", "stored-svg", "ped-json"];

/** The figure's options, as the API's query parameters give them. */
export interface RenderOptions {
  deidentify?: boolean;
  compact?: boolean;
  keyPosition?: KeyPosition;
  /** The title for PED input, which has none, and the base name of each pedigree `ped-json` makes. */
  title?: string;
  /** PED only: the family (FID) to draw. Default: the first in the file. */
  family?: string;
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
  | { ok: false; error: string; issues?: RenderIssue[] };

/** The figure, drawn as the export dialog draws it. A de-identified figure has no title. */
function figure(pedigree: Pedigree, name: string | null | undefined, options: RenderOptions): RenderOutcome {
  const svg = exportSvg(pedigree, {
    deidentify: options.deidentify,
    compact: options.compact,
    title: options.deidentify ? undefined : chartTitle(pedigree, name) || undefined,
    ...(options.keyPosition ? { keyPosition: options.keyPosition } : {}),
  });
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
    case "json-svg": {
      const result = importJson(input);
      if (result.hasErrors || !result.pedigree) {
        return {
          ok: false,
          error: "The JSON is not a pedigree PedEdit can read.",
          issues: result.issues.filter(i => i.severity === "error").map(i => ({ severity: i.severity, code: i.code, message: i.message, ...(i.path ? { path: i.path } : {}) })),
        };
      }
      return figure(result.pedigree, options.title ?? result.title, options);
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
