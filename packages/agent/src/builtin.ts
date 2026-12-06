import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { LlmProvider } from "@kbx/llm";
import { runShell, safePath } from "./sandbox.js";
import { buildPrompt, type BuildOutcome, type BuildTask, type Builder } from "./types.js";

const exec = promisify(execFile);

export interface BuiltinOptions {
  llm: LlmProvider;
  /** KB folder relative to the repository root: never writable. */
  kbRel: string;
  /** Extra protected folders (relative). .git, node_modules and the work dir are always protected. */
  protect?: string[];
  /** Commands the model may run with <run>, exactly as written (e.g. "npm test"). Nothing else runs. */
  commands?: string[];
  maxTurns?: number;
  /** Prompt budget in characters; older observations are shortened to fit. */
  maxPromptChars?: number;
  maxTokens?: number;
}

export const BUILTIN_PROTOCOL = `Work with these actions. Put one or more in each reply; you get the results back.

<list path="src"/>                       list a folder
<read path="src/app.ts"/>                read a file (with line numbers)
<search query="exportCsv"/>              search the repository (git grep)
<edit path="src/app.ts">
<find>exact existing text</find>
<replace>new text</replace>
</edit>                                  replace text that occurs exactly once
<write path="src/new.ts">
full file content
</write>                                 create a new file (change existing files with edit)
<run>npm test</run>                      run an allowed command
<done>what you changed and why</done>    finish (only when the work is complete)
<giveup>why</giveup>                     stop: the spec is unclear or wrong

Read before you edit. Prefer <edit> for existing files.`;

interface Action {
  kind: "list" | "read" | "search" | "edit" | "write" | "run" | "done" | "giveup";
  path?: string;
  query?: string;
  find?: string;
  replace?: string;
  content?: string;
  text?: string;
}

const attr = (s: string, name: string) => s.match(new RegExp(`${name}="([^"]*)"`))?.[1];
const stripNl = (s: string) => s.replace(/^\r?\n/, "").replace(/\r?\n$/, "");

/** Parse the actions in a model reply, in order. Unknown text between actions is ignored. */
export function parseActions(reply: string): Action[] {
  const out: { at: number; a: Action }[] = [];
  const re =
    /<(list|read|search)\b([^>]*?)\/>|<edit\b([^>]*)>\s*<find>([\s\S]*?)<\/find>\s*<replace>([\s\S]*?)<\/replace>\s*<\/edit>|<write\b([^>]*)>([\s\S]*?)<\/write>|<run>([\s\S]*?)<\/run>|<done>([\s\S]*?)<\/done>|<giveup>([\s\S]*?)<\/giveup>/g;
  for (const m of reply.matchAll(re)) {
    const at = m.index ?? 0;
    if (m[1]) out.push({ at, a: { kind: m[1] as Action["kind"], path: attr(m[2]!, "path"), query: attr(m[2]!, "query") } });
    else if (m[3] !== undefined) out.push({ at, a: { kind: "edit", path: attr(m[3], "path"), find: stripNl(m[4]!), replace: stripNl(m[5]!) } });
    else if (m[6] !== undefined) out.push({ at, a: { kind: "write", path: attr(m[6], "path"), content: stripNl(m[7]!) + "\n" } });
    else if (m[8] !== undefined) out.push({ at, a: { kind: "run", text: m[8].trim() } });
    else if (m[9] !== undefined) out.push({ at, a: { kind: "done", text: m[9].trim() } });
    else if (m[10] !== undefined) out.push({ at, a: { kind: "giveup", text: m[10].trim() } });
  }
  return out.sort((x, y) => x.at - y.at).map((x) => x.a);
}

/**
 * The built-in builder: a small read/edit/run loop over any text model (local by default, through
 * the `code` LLM route). File access is confined to the repository, outside the KB; only
 * allow-listed commands run.
 */
export class BuiltinBuilder implements Builder {
  readonly id = "builtin";
  readonly isLocal: boolean;
  constructor(private readonly o: BuiltinOptions) {
    this.isLocal = o.llm.isLocal;
  }

