import { readFile } from "node:fs/promises";
import path from "node:path";
import { appendAutoBlock, hasAutoBlock, setAutoBlock } from "@kbx/spec";
import { startWork, submitWork, type FlowOptions, type PullRequest } from "@kbx/flow";
import { runShell } from "./sandbox.js";
import type { Builder } from "./types.js";

export interface CheckResult {
  name: string;
  ok: boolean;
  output: string;
}

export interface AttemptReport {
  attempt: number;
  summary: string;
  /** Code files changed by the builder (repo-relative). */
  changed: string[];
  /** KB files the builder touched; reverted (the KB is the approved spec). */
  reverted: string[];
  checks: CheckResult[];
}

export interface AgentRunOptions {
  flow: FlowOptions;
  /** Story, Task or Bug to build. */
  id: string;
  builder: Builder;
  /** Shell commands that must pass after each attempt (tests, typecheck, lint). */
  checks?: string[];
  /** Spec check after the build, e.g. rediscover + verify the spec nodes (the CLI provides one). */
  verify?: (spec: string[]) => Promise<CheckResult>;
  maxAttempts?: number;
  /** Open a pull request when the checks pass. */
  submit?: boolean;
  /** llm.localOnly: refuse builders that send code off this machine… */
  localOnly?: boolean;
  /** …unless explicitly allowed for this run. */
  allowCloud?: boolean;
  checkTimeoutMs?: number;
  log?: (m: string) => void;
}

export interface AgentRunResult {
  id: string;
  branch: string;
  ok: boolean;
  gaveUp: boolean;
  attempts: AttemptReport[];
  /** Commit with the code, when the checks passed. */
  commit?: string;
  pr?: PullRequest;
  pack: string;
}

const FEEDBACK_MAX = 6000;

/**
 * Build one work item with a builder, under supervision:
 *   start (branch + context pack) → build → revert any KB edits → checks + spec verification
 *   → on failure, feed the problems back and try again (maxAttempts) → commit → pull request.
 * Nothing is committed unless the checks pass; a failed run leaves the changes on the branch for a human.
 */
