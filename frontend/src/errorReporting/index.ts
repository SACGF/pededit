/**
 * Error reporting: the part that is always in the bundle, a few lines.
 * With no Rollbar token in the build it does nothing: no listener, no request, and the
 * reporter chunk (`reporter.ts`, `scrub.ts`) is never fetched. What a report
 * contains is decided in `scrub.ts`, and only there.
 */
import { ROLLBAR_ACCESS_TOKEN, ROLLBAR_ENVIRONMENT } from "../config";
import { BUILD_DATE } from "../utils/buildInfo";

type Extra = { mechanism: "onerror" | "unhandledrejection" | "react"; componentStack?: string | null };
type Send = (thrown: unknown, extra: Extra) => unknown;

export const errorReportingOn = ROLLBAR_ACCESS_TOKEN !== "";

/** The build date, never the commit (see `utils/buildInfo.ts`). Sent as the code version Rollbar files source maps under. */
export const RELEASE = `pededit-frontend@${BUILD_DATE ?? "dev"}`;

/** Stack frames V8 is asked to keep. A report sends up to `MAX_FRAMES` (`scrub.ts`, which is not in this bundle). */
const STACK_TRACE_LIMIT = 50;

let reporter: Promise<Send> | null = null;

function load(): Promise<Send> {
  reporter ??= import("./reporter").then((m) =>
    m.createReporter({ accessToken: ROLLBAR_ACCESS_TOKEN, release: RELEASE, environment: ROLLBAR_ENVIRONMENT }),
  );
  return reporter;
}

export function reportError(thrown: unknown, extra: Extra): void {
  if (!errorReportingOn) return;
  load().then((send) => send(thrown, extra)).catch(() => {});
}

/** Call once at startup. Uncaught errors and unhandled promise rejections are reported. */
export function initErrorReporting(): void {
  if (!errorReportingOn || reporter) return;
  void load().catch(() => {});
  // Chrome keeps 10 frames by default, which is often all React.
  try { (Error as { stackTraceLimit?: number }).stackTraceLimit = STACK_TRACE_LIMIT; } catch { /* not V8 */ }
  // `error` also fires for failed <img> and <script> loads and for
  // cross-origin "Script error."; those carry no error object and are skipped.
  window.addEventListener("error", (e) => {
    if (e.error != null) reportError(e.error, { mechanism: "onerror" });
  });
  window.addEventListener("unhandledrejection", (e) => {
    reportError(e.reason, { mechanism: "unhandledrejection" });
  });
}
