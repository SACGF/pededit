// Shared plumbing for the agent page checks: argument parsing, the localhost
// guard, launching chromium, the agent login, fixture routing, collecting
// what the page complained about, and mapping frames back to source files.
// See README.md in this directory.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BACKEND_DIR, SECRET_KEY_FILE, backendEnv, backendPython } from "./checkout.mjs";

const major = Number(process.versions.node.split(".")[0]);
if (major < 20) {
  console.error(`page check: Node ${process.versions.node} is too old, playwright needs Node 20+.`);
  process.exit(2);
}

const { chromium } = await import("playwright");

export const BROWSER_DIR = path.dirname(fileURLToPath(import.meta.url));
export const FRONTEND_DIR = path.resolve(BROWSER_DIR, "../..");
export const REPO_ROOT = path.resolve(FRONTEND_DIR, "..");
export const CACHE_DIR = path.join(REPO_ROOT, "node_modules", ".cache", "pededit-browser");
export const DEFAULT_BASE = process.env.PEDEDIT_BASE ?? "http://localhost:5173";
export const FIXTURE_ID = "fixture";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

// Defaults of the common timing and size flags, as COMMON_HELP states them.
/** --wait: after network idle, for React Flow to lay out. */
export const DEFAULT_WAIT_MS = 1500;
/** --step-wait: after each step. */
export const DEFAULT_STEP_WAIT_MS = 300;
/** --timeout: how long a step waits for its element. */
export const DEFAULT_STEP_TIMEOUT_MS = 5000;
/** --viewport. */
export const DEFAULT_VIEWPORT = "1440x900";

/** How long waitForSaved waits: auto-save is a 2 s debounce, then the request. */
export const SAVED_TIMEOUT_MS = 8000;
/** Is anything listening: assertServerUp and the /__pededit/commit question. */
const SERVER_PROBE_TIMEOUT_MS = 3000;
/** A GET the dev servers answer from memory: the token check, a source map. */
const FETCH_TIMEOUT_MS = 5000;
/** A POST or DELETE of a pedigree through the real API. */
const API_WRITE_TIMEOUT_MS = 10_000;
const NETWORK_IDLE_TIMEOUT_MS = 10_000;
const GOTO_TIMEOUT_MS = 30_000;
/** How long closeBrowser waits for chromium before giving up on it. */
const BROWSER_CLOSE_TIMEOUT_MS = 5000;
/** Mouse moves a --drag is made of, so the page sees a drag and not a jump. */
const DRAG_MOUSE_STEPS = 12;

// ── Arguments ────────────────────────────────────────────────────────────────

/**
 * The interaction steps, run in order after the page settles (runSteps), for
 * the tools that take them. `value` is what the flag takes (null: nothing);
 * the flags, their help, parseArgs, runSteps and the flows' step methods all
 * come from this table. `run(page, step, c)` does the step: `c` holds the
 * run's options (timeout, first, wait, downloadDir), `opts` for target(),
 * and `record`, the step's entry in findings.steps, for what it reports.
 */
const STEPS = {
  click: { value: "SEL", help: "Click the element.",
    run: async (page, step, c) => (await target(page, step.arg, c.opts)).click({ timeout: c.timeout }) },
  dblclick: { value: "SEL", help: "Double-click it.",
    run: async (page, step, c) => (await target(page, step.arg, c.opts)).dblclick({ timeout: c.timeout }) },
  "right-click": { value: "SEL", help: "Right-click (contextmenu), e.g. a node for its menu.", run: rightClickStep },
  hover: { value: "SEL", help: "Move the mouse over it.",
    run: async (page, step, c) => (await target(page, step.arg, c.opts)).hover({ timeout: c.timeout }) },
  "wait-for": { value: "SEL", help: "Wait until one is visible.",
    run: (page, step, c) => target(page, step.arg, { ...c.opts, first: true }) },
  press: { value: "KEY", help: "A key or chord, e.g. Delete, Control+z.",
    run: (page, step) => page.keyboard.press(step.arg) },
  "key-down": { value: "KEY", help: "Hold a key (Shift, Control, Meta) for the clicks and\ndrags that follow; shift-click is\n--key-down Shift --click SEL --key-up Shift.",
    run: (page, step) => page.keyboard.down(step.arg) },
  "key-up": { value: "KEY", help: "Release it.",
    run: (page, step) => page.keyboard.up(step.arg) },
  fill: { value: "'SEL=>TEXT'", help: "Type into an input (replaces its value).", run: fillStep },
  select: { value: "'SEL=>V'", help: "Choose an option of a native <select> by value or label.", run: selectStep },
  choose: { value: "'SEL=>TEXT'", help: "Click SEL (a Radix popover or menu trigger, such as the\nmore menu \"···\" or Export), then the item in the\npopover, menu or listbox it opened whose text (or first\nline, or title) is TEXT; a unique substring also works.", run: chooseStep },
  drag: { value: "'SEL=>DX,DY'", help: "Drag an element by DX,DY screen pixels.", run: dragStep },
  upload: { value: "'SEL=>FILE'", help: "Set a file input, or click SEL and answer the file chooser.", run: uploadStep },
  download: { value: "'SEL[=>PATH]'", help: "Click SEL and save the download (default\n<--out-dir or frontend/test-output/browser/downloads>/<name>).", run: downloadStep },
  reload: { value: null, help: "Wait for auto-save to finish, then reload the page.", run: reloadStep },
  sleep: { value: "MS", help: "Wait MS milliseconds.",
    run: (page, step) => {
      const ms = Number(step.arg);
      if (!Number.isFinite(ms)) throw new UsageError(`--sleep wants milliseconds, got ${step.arg}`);
      return page.waitForTimeout(ms);
    } },
  "mouse-away": { value: null, help: "Move the mouse to the page corner (hides hover toolbars).",
    run: page => page.mouse.move(1, 1) },
};

/** The step kinds, in the order of the help: "click", "right-click", ... */
export const STEP_KINDS = Object.keys(STEPS);

/** One option of a help text: the flag, then its help, continuation lines indented under it. */
const HELP_INDENT = 2;
/** Width of the flag column, as COMMON_HELP is typed. */
const HELP_FLAG_WIDTH = 19;
/** Where the help text starts: indent, flag column, one space. */
const HELP_TEXT_COLUMN = HELP_INDENT + HELP_FLAG_WIDTH + 1;
const helpRow = (flag, help) => {
  const [first, ...rest] = help.split("\n");
  return [`${" ".repeat(HELP_INDENT)}${flag.padEnd(HELP_FLAG_WIDTH)} ${first}`, ...rest.map(l => `${" ".repeat(HELP_TEXT_COLUMN)}${l}`)].join("\n");
};

/** Flags shared by every tool: name -> kind ("bool" | "string" | "number" | "multi"). */
const COMMON_FLAGS = {
  json: "bool",
  wait: "number",
  timeout: "number",
  "step-wait": "number",
  fixture: "multi",
  "fixture-via-api": "bool",
  "no-persist-check": "bool",
  cleanup: "bool",
  keep: "bool",
  "local-storage": "multi",
  first: "bool",
  "out-dir": "string",
  "as-agent": "bool",
  "allow-remote": "bool",
  viewport: "string",
  verbose: "bool",
  help: "bool",
};

/**
 * Parse argv into { positional, flags, steps }. A tool accepts only its own
 * flags (`extraFlags`), the common ones unless `common` is false, and the
 * steps when `steps` is true; anything else is a usage error. Step flags keep
 * their order relative to each other so `--click A --press Delete --click B`
 * runs in that order.
 */