  async build(task: BuildTask): Promise<BuildOutcome> {
    const deny = [this.o.kbRel, ".git", "node_modules", path.relative(task.cwd, task.scratchDir).split(/[\\/]/)[0] ?? ".kbx", ...(this.o.protect ?? [])].filter(Boolean);
    const commands = this.o.commands ?? [];
    const system = [buildPrompt({ ...task, pack: "", feedback: undefined }, this.o.kbRel).trim(), "", BUILTIN_PROTOCOL, commands.length ? `Allowed commands: ${commands.map((c) => `"${c}"`).join(", ")}` : "No commands may be run."].join("\n");
    const files = await listRepo(task.cwd, deny);
    const first = [
      task.feedback ? `## Your previous attempt did not pass. Fix these problems:\n\n${task.feedback}\n` : "",
      task.pack,
      "",
      `## Repository files (${files.length}${files.length > 400 ? ", first 400" : ""})`,
      files.slice(0, 400).join("\n"),
    ].join("\n");
    const turns: { reply: string; results: string }[] = [];
    const transcript: string[] = [`# ${task.id} attempt ${task.attempt}\n\n## system\n${system}\n\n## user\n${first}`];
    const max = this.o.maxTurns ?? 30;
    let summary = "";
    let gaveUp = false;
    let finished = false;
    for (let turn = 1; turn <= max && !finished; turn++) {
      const prompt = this.fitPrompt(first, turns);
      const reply = await this.o.llm.complete({ system, prompt, maxTokens: this.o.maxTokens ?? 8000 });
      const actions = parseActions(reply);
      const results: string[] = [];
      if (!actions.length) results.push("No actions found. Reply with actions such as <read path=\"…\"/>, <edit …>, or <done>…</done>.");
      for (const a of actions) {
        if (a.kind === "done" || a.kind === "giveup") {
          summary = a.text ?? "";
          gaveUp = a.kind === "giveup";
          finished = true;
          break;
        }
        results.push(await this.exec(a, task, deny, commands));
      }
      task.log(`turn ${turn}: ${actions.map((a) => a.kind + (a.path ? ` ${a.path}` : "")).join(", ") || "no actions"}`);
      turns.push({ reply, results: results.join("\n\n") });
      transcript.push(`## assistant (turn ${turn})\n${reply}\n\n## results\n${results.join("\n\n")}`);
    }
    await mkdir(task.scratchDir, { recursive: true });
    await writeFile(path.join(task.scratchDir, `${task.id}-attempt-${task.attempt}.transcript.md`), transcript.join("\n\n"), "utf8");
    if (!finished) return { summary: `stopped after ${max} turns without <done>`, gaveUp: true };
    return { summary, gaveUp };
  }

  /** First message + as many recent turns as fit; older results are shortened first. */
  private fitPrompt(first: string, turns: { reply: string; results: string }[]): string {
    const budget = this.o.maxPromptChars ?? 60_000;
    const render = (t: { reply: string; results: string }, i: number, short: boolean) =>
      `\n\n### Your reply ${i + 1}\n${t.reply}\n\n### Results\n${short && t.results.length > 600 ? `${t.results.slice(0, 600)}\n… (shortened)` : t.results}`;
    let shortUpTo = 0;
    for (;;) {
      const body = turns.map((t, i) => render(t, i, i < shortUpTo)).join("");
      const text = `${first}${body}\n\nContinue.`;
      if (text.length <= budget || shortUpTo >= turns.length) return text.length <= budget ? text : `${first.slice(0, Math.max(0, budget - body.length - 100))}\n…${body}\n\nContinue.`;
      shortUpTo++;
    }
  }

