/**
 * `kbx journeys run`: the generated journey tests, with Playwright Test, tracing on. The traces land in
 * the work dir's test-results folder, where the journeys plugin reads them as timed test runs.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export interface RunJourneysOptions {
  repo: string;
  /** Repo-relative folder of the generated tests (default e2e/kbx). */
  outDir?: string;
  baseUrl: string;
  /** Playwright storage state of the role to test as. */
  storageState?: string;
  /** Where results and traces go (default <repo>/.kbx/test-results). */
  resultsDir: string;
  headed?: boolean;
  /** Only tests whose title matches. */
  grep?: string;
  /** Browser channel (msedge, chrome); Playwright's Chromium when unset or "chromium". */
  browser?: string;
  /** A browser program instead of a channel. */
  browserPath?: string;
}

/** Playwright's JSON results of the last run, beside its traces: the journeys plugin reads each test's outcome there. */
export const RESULTS_FILE = "results.json";
/** Beside them: fingerprints of the code the tests ran against (codePrints). */
export const CODE_FILE = "code.json";
/** Playwright's HTML report of the last run (with its trace viewer): next to the results folder. */
export const reportDirOf = (resultsDir: string) => path.join(path.dirname(resultsDir), "playwright-report");

/** The command line (for printing and for tests). */
export function journeyRunCommand(o: RunJourneysOptions): { cmd: string; args: string[]; env: Record<string, string> } {
  const config = path.join(path.resolve(o.repo, o.outDir ?? "e2e/kbx"), "playwright.config.ts");
  // list for the terminal; html for people (with its trace viewer); json for kbx (each test's outcome)
  const args = ["playwright", "test", "--config", config, "--reporter=list,html,json"];
  if (o.headed) args.push("--headed");
  if (o.grep) args.push("--grep", o.grep);
  const report = reportDirOf(o.resultsDir);
  const results = path.join(o.resultsDir, RESULTS_FILE);
  const env: Record<string, string> = {
    KBX_BASE_URL: o.baseUrl,
    KBX_OUTPUT_DIR: o.resultsDir,
    PLAYWRIGHT_HTML_OUTPUT_DIR: report,
    PLAYWRIGHT_HTML_REPORT: report,
    PLAYWRIGHT_HTML_OPEN: "never",
    PLAYWRIGHT_JSON_OUTPUT_FILE: results,
    PLAYWRIGHT_JSON_OUTPUT_NAME: results,
  };
  if (o.storageState) env.KBX_STORAGE_STATE = o.storageState;
  if (o.browserPath) env.KBX_BROWSER_PATH = o.browserPath;
  else if (o.browser && o.browser !== "chromium") env.KBX_BROWSER_CHANNEL = o.browser;
  return { cmd: "npx", args, env };
}

export async function runJourneyTests(o: RunJourneysOptions): Promise<number> {
  const c = journeyRunCommand(o);
  if (!existsSync(c.args[3]!)) throw new Error(`no ${path.relative(o.repo, c.args[3]!)}: run kbx journeys generate first`);
  const quote = (a: string) => (process.platform === "win32" && /[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
  const opts = { cwd: o.repo, stdio: "inherit" as const, shell: process.platform === "win32", env: { ...process.env, ...c.env } };
  // one command line on Windows: an argument list with a shell is deprecated in Node (DEP0190)
  const child = process.platform === "win32" ? spawn([c.cmd, ...c.args].map(quote).join(" "), opts) : spawn(c.cmd, c.args, opts);
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
}
