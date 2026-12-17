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
}

/** The command line (for printing and for tests). */
export function journeyRunCommand(o: RunJourneysOptions): { cmd: string; args: string[]; env: Record<string, string> } {
  const config = path.join(path.resolve(o.repo, o.outDir ?? "e2e/kbx"), "playwright.config.ts");
  const args = ["playwright", "test", "--config", config];
  if (o.headed) args.push("--headed");
  if (o.grep) args.push("--grep", o.grep);
  const env: Record<string, string> = { KBX_BASE_URL: o.baseUrl, KBX_OUTPUT_DIR: o.resultsDir };
  if (o.storageState) env.KBX_STORAGE_STATE = o.storageState;
  if (o.browser && o.browser !== "chromium") env.KBX_BROWSER_CHANNEL = o.browser;
  return { cmd: "npx", args, env };
}

export async function runJourneyTests(o: RunJourneysOptions): Promise<number> {
  const c = journeyRunCommand(o);
  if (!existsSync(c.args[3]!)) throw new Error(`no ${path.relative(o.repo, c.args[3]!)}: run kbx journeys generate first`);
  const quote = (a: string) => (process.platform === "win32" && /[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
  const child = spawn(c.cmd, process.platform === "win32" ? c.args.map(quote) : c.args, {
    cwd: o.repo,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...c.env },
  });
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
}
