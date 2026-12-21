import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

export type Playwright = typeof import("playwright-core");

export const NEEDS_PLAYWRIGHT = `playwright-core could not be loaded; it ships with kbx, so reinstall kbx (or npm i playwright-core in the app)`;

/**
 * Playwright is optional, so it may be installed next to kbx, in the app being crawled, or in the
 * folder kbx runs from (a global kbx cannot see the app's node_modules otherwise). "playwright" works
 * as well as "playwright-core".
 */
export async function loadPlaywright(dirs: string[] = []): Promise<Playwright | undefined> {
  for (const name of ["playwright-core", "playwright"]) {
    try {
      return (await import(name)) as Playwright;
    } catch {
      /* not next to kbx */
    }
    for (const dir of [...new Set([...dirs, process.cwd()])]) {
      try {
        const file = createRequire(path.join(path.resolve(dir), "noop.js")).resolve(name);
        // require.resolve finds the CommonJS entry: its API sits under `default` when imported
        const m = (await import(pathToFileURL(file).href)) as Playwright & { default?: Playwright };
        return m.chromium ? m : m.default;
      } catch {
        /* not there either */
      }
    }
  }
  return undefined;
}
