/**
 * Real customer data on this machine, and what leaves it.
 *
 *   kbx privacy            the data mode and where logins, raw files and the log are
 *   kbx privacy log [day]  what left this machine (the egress log): when, to whom, size, hash, masked, stopped
 *   kbx privacy scan [p…]  check the KB (or files) for secrets, recorded values and personal data
 *   kbx privacy canary …   values that must never leave (kept as salted hashes)
 *   kbx privacy purge      delete raw recording files and screenshots older than privacy.keepRawDays
 *   kbx privacy logout     delete saved logins
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Command } from "commander";
import pc from "picocolors";
import { addCanary, BLOCKING, canaryFileOf, egressDirOf, readEgress, scanOutgoing, type EgressHit } from "@kbx/spec";
import { loadConfig, type ResolvedConfig } from "./config.js";

/** How long a saved login is kept on real data. */
export const LOGIN_HOURS = 8;
export const DEFAULT_KEEP_RAW_DAYS = 7;

/**
 * Saved logins on real data: outside the repository (a synced or shared repo folder would carry live
 * tokens with it), one folder per repository.
 */
export function outsideAuthDir(cfg: Pick<ResolvedConfig, "repoAbs">): string {
  const base = process.env.LOCALAPPDATA ?? process.env.XDG_STATE_HOME ?? path.join(os.homedir(), ".local", "state");
  return path.join(base, "kbx", "auth", createHash("sha256").update(path.resolve(cfg.repoAbs).toLowerCase()).digest("hex").slice(0, 16));
}

/** A folder a sync client copies to the cloud: its name, or undefined. */
export function syncedFolder(p: string): string | undefined {
  const m = path.resolve(p).match(/[\\/](OneDrive(?: - [^\\/]+)?|Dropbox|Google Drive|My Drive|iCloud ?Drive|iCloudDrive|Box|Box Sync|pCloud ?Drive|Nextcloud|ownCloud|Sync)(?=[\\/]|$)/i);
  return m?.[1];
}

/** Deletes saved logins older than `hours`; returns their names. */
export function expireLogins(dir: string, hours = LOGIN_HOURS, now = Date.now()): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    const file = path.join(dir, f);
    try {
      if (now - statSync(file).mtimeMs > hours * 3_600_000) {
        rmSync(file, { force: true });
        out.push(f.replace(/\.json$/, ""));
      }
    } catch {
      // gone already
    }
  }
  return out;
}

/** Deletes raw files (trace, HAR, video, real values) and screenshots of recordings older than `days`. */
export function purgeRaw(recordings: string, days: number, now = Date.now()): { sessions: number; files: number } {
  let sessions = 0;
  let files = 0;
  if (!existsSync(recordings)) return { sessions, files };
  for (const s of readdirSync(recordings)) {
    const sdir = path.join(recordings, s);
    let touched = false;
    for (const sub of ["raw", "shots"]) {
      const d = path.join(sdir, sub);
      if (!existsSync(d)) continue;
      for (const f of readdirSync(d)) {
        const file = path.join(d, f);
        try {
          if (now - statSync(file).mtimeMs > days * 86_400_000) {
            rmSync(file, { recursive: true, force: true });
            files++;
            touched = true;
          }
        } catch {
          // gone already
        }
      }
    }
    if (touched) sessions++;
  }
  return { sessions, files };
}

/**
 * Before a recording on real data: say what is different, drop old saved logins and raw files, and warn about
 * a synced folder and logins still kept inside the repository.
 */
export function realDataPrelude(cfg: ResolvedConfig, o: { recordings: string; authDir: string; inRepoAuth: string }, log: (m: string) => void) {
  log(pc.yellow(`real data (${cfg.dataMode.why}): no trace, HAR, video or real values are kept; changes in the app are blocked; saved logins last ${LOGIN_HOURS} hours, outside the repository`));
  const synced = syncedFolder(cfg.root);
  if (synced) log(pc.yellow(`! this project is in a ${synced} folder, which copies it off this machine: recordings and their screenshots go with it. Move the project to a folder that is not synced.`));
  const old = expireLogins(o.authDir);
  if (old.length) log(pc.dim(`saved login older than ${LOGIN_HOURS} hours removed: ${old.join(", ")} (log in again)`));
  if (path.resolve(o.inRepoAuth) !== path.resolve(o.authDir) && existsSync(o.inRepoAuth) && readdirSync(o.inRepoAuth).some((f) => f.endsWith(".json")))
    log(pc.yellow(`! saved logins from before are still in ${path.relative(cfg.root, o.inRepoAuth) || o.inRepoAuth}: kbx privacy logout removes them`));
  const days = cfg.privacy?.keepRawDays ?? DEFAULT_KEEP_RAW_DAYS;
  const p = purgeRaw(o.recordings, days);
  if (p.files) log(pc.dim(`${p.files} raw file(s) and screenshot(s) older than ${days} days removed from ${p.sessions} recording(s)`));
}

