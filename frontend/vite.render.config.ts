import { defineConfig } from "vite";
import path from "path";

/**
 * The render API's Node program (#38): `src/io/render/cli.ts` bundled with
 * everything it imports into one file, `dist-render/render.mjs`, which Django
 * runs (`backend/api/render.py`, site config `render_script`). Built by
 * `npm -w frontend run build` after the app, and on its own by
 * `npm -w frontend run build:render`. It is not part of the app's bundle.
 */
const RENDER_OUT_DIR = path.resolve(__dirname, "dist-render");

export default defineConfig({
  // JSX by esbuild, never the development runtime, which React's production
  // build (below) lacks: the React plugin picks the runtime from NODE_ENV,
  // which is "test" when the tests build this.
  esbuild: { jsx: "automatic", jsxDev: false },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // From source, as in vite.config.ts.
      "@pedigree-editor/layout-engine": path.resolve(__dirname, "../layout-engine/src/index.ts"),
    },
  },
  // React's production build: the development one is slower and draws the same markup.
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  // Everything in the one file, so it needs no node_modules beside it.
  ssr: { noExternal: true, target: "node" },
  build: {
    ssr: path.resolve(__dirname, "src/io/render/cli.ts"),
    outDir: RENDER_OUT_DIR,
    emptyOutDir: true,
    target: "node20",
    rollupOptions: { output: { format: "es", entryFileNames: "render.mjs", inlineDynamicImports: true } },
  },
  publicDir: false,
  logLevel: "warn",
});
