/**
 * The change request as the spec, and what it leaves in the KB once it is built.
 *
 * - Acceptance criteria: each `- AC-n: Given …, when …, then … [RULE-x, API-y]` line of a CR's
 *   "Acceptance criteria" section becomes an AcceptanceCriteria node (at submit, so reviewers approve
 *   them), which `verifies` the ids in brackets.
 * - Write-back at accept, in three tiers:
 *   - automatic: "What was asked" and "Changes made" on the features, requirements and rules the CR
 *     touched; each criterion linked to the tests that name it (`[AC-n]` or its id); work items done;
 *   - proposed to a person: pages one link from what changed that did not change themselves;
 *   - blocking: a changed page of code the code does not show, a criterion no test names, code that
 *     changed since the pin under the CR's pages, a value a person wrote that the code contradicts.
 */
import { spawnSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { CODE_DIFFERS, WORK_ITEM_TYPES, appendAutoBlock, driftOf, gitState, hasAutoBlock, readPin, setAutoBlock, type KbNode } from "@kbx/spec";
import type { NodeChange } from "@kbx/planner";

// ---------------------------------------------------------------- sections

/** The text under `## heading` (up to the next `## `), without kbx's comments; undefined when absent. */
export function section(body: string, heading: string): string | undefined {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const at = lines.findIndex((l) => new RegExp(`^##\\s+${heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i").test(l));
  if (at < 0) return undefined;
  const end = lines.findIndex((l, i) => i > at && /^##\s/.test(l));
  return lines
    .slice(at + 1, end < 0 ? undefined : end)
    .join("\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
}

// ---------------------------------------------------------------- acceptance criteria

export interface Criterion {
  /** "AC-1" */
  key: string;
  text: string;
  given?: string;
  when?: string;
  then: string;
  /** Ids in brackets at the end: what it checks. */
  targets: string[];
}

/** The `- AC-n: …` lines of a CR's "Acceptance criteria" section. */
export function parseCriteria(body: string): Criterion[] {
  const text = section(body, "Acceptance criteria") ?? "";
  const out: Criterion[] = [];
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*[-*]\s*\**(AC-\d+)\**\s*[:.)\-–]\s*(.+?)\s*$/i);
    if (!m) continue;
    let rest = m[2]!;
    const targets: string[] = [];
    const br = rest.match(/\s*\[([A-Z][A-Z0-9]*-[\w.-]+(?:\s*,\s*[A-Z][A-Z0-9]*-[\w.-]+)*)\]\s*$/);
    if (br) {
      targets.push(...br[1]!.split(",").map((s) => s.trim()));
      rest = rest.slice(0, br.index).trim();
    }
    const gwt = rest.match(/^given\s+(.+?),?\s+when\s+(.+?),?\s+then\s+(.+)$/i);
    out.push({ key: m[1]!.toUpperCase(), text: rest, ...(gwt ? { given: gwt[1]!, when: gwt[2]!, then: gwt[3]!.replace(/\.$/, "") } : { then: rest.replace(/\.$/, "") }), targets });
  }
  return out;
}

/** The AcceptanceCriteria node id of a CR's criterion: `AC-<cr slug>-<n>`. */
export const criterionId = (crId: string, key: string) => `AC-${crId.replace(/^CR-/, "")}-${key.replace(/^AC-/i, "")}`.slice(0, 83);

// ---------------------------------------------------------------- tests that name a criterion

const CODE_EXT = /\.(js|jsx|ts|tsx|mjs|cjs|py|java|kt|cs|go|rb|feature)$/i;
const SKIP_DIR = new Set(["node_modules", ".git", "dist", "build", ".kbx", "coverage", "target", "bin", "obj", ".venv", "venv"]);
/** A test file: named like one (x.test.ts, x.spec.js, test_x.py, XTest.java), or under a test folder. */
const isTest = (rel: string) => CODE_EXT.test(rel) && (/\.(test|spec)\.[a-z]+$/i.test(rel) || /(^|\/)(test|tests|__tests__|e2e|spec)\//i.test(rel) || /Tests?\.(java|kt|cs)$/.test(rel) || /(^|\/)test_[^/]*\.py$/.test(rel));

async function testFiles(repo: string, dir = "", out: string[] = []): Promise<string[]> {
  if (out.length > 20_000) return out;
  for (const e of await readdir(path.join(repo, dir), { withFileTypes: true }).catch(() => [])) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!SKIP_DIR.has(e.name) && !e.name.startsWith(".")) await testFiles(repo, rel, out);
    } else if (isTest(rel)) out.push(rel);
  }
  return out;
}

/**
 * Where each criterion is named in a test: by its node id anywhere, or by its short key (`[AC-1]`) in a test
 * file the change touched (a short key alone is ambiguous across changes).
 */
export async function testsNaming(repo: string, acs: { id: string; key: string }[], touched: Set<string>): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>(acs.map((a) => [a.id, []]));
  if (!acs.length) return out;
  const files = await testFiles(repo);
  for (const file of files.sort()) {
    const text = await readFile(path.join(repo, file), "utf8").catch(() => "");
    if (!/AC-\d|AC-[a-z]/i.test(text)) continue;
    const lines = text.split(/\r?\n/);
    for (const a of acs) {
      const shortKey = touched.has(file) ? new RegExp(`\\[(?:[^\\]]*[,\\s])?${a.key}(?:[,\\s][^\\]]*)?\\]|\\b${a.key}\\b(?=[^\\n]*(?:test|it|describe|should|def |@Test|Scenario))`, "i") : undefined;
      const range = touched.has(file) ? /\[AC-(\d+)\s*\.\.\s*(?:AC-)?(\d+)\]/i : undefined;
      const n = Number(a.key.replace(/^AC-/i, ""));
      lines.forEach((l, i) => {
        const r = range ? l.match(range) : null;
        if (l.includes(a.id) || shortKey?.test(l) || (r && n >= Number(r[1]) && n <= Number(r[2]))) out.get(a.id)!.push(`${file}#L${i + 1}`);
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- write-back

export interface WriteBackItem {
  id: string;
  what: string;
}
export interface WriteBackBlock extends WriteBackItem {
  /** --force --reason lets it through; false for code that changed since the pin (read it again first). */
  forceable: boolean;
}

export interface WriteBackPlan {
  /** Writes made when the CR is accepted. */
  automatic: WriteBackItem[];
  /** For a person to look at: listed on the CR page. */
  proposed: WriteBackItem[];
  /** Stops the accept. */
  blocks: WriteBackBlock[];
  /** Tests found per criterion node. */
  tests: Map<string, string[]>;
  /** The app commit the change was built in. */
  commit?: string;
  /** Nodes that get "What was asked" / "Changes made". */
  anchors: string[];
  /** Work items of the CR not done yet: marked done. */
  work: string[];
}

const BUSINESS = new Set(["Feature", "Requirement", "BusinessRule", "Capability", "UserFlow", "NFR"]);
const CODE = new Set(["Endpoint", "Page", "Component", "Entity", "Table", "Interaction", "Form", "Event", "Job"]);
const live = (n: KbNode | undefined): n is KbNode => !!n && n.fm.status !== "stale" && n.fm.status !== "deprecated";

/** What accepting the CR writes, asks and refuses. Nothing is written here. */
export async function planWriteBack(o: { cr: KbNode; changes: NodeChange[]; head: KbNode[]; repo: string; kbRoot: string; touchedFiles: string[] }): Promise<WriteBackPlan> {
  const byId = new Map(o.head.map((n) => [n.fm.id, n]));
  const scope = new Set(o.cr.fm.edges.changes ?? o.changes.map((c) => c.id));
  const changed = [...scope].map((id) => byId.get(id)).filter(live);
  const plan: WriteBackPlan = { automatic: [], proposed: [], blocks: [], tests: new Map(), anchors: [], work: [] };

  // blocking: a code page the code does not show (planned, not built), a person's value the code contradicts
  for (const n of changed) {
    if (CODE.has(n.fm.type) && !n.fm.evidence.code.length) plan.blocks.push({ id: n.fm.id, what: "the code does not show it yet (not built, or built under another name: kbx map, then look again)", forceable: true });
    const differs = n.fm.attrs[CODE_DIFFERS];
    if (Array.isArray(differs) && differs.length) plan.blocks.push({ id: n.fm.id, what: `${differs.length} value(s) written on the page differ from the code (kbx findings): build it that way, or take the code's value`, forceable: true });
  }
  // blocking: code under the CR's pages changed since it was last read
  const drift = await driftOf(await readPin(o.kbRoot), o.head, o.repo);
  const drifted = drift.nodes.filter((id) => scope.has(id));
  if (drifted.length) plan.blocks.push({ id: drifted[0]!, what: `the code of ${drifted.length} page(s) of this change changed since it was last read (${[...drift.changed, ...drift.missing].slice(0, 3).join(", ")}): run kbx map, then accept`, forceable: false });

  // acceptance criteria and the tests that name them
  const acs = changed.filter((n) => n.fm.type === "AcceptanceCriteria").map((n) => ({ id: n.fm.id, key: String(n.fm.attrs.key ?? n.fm.id.replace(/^.*-(\d+)$/, "AC-$1")) }));
  plan.tests = await testsNaming(o.repo, acs, new Set(o.touchedFiles.map((f) => f.replace(/\\/g, "/"))));
  for (const a of acs) {
    const t = plan.tests.get(a.id) ?? [];
    if (t.length) plan.automatic.push({ id: a.id, what: `linked to ${t.length} test line(s): ${t.slice(0, 3).join(", ")}${t.length > 3 ? ", …" : ""}` });
    else plan.blocks.push({ id: a.id, what: `no test names ${a.key} (tag the test [${a.key}] or ${a.id})`, forceable: true });
  }

  // automatic: what was asked, and the change made, on the business pages touched
  const anchors = new Set<string>();
  for (const n of changed) {
    if (BUSINESS.has(n.fm.type)) anchors.add(n.fm.id);
    const up = n.fm.type === "AcceptanceCriteria" ? n.fm.edges.verifies ?? [] : [...(n.fm.edges.implements ?? []), ...(n.fm.edges.satisfies ?? [])];
    for (const x of up) if (BUSINESS.has(byId.get(x)?.fm.type ?? "")) anchors.add(x);
  }
  plan.anchors = [...anchors].sort();
  const work = o.head.filter((n) => WORK_ITEM_TYPES.has(n.fm.type) && n.fm.type !== "CR" && (n.fm.edges.derived_from?.includes(o.cr.fm.id) || inTree(n, o.cr.fm.id, byId)) && n.fm.attrs.state !== "done" && n.fm.attrs.state !== "cancelled");
  plan.work = work.map((w) => w.fm.id).sort();
  // the commit the work is in: the newest one its items name (kbx work done --commit), else the app's HEAD
  const named = o.head.filter((n) => WORK_ITEM_TYPES.has(n.fm.type) && n.fm.type !== "CR" && (n.fm.edges.derived_from?.includes(o.cr.fm.id) || inTree(n, o.cr.fm.id, byId)) && typeof n.fm.attrs.commit === "string").map((n) => n.fm.attrs.commit as string);
  plan.commit = newest(o.repo, [...new Set(named)]) ?? gitState(o.repo).commit;
  for (const a of plan.anchors) plan.automatic.push({ id: a, what: `"What was asked" and "Changes made" (${o.cr.fm.id}${plan.commit ? `, commit ${plan.commit.slice(0, 10)}` : ""})` });
  if (work.length) plan.automatic.push({ id: o.cr.fm.id, what: `${work.length} work item(s) marked done: ${work.map((w) => w.fm.id).slice(0, 4).join(", ")}${work.length > 4 ? ", …" : ""}` });

  // proposed: pages one link from what changed, that did not change themselves
  const near = new Map<string, string>();
  const incoming = new Map<string, string[]>();
  for (const n of o.head) for (const ids of Object.values(n.fm.edges)) for (const t of ids ?? []) (incoming.get(t) ?? incoming.set(t, []).get(t)!).push(n.fm.id);
  for (const n of changed) {
    if (WORK_ITEM_TYPES.has(n.fm.type) || n.fm.type === "AcceptanceCriteria") continue;
    for (const x of [...Object.values(n.fm.edges).flat(), ...(incoming.get(n.fm.id) ?? [])]) {
      const m = byId.get(x as string);
      if (!live(m) || scope.has(m.fm.id) || anchors.has(m.fm.id) || WORK_ITEM_TYPES.has(m.fm.type) || near.has(m.fm.id)) continue;
      if (!["UserFlow", "Page", "BusinessRule", "Requirement", "Feature", "Endpoint", "Interaction", "TestCase"].includes(m.fm.type)) continue;
      near.set(m.fm.id, `next to ${n.fm.id}, which this change changed: still true?`);
    }
    // the other APIs that write the same data: they may still do what the change replaced
    if (n.fm.type === "Endpoint")
      for (const ent of n.fm.edges.writes ?? [])
        for (const w of incoming.get(ent) ?? []) {
          const m = byId.get(w);
          if (!live(m) || m.fm.type !== "Endpoint" || scope.has(m.fm.id) || near.has(m.fm.id) || !(m.fm.edges.writes ?? []).includes(ent)) continue;
          near.set(m.fm.id, `also changes ${byId.get(ent)?.fm.title ?? ent}, as ${n.fm.id} now does: still needed, and still allowed?`);
        }
  }
  plan.proposed = [...near].map(([id, what]) => ({ id, what })).sort((a, b) => a.id.localeCompare(b.id));
  return plan;
}

/** Of some commits, the one the others are ancestors of (the newest); undefined when none is known. */
function newest(repo: string, commits: string[]): string | undefined {
  let best: string | undefined;
  for (const c of commits) {
    if (!best) best = c;
    else if (spawnSync("git", ["merge-base", "--is-ancestor", best, c], { cwd: repo, windowsHide: true }).status === 0) best = c;
  }
  return best;
}

function inTree(n: KbNode, crId: string, byId: Map<string, KbNode>, depth = 0): boolean {
  if (depth > 4) return false;
  for (const p of [...(n.fm.edges.part_of ?? []), ...(n.fm.edges.derived_from ?? [])]) {
    if (p === crId) return true;
    const pn = byId.get(p);
    if (pn && WORK_ITEM_TYPES.has(pn.fm.type) && inTree(pn, crId, byId, depth + 1)) return true;
  }
  return false;
}

/** One entry of a page's change history (attrs.changedBy). */
export interface ChangeEntry {
  cr: string;
  title: string;
  at: string;
  commit?: string;
  asked?: string;
}

/** The "What was asked" / "Changes made" text of a page, newest first. */
export function changesMadeMarkdown(entries: ChangeEntry[]): string {
  return [...entries]
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.cr.localeCompare(b.cr)))
    .map((e) => `- **${e.title}** (\`${e.cr}\`, accepted ${e.at}${e.commit ? `, commit \`${e.commit.slice(0, 10)}\`` : ""})${e.asked ? `\n  Asked: ${e.asked.replace(/\s*\n\s*/g, " ").slice(0, 400)}` : ""}`)
    .join("\n");
}

/** The body with its "Changes made" block set (added under its heading the first time). */
export function withChangesMade(body: string, entries: ChangeEntry[]): string {
  const md = changesMadeMarkdown(entries);
  return hasAutoBlock(body, "changes-made") ? setAutoBlock(body, "changes-made", md) : appendAutoBlock(body, "changes-made", "What was asked and changes made", md);
}

/** The CR page's "Check these" block: what a person should look at after the change. */
export function checkTheseMarkdown(plan: WriteBackPlan): string {
  if (!plan.proposed.length) return "_Nothing next to this change to check._";
  return plan.proposed.map((p) => `- \`${p.id}\`: ${p.what}`).join("\n");
}