// ---------------------------------------------------------------- commands

const KIND_WORDS: Record<string, string> = { secret: "secret", canary: "recorded value", email: "e-mail address", phone: "phone number", iban: "IBAN", card: "card number", guid: "login tenant, app or group id" };

/** Text files under a folder, skipping kbx's own machine-only folders. */
function textFiles(p: string): string[] {
  const st = statSync(p);
  if (st.isFile()) return [p];
  const out: string[] = [];
  for (const e of readdirSync(p, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git" || e.name === "_meta") continue;
    const f = path.join(p, e.name);
    if (e.isDirectory()) out.push(...textFiles(f));
    else if (/\.(md|ya?ml|json|txt|html?|csv|mmd|svg|xml)$/i.test(e.name)) out.push(f);
  }
  return out;
}

export function registerPrivacyCommands(program: Command) {
  const pv = program
    .command("privacy")
    .description("real customer data: the data mode, what left this machine (the egress log), a check of the KB, values that must never leave, and clean-up of raw files and logins")
    .action(async () => {
      const cfg = await loadConfig();
      const { recordConfig } = await import("./record-cmds.js");
      const rc = recordConfig(cfg);
      console.log(`${pc.bold(cfg.dataMode.real ? "real data" : "test data")} ${pc.dim(`(${cfg.dataMode.why})`)}`);
      if (cfg.dataMode.real) {
        console.log("  raw capture off; changes in the app blocked while recording (record.allowPosts lets a path through)");
        console.log(`  personal data masked in all that leaves; secrets and recorded values stop it`);
        console.log(`  raw files and screenshots kept ${cfg.privacy?.keepRawDays ?? DEFAULT_KEEP_RAW_DAYS} days`);
      } else console.log("  secrets and recorded values stop anything that leaves; personal data is counted in the log, not masked");
      console.log(pc.dim(`  saved logins: ${rc.authDirAbs}`));
      console.log(pc.dim(`  egress log:   ${egressDirOf(cfg.workAbs)}`));
      const canary = canaryFileOf(cfg.workAbs);
      let n = 0;
      try {
        n = (JSON.parse(readFileSync(canary, "utf8")) as { hashes?: unknown[] }).hashes?.length ?? 0;
      } catch {
        n = 0;
      }
      console.log(pc.dim(`  canary:       ${n} value(s) that must never leave`));
      const synced = syncedFolder(cfg.root);
      if (synced) console.log(pc.yellow(`! this project is in a ${synced} folder, which copies it off this machine`));
    });

  pv.command("log")
    .description("what left this machine, or was stopped: when, to whom, what for, size, SHA-256, what was masked (no values)")
    .argument("[day]", "one day, YYYY-MM-DD (default: every day)")
    .option("--json", "the entries as JSON lines")
    .action(async (day: string | undefined, o: { json?: boolean }) => {
      const cfg = await loadConfig();
      const all = readEgress(cfg.workAbs, day);
      if (o.json) return void process.stdout.write(all.map((e) => JSON.stringify(e)).join("\n") + (all.length ? "\n" : ""));
      if (!all.length) return void console.log(pc.dim("nothing has left this machine through kbx yet"));
      for (const e of all) {
        const what = e.blocked ? pc.red(`stopped: ${e.blocked.map((b) => `line ${b.line} ${b.what ?? KIND_WORDS[b.kind]}`).join(", ")}`) : pc.green("sent");
        const masked = e.masked ? pc.dim(` masked ${Object.entries(e.masked).map(([k, v]) => `${v} ${KIND_WORDS[k] ?? k}`).join(", ")}`) : "";
        const seen = e.seen ? pc.yellow(` seen ${Object.entries(e.seen).map(([k, v]) => `${v} ${KIND_WORDS[k] ?? k}`).join(", ")}`) : "";
        console.log(`${pc.dim(e.at.replace("T", " ").slice(0, 19))} ${e.to} ${pc.dim(e.task)} ${e.bytes} B ${pc.dim(e.sha256.slice(0, 12))} ${what}${masked}${seen}`);
      }
      const stopped = all.filter((e) => e.blocked).length;
      console.log(pc.dim(`${all.length} hand-over(s), ${stopped} stopped`));
    });

  pv.command("scan")
    .description("check the KB (or the files and folders named) for secrets, values recorded from the app and personal data, as if it were sent; exit 1 when something must not leave")
    .argument("[paths...]", "files or folders (default: the KB folder)")
    .action(async (paths: string[]) => {
      const cfg = await loadConfig();
      const { egressSetup } = await import("@kbx/spec");
      const setup = egressSetup();
      let canary: { salt: string; set: Set<string> } | undefined;
      try {
        const j = JSON.parse(readFileSync(canaryFileOf(cfg.workAbs), "utf8")) as { salt: string; hashes: string[] };
        canary = { salt: j.salt, set: new Set(j.hashes) };
      } catch {
        canary = undefined;
      }
      const files = (paths.length ? paths.map((p) => path.resolve(p)) : [cfg.kbAbs]).flatMap(textFiles);
      let stop = 0;
      let personal = 0;
      for (const f of files) {
        const hits: EgressHit[] = scanOutgoing(readFileSync(f, "utf8"), { real: false, allow: setup?.allow, canary }).hits;
        if (!hits.length) continue;
        const rel = path.relative(cfg.root, f) || f;
        for (const h of hits) {
          const bad = BLOCKING.has(h.kind);
          if (bad) stop++;
          else personal++;
          console.log(`${bad ? pc.red("✗") : pc.yellow("!")} ${rel}:${h.line} ${h.what ?? KIND_WORDS[h.kind]} ${pc.dim(h.shown)}`);
        }
      }
      if (!stop && !personal) console.log(`${pc.green("✓")} ${files.length} file(s): no secrets, recorded values or personal data`);
      else console.log(pc.dim(`${files.length} file(s): ${stop} that must not leave, ${personal} personal value(s)${cfg.dataMode.real ? " (masked when sent)" : ""}. Safe text of the app's own: privacy.allow`));
      if (stop) process.exitCode = 1;
    });

  pv.command("canary")
    .description("values that must never leave this machine (a customer's name, a test account): kept as salted hashes only")
    .command("add")
    .argument("<values...>", "the values")
    .action(async (values: string[]) => {
      const cfg = await loadConfig();
      const n = addCanary(canaryFileOf(cfg.workAbs), values);
      console.log(`${pc.green("✓")} ${n} value(s) added${values.length > n ? pc.dim(` (${values.length - n} too short or already there)`) : ""}: anything that holds one is stopped before it leaves`);
    });

  pv.command("purge")
    .description("delete the raw files (trace, HAR, video, real values) and screenshots of recordings")
    .option("--days <n>", "only those older than this many days (default: privacy.keepRawDays, 7; 0 for all)")
    .action(async (o: { days?: string }) => {
      const cfg = await loadConfig();
      const { recordConfig } = await import("./record-cmds.js");
      const days = o.days !== undefined ? Number(o.days) : (cfg.privacy?.keepRawDays ?? DEFAULT_KEEP_RAW_DAYS);
      if (!Number.isFinite(days) || days < 0) throw new Error("--days takes a number of days, 0 or more");
      const p = purgeRaw(recordConfig(cfg).dirAbs, days);
      console.log(`${pc.green("✓")} ${p.files} file(s) removed from ${p.sessions} recording(s)${days ? pc.dim(` (older than ${days} days)`) : ""}`);
    });

  pv.command("logout")
    .description("delete saved logins (all, or one role's), inside and outside the repository")
    .argument("[role]", "only this role's")
    .action(async (role: string | undefined) => {
      const cfg = await loadConfig();
      const { recordConfig } = await import("./record-cmds.js");
      const rc = recordConfig(cfg);
      let n = 0;
      for (const dir of new Set([rc.authDirAbs, rc.inRepoAuthAbs, outsideAuthDir(cfg)])) {
        if (!existsSync(dir)) continue;
        for (const f of readdirSync(dir)) {
          if (!f.endsWith(".json") || (role && f !== `${role.replace(/[^\w.-]+/g, "_")}.json`)) continue;
          rmSync(path.join(dir, f), { force: true });
          n++;
        }
      }
      console.log(n ? `${pc.green("✓")} ${n} saved login(s) removed` : pc.dim("no saved logins"));
    });
}
