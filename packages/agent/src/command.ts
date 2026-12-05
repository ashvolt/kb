import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { killTree } from "./sandbox.js";
import { buildPrompt, type BuildOutcome, type BuildTask, type Builder } from "./types.js";

export interface CommandBuilderOptions {
  id?: string;
  /** Executable, e.g. "claude" or "aider". */
  command: string;
  /** Arguments; {promptFile} and {packFile} are replaced with paths. */
  args?: string[];
  /** Send the prompt on stdin (Claude Code's -p reads it there). */
  stdin?: boolean;
  /** Does this tool keep code on this machine? Only you know (it depends on the model it uses). */
  local: boolean;
  timeoutMs?: number;
  kbRel: string;
  env?: Record<string, string>;
}

/**
 * Presets for well-known coding agents. Flags are the tools' documented non-interactive modes;
 * override `args` in kbx.config.json if your version differs.
 */
export const BUILDER_PRESETS: Record<string, Omit<CommandBuilderOptions, "kbRel">> = {
  // Claude Code: print mode, prompt on stdin, file edits allowed without prompting. Sends code to Anthropic.
  "claude-code": { id: "claude-code", command: "claude", args: ["-p", "--permission-mode", "acceptEdits"], stdin: true, local: false },
  // Aider: one message from a file, no commits (kbx commits). Local only if aider is pointed at a local model.
  aider: { id: "aider", command: "aider", args: ["--yes-always", "--no-auto-commits", "--no-stream", "--message-file", "{promptFile}"], local: false },
};

/** Any command-line coding agent. It gets the prompt (rules + context pack) as a file and/or on stdin. */
export class CommandBuilder implements Builder {
  readonly id: string;
  readonly isLocal: boolean;
  constructor(private readonly o: CommandBuilderOptions) {
    this.id = o.id ?? path.basename(o.command);
    this.isLocal = o.local;
  }

  async build(task: BuildTask): Promise<BuildOutcome> {
    await mkdir(task.scratchDir, { recursive: true });
    const prompt = buildPrompt(task, this.o.kbRel);
    const promptFile = path.join(task.scratchDir, `${task.id}-attempt-${task.attempt}.prompt.md`);
    await writeFile(promptFile, prompt, "utf8");
    const args = (this.o.args ?? []).map((a) => a.replace("{promptFile}", promptFile).replace("{packFile}", task.packFile));
    task.log(`${this.o.command} ${args.join(" ")}`);
    const r = await run(this.o.command, args, task.cwd, this.o.stdin ? prompt : undefined, this.o.timeoutMs ?? 30 * 60_000, this.o.env);
    await writeFile(path.join(task.scratchDir, `${task.id}-attempt-${task.attempt}.output.txt`), r.output, "utf8");
    if (r.code !== 0) return { summary: `${this.id} exited with ${r.code}${r.timedOut ? " (timed out)" : ""}: ${r.output.slice(-800)}`, gaveUp: true };
    return { summary: r.output.trim().slice(-2000) };
  }
}

/** Quote for cmd.exe: npm-style shims (claude.cmd, aider.exe wrappers) need the shell on Windows. */
const winQuote = (a: string) => (/^[\w./:=@{}\\-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`);

function run(cmd: string, args: string[], cwd: string, input: string | undefined, timeoutMs: number, env?: Record<string, string>) {
  return new Promise<{ code: number; output: string; timedOut: boolean }>((resolve) => {
    const win = process.platform === "win32";
    const child = win
      ? spawn([cmd, ...args].map(winQuote).join(" "), { cwd, shell: true, windowsHide: true, env: { ...process.env, ...env } })
      : spawn(cmd, args, { cwd, detached: true, env: { ...process.env, ...env } });
    let out = "";
    const add = (b: Buffer) => {
      out += b.toString();
      if (out.length > 400_000) out = out.slice(-200_000);
    };
    child.stdout.on("data", add);
    child.stderr.on("data", add);
    let timedOut = false;
    const t = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(t);
      resolve({ code: code ?? 1, output: out, timedOut });
    });
    child.on("error", (e) => {
      clearTimeout(t);
      resolve({ code: 127, output: `could not start ${cmd}: ${e.message}`, timedOut });
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}
