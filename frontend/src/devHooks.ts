/**
 * Dev-only handles for agent page checks (frontend/scripts/browser/).
 *
 * Loaded from main.tsx behind `import.meta.env.DEV`, so a production build
 * never includes it. An agent can read state after a click, assert node
 * positions or undo depth, and drive edits without hunting for buttons:
 *
 *   __pededit.pedigree().individuals.length
 *   __pededit.usePedigreeStore.getState().past.length
 *   __pededit.layout().people.map(n => [n.id, n.position])
 *   __pededit.check()          // render lint: [] when the canvas draws cleanly
 *   __pededit.checkExport()    // the same for the SVG export (io/svg/exportLint.ts)
 *   __pededit.problems()       // editor warnings: [] when nothing looks wrong
 *   __pededit.exportSvg({ uShape: true })   // the export as an SVG string, for shot.mjs FILE.svg
 *   __pededit.align().pos      // raw kinship2 LayoutResult
 *   __pededit.kinship().kinship("a", "b")   // kinship coefficient
 *   __pededit.kinship(undefined, { chromosome: "X" }).inbreeding("a")   // X-linked
 *   __pededit.layoutCacheStats.misses   // layouts computed since the page loaded
 */
import { usePedigreeStore } from "./store/usePedigreeStore";
import { useAppStore } from "./store/useAppStore";
import { buildScene } from "./pedigree/scene";
import type { SceneOptions } from "./pedigree/scene";
import { lintScene } from "./pedigree/renderLint";
import { lintExport } from "./io/svg/exportLint";
import { exportSvg } from "./io/svg/svgExporter";
import { exportUShapeSvg } from "./io/svg/uShapeExporter";
import { chartTitle } from "./pedigree/labels";
import { problemsOf } from "./components/problemList";
import type { SvgExportOptions } from "./io/svg/types";
import { alignPedigree, kinshipCoefficients } from "@pedigree-editor/layout-engine";
import { importPed, exportPed } from "./io/ped";
import { importJson, exportJson } from "./io/json";
import { EXAMPLES } from "./data/examples";
import { layoutCacheStats } from "./pedigree/layoutCache";
import type { KinshipOptions, Pedigree } from "@pedigree-editor/layout-engine";

/** The canvas reads compact mode from localStorage at mount and writes it on toggle. */
function canvasOptions(): SceneOptions {
  try { return { compact: localStorage.getItem("compactLayout") === "true" }; } catch { return {}; }
}

const hooks = {
  usePedigreeStore,
  useAppStore,
  buildScene,
  importPed,
  exportPed,
  importJson,
  exportJson,
  lintScene,
  EXAMPLES,
  /** Commit the dev server was serving when this page loaded (see vite.config.ts). */
  commit: __PEDEDIT_COMMIT__,
  /** How often the layout was computed (`misses`) or reused since the page loaded (#189, #257). */
  layoutCacheStats,
  /** The pedigree currently in the editor. */
  pedigree: (): Pedigree => usePedigreeStore.getState().getPedigree(),
  /**
   * The scene for a pedigree (default: the current one), as the canvas
   * draws it, including compact mode: `people` (each with `individual`,
   * `glyph` and `position`, the symbol's centre), `couples`, `sibships`,
   * `duplicates`, `assisted`, `bounds`. Override with options.
   */
  layout: (pedigree?: Pedigree, options?: SceneOptions) =>
    buildScene(pedigree ?? usePedigreeStore.getState().getPedigree(), { ...canvasOptions(), ...options }),
  /** The raw kinship2 LayoutResult (alignPedigree) for a pedigree, default the current one. */
  align: (pedigree?: Pedigree) => alignPedigree(pedigree ?? usePedigreeStore.getState().getPedigree()),
  /** Kinship and inbreeding coefficients: `.kinship(a, b)` and `.inbreeding(id)`; `{ chromosome: "X" }` for X-linked. */
  kinship: (pedigree?: Pedigree, options?: KinshipOptions) =>
    kinshipCoefficients(pedigree ?? usePedigreeStore.getState().getPedigree(), options),
  /**
   * Render lint (pedigree/renderLint.ts): lines through symbols, lines to
   * missing nodes, children with no parent line, and so on. [] means clean.
   */
  check: (pedigree?: Pedigree, options?: SceneOptions) => {
    const p = pedigree ?? usePedigreeStore.getState().getPedigree();
    // With the chart title the canvas draws.
    const title = chartTitle(p, useAppStore.getState().activeTitle) || undefined;
    return lintScene(p, buildScene(p, { ...canvasOptions(), ...options }), { title });
  },
  /**
   * Export lint (io/svg/exportLint.ts): that the standard SVG export (and so
   * PNG and PDF) holds the drawing and composes the figure cleanly, plus the
   * render lint on a de-identified figure, whose text is not the canvas's
   * (the plain one draws the canvas's scene, which `check()` covers). [] means clean.
   */
  checkExport: (pedigree?: Pedigree, options?: SvgExportOptions) => {
    const p = pedigree ?? usePedigreeStore.getState().getPedigree();
    // With the chart title the export dialog would draw; none when de-identified.
    const title = options?.deidentify ? undefined : chartTitle(p, useAppStore.getState().activeTitle) || undefined;
    return lintExport(p, { ...canvasOptions(), title, ...options }, { drawing: !!options?.deidentify });
  },
  /** The SVG export of the current pedigree (save it and `shot.mjs FILE.svg` to look at it). */
  exportSvg: (options?: SvgExportOptions) => {
    const p = usePedigreeStore.getState().getPedigree();
    return (options?.uShape ? exportUShapeSvg : exportSvg)(p, { ...canvasOptions(), ...options });
  },
  /** Editor warnings (pedigree/validation.ts), without the fix functions so they print as JSON. */
  problems: (pedigree?: Pedigree) =>
    problemsOf(pedigree ?? usePedigreeStore.getState().getPedigree()).all.map(({ fix, moreFixes, ...p }) => ({
      ...p, ...(fix ? { fix: fix.label } : {}), ...(moreFixes ? { moreFixes: moreFixes.map(f => f.label) } : {}),
    })),
  /** Replace the editor's pedigree (clears undo history). */
  load: (pedigree: Pedigree) => usePedigreeStore.getState().initialize(pedigree),
};

declare global {
  /** Set by the pededit-served-commit plugin in vite.config.ts at server start. */
  const __PEDEDIT_COMMIT__: { commit: string; branch: string; dirty: number; root: string } | null;
  interface Window {
    __pededit?: typeof hooks;
  }
}

window.__pededit = hooks;