  private async exec(a: Action, task: BuildTask, deny: string[], commands: string[]): Promise<string> {
    const head = `[${a.kind}${a.path ? ` ${a.path}` : ""}${a.query ? ` "${a.query}"` : ""}${a.text && a.kind === "run" ? ` ${a.text}` : ""}]`;
    try {
      switch (a.kind) {
        case "list": {
          const dir = safePath(task.cwd, a.path || ".", deny.filter((d) => d !== ".")).replace(/[\\/]$/, "");
          const ents = await readdir(dir, { withFileTypes: true });
          return `${head}\n${ents
            .filter((e) => !deny.includes(path.relative(task.cwd, path.join(dir, e.name)).replace(/\\/g, "/")))
            .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
            .sort()
            .join("\n")}`;
        }
        case "read": {
          const text = await readFile(safePath(task.cwd, a.path ?? "", deny), "utf8");
          const lines = text.split(/\r?\n/);
          const shown = lines.slice(0, 800).map((l, i) => `${String(i + 1).padStart(4)}  ${l}`).join("\n");
          return `${head}\n${shown}${lines.length > 800 ? `\n… ${lines.length - 800} more lines` : ""}`;
        }
        case "search": {
          if (!a.query) return `${head} error: query missing`;
          const r = await exec("git", ["grep", "-n", "-I", "-F", "--", a.query, ".", ...deny.map((d) => `:(exclude)${d}`)], { cwd: task.cwd, maxBuffer: 8 << 20 }).catch((e: { stdout?: string }) => ({ stdout: e.stdout ?? "" }));
          const lines = r.stdout.split("\n").filter(Boolean);
          return `${head}\n${lines.slice(0, 60).join("\n") || "(no matches)"}${lines.length > 60 ? `\n… ${lines.length - 60} more` : ""}`;
        }
        case "edit": {
          const file = safePath(task.cwd, a.path ?? "", deny);
          const text = await readFile(file, "utf8");
          const eol = text.includes("\r\n") ? "\r\n" : "\n";
          const find = a.find!.replace(/\r?\n/g, eol);
          const n = text.split(find).length - 1;
          if (n !== 1) return `${head} error: <find> text occurs ${n} times (must be exactly once). Read the file and copy the text exactly.`;
          await writeFile(file, text.replace(find, () => a.replace!.replace(/\r?\n/g, eol)), "utf8");
          return `${head} ok`;
        }
        case "write": {
          const file = safePath(task.cwd, a.path ?? "", deny);
          const old = await readFile(file, "utf8").catch(() => undefined);
          const lost = old === undefined ? undefined : droppedLines(old, a.content ?? "");
          if (lost && lost.dropped > lost.total / 2)
            return `${head} refused: this drops ${lost.dropped} of the ${lost.total} existing lines of ${a.path}. Use <edit> to change part of an existing file and keep what is there.`;
          await mkdir(path.dirname(file), { recursive: true });
          await writeFile(file, a.content ?? "", "utf8");
          return `${head} ok (${(a.content ?? "").split("\n").length - 1} lines)`;
        }
        case "run": {
          if (!commands.includes(a.text ?? "")) return `${head} refused: allowed commands are ${commands.map((c) => `"${c}"`).join(", ") || "none"}`;
          const r = await runShell(a.text!, task.cwd, { timeoutMs: 10 * 60_000, keep: 4000 });
          return `${head} exit ${r.code}${r.timedOut ? " (timed out)" : ""}\n${r.output}`;
        }
        default:
          return `${head} ignored`;
      }
    } catch (e) {
      return `${head} error: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
}

/** Overwriting a file of some size while losing most of its lines: small models do this instead of an edit. */
export function droppedLines(before: string, after: string): { dropped: number; total: number } | undefined {
  const lines = (t: string) => t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const old = lines(before);
  if (old.length < 8) return undefined;
  const kept = new Set(lines(after));
  return { dropped: old.filter((l) => !kept.has(l)).length, total: old.length };
}

async function listRepo(cwd: string, deny: string[]): Promise<string[]> {
  try {
    const { stdout } = await exec("git", ["ls-files", "-co", "--exclude-standard"], { cwd, maxBuffer: 32 << 20 });
    return stdout
      .split("\n")
      .filter(Boolean)
      .filter((f) => !deny.some((d) => f === d || f.startsWith(`${d}/`)))
      .sort();
  } catch {
    return [];
  }
}
