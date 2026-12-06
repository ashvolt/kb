import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getAutoBlock, makeId, reconcile, slugify, SUMMARY_PLACEHOLDER, type EdgeType, type KbNode, type KbStore, type NodeDraft, type NodeType, type ReconcileReport } from "@kbx/spec";

/**
 * Guided interview for greenfield products: questions driven by what the KB is missing
 * (no roles yet, a capability without features, a feature without acceptance criteria…).
 *
 * Deterministic, no model: each answer line becomes a node. The transcript in
 * `_assets/interview/answers.md` is the source of truth; every run replays all of it under one
 * producer, so answers from earlier sessions are kept and the result is the same every time.
 */
export const INTERVIEW_PRODUCER = "discovery.interview";
export const INTERVIEW_FILE = "_assets/interview/answers.md";
export const INTERVIEW_SOURCE = "SRC-interview";

export type Section = "product" | "people" | "capabilities" | "features" | "quality" | "context";

export interface Question {
  /** Stable key, e.g. "roles", "features:CAP-orders", "ac:FEAT-cancel-an-order". */
  key: string;
  section: Section;
  text: string;
  /** How to answer (format, examples). */
  help: string;
  /** Answer is a list, one item per line (else free text). */
  list: boolean;
  /** An empty answer means "none" (recorded, not asked again). Otherwise empty = skip for now. */
  optional?: boolean;
  /** Choices to pick by number or name (roles for "who"). */
  choices?: string[];
}

export interface Answer {
  key: string;
  question: string;
  /** Raw answer text; "" = answered with nothing (not asked again). */
  text: string;
}

// ---------------------------------------------------------------------------- transcript

const ENTRY_RE = /<!-- q:(\S+) -->\n### (.*)\n([\s\S]*?)\n?<!-- \/q -->/g;
const NONE = "_(nothing)_";
const NO_DESCRIPTION = "_Named in the interview; no description yet._";

export function parseTranscript(md: string): Answer[] {
  const byKey = new Map<string, Answer>();
  for (const m of md.replace(/\r\n?/g, "\n").matchAll(ENTRY_RE)) {
    const text = m[3]!.trim();
    byKey.delete(m[1]!); // a later answer to the same question replaces the earlier one
    byKey.set(m[1]!, { key: m[1]!, question: m[2]!.trim(), text: text === NONE ? "" : text });
  }
  return [...byKey.values()];
}

export async function readAnswers(store: KbStore): Promise<Answer[]> {
  return parseTranscript(await readFile(store.abs(INTERVIEW_FILE), "utf8").catch(() => ""));
}

/** Turn picks by number ("1, 3") into choice names, so the transcript stays valid when the list changes. */
export function resolveChoices(q: Question, text: string): string {
  if (!q.choices?.length) return text;
  return text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (/^\d+$/.test(s) && q.choices![Number(s) - 1] ? q.choices![Number(s) - 1]! : s))
    .join("\n");
}

/** Append one answer to the transcript (created on first use). */
export async function recordAnswer(store: KbStore, q: Pick<Question, "key" | "text">, text: string): Promise<void> {
  const file = store.abs(INTERVIEW_FILE);
  await mkdir(path.dirname(file), { recursive: true });
  const cur = await readFile(file, "utf8").catch(
    () => "# Interview\n\nAnswers given in `kbx interview`. kbx rebuilds the KB nodes from this file; edit an answer here or answer the question again.\n",
  );
  const body = text.trim() || NONE;
  await writeFile(file, `${cur.replace(/\s*$/, "\n")}\n<!-- q:${q.key} -->\n### ${q.text.replace(/\n/g, " ")}\n${body}\n<!-- /q -->\n`, "utf8");
}

// ---------------------------------------------------------------------------- questions

