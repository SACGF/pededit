import { defineConfig, type Plugin } from "vite";
import { cpSync } from "fs";
import path from "path";

/**
 * The render API's Node program (#38): `src/io/render/cli.ts` bundled with
 * everything it imports into one file, `dist-render/render.mjs`, which Django
 * runs (`backend/api/render.py`, site config `render_script`). Built by
 * `npm -w frontend run build` after the app, and on its own by
 * `npm -w frontend run build:render`. It is not part of the app's bundle.
 * PNG (`src/io/render/png.ts`) needs `@resvg/resvg-js`, a native module, so
 * that one stays outside the file and is loaded from node_modules, and the
 * fonts it draws with are copied to `dist-render/fonts/`.
 */
const RENDER_OUT_DIR = path.resolve(import.meta.dirname, "dist-render");

/** The fonts beside render.mjs, wherever the build writes it (the tests build into a directory of their own). */
function copyFonts(): Plugin {
  let outDir = RENDER_OUT_DIR;
  return {
    name: "pededit-render-fonts",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    writeBundle() {
      cpSync(path.resolve(import.meta.dirname, "src/io/render/fonts"), path.join(outDir, "fonts"), { recursive: true });
    },
  };
}

export default defineConfig({
  // JSX by oxc, never the development runtime, which React's production
  // build (below) lacks: the React plugin picks the runtime from NODE_ENV,
  // which is "test" when the tests build this.
  oxc: { jsx: { runtime: "automatic", development: false } },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      // From source, as in vite.config.ts.
      "@pedigree-editor/layout-engine": path.resolve(import.meta.dirname, "../layout-engine/src/index.ts"),
    },
  },
  // React's production build: the development one is slower and draws the same markup.
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  // Everything in the one file but resvg, a native module.
  ssr: { noExternal: true, external: ["@resvg/resvg-js"], target: "node" },
  plugins: [copyFonts()],
  build: {
    ssr: path.resolve(import.meta.dirname, "src/io/render/cli.ts"),
    outDir: RENDER_OUT_DIR,
    emptyOutDir: true,
    target: "node20",
    rolldownOptions: { external: ["@resvg/resvg-js"], output: { format: "es", entryFileNames: "render.mjs", codeSplitting: false } },
  },
  publicDir: false,
  logLevel: "warn",
});