export function parseArgs(argv, extraFlags = {}, { common = true, steps: takesSteps = false } = {}) {
  const kinds = { ...(common ? COMMON_FLAGS : { help: "bool" }), ...extraFlags };
  const isStep = name => takesSteps && Object.hasOwn(STEPS, name);
  const positional = [];
  const flags = {};
  const steps = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h") { flags.help = true; continue; }
    if (!arg.startsWith("--")) { positional.push(arg); continue; }
    let name = arg.slice(2);
    let value;
    const eq = name.indexOf("=");
    if (eq >= 0 && !isStep(name.slice(0, eq)) && kinds[name.slice(0, eq)]) {
      value = name.slice(eq + 1);
      name = name.slice(0, eq);
    }
    const takeValue = () => {
      if (value !== undefined) return value;
      if (i + 1 >= argv.length) throw new UsageError(`--${name} needs a value`);
      return argv[++i];
    };
    if (isStep(name)) {
      steps.push({ kind: name, arg: STEPS[name].value === null ? null : takeValue() });
      continue;
    }
    const kind = kinds[name];
    if (!kind) throw new UsageError(`unknown flag --${name}`);
    if (kind === "bool") flags[name] = true;
    else if (kind === "number") {
      const n = Number(takeValue());
      if (!Number.isFinite(n)) throw new UsageError(`--${name} needs a number`);
      flags[name] = n;
    } else if (kind === "multi") (flags[name] ??= []).push(takeValue());
    else flags[name] = takeValue();
  }
  return { positional, flags, steps };
}

export class UsageError extends Error {}

export const COMMON_HELP = `
Common options:
  --fixture SPEC      Serve a pedigree at /p/fixture without the backend. SPEC is
                      a .json Pedigree or JSON export, a .ped file
                      (optionally FILE.ped#FAMID), example:N / example:LABEL
                      from src/data/examples.ts, or fixture:SLUG from
                      src/fixtures/features.ts. The URL defaults to /p/fixture.
  --fixture-via-api   POST each fixture through the real API (Django running)
                      and open /p/<id> instead. Afterwards the harness checks
                      persistence: what was POSTed against what loaded, and the
                      editor's pedigree before and after a reload. Turn the
                      reload check off with --no-persist-check.
                      A clean run then deletes the pedigrees it POSTed; one
                      with findings keeps them and prints /p/<id> to open.
  --cleanup           With --fixture-via-api: delete them even with findings.
  --keep              With --fixture-via-api: never delete them.
                      Pedigrees owned by claude_agent (--as-agent) are kept.
  --local-storage K=V Seed localStorage before the first load (repeatable),
                      e.g. compactLayout=true. Reloads keep the app's own writes.
  --as-agent          Sign in as the claude_agent user (needs Django running).
Timing and output:
  --out-dir DIR       Where downloads (and shot.mjs PNGs) go.
  --wait MS           Extra wait after network idle (default ${DEFAULT_WAIT_MS}).
  --step-wait MS      Wait after each step (default ${DEFAULT_STEP_WAIT_MS}).
  --timeout MS        How long a step waits for its element (default ${DEFAULT_STEP_TIMEOUT_MS}).
  --first             Let a step selector match several visible elements and
                      use the first, instead of failing the step.
  --viewport WxH      Browser size (default ${DEFAULT_VIEWPORT}).
  --json              Machine-readable output.
  --verbose           Full stacks and messages in the text report.
  --allow-remote      Allow a non-localhost URL. Never point this at pededit.com.
URLs may be paths (/p/fixture) and are resolved against ${DEFAULT_BASE}
(override with PEDEDIT_BASE).`;

/** Help for the steps, for the tools that take them (parseArgs with steps: true). */
export const STEPS_HELP = `
Steps, run in order after load (a step whose element never appears, is
disabled, or matches several visible elements is reported, not skipped):
${Object.entries(STEPS).map(([name, s]) => helpRow(s.value === null ? `--${name}` : `--${name} ${s.value}`, s.help)).join("\n")}`;

// ── URL guard ────────────────────────────────────────────────────────────────

export function resolveTarget(target, { allowRemote = false } = {}) {
  const url = new URL(target, DEFAULT_BASE);
  if (!LOCAL_HOSTS.has(url.hostname) && !allowRemote) {
    throw new UsageError(
      `refusing to drive ${url.origin}: page checks run against a local dev server only ` +
      `(pass --allow-remote if you really mean it, never for pededit.com)`,
    );
  }
  return url.toString();
}

/** The dev server the tools drive (PEDEDIT_BASE), refused unless it is local. */
export function baseUrl({ allowRemote = false } = {}) {
  return resolveTarget("/", { allowRemote }).replace(/\/$/, "");
}

export async function assertServerUp(url) {
  const origin = new URL(url).origin;
  try {
    await fetch(origin, { signal: AbortSignal.timeout(SERVER_PROBE_TIMEOUT_MS) });
  } catch {
    throw new UsageError(
      `nothing is listening on ${origin}. Start the dev servers with ` +
      `\`node frontend/scripts/browser/servers.mjs up\` (add --frontend-only when using --fixture).`,
    );
  }
}

// ── Browser ──────────────────────────────────────────────────────────────────

export function parseViewport(spec) {
  const m = /^(\d+)x(\d+)$/.exec(spec ?? DEFAULT_VIEWPORT);
  if (!m) throw new UsageError(`--viewport wants WIDTHxHEIGHT, got ${spec}`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

export async function launchBrowser() {
  try {
    return await chromium.launch();
  } catch (e) {
    throw new UsageError(
      `chromium did not start (${String(e.message).split("\n")[0]}). ` +
      "Install it with `npx -w frontend playwright install chromium-headless-shell`.",
    );
  }
}

/**
 * A fresh context; with asAgent, localStorage carries a JWT pair for claude_agent
 * (asAgent "throwaway": for claude_agent_throwaway, an account a flow may delete, #183).
 * `device` is passed to playwright as it is (hasTouch, isMobile, userAgent: phone.mjs).
 */
export async function newContext(browser, { asAgent = false, viewport, deviceScaleFactor = 1, localStorage: seed = [], device = {} } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor, acceptDownloads: true, ...device });
  if (seed.length) {
    const pairs = seed.map(kv => {
      const eq = kv.indexOf("=");
      if (eq < 1) throw new UsageError(`--local-storage wants KEY=VALUE, got ${kv}`);
      return [kv.slice(0, eq), kv.slice(eq + 1)];
    });
    // Once per tab (sessionStorage survives reloads), so a value the app
    // writes during the run is not put back by a --reload.
    // Storage throws on opaque-origin documents (about:blank and the like,
    // seen with --fixture-via-api), so skip those instead of reporting it
    // as the app's uncaught error.
    await context.addInitScript(pairs => {
      try {
        if (sessionStorage.getItem("__pededit_seeded")) return;
        for (const [k, v] of pairs) localStorage.setItem(k, v);
        sessionStorage.setItem("__pededit_seeded", "1");
      } catch { /* no storage in this document */ }
    }, pairs);
  }
  if (asAgent) {
    const tokens = mintAgentTokens({ throwaway: asAgent === "throwaway" });
    await assertAgentTokensAccepted(tokens);
    context.agentTokens = tokens;
    // Only seed when absent so a token the app refreshes mid-run survives reloads.
    await context.addInitScript(({ access, refresh }) => {
      if (!localStorage.getItem("access_token")) {
        localStorage.setItem("access_token", access);
        localStorage.setItem("refresh_token", refresh);
      }
    }, tokens);
  }
  return context;
}