export async function runAgent(o: AgentRunOptions): Promise<AgentRunResult> {
  const f = o.flow;
  const log = o.log ?? (() => {});
  if (!o.builder.isLocal && o.localOnly && !o.allowCloud)
    throw new Error(`builder "${o.builder.id}" sends code off this machine and llm.localOnly is true; pass --allow-cloud to allow it for this run`);
  const dirty = await f.git.dirty();
  if (dirty.length) throw new Error(`uncommitted changes (${dirty.slice(0, 5).join(", ")}${dirty.length > 5 ? ", …" : ""}); commit or stash them first`);

  const start = await startWork(f, o.id);
  const pack = await readFile(start.pack, "utf8");
  const scratchDir = path.join(f.workDir, "agent");
  const inKb = (p: string) => !!f.kbRel && (p === f.kbRel || p.startsWith(`${f.kbRel}/`));
  const attempts: AttemptReport[] = [];
  let feedback: string | undefined;
  let ok = false;
  let gaveUp = false;
  const max = o.maxAttempts ?? 3;

  for (let attempt = 1; attempt <= max; attempt++) {
    log(`attempt ${attempt}/${max} with ${o.builder.id}`);
    // a builder that fails (model timeout, crash) ends the run like a give-up: the report is still recorded
    const outcome = await o.builder
      .build({ id: o.id, cwd: f.git.cwd, pack, packFile: start.pack, feedback, attempt, scratchDir, log })
      .catch((e: unknown) => ({ summary: `builder failed: ${e instanceof Error ? e.message : String(e)}`, gaveUp: true }));
    const changedAll = await f.git.dirty();
    const reverted = changedAll.filter(inKb);
    if (reverted.length) {
      await f.git.run(["checkout", "HEAD", "--", f.kbRel]);
      await f.git.run(["clean", "-fdq", "--", f.kbRel]);
      log(`reverted ${reverted.length} KB edit(s): the KB is the approved spec`);
    }
    const changed = changedAll.filter((p) => !inKb(p));
    const report: AttemptReport = { attempt, summary: outcome.summary, changed, reverted, checks: [] };
    attempts.push(report);
    if (outcome.gaveUp) {
      gaveUp = true;
      log(`builder stopped: ${outcome.summary.slice(0, 300)}`);
      break;
    }
    const problems: string[] = [];
    if (reverted.length) problems.push(`You edited the knowledge base (${reverted.join(", ")}). Those edits were reverted: do not change ${f.kbRel}/.`);
    if (!changed.length) problems.push("No code was changed.");
    else {
      for (const cmd of o.checks ?? []) {
        const r = await runShell(cmd, f.git.cwd, { timeoutMs: o.checkTimeoutMs ?? 15 * 60_000 });
        const c = { name: cmd, ok: r.code === 0 && !r.timedOut, output: r.output };
        report.checks.push(c);
        log(`check ${cmd}: ${c.ok ? "pass" : "FAIL"}`);
        if (!c.ok) problems.push(`\`${cmd}\` failed${r.timedOut ? " (timed out)" : ""}:\n\n\`\`\`\n${r.output.slice(-2500)}\n\`\`\``);
      }
      if (o.verify) {
        const c = await o.verify(start.spec);
        report.checks.push(c);
        log(`check ${c.name}: ${c.ok ? "pass" : "FAIL"}`);
        if (!c.ok) problems.push(`${c.name} failed:\n\n${c.output.slice(-2500)}`);
      }
    }
    if (!problems.length) {
      ok = true;
      break;
    }
    feedback = problems.join("\n\n").slice(-FEEDBACK_MAX);
    // the spec check rediscovered into the KB: undo that, so the next attempt (and the failure report)
    // start from the approved spec and only the builder's own KB edits count as edits
    if (f.kbRel) {
      await f.git.run(["checkout", "HEAD", "--", f.kbRel]).catch(() => undefined);
      await f.git.run(["clean", "-fdq", "--", f.kbRel]).catch(() => undefined);
    }
  }

  // record the run on the work item (tool-owned block), then commit
  const { nodes } = await f.store.loadAll();
  const item = nodes.find((n) => n.fm.id === o.id)!;
  const block = agentBlock(o.builder.id, ok, gaveUp, attempts);
  const body = hasAutoBlock(item.body, "agent") ? setAutoBlock(item.body, "agent", block) : appendAutoBlock(item.body, "agent", "Agent runs", block);
  await f.store.write({ ...item, body });

  let commit: string | undefined;
  let pr: PullRequest | undefined;
  if (ok) {
    const last = attempts[attempts.length - 1]!;
    commit = await f.git.commit(
      `feat(${o.id}): ${item.fm.title}\n\nBuilt by the kbx agent (${o.builder.id}) from the KB context pack.\n${last.checks.map((c) => `- ${c.name}: pass`).join("\n")}`,
      last.changed,
    );
    await f.git.commit(`kbx: ${o.id} built by agent (${o.builder.id})`, [f.kbRel || "."]);
    if (o.submit) pr = (await submitWork(f, o.id)).pr;
  } else {
    // keep the attempt for a human; only the run report is committed
    await f.git.commit(`kbx: agent run on ${o.id} did not pass (${o.builder.id})`, [f.kbRel || "."]);
  }
  return { id: o.id, branch: start.branch, ok, gaveUp, attempts, commit, pr, pack: start.pack };
}

function agentBlock(builder: string, ok: boolean, gaveUp: boolean, attempts: AttemptReport[]): string {
  const lines = [`${ok ? "Passed" : gaveUp ? "Builder stopped" : "Did not pass"} with **${builder}** after ${attempts.length} attempt${attempts.length === 1 ? "" : "s"}.`, ""];
  lines.push("| Attempt | Changed | Checks | Builder says |", "|---|---|---|---|");
  for (const a of attempts) {
    const checks = a.checks.map((c) => `${c.name}: ${c.ok ? "passed" : "failed"}`).join("<br>") || "—";
    const changed = [a.changed.length ? `${a.changed.length} file(s)` : "none", a.reverted.length ? `${a.reverted.length} KB edit(s) reverted` : ""].filter(Boolean).join(", ");
    const says = a.summary.replace(/\s+/g, " ").replace(/\|/g, "\\|").slice(0, 200);
    lines.push(`| ${a.attempt} | ${changed} | ${checks.replace(/\|/g, "\\|")} | ${says} |`);
  }
  if (!ok) lines.push("", "The changes are left uncommitted on the work branch for a person to finish.");
  return lines.join("\n");
}