const live = (n: KbNode) => n.fm.status !== "deprecated" && n.fm.status !== "stale";
const hasSummary = (n: KbNode) => {
  const s = getAutoBlock(n.body, "summary");
  const text = (s ?? n.body.replace(/^# .*$/m, "").replace(/<!--[\s\S]*?-->/g, "").replace(/^## .*$/gm, "")).trim();
  return !!text && s !== SUMMARY_PLACEHOLDER && s !== NO_DESCRIPTION;
};

/** The questions worth asking now, in order: what is missing and has not been answered. */
export function openQuestions(nodes: KbNode[], answers: Answer[]): Question[] {
  const done = new Set(answers.map((a) => a.key));
  const of = (t: NodeType) => nodes.filter((n) => n.fm.type === t && live(n)).sort((a, b) => a.fm.id.localeCompare(b.fm.id));
  const incoming = new Map<string, KbNode[]>();
  for (const n of nodes) for (const ids of Object.values(n.fm.edges)) for (const id of ids) incoming.set(id, [...(incoming.get(id) ?? []), n]);
  const qs: Question[] = [];
  const ask = (q: Question) => !done.has(q.key) && qs.push(q);

  const products = of("Product");
  if (!products.length)
    ask({ key: "product-name", section: "product", list: false, text: "What is the product called?", help: "A short name, e.g. Order portal." });
  if (!products.some(hasSummary))
    ask({ key: "product", section: "product", list: false, text: "What is the product for?", help: "One or two sentences: the problem it solves and for whom." });

  const roles = of("Role");
  if (!roles.length)
    ask({ key: "roles", section: "people", list: true, text: "Who uses the product?", help: "One role per line, optionally with what they do: `Store manager: runs the shop day to day`." });
  if (!of("Capability").length)
    ask({ key: "capabilities", section: "capabilities", list: true, text: "What must the business be able to do with it?", help: "Broad abilities, one per line: `Order management`, `Invoicing`." });

  for (const cap of of("Capability")) {
    if ((incoming.get(cap.fm.id) ?? []).some((n) => n.fm.type === "Feature" && live(n))) continue;
    ask({ key: `features:${cap.fm.id}`, section: "features", list: true, text: `What can users do for "${cap.fm.title}"?`, help: "One feature per line, starting with a verb: `Cancel an order: before it ships`." });
  }

  for (const f of of("Feature")) {
    const near = [...Object.values(f.fm.edges).flat().map((id) => nodes.find((n) => n.fm.id === id)), ...(incoming.get(f.fm.id) ?? [])].filter((n): n is KbNode => !!n && live(n));
    if (!near.some((n) => n.fm.type === "Role"))
      ask({ key: `who:${f.fm.id}`, section: "features", list: true, text: `Who can use "${f.fm.title}"?`, help: "Pick roles by number or name, one per line or comma-separated; a new name adds a role.", choices: roles.map((r) => r.fm.title) });
    if (!near.some((n) => n.fm.type === "AcceptanceCriteria"))
      ask({ key: `ac:${f.fm.id}`, section: "features", list: true, text: `How do we know "${f.fm.title}" works?`, help: "Acceptance criteria, one per line: `Given an order that has not shipped, when the customer cancels it, then it is marked cancelled`." });
    ask({ key: `rules:${f.fm.id}`, section: "features", list: true, optional: true, text: `Are there rules or limits for "${f.fm.title}"?`, help: "One per line, e.g. `Orders over 1000 EUR need a manager's approval`. Leave empty if none." });
  }

  ask({ key: "nfr", section: "quality", list: true, optional: true, text: "What targets must it meet for speed, availability, security or compliance?", help: "One per line, with numbers where you can: `Order list loads in under 2 seconds`." });
  ask({ key: "integrations", section: "context", list: true, optional: true, text: "Which other systems does it talk to?", help: "One per line, optionally with what for: `Stripe: card payments`." });
  ask({ key: "terms", section: "context", list: true, optional: true, text: "Which words need a definition for newcomers?", help: "One per line: `SKU: one sellable item`." });
  return qs;
}

// ---------------------------------------------------------------------------- answers → nodes

/** List answer → items. Bullets and numbering are stripped; "Title: description" is split. */
export function answerLines(text: string): { title: string; description: string }[] {
  return text
    .split(/\n|(?<=\S)\s*;\s+/)
    .map((l) => l.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, "").trim())
    .filter((l) => l && !/^(-|none|n\/a|no)$/i.test(l))
    .map((l) => {
      const m = l.match(/^([^:]{2,60}):\s+(.+)$/);
      return m ? { title: m[1]!.trim(), description: m[2]!.trim() } : { title: l, description: "" };
    });
}

const GWT = /^given\s+(.+?),?\s+when\s+(.+?),?\s+then\s+(.+?)\.?$/i;

/** Every answer, replayed into drafts. Pure. */
export function interviewDrafts(answers: Answer[], nodes: KbNode[]): NodeDraft[] {
  const drafts = new Map<string, NodeDraft>();
  const existing = new Map(nodes.map((n) => [n.fm.id, n]));
  const src = { edges: { sourced_from: [INTERVIEW_SOURCE] }, evidence: { sources: [INTERVIEW_FILE] } };
  const put = (type: NodeType, title: string, description: string, edges: Partial<Record<EdgeType, string[]>> = {}, attrs: Record<string, unknown> = {}, id = makeId(type, title)) => {
    const owner = existing.get(id)?.fm.origin;
    if (owner && owner !== INTERVIEW_PRODUCER) {
      // someone else owns this node (intake, a person): only contribute the links
      for (const [rel, ids] of Object.entries({ ...src.edges, ...edges }) as [EdgeType, string[]][]) for (const to of ids) link(id, rel, to);
      return id;
    }
    const prev = drafts.get(id);
    if (prev) {
      for (const [rel, ids] of Object.entries(edges) as [EdgeType, string[]][]) prev.edges![rel] = [...new Set([...(prev.edges![rel] ?? []), ...ids])].sort();
      return id;
    }
    drafts.set(id, {
      id,
      type,
      title,
      status: "proposed",
      confidence: 0.9,
      tags: ["interview"],
      attrs,
      edges: { ...src.edges, ...edges },
      evidence: src.evidence,
      blocks: { summary: { heading: "Summary", content: description || NO_DESCRIPTION } },
    });
    return id;
  };
  /** A link from a node someone else owns: only the edge is contributed. */
  const link = (id: string, rel: EdgeType, to: string) => {
    const d = drafts.get(id);
    if (d) return void (d.edges![rel] = [...new Set([...(d.edges![rel] ?? []), to])].sort());
    const n = existing.get(id);
    if (!n) return;
    // constant fingerprint: a new link must not turn a verified node into "changed"
    drafts.set(id, { id, type: n.fm.type, title: n.fm.title, edges: { [rel]: [to] }, fingerprint: "interview.link" });
  };

  const acIds = new Map<string, string>(); // id -> criterion text
  const acId = (feat: string, text: string) => {
    const full = makeId("AcceptanceCriteria", `${nameOf(feat)} ${text.split(/\s+/).slice(0, 8).join(" ")}`);
    // ids are capped in length: end on a whole word rather than mid-word
    const base = full.length - full.indexOf("-") - 1 >= 80 && full.lastIndexOf("-") > 3 ? full.slice(0, full.lastIndexOf("-")) : full;
    let id = base;
    for (let i = 2; acIds.has(id) && acIds.get(id) !== text; i++) id = `${base}-${i}`;
    acIds.set(id, text);
    return id;
  };

  const a = new Map(answers.map((x) => [x.key, x]));
  // the product: one from `kbx init` or a person wins; else the one named in the interview (kept on every replay)
  const name = a.get("product-name")?.text.split("\n")[0]?.trim();
  const others = nodes.find((n) => n.fm.type === "Product" && n.fm.origin !== INTERVIEW_PRODUCER);
  const product = others?.fm.id ?? (name ? makeId("Product", name) : undefined);
  const inProduct = product ? { part_of: [product] } : {};
  const nameOf = (id: string) => drafts.get(id)?.title ?? existing.get(id)?.fm.title ?? id;

  if (name && !others) put("Product", name, a.get("product")?.text ?? "");
  const purpose = a.get("product")?.text;
  if (purpose && product && !drafts.has(product)) {
    const n = existing.get(product);
    if (n) drafts.set(product, { id: product, type: "Product", title: n.fm.title, blocks: { purpose: { heading: "Purpose", content: purpose } }, fingerprint: "interview.purpose" });
  }

  const roleId = new Map<string, string>(); // slug(title) -> id
  for (const n of nodes) if (n.fm.type === "Role") roleId.set(slugify(n.fm.title), n.fm.id);
  for (const r of answerLines(a.get("roles")?.text ?? "")) roleId.set(slugify(r.title), put("Role", r.title, r.description, inProduct));
  for (const c of answerLines(a.get("capabilities")?.text ?? "")) put("Capability", c.title, c.description, inProduct);

  // features first (other keys may refer to them), in transcript order
  for (const x of answers.filter((x) => x.key.startsWith("features:"))) {
    const cap = x.key.slice("features:".length);
    for (const f of answerLines(x.text)) put("Feature", f.title, f.description, { realizes: [cap] });
  }

  for (const x of answers) {
    const [kind, feat] = [x.key.split(":")[0], x.key.slice(x.key.indexOf(":") + 1)];
    if (!feat || !(existing.has(feat) || drafts.has(feat))) continue;
    if (kind === "who") {
      for (const pick of x.text.split(/[\n,]/).map((s) => s.replace(/^\s*(?:[-*+•])\s+/, "").trim()).filter(Boolean)) {
        if (/^(-|none|n\/a|nobody)$/i.test(pick)) continue;
        // picks by number were turned into names when the answer was recorded (resolveChoices)
        const title = pick;
        const id = roleId.get(slugify(title)) ?? put("Role", title, "", inProduct);
        roleId.set(slugify(title), id);
        link(feat, "guarded_by", id);
      }
    } else if (kind === "ac") {
      for (const l of x.text.split("\n").map((s) => s.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, "").trim()).filter((s) => s && !/^(-|none)$/i.test(s))) {
        const g = l.match(GWT);
        const attrs = g ? { given: g[1], when: g[2], then: g[3] } : {};
        put("AcceptanceCriteria", l.length > 90 ? `${l.slice(0, 87).replace(/\s+\S*$/, "")}…` : l, l, { part_of: [feat] }, attrs, acId(feat, l));
      }
    } else if (kind === "rules") {
      for (const r of answerLines(x.text)) put("BusinessRule", r.title, r.description || r.title, { part_of: [feat] });
    }
  }

  for (const n of answerLines(a.get("nfr")?.text ?? "")) put("NFR", n.title, n.description || n.title, inProduct);
  for (const i of answerLines(a.get("integrations")?.text ?? "")) put("Integration", i.title, i.description);
  for (const t of answerLines(a.get("terms")?.text ?? "")) put("Term", t.title, t.description);

  if (answers.length) {
    const made = [...drafts.values()].filter((d) => d.status === "proposed").length;
    drafts.set(INTERVIEW_SOURCE, {
      id: INTERVIEW_SOURCE,
      type: "Source",
      title: "Interview",
      status: "verified", // a record of what people said: it exists and says what it says
      confidence: 1,
      attrs: { kind: "interview", path: INTERVIEW_FILE },
      evidence: { sources: [INTERVIEW_FILE] },
      blocks: { summary: { heading: "Summary", content: `Answers from \`kbx interview\`: ${answers.length} question(s) answered, ${made} item(s) proposed. The full transcript is [answers.md](../${INTERVIEW_FILE}).` } },
    });
  }
  return [...drafts.values()].sort((p, q) => p.id.localeCompare(q.id));
}

/** Replay the transcript into the KB. */
export async function applyInterview(store: KbStore, opts: { today?: string } = {}): Promise<ReconcileReport> {
  const answers = await readAnswers(store);
  const { nodes } = await store.loadAll();
  return reconcile(store, INTERVIEW_PRODUCER, interviewDrafts(answers, nodes), opts);
}
