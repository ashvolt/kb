import { appendFileSync } from "node:fs";

/** True when `kbx … --debug` or KBX_DEBUG asked for timings. */
export const debugOn = (): boolean => !!process.env.KBX_DEBUG;

/**
 * One debug line, written at once (not when the step ends), so a step that never finishes is still
 * in the log: to stderr as `[kbx] …`, and appended to KBX_DEBUG_FILE when set. With `fileOnly` it
 * goes to the file only (per-file lines that would flood the terminal).
 */
export function debugLog(line: string, fileOnly = false): void {
  if (!debugOn()) return;
  if (!fileOnly) process.stderr.write(`  [kbx] ${line}\n`);
  const f = process.env.KBX_DEBUG_FILE;
  if (!f) return;
  try {
    appendFileSync(f, `${new Date().toISOString().slice(11, 23)} ${line}\n`);
  } catch {
    /* the log is a help, never a failure */
  }
}
