import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { LlmError, type LlmProvider, type LlmRequest } from "./types.js";

export interface CommandProviderOptions {
  /** Executable, e.g. "kiro-cli". Resolved on PATH. */
  command: string;
  args: string[];
  /** How the prompt reaches the tool. stdin (default) has no length limit; "arg" appends it as the last argument. */
  promptVia?: "stdin" | "arg";
  /** Folder the tool runs in. Keep it away from the code so an agent CLI cannot read the repo. */
  cwd?: string;
  timeoutMs?: number;
  /** Part of the cache identity, so a different agent or model never reuses old answers. */
  model?: string;
  /** True only if the tool keeps data on this machine. Default false: treated as a cloud service. */
  local?: boolean;
  /** Name of the service the tool sends data to (e.g. "kiro"); a profile must approve it while localOnly is true. */
  service?: string;
  /** Extra environment variables for the tool. */
  env?: Record<string, string>;
  /** Advice added to the error for known exit codes. */
  exitHints?: Record<number, string>;
}

const ANSI = new RegExp(String.fromCharCode(27) + "\\[[0-9;?]*[ -/]*[@-~]", "g");

/**
 * A model reached through a command-line tool instead of an HTTP API: one process per prompt,
 * prompt on stdin, answer on stdout. Used for Kiro (kiro-cli) and any other agent CLI with a
 * non-interactive mode.
 */
export class CommandProvider implements LlmProvider {
  readonly isLocal: boolean;
  readonly model?: string;
  readonly service?: string;

  constructor(
    readonly name: string,
    private readonly opts: CommandProviderOptions,
  ) {
    this.isLocal = opts.local ?? false;
    this.model = opts.model;
    this.service = opts.service;
  }

  async ping(): Promise<boolean> {
    try {
      const r = await this.run(["--version"], undefined, 20_000);
      return r.code === 0;
    } catch {
      return false;
    }
  }

  async complete(req: LlmRequest): Promise<string> {
    // one message: agent CLIs take a single instruction; the system text leads it
    const text = req.system ? `${req.system.trim()}\n\n---\n\n${req.prompt}` : req.prompt;
    const viaArg = this.opts.promptVia === "arg";
    const r = await this.run(viaArg ? [...this.opts.args, text] : this.opts.args, viaArg ? undefined : text, this.opts.timeoutMs ?? 600_000);
    if (r.timedOut) throw new LlmError(`no answer within ${Math.round((this.opts.timeoutMs ?? 600_000) / 1000)} s; the run was stopped`, this.name);
    if (r.code !== 0) {
      const hint = r.code !== null ? this.opts.exitHints?.[r.code] : undefined;
      throw new LlmError(`${this.opts.command} exited with code ${r.code}: ${tail(r.stderr || r.stdout)}${hint ? ` (${hint})` : ""}`, this.name);
    }
    const answer = cleanCliOutput(r.stdout);
    if (!answer) throw new LlmError(`${this.opts.command} printed no answer${r.stderr ? `: ${tail(r.stderr)}` : ""}`, this.name);
    return answer;
  }

  private async run(args: string[], stdin: string | undefined, timeoutMs: number) {
    if (this.opts.cwd) await mkdir(this.opts.cwd, { recursive: true });
    const win = process.platform === "win32";
    return new Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }>((resolve, reject) => {
      // Windows: .cmd/.ps1 shims need a shell; arguments are quoted, the prompt itself goes through stdin
      // one command line on Windows: an argument list with a shell is deprecated in Node (DEP0190)
      const o = { cwd: this.opts.cwd, env: { ...process.env, NO_COLOR: "1", KIRO_LOG_NO_COLOR: "1", ...this.opts.env }, shell: win, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] as ["pipe", "pipe", "pipe"] };
      const child = win ? spawn([this.opts.command, ...args].map(quoteWin).join(" "), o) : spawn(this.opts.command, args, o);
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, timeoutMs);
      child.stdout.on("data", (c) => (stdout += c));
      child.stderr.on("data", (c) => (stderr += c));
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(new LlmError(`could not start ${this.opts.command}: ${e.message}`, this.name));
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        resolve({ code, stdout, stderr, timedOut });
      });
      child.stdin.on("error", () => {}); // tool exited before reading everything; the exit code tells
      child.stdin.end(stdin ?? "");
    });
  }
}

/** Plain text from a terminal tool: no colour codes, no carriage-return redraws, no hidden reasoning. */
export function cleanCliOutput(s: string): string {
  return s
    .replace(ANSI, "")
    .replace(/\r+\n/g, "\n")
    .split("\n")
    .map((l) => l.slice(l.lastIndexOf("\r") + 1)) // spinner lines redrawn with \r keep only their last state
    .join("\n")
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .trim();
}

function tail(s: string) {
  return cleanCliOutput(s).slice(-300) || "(no output)";
}

function quoteWin(a: string) {
  return /^[\w@%+=:,./\\-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`;
}
