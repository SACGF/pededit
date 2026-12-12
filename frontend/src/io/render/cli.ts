import { render, RENDER_MODES, type RenderMode, type RenderOptions } from "./render";

/**
 * The renderer Django runs for the render API (#38, `backend/api/render.py`):
 *
 *   node render.mjs <mode> [options JSON] < input > output
 *
 * Built by `vite.render.config.ts` into `frontend/dist-render/render.mjs`, one
 * file with everything bundled. Exit 0: stdout is the answer. Exit 3: the
 * input was refused, and stdout is `{"error", "issues"}` for the caller.
 * Anything else is a fault. Nothing here writes pedigree content to stderr,
 * and Django logs neither stream.
 */

/** The Node globals used here, declared locally: the app's tsconfig has no Node types. */
declare const process: {
  argv: string[];
  stdin: AsyncIterable<Uint8Array>;
  stdout: { write(data: string | Uint8Array): boolean };
  stderr: { write(text: string): boolean };
  exitCode?: number;
};

/** The exit code for input refused. */
const REFUSED = 3;

async function readStdin(): Promise<string> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return new TextDecoder("utf-8").decode(await new Blob(chunks as BlobPart[]).arrayBuffer());
}

async function main(): Promise<number> {
  const [mode, optionsJson] = process.argv.slice(2);
  if (!RENDER_MODES.includes(mode as RenderMode)) {
    process.stderr.write(`usage: render.mjs <${RENDER_MODES.join("|")}> [options JSON] < input\n`);
    return 2;
  }
  const options = (optionsJson ? JSON.parse(optionsJson) : {}) as RenderOptions;
  const outcome = await render(mode as RenderMode, await readStdin(), options);
  if (!outcome.ok) {
    process.stdout.write(JSON.stringify({ error: outcome.error, issues: outcome.issues ?? [] }));
    return REFUSED;
  }
  process.stdout.write(outcome.body);
  return 0;
}

main().then(
  code => { process.exitCode = code; },
  (err: unknown) => {
    // The error's type and stack frames, never its message, which can quote the input.
    const frames = err instanceof Error ? (err.stack ?? "").split("\n").slice(1).join("\n") : "";
    process.stderr.write(`render failed: ${err instanceof Error ? err.name : "error"}\n${frames}\n`);
    process.exitCode = 1;
  },
);