/**
 * Stop when the running Django rejects the agent's tokens, instead of
 * running the page signed out (#191). They are signed with the main checkout's
 * `backend/secret_key.txt` (also from a worktree, `checkout.mjs`), so a
 * server started with another key does not accept them. A server that is
 * not up is left for the other checks to report.
 */
async function assertAgentTokensAccepted(tokens, base = DEFAULT_BASE) {
  let res;
  try {
    res = await fetch(new URL("/api/auth/me/", base), {
      headers: { Authorization: `Bearer ${tokens.access}` }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch { return; }
  if (res.status === 401) {
    throw new UsageError(`the server at ${base} rejected the agent's token (401 from /api/auth/me/). `
      + `It was minted with ${displayPath(SECRET_KEY_FILE)}; that Django signs with a different key, such as `
      + "a checkout's own backend/secret_key.txt or a DJANGO_SECRET_KEY of its own. From a worktree, serve it with "
      + "`servers.mjs up --here` (README, \"Working in a git worktree\").");
  }
}

export function mintAgentTokens({ throwaway = false } = {}) {
  const [cmd, ...pre] = backendPython();
  const out = spawnSync(cmd, [...pre, "manage.py", "agent_token", ...(throwaway ? ["--throwaway"] : [])], { cwd: BACKEND_DIR, env: backendEnv(), encoding: "utf8" });
  if (out.status !== 0) {
    throw new UsageError(`manage.py agent_token failed: ${(out.stderr || out.error?.message || "").trim()}`);
  }
  return JSON.parse(out.stdout.trim().split("\n").pop());
}

// ── Fixtures ─────────────────────────────────────────────────────────────────

/**
 * Load a fixture spec into { label, title, pedigree }. PED files and examples go
 * through the app's own code (served by Vite) in a throwaway page, so the
 * conversion is exactly what an import in the editor would produce.
 */
export async function loadFixture(spec, context, base) {
  if (spec.startsWith("example:")) {
    const key = spec.slice("example:".length);
    const { examples } = await inApp(context, base, async () => {
      const { EXAMPLES } = await import("/src/data/examples.ts");
      return { examples: EXAMPLES.map(e => ({ label: e.label, data: e.data })) };
    });
    const ex = /^\d+$/.test(key)
      ? examples[Number(key)]
      : examples.find(e => e.label.toLowerCase() === key.toLowerCase()) ??
        examples.find(e => e.label.toLowerCase().includes(key.toLowerCase()));
    if (!ex) {
      throw new UsageError(`no example matches "${key}". Examples: ${examples.map((e, i) => `${i}:${e.label}`).join(", ")}`);
    }
    return { label: spec, title: ex.label, pedigree: ex.data, warnings: [] };
  }

  if (spec.startsWith("fixture:")) {
    // Feature fixtures (#140, src/fixtures/features.ts): dense test pedigrees, by slug.
    const key = spec.slice("fixture:".length);
    const fixtures = await inApp(context, base, async () => {
      const { FEATURE_FIXTURES } = await import("/src/fixtures/features.ts");
      return FEATURE_FIXTURES.map(f => ({ slug: f.slug, label: f.label, data: f.data }));
    });
    const fx = fixtures.find(f => f.slug === key);
    if (!fx) throw new UsageError(`no feature fixture "${key}". Fixtures: ${fixtures.map(f => f.slug).join(", ")}`);
    return { label: spec, title: fx.label, pedigree: fx.data, warnings: [] };
  }

  const [file, famId] = spec.split("#");
  const abs = path.resolve(process.cwd(), file);
  if (!existsSync(abs)) throw new UsageError(`fixture ${file} does not exist`);
  const text = readFileSync(abs, "utf8");
  const title = path.basename(file) + (famId ? `#${famId}` : "");

  if (/\.ped$/i.test(file) || /\.txt$/i.test(file)) {
    const result = await inApp(context, base, async ({ text }) => {
      const { importPed } = await import("/src/io/ped/index.ts");
      return importPed(text);
    }, { text });
    if (result.hasErrors || result.pedigrees.length === 0) {
      const issues = result.issues.filter(i => i.severity === "error").map(i => i.message).slice(0, 5);
      throw new UsageError(`${file} did not import: ${issues.join("; ") || "no families"}`);
    }
    const fam = famId ? result.pedigrees.find(p => p.familyId === famId) : result.pedigrees[0];
    if (!fam) {
      throw new UsageError(`${file} has no family ${famId}. Families: ${result.pedigrees.map(p => p.familyId).join(", ")}`);
    }
    // Warnings do not stop an import in the app either; report them so a
    // nonsense import does not look clean.
    const warnings = result.issues.filter(i => i.severity === "warning").map(i => i.message);
    return { label: spec, title, pedigree: fam.pedigree, warnings };
  }

  // JSON: a bare Pedigree, the app's JSON export envelope ({format, pedigree}),
  // or an API payload ({title, data}). The first two go through the app's importJson.
  let json;
  try { json = JSON.parse(text); } catch (e) { throw new UsageError(`${file} is not JSON: ${e.message}`); }
  if (json && typeof json === "object" && json.data?.individuals && !json.individuals) {
    return { label: spec, title: json.title ?? title, pedigree: json.data, warnings: [] };
  }
  const result = await inApp(context, base, async ({ text }) => {
    const { importJson } = await import("/src/io/json/index.ts");
    return importJson(text);
  }, { text });
  if (result.hasErrors || !result.pedigree) {
    const issues = result.issues.filter(i => i.severity === "error").map(i => `${i.path}: ${i.message}`).slice(0, 5);
    throw new UsageError(`${file} did not import as pedigree JSON: ${issues.join("; ")}`);
  }
  const warnings = result.issues.filter(i => i.severity === "warning")
    .map(i => (i.path && !i.message.startsWith(i.path) ? `${i.path}: ${i.message}` : i.message));
  return { label: spec, title: result.title ?? title, pedigree: result.pedigree, warnings };
}

/** Run fn inside a blank same-origin page so it can import app modules from Vite. */
export async function inApp(context, base, fn, arg) {
  const page = await context.newPage();
  try {
    const blank = new URL("/__pededit_fixture_loader__", base).toString();
    // Vite's React preamble, as index.html has it: modules that import .tsx
    // (the exports draw with the chart components, #139) refuse to load
    // without it in the dev server.
    const preamble = `<script type="module">
import RefreshRuntime from "/@react-refresh";
RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$ = () => {};
window.$RefreshSig$ = () => (type) => type;
window.__vite_plugin_react_preamble_installed__ = true;
</script>`;
    await page.route(blank, route => route.fulfill({ contentType: "text/html", body: `<!doctype html><title>loader</title>${preamble}` }));
    await page.goto(blank);
    return await page.evaluate(fn, arg);
  } finally {
    await page.close();
  }
}

/**
 * Answer /api/pedigrees/fixture/ from memory: GET returns the fixture, PATCH
 * (auto-save) merges into it, so the editor runs without Django.
 */
export async function routeFixture(page, fixture, { layout = null } = {}) {
  const now = new Date().toISOString();
  const record = { id: FIXTURE_ID, title: fixture.title, data: fixture.pedigree, layout, created: now, updated: now };
  await page.route(new RegExp(`/api/pedigrees/${FIXTURE_ID}/?(\\?.*)?$`), async route => {
    const method = route.request().method();
    if (method === "PATCH" || method === "PUT") {
      Object.assign(record, route.request().postDataJSON() ?? {}, { updated: new Date().toISOString() });
    }
    if (method === "DELETE") return route.fulfill({ status: 204 });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(record) });
  });
  return record;
}

/**
 * POST a fixture through the real API (via Vite's /api proxy) and return the
 * record, so the editor loads it from Django at /p/<id>. Anonymous unless
 * tokens are given.
 */
export async function postFixture(fixture, base, tokens = null) {
  const headers = { "Content-Type": "application/json" };
  if (tokens) headers.Authorization = `Bearer ${tokens.access}`;
  let res;
  try {
    res = await fetch(new URL("/api/pedigrees/", base), {
      method: "POST", headers, body: JSON.stringify({ title: fixture.title, data: fixture.pedigree }),
      signal: AbortSignal.timeout(API_WRITE_TIMEOUT_MS),
    });
  } catch (e) {
    throw new UsageError(`--fixture-via-api: POST /api/pedigrees/ failed (${e.message}); is Django up? \`servers.mjs up\``);
  }
  if (!res.ok) throw new UsageError(`--fixture-via-api: POST /api/pedigrees/ -> ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

// ── Collecting what the page complained about ────────────────────────────────

const IGNORED_REQUEST = /\/favicon\.ico(\?|$)/;
// Chromium logs every 4xx/5xx as a console error too; those are reported as requests.
const DUPLICATE_CONSOLE = /^Failed to load resource: /;
// Console messages that appear on every page and say nothing about the change
// being checked. They are counted in the summary, never silently dropped.
const KNOWN_NOISE = [
  // PedigreeCanvas sets proOptions.hideAttribution; React Flow warns about it on every load.
  /^\[React Flow\]: It seems like you are hiding the attribution/,
  /^React Flow: It seems like you are hiding the attribution/,
];

export function collect(page) {
  const findings = {
    pageErrors: [], console: [], requests: [], steps: [], writes: [], ignored: 0,
    fixtureWarnings: [], render: [], persist: [], persistDefaults: [],
  };
  page.on("request", req => {
    const u = new URL(req.url());
    if (req.method() === "GET" || req.method() === "HEAD" || req.method() === "OPTIONS") return;
    if (!u.pathname.startsWith("/api/") || u.pathname.startsWith(`/api/pedigrees/${FIXTURE_ID}`)) return;
    findings.writes.push(`${req.method()} ${u.pathname}`);
  });
  page.on("pageerror", err => {
    // React 18 dev reports an event-handler error twice; count repeats instead.
    const stack = err.stack ?? String(err);
    const prev = findings.pageErrors.find(e => e.stack === stack);
    if (prev) { prev.count++; return; }
    findings.pageErrors.push({ message: err.message, stack, count: 1 });
  });
  page.on("console", msg => {
    const type = msg.type();
    if (type !== "error" && type !== "warning") return;
    const text = msg.text();
    if (DUPLICATE_CONSOLE.test(text)) return;
    if (KNOWN_NOISE.some(re => re.test(text))) { findings.ignored++; return; }
    const loc = msg.location();
    const prev = findings.console.find(c => c.type === type && c.text === text);
    if (prev) { prev.count++; return; }
    findings.console.push({
      type,
      text,
      // Console locations are 0-based; stack frames are 1-based. Store 1-based.
      location: loc?.url ? { url: loc.url, line: loc.lineNumber + 1, column: loc.columnNumber + 1 } : null,
      count: 1,
    });
  });
  page.on("requestfailed", req => {
    if (IGNORED_REQUEST.test(req.url())) return;
    findings.requests.push({ method: req.method(), url: req.url(), status: null, error: req.failure()?.errorText ?? "failed" });
  });
  page.on("response", res => {
    if (res.status() < 400 || IGNORED_REQUEST.test(res.url())) return;
    findings.requests.push({ method: res.request().method(), url: res.url(), status: res.status(), error: null });
  });
  return findings;
}

/** networkidle is not "rendered": React Flow lays out on animation frames after idle. */
export async function settle(page, ms) {
  await page.waitForLoadState("networkidle", { timeout: NETWORK_IDLE_TIMEOUT_MS }).catch(() => {});
  if (ms > 0) await page.waitForTimeout(ms);
}

export async function gotoAndSettle(page, url, waitMs) {
  const response = await page.goto(url, { waitUntil: "networkidle", timeout: GOTO_TIMEOUT_MS }).catch(async e => {
    // networkidle can time out on a busy page; fall back to load.
    if (/Timeout/.test(e.message)) return page.goto(url, { waitUntil: "load" });
    throw e;
  });
  if (waitMs > 0) await page.waitForTimeout(waitMs);
  return response;
}

/**
 * A step's selector and value: `sel` and `value` when the step was built
 * with them (flows.mjs, so a value may hold "=>"), else split from
 * 'SEL=>VALUE'. The value is optional when allowMissing.
 */
function splitArrow(step, { allowMissing = false } = {}) {
  if (step.sel !== undefined) {
    if (step.value == null && !allowMissing) throw new UsageError(`--${step.kind} needs a value`);
    return [step.sel, step.value ?? null];
  }
  const sep = step.arg.lastIndexOf("=>");
  if (sep < 0) {
    if (allowMissing) return [step.arg, null];
    throw new UsageError(`--${step.kind} wants 'SELECTOR=>VALUE', got ${step.arg}`);
  }
  return [step.arg.slice(0, sep), step.arg.slice(sep + 2)];
}

class StepError extends Error {}

/**
 * The one visible element a step acts on. Fails the step, instead of acting
 * on a hidden or stale copy, when nothing visible appears, when several
 * visible elements match (unless --first), or when the element is disabled.
 */
async function target(page, selector, { timeout, first, mayBeHidden = false }) {
  const all = page.locator(selector);
  if (mayBeHidden) {
    await all.first().waitFor({ state: "attached", timeout }).catch(() => {
      throw new StepError(`never found within ${timeout} ms, so its JS never ran`);
    });
    return all.first();
  }
  const visible = all.filter({ visible: true });
  try {
    await visible.first().waitFor({ timeout });
  } catch {
    const hidden = await all.count();
    throw new StepError(hidden
      ? `found ${hidden} element(s) but none visible within ${timeout} ms, so its JS never ran`
      : `never found within ${timeout} ms, so its JS never ran`);
  }
  const n = await visible.count();
  if (n > 1 && !first) {
    throw new StepError(`matched ${n} visible elements; make the selector specific (or pass --first to take the first)`);
  }
  const el = visible.first();
  // A control can show disabled for a moment, e.g. the toolbar while a new pedigree loads.
  const handle = await el.elementHandle();
  const enabled = await page.waitForFunction(e => !e.disabled, handle, { timeout }).then(() => true, () => false);
  if (!enabled) throw new StepError(`found but disabled for ${timeout} ms`);
  return el;
}

/** Containers Radix renders in a portal: popovers, menus, select listboxes. */
const POPUP = '[data-radix-popper-content-wrapper], [role="menu"], [role="listbox"]';
const POPUP_ITEM = 'button, a[href], label, [role="option"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]';

/**
 * After a trigger was clicked: click the item whose text matches in the
 * popover, menu or listbox that opened. Exact text, first line or title wins
 * over a substring; several matches fail unless --first, and so does a
 * disabled item. Returns the text of what was clicked.
 */
async function chooseItem(page, text, { timeout, first }) {
  const popup = page.locator(POPUP).filter({ visible: true });
  try {
    await popup.first().waitFor({ timeout });
  } catch {
    throw new StepError(`opened no popover, menu or listbox within ${timeout} ms`);
  }
  const items = popup.locator(POPUP_ITEM).filter({ visible: true });
  const infos = await items.evaluateAll(els => els.map(e => ({
    text: (e.innerText ?? "").trim().replace(/\s+\n/g, "\n"),
    title: e.getAttribute("title") ?? "",
    disabled: !!e.disabled || e.getAttribute("aria-disabled") === "true" || e.hasAttribute("data-disabled"),
  })));
  const want = text.trim().toLowerCase();
  const norm = s => s.trim().toLowerCase();
  const exact = infos.flatMap((it, i) =>
    [it.text, it.text.split("\n")[0], it.title].some(s => norm(s) === want) ? [i] : []);
  const loose = exact.length ? exact : infos.flatMap((it, i) => (norm(it.text).includes(want) ? [i] : []));
  if (!loose.length) {
    const shown = infos.map(it => JSON.stringify(it.text.split("\n")[0] || it.title)).filter(s => s !== '""');
    throw new StepError(`opened a popup with no item ${JSON.stringify(text)}; items: ${shown.slice(0, 25).join(", ") || "(none)"}`);
  }
  if (loose.length > 1 && !first) {
    throw new StepError(`matched ${loose.length} items (${loose.map(i => JSON.stringify(infos[i].text.split("\n")[0])).join(", ")}); make TEXT specific or pass --first`);
  }
  const i = loose[0];
  if (infos[i].disabled) throw new StepError(`item ${JSON.stringify(infos[i].text.split("\n")[0])} is disabled${infos[i].title ? ` (${infos[i].title})` : ""}`);
  await items.nth(i).click({ timeout });
  return infos[i].text.split("\n")[0] || infos[i].title;
}

/** Auto-save is a 2 s debounce; wait for the editor to report a clean store. */
export async function waitForSaved(page, timeout = SAVED_TIMEOUT_MS) {
  return page.waitForFunction(
    () => !window.__pededit || !window.__pededit.usePedigreeStore.getState().isDirty,
    null, { timeout },
  ).then(() => true, () => false);
}

/**
 * Right-click. A straight couple line is an SVG group with a zero-height
 * box, which Playwright never calls visible: right-click its centre.
 */
async function rightClickStep(page, step, c) {
  const flat = page.locator(step.arg).first();
  const box = (await flat.count())
    ? await flat.evaluate(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })
    : null;
  if (box && box.width > 0 && box.height === 0) {
    await page.mouse.click(box.x + box.width / 2, box.y, { button: "right" });
  } else {
    await (await target(page, step.arg, c.opts)).click({ button: "right", timeout: c.timeout });
  }
}

async function fillStep(page, step, c) {
  const [sel, text] = splitArrow(step);
  await (await target(page, sel, c.opts)).fill(text, { timeout: c.timeout });
}

async function selectStep(page, step, c) {
  const [sel, value] = splitArrow(step);
  const el = await target(page, sel, c.opts);
  const options = await el.evaluate(e => [...(e.options ?? [])].map(o => [o.value, o.label]), null, { timeout: c.timeout }).catch(() => null);
  if (!options) throw new StepError("is not a native <select>; open it with --click and click the option instead");
  const hit = options.find(([v, l]) => v === value || l === value);
  if (!hit) throw new StepError(`has no option ${JSON.stringify(value)}; options: ${options.map(([v, l]) => (v === l ? v : `${v} (${l})`)).join(", ")}`);
  await el.selectOption(hit[0], { timeout: c.timeout });
}

async function chooseStep(page, step, c) {
  const [sel, text] = splitArrow(step);
  const trigger = await target(page, sel, c.opts);
  if (await trigger.evaluate(e => e instanceof HTMLSelectElement).catch(() => false)) {
    throw new StepError("is a native <select>; use --select instead");
  }
  await trigger.click({ timeout: c.timeout });
  c.record.chose = await chooseItem(page, text, c.opts);
}

async function dragStep(page, step, c) {
  const [sel, delta] = splitArrow(step);
  const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(delta.replace(/\s/g, ""));
  if (!m) throw new UsageError(`--drag wants 'SELECTOR=>DX,DY', got ${step.arg}`);
  const box = await (await target(page, sel, c.opts)).boundingBox();
  if (!box) throw new StepError("has no bounding box");
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + Number(m[1]), y + Number(m[2]), { steps: DRAG_MOUSE_STEPS });
  await page.mouse.up();
  c.record.from = { x, y };
}

async function uploadStep(page, step, c) {
  const [sel, file] = splitArrow(step);
  const abs = path.resolve(process.cwd(), file);
  if (!existsSync(abs)) throw new UsageError(`--upload: ${file} does not exist`);
  const isInput = await page.locator(sel).first()
    .evaluate(el => el instanceof HTMLInputElement && el.type === "file", null, { timeout: c.timeout }).catch(() => false);
  if (isInput) {
    await (await target(page, sel, { ...c.opts, mayBeHidden: true })).setInputFiles(abs);
  } else {
    const el = await target(page, sel, c.opts);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: c.timeout }), el.click({ timeout: c.timeout })]);
    await chooser.setFiles(abs);
  }
}

async function downloadStep(page, step, c) {
  const [sel, out] = splitArrow(step, { allowMissing: true });
  const el = await target(page, sel, c.opts);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: c.timeout }), el.click({ timeout: c.timeout })]);
  const dir = c.downloadDir ?? path.join(FRONTEND_DIR, "test-output", "browser", "downloads");
  const file = path.resolve(out ?? path.join(dir, dl.suggestedFilename()));
  mkdirSync(path.dirname(file), { recursive: true });
  await dl.saveAs(file);
  c.record.saved = displayPath(file);
}

async function reloadStep(page, _step, c) {
  if (!(await waitForSaved(page))) c.record.note = `auto-save had not finished after ${SAVED_TIMEOUT_MS / 1000} s; reloaded anyway`;
  await page.reload({ waitUntil: "networkidle" }).catch(() => page.reload({ waitUntil: "load" }));
  await page.waitForTimeout(c.wait);
}

/**
 * Run the steps in order, each by its STEPS entry, recording each in
 * findings.steps. A step that cannot run is recorded as failed and the rest
 * still run; a usage error stops the run.
 */
export async function runSteps(page, steps, findings, { timeout = DEFAULT_STEP_TIMEOUT_MS, stepWait = DEFAULT_STEP_WAIT_MS, first = false, wait = DEFAULT_WAIT_MS, downloadDir = null } = {}) {
  const opts = { timeout, first };
  for (const step of steps) {
    const record = { ...step, ok: true };
    const spec = STEPS[step.kind];
    if (!spec) throw new UsageError(`no step --${step.kind}`);
    try {
      await spec.run(page, step, { timeout, first, wait, downloadDir, opts, record });
    } catch (e) {
      if (e instanceof UsageError) throw e;
      record.ok = false;
      record.error = e instanceof StepError ? e.message
        : /Timeout/.test(e.message) ? `timed out after ${timeout} ms: ${String(e.message).split("\n")[0]}`
        : String(e.message).split("\n")[0];
    }
    findings.steps.push(record);
    await settle(page, stepWait);
  }
}

// ── Render lint and persistence ──────────────────────────────────────────────

/**
 * Run __pededit.check() (src/pedigree/renderLint.ts) and checkExport()
 * (src/io/svg/exportLint.ts, codes prefixed "export ") on the editor's
 * pedigree, if this is an editor page.
 */
export async function renderLint(page) {
  return page.evaluate(() => {
    const h = window.__pededit;
    if (!h || !h.pedigree().individuals.length) return null;
    const exported = h.checkExport ? h.checkExport().map(f => ({ ...f, code: `export ${f.code}` })) : [];
    return [...h.check(), ...exported];
  }).catch(() => null);
}

/** Paths where b differs from a: dropped (in a, not b), added, changed. */
export function diffJson(a, b, at = "") {
  const out = [];
  const isObj = v => v && typeof v === "object";
  if (isObj(a) && isObj(b) && Array.isArray(a) === Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      const p = Array.isArray(a) ? `${at}[${k}]` : at ? `${at}.${k}` : k;
      // A key holding undefined is absent once it goes through JSON.
      const inA = k in a && a[k] !== undefined, inB = k in b && b[k] !== undefined;
      if (!inA && !inB) continue;
      if (!inB) out.push({ path: p, kind: "dropped", before: a[k] });
      else if (!inA) out.push({ path: p, kind: "added", after: b[k] });
      else out.push(...diffJson(a[k], b[k], p));
    }
    return out;
  }
  if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ path: at, kind: "changed", before: a, after: b });
  return out;
}

const isEmptyDefault = v => v === false || v === null || v === 0 || v === "" || (Array.isArray(v) && v.length === 0);

/** Sort diffs into findings, and fields a save only added with an empty default (a note, not a finding). */
function recordDiff(findings, stage, diffs) {
  for (const d of diffs) {
    if (d.kind === "added" && isEmptyDefault(d.after)) findings.persistDefaults.push({ stage, ...d });
    else findings.persist.push({ stage, ...d });
  }
}

/**
 * For --fixture-via-api, after the steps: wait for auto-save, reload, and
 * compare the editor's pedigree before and after. (openPage already compared
 * the POSTed pedigree with what loaded.)
 * Run it last: the reload resets menus and selection.
 */
export async function persistCheck(page, findings, { reload = true, wait = DEFAULT_WAIT_MS }) {
  if (!reload || !(await page.evaluate(() => !!window.__pededit))) return;
  if (!(await waitForSaved(page))) findings.persist.push({ stage: "save", kind: "changed", path: "", before: "dirty", after: `auto-save had not finished after ${SAVED_TIMEOUT_MS / 1000} s` });
  const before = await page.evaluate(() => window.__pededit.pedigree());
  await page.reload({ waitUntil: "networkidle" }).catch(() => page.reload({ waitUntil: "load" }));
  await page.waitForTimeout(wait);
  const after = await page.evaluate(() => window.__pededit?.pedigree() ?? null);
  recordDiff(findings, "save then reload", diffJson(before, after ?? {}));
}

// ── Mapping frames back to source ────────────────────────────────────────────

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
// A source map's VLQ: each base64 digit holds 5 bits of the value, lowest
// first, and a sixth bit saying another digit follows.
const VLQ_BITS_PER_DIGIT = 5;
const VLQ_CONTINUES = 1 << VLQ_BITS_PER_DIGIT;
const VLQ_VALUE_MASK = VLQ_CONTINUES - 1;

function decodeVlq(segment) {
  const out = [];
  let value = 0, shift = 0;
  for (const ch of segment) {
    let digit = B64.indexOf(ch);
    const more = digit & VLQ_CONTINUES;
    digit &= VLQ_VALUE_MASK;
    value += digit << shift;
    if (more) { shift += VLQ_BITS_PER_DIGIT; continue; }
    out.push(value & 1 ? -(value >>> 1) : value >>> 1);
    value = 0;
    shift = 0;
  }
  return out;
}

function decodeMappings(mappings) {
  const lines = [];
  let src = 0, oline = 0, ocol = 0;
  for (const line of mappings.split(";")) {
    const segs = [];
    let gcol = 0;
    if (line) {
      for (const seg of line.split(",")) {
        const v = decodeVlq(seg);
        gcol += v[0];
        if (v.length >= 4) {
          src += v[1]; oline += v[2]; ocol += v[3];
          segs.push([gcol, src, oline, ocol]);
        }
      }
    }
    lines.push(segs);
  }
  return lines;
}

/** Served URL path -> repo-relative file path (Vite's root is frontend/). */
function urlPathToFile(urlPath) {
  const clean = decodeURIComponent(urlPath);
  if (clean.startsWith("/@fs/")) return path.relative(REPO_ROOT, clean.slice(4));
  const inFrontend = path.join(FRONTEND_DIR, clean);
  if (existsSync(inFrontend) || !clean.startsWith("/node_modules/")) return path.relative(REPO_ROOT, inFrontend);
  return path.relative(REPO_ROOT, path.join(REPO_ROOT, clean));
}

export class SourceMapper {
  constructor() { this.maps = new Map(); }

  async mapFor(url) {
    if (!this.maps.has(url)) this.maps.set(url, this.#load(url).catch(() => null));
    return this.maps.get(url);
  }

  async #load(url) {
    const code = await (await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })).text();
    const m = /\/\/[#@] sourceMappingURL=(\S+)\s*$/.exec(code);
    if (!m) return null;
    let map, mapUrl = url;
    if (m[1].startsWith("data:")) {
      const comma = m[1].indexOf(",");
      const body = m[1].slice(comma + 1);
      map = JSON.parse(m[1].slice(0, comma).includes("base64") ? Buffer.from(body, "base64").toString("utf8") : decodeURIComponent(body));
    } else {
      mapUrl = new URL(m[1], url).toString();
      map = await (await fetch(mapUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })).json();
    }
    return { map, mapUrl, lines: decodeMappings(map.mappings) };
  }

  /** Map a served url + 1-based line/column to { file, line, column } (repo-relative). */
  async locate(url, line, column) {
    const u = new URL(url);
    const fallback = { file: urlPathToFile(u.pathname), line, column, mapped: false };
    if (!LOCAL_HOSTS.has(u.hostname)) return { file: url, line, column, mapped: false };
    const sm = await this.mapFor(url);
    const segs = sm?.lines[line - 1];
    if (!segs?.length) return fallback;
    let hit = segs[0];
    for (const s of segs) { if (s[0] <= column - 1) hit = s; else break; }
    const source = (sm.map.sourceRoot ?? "") + sm.map.sources[hit[1]];
    let file;
    if (path.isAbsolute(source) && existsSync(source)) file = path.relative(REPO_ROOT, source);
    else file = urlPathToFile(new URL(source, sm.mapUrl).pathname);
    return { file, line: hit[2] + 1, column: hit[3] + 1, mapped: true };
  }

  /** Rewrite every http(s)://host/path:line:col in text to file:line:col. */
  async rewrite(text) {
    const re = /(https?:\/\/[^\s()'"]+?):(\d+):(\d+)/g;
    const found = [...text.matchAll(re)];
    const frames = [];
    let out = text;
    for (const m of found) {
      const loc = await this.locate(m[1], Number(m[2]), Number(m[3]));
      frames.push(loc);
      out = out.replace(m[0], `${loc.file}:${loc.line}:${loc.column}`);
    }
    return { text: out, frames };
  }
}

const isAppFile = f => /^(frontend\/src|layout-engine\/src)\//.test(f);

function pickFrame(frames) {
  return frames.find(f => isAppFile(f.file)) ?? frames[0] ?? null;
}

/** Fill in file:line for every finding and drop the noise; mutates and returns findings. */
export async function resolveFindings(findings, mapper = new SourceMapper()) {
  for (const e of findings.pageErrors) {
    const { text, frames } = await mapper.rewrite(e.stack);
    e.stack = text;
    e.where = pickFrame(frames);
  }
  for (const c of findings.console) {
    const { text, frames } = await mapper.rewrite(c.text);
    c.text = text;
    const loc = c.location ? await mapper.locate(c.location.url, c.location.line, c.location.column) : null;
    c.where = pickFrame([...frames.filter(f => isAppFile(f.file)), ...(loc ? [loc] : []), ...frames]);
  }
  return findings;
}

// ── Reporting ────────────────────────────────────────────────────────────────

const where = w => (w ? `${w.file}:${w.line}` : "?");
const firstLine = (s, verbose) => (verbose ? s : s.split("\n")[0].slice(0, 220));

function shortUrl(url) {
  const u = new URL(url);
  return LOCAL_HOSTS.has(u.hostname) ? u.pathname + u.search : url;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function summaryLine(f) {
  const consoleCount = f.console.reduce((n, c) => n + c.count, 0);
  const stepFailures = f.steps.filter(s => !s.ok).length;
  const errorCount = f.pageErrors.reduce((n, e) => n + e.count, 0);
  const parts = [
    plural(errorCount, "uncaught error"),
    plural(consoleCount, "console error/warning", "console errors/warnings"),
    plural(f.requests.length, "failed request"),
  ];
  if (f.steps.length) parts.push(plural(stepFailures, "step failure"));
  if (f.fixtureWarnings?.length) parts.push(plural(f.fixtureWarnings.length, "import warning"));
  if (f.render) parts.push(f.render.length ? plural(f.render.length, "render lint finding") : "render lint clean");
  if (f.persistChecked) parts.push(f.persist.length ? plural(f.persist.length, "persistence difference") : "persists");
  return `js: ${parts.join(", ")}` + (f.ignored ? ` [${plural(f.ignored, "known warning")} ignored]` : "");
}

const short = v => { const s = JSON.stringify(v); return s === undefined ? "(missing)" : s.length > 60 ? s.slice(0, 57) + "..." : s; };

export function findingLines(f, { verbose = false } = {}) {
  const lines = [];
  for (const e of f.pageErrors) {
    lines.push(`  uncaught  ${where(e.where)}  ${firstLine(e.message, verbose)}${e.count > 1 ? ` (x${e.count})` : ""}`);
    if (verbose) lines.push(...e.stack.split("\n").slice(1).map(l => `            ${l.trim()}`));
  }
  for (const c of f.console) {
    const times = c.count > 1 ? ` (x${c.count})` : "";
    lines.push(`  ${c.type === "error" ? "console.error" : "console.warn"}  ${where(c.where)}  ${firstLine(c.text, verbose)}${times}`);
  }
  for (const r of f.requests) {
    lines.push(`  request  ${r.method} ${shortUrl(r.url)} -> ${r.status ?? r.error}`);
  }
  for (const s of f.steps) {
    const shown = s.arg === null ? `--${s.kind}` : `--${s.kind} ${JSON.stringify(s.arg)}`;
    if (!s.ok) lines.push(`  step  ${shown} ${s.error}`);
    else if (s.note) lines.push(`  step  ${shown} ${s.note}`);
    else if (s.saved) lines.push(`  saved  ${s.saved}  (${shown})`);
  }
  for (const w of f.fixtureWarnings ?? []) lines.push(`  import warning  ${w}`);
  for (const r of f.render ?? []) lines.push(`  render  ${r.code}  ${r.message}`);
  for (const d of f.persist ?? []) {
    lines.push(`  persist  ${d.stage}: ${d.path || "(root)"} ${d.kind}` +
      (d.kind === "dropped" ? ` (was ${short(d.before)})` : d.kind === "added" ? ` ${short(d.after)}` : ` ${short(d.before)} -> ${short(d.after)}`));
  }
  if (f.persistDefaults?.length) {
    const paths = [...new Set(f.persistDefaults.map(d => d.path.replace(/\[\d+\]/g, "[]")))];
    lines.push(`  note  the backend added ${plural(f.persistDefaults.length, "empty default")} that were absent: ${paths.slice(0, 6).join(", ")}${paths.length > 6 ? ", ..." : ""}`);
  }
  return lines;
}

/**
 * One line per uncaught error and console error (and with `warnings`,
 * console warning; with `requests`, failed request), each with the source
 * line resolveFindings found. For tools that report findings as a list.
 */
export function errorLines(f, { warnings = false, requests = false } = {}) {
  const at = w => (w ? ` (${where(w)})` : "");
  return [
    ...f.pageErrors.map(e => `uncaught ${e.message.split("\n")[0].slice(0, 200)}${at(e.where)}${e.count > 1 ? ` (x${e.count})` : ""}`),
    ...f.console.filter(c => c.type === "error" || warnings)
      .map(c => `console.${c.type === "warning" ? "warn" : c.type} ${c.text.split("\n")[0].slice(0, 200)}${at(c.where)}`),
    ...(requests ? f.requests.map(q => `${q.method} ${shortUrl(q.url)} -> ${q.status ?? q.error}`) : []),
  ];
}

/** The real backend cannot roll back what the page wrote, so say so. */
export function writesLine(f) {
  const lines = [];
  let writes = f.writes;
  if (f.created) {
    lines.push(`note: /p/${f.created.id} ${f.created.note ?? "kept"}`);
    // Writes to a deleted pedigree went with it.
    if (f.created.deleted) writes = writes.filter(w => !w.includes(`/api/pedigrees/${f.created.id}`));
  }
  if (writes.length) {
    const uniq = [...new Set(writes)];
    lines.push(`note: ${writes.length} write(s) reached the local backend and were not rolled back: ${uniq.slice(0, 5).join(", ")}${uniq.length > 5 ? ", ..." : ""}`);
  }
  return lines.length ? lines.join("\n") : null;
}

/** Repo-relative when inside the repo, absolute otherwise. */
export function displayPath(file) {
  const rel = path.relative(REPO_ROOT, file);
  return rel.startsWith("..") || path.isAbsolute(rel) ? file : rel;
}

export function hasFindings(f) {
  return f.pageErrors.length > 0 || f.console.length > 0 || f.requests.length > 0 || f.steps.some(s => !s.ok) ||
    (f.fixtureWarnings?.length ?? 0) > 0 || (f.render?.length ?? 0) > 0 || (f.persist?.length ?? 0) > 0;
}

// ── What is being served ─────────────────────────────────────────────────────

/** Ask the dev server (vite.config.ts) which checkout and commit it serves. */
export async function servedInfo(base) {
  try {
    const res = await fetch(new URL("/__pededit/commit", base), { signal: AbortSignal.timeout(SERVER_PROBE_TIMEOUT_MS) });
    if (!res.ok || !/json/.test(res.headers.get("content-type") ?? "")) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** One line (plus warnings) saying what code the page ran. */
export function servedLines(info) {
  if (!info) return ["served: unknown (this Vite predates the /__pededit/commit endpoint; restart it with servers.mjs)"];
  const lines = [];
  const where = path.resolve(info.root) === REPO_ROOT ? "" : ` from ${info.root}`;
  lines.push(`served: ${info.commit.slice(0, 7)} ${info.branch}${info.dirty ? ` +${plural(info.dirty, "uncommitted file")}` : ""}${where}` +
    (info.originMain ? `, origin/main ${info.originMain.slice(0, 7)}` : ""));
  if (info.behindOriginMain) {
    lines.push(`WARNING: the served checkout is ${plural(info.behindOriginMain, "commit")} behind origin/main (as of its last fetch); ` +
      "`git pull` there, or you are testing old code");
  }
  if (where) lines.push(`WARNING: Vite serves ${info.root}, not this checkout (${REPO_ROOT})`);
  return lines;
}

/** Close the browser, but never let a stuck chromium hang the caller's shell. */
export async function closeBrowser(browser) {
  await Promise.race([browser.close().catch(() => {}), new Promise(r => setTimeout(r, BROWSER_CLOSE_TIMEOUT_MS).unref())]);
}

/**
 * Wrap a tool's main: usage errors print one line and exit 2, and the process
 * exits once output is flushed even if a socket or the browser lingers.
 */
export async function main(fn, help) {
  let code;
  try {
    code = await fn();
  } catch (e) {
    if (e instanceof UsageError) {
      console.error(`page check: ${e.message}`);
      if (/unknown flag|needs a value|usage/.test(e.message)) console.error(help);
      code = 2;
    } else {
      console.error(e);
      code = 2;
    }
  }
  process.stdout.write("", () => process.stderr.write("", () => process.exit(code ?? 0)));
}

// ── One page, start to finish ────────────────────────────────────────────────

/**
 * Open url (or /p/fixture) in a new page of context, with an optional fixture
 * routed in (or POSTed, with --fixture-via-api), then run the steps.
 * Returns { page, findings, status, url, fixture, sent, ms }.
 */
export async function openPage(context, { url, fixture, steps = [], flags = {} }) {
  const page = await context.newPage();
  const findings = collect(page);
  let sent = null;
  if (fixture) {
    if (!flags.expectedImportWarnings?.has(fixture.label)) findings.fixtureWarnings.push(...(fixture.warnings ?? []));
    if (flags["fixture-via-api"]) {
      const created = await postFixture(fixture, url, context.agentTokens ?? null);
      findings.created = { id: created.id, owned: !!context.agentTokens, deleted: false, note: null };
      url = new URL(`/p/${created.id}`, url).toString();
      sent = fixture.pedigree;
    } else {
      await routeFixture(page, fixture);
    }
  }
  const started = Date.now();
  const response = await gotoAndSettle(page, url, flags.wait ?? DEFAULT_WAIT_MS);
  if (sent) {
    // What the backend kept of the POST, before any step edits the pedigree.
    const loaded = await page.evaluate(() => window.__pededit?.pedigree() ?? null);
    if (loaded) recordDiff(findings, "POST then load", diffJson(sent, loaded));
  }
  await runSteps(page, steps, findings, {
    timeout: flags.timeout ?? DEFAULT_STEP_TIMEOUT_MS, stepWait: flags["step-wait"] ?? DEFAULT_STEP_WAIT_MS, first: !!flags.first, wait: flags.wait ?? DEFAULT_WAIT_MS,
    downloadDir: flags["out-dir"] ? path.resolve(flags["out-dir"]) : null,
  });
  return { page, findings, status: response?.status() ?? null, url, fixture, sent, ms: Date.now() - started };
}

/**
 * The checks every tool runs after its own capture: render lint on editor
 * pages, then (with --fixture-via-api) the persistence check, which reloads.
 */
export async function finishPage(run, flags) {
  run.findings.render = await renderLint(run.page);
  if (flags["fixture-via-api"] && run.fixture) {
    run.findings.persistChecked = true;
    await persistCheck(run.page, run.findings, { reload: !flags["no-persist-check"], wait: flags.wait ?? DEFAULT_WAIT_MS });
  }
  await cleanupFixture(run, flags);
}

/**
 * Delete the pedigree --fixture-via-api POSTed, so the local database does
 * not fill with anonymous copies: always with --cleanup, never with --keep,
 * otherwise only when the run is clean (a failing run keeps it to open).
 * Run last: the page is moved off the pedigree first, so a late auto-save
 * cannot recreate or 404 on it.
 */
export async function cleanupFixture(run, flags) {
  const c = run.findings.created;
  if (!c) return;
  if (c.owned) { c.note = "kept: owned by claude_agent (only anonymous pedigrees are deleted)"; return; }
  if (flags.keep) { c.note = "kept (--keep)"; return; }
  if (!flags.cleanup && hasFindings(run.findings)) { c.note = "kept so the findings can be looked at (--cleanup deletes it anyway)"; return; }
  await run.page.goto("about:blank").catch(() => {});
  try {
    const res = await fetch(new URL(`/api/pedigrees/${c.id}/`, run.url), { method: "DELETE", signal: AbortSignal.timeout(API_WRITE_TIMEOUT_MS) });
    if (res.ok || res.status === 404) { c.deleted = true; c.note = "deleted from the local backend"; }
    else c.note = `could not delete: DELETE -> ${res.status}`;
  } catch (e) {
    c.note = `could not delete: ${e.message}`;
  }
}

/** Shared context options from the common flags. */
export function contextOptions(flags, extra = {}) {
  return {
    asAgent: flags["as-agent"], viewport: parseViewport(flags.viewport), localStorage: flags["local-storage"] ?? [], ...extra,
  };
}

/** Work out the list of { url, fixtureSpec } targets from positional args and --fixture. */
/** parseArgs spec for the two "every pedigree of a set" flags. */
export const SET_FLAGS = { "all-examples": "bool", "all-fixtures": "bool", "all-test-data": "bool" };

export const SET_HELP = `  --all-examples      Every example in src/data/examples.ts, as if each were
                      given with --fixture example:N.
  --all-fixtures      Every feature fixture in src/fixtures/features.ts (#140),
                      as if each were given with --fixture fixture:SLUG.
  --all-test-data     Every valid file of the test data set (#167,
                      test-data/pedigrees/manifest.json), as if each were given
                      with --fixture FILE.json. The feature fixtures are in it.`;

/**
 * Turn --all-examples and --all-fixtures into --fixture specs. Both lists are
 * TypeScript served by Vite, so they are read there.
 */
export async function expandSetFlags(flags) {
  if (flags["all-test-data"]) {
    const dir = path.join(REPO_ROOT, "test-data", "pedigrees");
    const manifest = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
    const spec = f => path.relative(process.cwd(), path.join(dir, f.file));
    const files = manifest.files.filter(f => f.valid && !f.timingOnly);
    flags.fixture = [...(flags.fixture ?? []), ...files.map(spec)];
    // Files that are there to be imported with a warning: the manifest expects it, so it is not a finding.
    flags.expectedImportWarnings = new Set(files.filter(f => f.import.some(i => i.startsWith("warning:"))).map(spec));
  }
  if (!flags["all-examples"] && !flags["all-fixtures"]) return;
  const base = resolveTarget("/", { allowRemote: flags["allow-remote"] });
  await assertServerUp(base);
  const browser = await launchBrowser();
  try {
    const context = await newContext(browser, {});
    const sets = await inApp(context, base, async () => ({
      examples: (await import("/src/data/examples.ts")).EXAMPLES.length,
      fixtures: (await import("/src/fixtures/features.ts")).FEATURE_FIXTURES.map(f => f.slug),
    }));
    flags.fixture = [
      ...(flags.fixture ?? []),
      ...(flags["all-examples"] ? Array.from({ length: sets.examples }, (_, i) => `example:${i}`) : []),
      ...(flags["all-fixtures"] ? sets.fixtures.map(s => `fixture:${s}`) : []),
    ];
  } finally {
    await closeBrowser(browser);
  }
}

export function targetsFrom(positionalUrl, flags) {
  const fixtures = flags.fixture ?? [];
  if (flags["fixture-via-api"] && !fixtures.length) throw new UsageError("--fixture-via-api needs --fixture SPEC");
  const url = resolveTarget(positionalUrl ?? (fixtures.length ? `/p/${FIXTURE_ID}` : "/"), { allowRemote: flags["allow-remote"] });
  if (fixtures.length && !new URL(url).pathname.startsWith(`/p/${FIXTURE_ID}`)) {
    throw new UsageError(`--fixture serves /p/${FIXTURE_ID}; drop the URL or point it there`);
  }
  return fixtures.length ? fixtures.map(spec => ({ url, spec })) : [{ url, spec: null }];
}
