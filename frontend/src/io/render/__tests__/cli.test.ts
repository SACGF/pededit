import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { build as viteBuild } from "vite";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { EXAMPLES } from "../../../data/examples";
import { FEATURE_FIXTURES } from "../../../fixtures/features";
import { chartTitle } from "../../../pedigree/labels";
import { exportSvg } from "../../svg/svgExporter";
import { exportUShapeSvg } from "../../svg/ushape/render";
import { exportPed, importPed } from "../../ped";
import { encodeShareFragment } from "../../share/encode";
import { JSON_FORMAT, JSON_VERSION } from "../../json/types";
import { withCredit } from "../render";
import { readPngDpi } from "../../svg/pngDpi";
import { deidentifyWhole } from "../../svg/deidentify";
import { imageLink, decodeShareFragment } from "../../share/encode";
import type { SvgExportOptions } from "../../svg/types";
import { EMPTY_FIGURE_SVG } from "../../svg/keyPlacement";

/*
 * The render API's program (#38) is built here, as `npm -w frontend run
 * build:render` builds it, and run with Node: what it prints must be what
 * `exportSvg` makes in the app for the same pedigree and options.
 */

const FRONTEND = resolve(__dirname, "../../../..");
let outDir = "";
let script = "";

beforeAll(async () => {
  // Inside the checkout, so render.mjs finds @resvg/resvg-js in node_modules as it does on the server.
  const cache = join(FRONTEND, "../node_modules/.cache");
  mkdirSync(cache, { recursive: true });
  outDir = mkdtempSync(join(cache, "pededit-render-"));
  await viteBuild({ configFile: join(FRONTEND, "vite.render.config.ts"), root: FRONTEND, build: { outDir }, logLevel: "error" });
  script = join(outDir, "render.mjs");
}, 60_000);

afterAll(() => {
  if (outDir) rmSync(outDir, { recursive: true, force: true });
});

function run(mode: string, input: string, options: object = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise(done => {
    const child = execFile(process.execPath, [script, mode, JSON.stringify(options)], { maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      done({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout, stderr });
    });
    child.stdin!.end(input);
  });
}

const example = (slug: string) => EXAMPLES.find(e => e.slug === slug)!;
const fixture = (slug: string) => FEATURE_FIXTURES.find(f => f.slug === slug)!.data;

/** What the export dialog makes, with its defaults. */
const appSvg = (p: Pedigree, name: string | null, options: { deidentify?: boolean; compact?: boolean } = {}) =>
  exportSvg(p, { ...options, title: options.deidentify ? undefined : chartTitle(p, name) || undefined });

describe("the render program (#38)", () => {
  it("draws a stored pedigree exactly as the app exports it", async () => {
    const cases: Array<[Pedigree, string]> = [
      [example("three-generations").data, "Three generations"],
      [example("assisted-reproduction").data, "Assisted reproduction"],
      [fixture(FEATURE_FIXTURES[0]!.slug), "Fixture"],
    ];
    const outs = await Promise.all(cases.map(([p, title]) => run("stored-svg", JSON.stringify({ title, data: p, layout: null }))));
    outs.forEach((out, i) => {
      expect(out.code, out.stderr).toBe(0);
      expect(out.stdout).toBe(appSvg(structuredClone(cases[i]![0]), cases[i]![1]));
    });
  });

  it("draws a read-only link's data and a JSON file as the app does", async () => {
    const p = example("three-generations").data;
    const fragment = await encodeShareFragment(p, "Linked family");
    const envelope = JSON.stringify({ format: JSON_FORMAT, version: JSON_VERSION, title: "Filed family", pedigree: p });
    const [fromLink, fromFile] = await Promise.all([
      run("data-svg", fragment.slice("data=".length)),
      run("json-svg", envelope, { compact: true }),
    ]);
    expect(fromLink.code, fromLink.stderr).toBe(0);
    expect(fromLink.stdout).toBe(appSvg(p, "Linked family"));
    expect(fromFile.code, fromFile.stderr).toBe(0);
    expect(fromFile.stdout).toBe(appSvg(p, "Filed family", { compact: true }));
  });

  it("draws the export dialog's image link as its preview, de-identified choices and the U shape included", async () => {
    const keepAll: SvgExportOptions = {
      deidentify: true, ageBuckets: true,
      deidentifyKeep: { evaluationDetail: true, evaluationMarks: true, onset: true, consanguinityLabels: true, textTags: true, karyotypes: true, childlessReason: true, notes: true },
    };
    const pedigrees = [...FEATURE_FIXTURES.map(f => f.data), example("three-generations").data];
    const cases: Array<{ p: Pedigree; options: SvgExportOptions }> = pedigrees.flatMap(p => [
      { p, options: { deidentify: true } }, { p, options: keepAll }, { p, options: { compact: true, keyPosition: "top-left" } },
      { p, options: { uShape: true, keyPosition: "bottom" } }, { p, options: { ...keepAll, uShape: true, uShapePartners: false } },
    ]);
    const outs = await Promise.all(cases.map(async ({ p, options }) => {
      const carried = options.deidentify ? deidentifyWhole(p, options) : p;
      const link = await imageLink("https://x", carried, options.deidentify ? "" : "Linked", {
        deidentified: options.deidentify, compact: options.compact, keyPosition: options.keyPosition,
        uShape: options.uShape, uShapePartners: options.uShapePartners,
      });
      const query = new URL(link).searchParams;
      const flags = {
        deidentified: query.has("deidentified"), compact: query.has("compact"), uShape: query.has("uShape"),
        ...(query.get("uShapePartners") === "false" ? { uShapePartners: false } : {}),
        ...(query.get("keyPosition") ? { keyPosition: query.get("keyPosition") } : {}),
      };
      return run("data-svg", query.get("data")!, flags);
    }));
    outs.forEach((out, i) => {
      const { p, options } = cases[i]!;
      expect(out.code, out.stderr).toBe(0);
      const draw = options.uShape ? exportUShapeSvg : exportSvg;
      const preview = draw(structuredClone(p), { ...options, title: options.deidentify ? undefined : chartTitle(p, "Linked") || undefined });
      expect(out.stdout, `case ${i}`).toBe(preview);
    });
    // The U-shape cases draw a U, not only the empty figure of a pedigree with nobody to descend from.
    expect(outs.filter((out, i) => cases[i]!.options.uShape && out.stdout !== EMPTY_FIGURE_SVG).length).toBeGreaterThan(4);
  });

  it("puts no name or date in a de-identified image link", async () => {
    const p = example("three-generations").data;
    const link = await imageLink("https://x", deidentifyWhole(p), "", { deidentified: true });
    const decoded = await decodeShareFragment(`data=${new URL(link).searchParams.get("data")}`);
    expect(decoded.ok).toBe(true);
    const text = JSON.stringify(decoded.ok && decoded.pedigree);
    for (const person of p.individuals) {
      if (person.name) expect(text).not.toContain(`"${person.name}"`);
      if (person.dob) expect(text).not.toContain(person.dob);
    }
  });

  it("puts no imported PED ID in a de-identified image link, and draws it as previewed", async () => {
    const ped = "Smith Arthur 0 0 1 1\nSmith Beatrice 0 0 2 1\nSmith Cedric Arthur Beatrice 1 2\nSmith Daphne Arthur Beatrice 2 1\n";
    const p = importPed(ped).pedigrees[0]!.pedigree;
    const link = await imageLink("https://x", deidentifyWhole(p), "", { deidentified: true });
    const data = new URL(link).searchParams.get("data")!;
    const decoded = await decodeShareFragment(`data=${data}`);
    const text = JSON.stringify(decoded.ok && decoded.pedigree);
    for (const name of ["Arthur", "Beatrice", "Cedric", "Daphne", "Smith"]) expect(text).not.toContain(name);
    const out = await run("data-svg", data, { deidentified: true });
    expect(out.stdout).toBe(exportSvg(p, { deidentify: true }));
  });

  it("adds the credit line under the figure only when asked", async () => {
    const p = example("three-generations").data;
    const fragment = await encodeShareFragment(p, "Linked family");
    const out = await run("data-svg", fragment.slice("data=".length), { credit: "Hosted on <pededit.com>" });
    expect(out.code, out.stderr).toBe(0);
    const plain = appSvg(p, "Linked family");
    expect(out.stdout).toBe(withCredit(plain, "Hosted on <pededit.com>"));
    const size = (svg: string) => /^<svg[^>]*?width="([\d.]+)" height="([\d.]+)"/.exec(svg)!.slice(1).map(Number);
    const [w, h] = size(plain);
    expect(size(out.stdout)).toEqual([w, h! + 16]);
    expect(out.stdout).toContain(`viewBox="0 0 ${w} ${h! + 16}"`);
    expect(out.stdout).toContain(`<rect width="${w}" height="${h! + 16}" fill="white"/>`);
    expect(out.stdout).toMatch(/<text class="credit"[^>]*>Hosted on &lt;pededit\.com&gt;<\/text>\n<\/svg>$/);
  });

  it("draws PNG from PedEdit JSON with the bundled fonts, at the resolution asked or lower to fit", async () => {
    const p = example("three-generations").data;
    const envelope = JSON.stringify({ format: JSON_FORMAT, version: JSON_VERSION, title: "Png family", pedigree: p });
    const out = await new Promise<{ code: number; stdout: Buffer }>(done => {
      const child = execFile(process.execPath, [script, "json-png", JSON.stringify({ dpi: 150 })], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
        done({ code: err ? 1 : 0, stdout });
      });
      child.stdin!.end(envelope);
    });
    expect(out.code).toBe(0);
    const png = new Uint8Array(out.stdout);
    expect(String.fromCharCode(...png.subarray(1, 4))).toBe("PNG");
    expect(readPngDpi(png)).toEqual({ x: 150, y: 150 });
    // The PNG is the SVG's size at 150 / 96.
    const svg = appSvg(p, "Png family");
    const width = Number(/width="([\d.]+)"/.exec(svg)![1]);
    expect(new DataView(png.buffer).getUint32(16)).toBe(Math.round(width * 150 / 96));
  });

  it("draws a PED family, de-identified when asked, as the app draws the import", async () => {
    const ped = exportPed(example("three-generations").data, { familyId: "F1" });
    const imported = importPed(ped).pedigrees[0]!.pedigree;
    const [plain, deidentified] = await Promise.all([
      run("ped-svg", ped, { title: "From PED" }),
      run("ped-svg", ped, { deidentify: true }),
    ]);
    expect(plain.stdout).toBe(appSvg(imported, "From PED"));
    expect(deidentified.stdout).toBe(appSvg(imported, null, { deidentify: true }));
    expect(deidentified.stdout).not.toContain("From PED");
  });

  it("turns PED into the pedigrees the import dialog makes", async () => {
    const ped = readFileSync(resolve(FRONTEND, "../test-data/ped/simple/nuclear_family.ped"), "utf-8");
    const out = await run("ped-json", ped);
    expect(out.code).toBe(0);
    const body = JSON.parse(out.stdout) as { pedigrees: Array<{ family: string; pedigree: Pedigree }> };
    expect(body.pedigrees).toEqual(importPed(ped).pedigrees.map(f => ({ family: f.familyId, pedigree: f.pedigree })));
  });

  it("refuses bad input with exit 3 and reasons for the caller, and never echoes it to stderr", async () => {
    const bad = await run("ped-svg", "Zebedee\n");
    expect(bad.code).toBe(3);
    expect(JSON.parse(bad.stdout).issues.length).toBeGreaterThan(0);
    const corrupt = await run("data-svg", "H4sIAAAA");
    expect(corrupt.code).toBe(3);
    expect(JSON.parse(corrupt.stdout).error).toMatch(/cannot be read/);
    const missingFamily = await run("ped-svg", readFileSync(resolve(FRONTEND, "../test-data/ped/simple/nuclear_family.ped"), "utf-8"), { family: "9" });
    expect(missingFamily.code).toBe(3);
    // A crash (stored data that is not a pedigree) reports the error type only.
    const crash = await run("stored-svg", JSON.stringify({ data: { individuals: "Zebedee" } }));
    expect(crash.code).toBe(1);
    expect(crash.stderr).not.toContain("Zebedee");
    for (const out of [bad, corrupt, missingFamily]) expect(out.stderr).toBe("");
  });
});
